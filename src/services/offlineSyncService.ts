import { supabase } from "../lib/supabase";
import {
  STORAGE_KEY_PENDING_SALES,
  getPendingSales,
  savePendingSales,
} from "./salesService";
import {
  STORAGE_KEY_PENDING_VISITS,
  STORAGE_KEY_PENDING_CHECKOUTS,
  getPendingVisits,
  savePendingVisits,
  getPendingCheckouts,
  savePendingCheckouts,
} from "./visitsService";

export const SYNC_QUEUE_EVENT = "penedge:sync-queue-updated";
export const STORAGE_KEY_PENDING_PHOTOS = "penedge_pending_photos_v1";
export const STORAGE_KEY_SYNC_META = "penedge_sync_metadata_v1";

export type SyncItemKind = "sale" | "visit_checkin" | "visit_checkout" | "photo";
export type SyncItemStatus = "pending" | "syncing" | "conflict" | "error";

export interface QueuedPhotoRecord {
  id: string;
  visitId: string;
  outletName?: string;
  dataUrl: string;
  fileName: string;
  mimeType: string;
  queuedAt: string;
}

export interface SyncItemMeta {
  retryCount: number;
  lastAttemptAt?: string;
  lastError?: string;
  status: SyncItemStatus;
  conflictType?: "duplicate" | "active_visit" | "missing_reference" | "auth" | "network" | "unknown";
  conflictResolutionHint?: string;
}

export interface SyncGlobalState {
  lastSyncedAt: string | null;
  lastSyncResult: "success" | "partial" | "error" | null;
  items: Record<string, SyncItemMeta>;
}

export interface UnifiedSyncQueueItem {
  key: string; // e.g. "sale:TXN-123" | "visit_checkin:<id>" | "visit_checkout:<id>" | "photo:<id>"
  kind: SyncItemKind;
  rawId: string;
  title: string;
  subtitle: string;
  queuedAt: string | null;
  amount?: number;
  photoPreviewUrl?: string | null;
  status: SyncItemStatus;
  retryCount: number;
  lastAttemptAt?: string;
  lastError?: string;
  conflictType?: SyncItemMeta["conflictType"];
  conflictResolutionHint?: string;
  rawPayload: unknown;
}

export interface SyncQueueSnapshot {
  isOnline: boolean;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  lastSyncResult: SyncGlobalState["lastSyncResult"];
  items: UnifiedSyncQueueItem[];
  counts: {
    total: number;
    sales: number;
    visits: number;
    photos: number;
    conflicts: number;
    errors: number;
  };
}

let isRunningGlobalSync = false;

export function notifySyncQueueChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SYNC_QUEUE_EVENT));
  }
}

export function getPendingPhotos(): QueuedPhotoRecord[] {
  try {
    const raw =
      typeof localStorage !== "undefined"
        ? localStorage.getItem(STORAGE_KEY_PENDING_PHOTOS)
        : null;
    return raw ? (JSON.parse(raw) as QueuedPhotoRecord[]) : [];
  } catch {
    return [];
  }
}

export function savePendingPhotos(items: QueuedPhotoRecord[]): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY_PENDING_PHOTOS, JSON.stringify(items));
    }
  } catch (e) {
    console.warn("savePendingPhotos notice:", e);
  }
  notifySyncQueueChanged();
}

export function queueOfflinePhoto(record: Omit<QueuedPhotoRecord, "id" | "queuedAt">): QueuedPhotoRecord {
  const entry: QueuedPhotoRecord = {
    ...record,
    id: `${record.visitId}_${Date.now()}`,
    queuedAt: new Date().toISOString(),
  };
  const current = getPendingPhotos().filter((p) => p.visitId !== record.visitId);
  savePendingPhotos([...current, entry]);
  return entry;
}

function readSyncState(): SyncGlobalState {
  try {
    const raw =
      typeof localStorage !== "undefined"
        ? localStorage.getItem(STORAGE_KEY_SYNC_META)
        : null;
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SyncGlobalState>;
      return {
        lastSyncedAt: parsed.lastSyncedAt ?? null,
        lastSyncResult: parsed.lastSyncResult ?? null,
        items: parsed.items && typeof parsed.items === "object" ? parsed.items : {},
      };
    }
  } catch {
    // ignore corrupted metadata
  }
  return { lastSyncedAt: null, lastSyncResult: null, items: {} };
}

function writeSyncState(next: SyncGlobalState): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY_SYNC_META, JSON.stringify(next));
    }
  } catch {
    // ignore storage quota errors
  }
  notifySyncQueueChanged();
}

function updateItemMeta(key: string, patch: Partial<SyncItemMeta> | null): void {
  const state = readSyncState();
  if (patch === null) {
    delete state.items[key];
  } else {
    const prev = state.items[key] ?? { retryCount: 0, status: "pending" as const };
    state.items[key] = { ...prev, ...patch };
  }
  writeSyncState(state);
}

function classifySupabaseSyncError(err: any): {
  status: "conflict" | "error";
  conflictType: NonNullable<SyncItemMeta["conflictType"]>;
  message: string;
  hint: string;
} {
  const code = String(err?.code || "");
  const rawMsg = String(err?.message || err?.details || err || "Unknown sync error");
  const lower = rawMsg.toLowerCase();

  if (code === "23505" || lower.includes("duplicate key") || lower.includes("already exists")) {
    if (lower.includes("visits_one_active_visit_per_staff_idx")) {
      return {
        status: "conflict",
        conflictType: "active_visit",
        message: "Another active check-in is already open for this staff member on the server.",
        hint: "Check out of the active visit first, or discard this queued check-in if it is outdated.",
      };
    }
    return {
      status: "conflict",
      conflictType: "duplicate",
      message: "A matching record already exists in Supabase.",
      hint: "The server copy is already saved. You can safely discard this local duplicate.",
    };
  }

  if (code === "23503" || lower.includes("foreign key")) {
    return {
      status: "conflict",
      conflictType: "missing_reference",
      message: "Referenced outlet, product, or staff record was not found on the server.",
      hint: "Ensure the outlet or staff profile exists in Supabase, then retry — or export a backup and discard.",
    };
  }

  if (
    code === "42501" ||
    lower.includes("row-level security") ||
    lower.includes("jwt") ||
    lower.includes("unauthorized") ||
    lower.includes("permission denied")
  ) {
    return {
      status: "error",
      conflictType: "auth",
      message: "Session expired or database permission denied.",
      hint: "Refresh your sign-in session and click Retry Sync.",
    };
  }

  if (
    lower.includes("failed to fetch") ||
    lower.includes("network") ||
    lower.includes("timeout") ||
    lower.includes("offline")
  ) {
    return {
      status: "error",
      conflictType: "network",
      message: "Network connection interrupted during upload.",
      hint: "Will retry automatically when signal stabilizes, or tap Retry Sync.",
    };
  }

  return {
    status: "error",
    conflictType: "unknown",
    message: rawMsg,
    hint: "Try syncing again or export a backup before discarding.",
  };
}

function getSaleQueueId(sale: any, idx: number): string {
  return String(
    sale?.transaction_id ||
      sale?.["Transaction ID"] ||
      sale?.id ||
      sale?.reference ||
      `sale_${idx}`
  );
}

function sanitizeQueuedSalePayload(item: any): Record<string, any> {
  if (!item || typeof item !== "object") return item;
  const copy = { ...item };
  if ("notes" in copy) {
    if (!copy["Notes"] && copy.notes) {
      copy["Notes"] = copy.notes;
    }
    delete copy.notes;
  }
  return copy;
}

async function dataUrlToBlob(dataUrl: string, fallbackMime = "image/jpeg"): Promise<Blob> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return blob.type ? blob : new Blob([blob], { type: fallbackMime });
}

/** Builds a unified snapshot of all pending offline items across Sales, Visits, Check-Outs & Photos. */
export function getSyncQueueSnapshot(): SyncQueueSnapshot {
  const state = readSyncState();
  const isOnline = typeof navigator === "undefined" ? true : navigator.onLine;
  const items: UnifiedSyncQueueItem[] = [];

  // 1. Pending Sales
  const pendingSales = getPendingSales();
  pendingSales.forEach((sale, idx) => {
    const rawId = getSaleQueueId(sale, idx);
    const key = `sale:${rawId}`;
    const meta = state.items[key];
    const outlet = sale?.outlet || sale?.["Outlet"] || "Retail Outlet";
    const drink = sale?.drink_type || sale?.["Drink Type"] || "Beverage Sale";
    const qty = Number(sale?.quantity ?? sale?.["Quantity"] ?? 1);
    const unitLabel = Number(sale?.unit_type ?? sale?.["Unit Type"]) === 2 ? "Cases" : "Bottles";
    const amt = Number(sale?.total_amount ?? sale?.["Total Amount"] ?? 0);

    items.push({
      key,
      kind: "sale",
      rawId,
      title: `${outlet} — ${drink}`,
      subtitle: `${qty} ${unitLabel} · Ref: ${rawId}`,
      queuedAt: sale?.created_at || sale?.sale_date || null,
      amount: amt,
      status: meta?.status ?? "pending",
      retryCount: meta?.retryCount ?? 0,
      lastAttemptAt: meta?.lastAttemptAt,
      lastError: meta?.lastError,
      conflictType: meta?.conflictType,
      conflictResolutionHint: meta?.conflictResolutionHint,
      rawPayload: sale,
    });
  });

  // 2. Pending Visit Check-Ins
  const pendingVisits = getPendingVisits();
  pendingVisits.forEach((entry, idx) => {
    const rawId = String(entry?.id || entry?.payload?.id || `visit_${idx}`);
    const key = `visit_checkin:${rawId}`;
    const meta = state.items[key];
    const visitType = entry?.payload?.visit_type === "attendance" ? "Daily Attendance" : "Outlet Visit";

    items.push({
      key,
      kind: "visit_checkin",
      rawId,
      title: `${visitType} Check-In`,
      subtitle: entry?.payload?.notes || `Visit ID: ${rawId.slice(0, 8)}`,
      queuedAt: entry?.payload?.check_in_at || null,
      status: meta?.status ?? "pending",
      retryCount: meta?.retryCount ?? 0,
      lastAttemptAt: meta?.lastAttemptAt,
      lastError: meta?.lastError,
      conflictType: meta?.conflictType,
      conflictResolutionHint: meta?.conflictResolutionHint,
      rawPayload: entry,
    });
  });

  // 3. Pending Visit Check-Outs
  const pendingCheckouts = getPendingCheckouts();
  pendingCheckouts.forEach((entry, idx) => {
    const rawId = String(entry?.visitId || `checkout_${idx}`);
    const key = `visit_checkout:${rawId}`;
    const meta = state.items[key];
    const photoRef = String(entry?.payload?.sign_out_photo_url || "");
    const hasEmbeddedPhoto = photoRef.startsWith("data:image/");

    items.push({
      key,
      kind: "visit_checkout",
      rawId,
      title: `Visit Check-Out (${entry?.payload?.outcome || "Completed"})`,
      subtitle: entry?.payload?.notes || `Visit ID: ${rawId.slice(0, 8)}`,
      queuedAt: entry?.payload?.check_out_at || null,
      photoPreviewUrl: hasEmbeddedPhoto ? photoRef : null,
      status: meta?.status ?? "pending",
      retryCount: meta?.retryCount ?? 0,
      lastAttemptAt: meta?.lastAttemptAt,
      lastError: meta?.lastError,
      conflictType: meta?.conflictType,
      conflictResolutionHint: meta?.conflictResolutionHint,
      rawPayload: entry,
    });
  });

  // 4. Queued Offline Photos
  const pendingPhotos = getPendingPhotos();
  pendingPhotos.forEach((photo) => {
    const key = `photo:${photo.id}`;
    const meta = state.items[key];
    items.push({
      key,
      kind: "photo",
      rawId: photo.id,
      title: `Evidence Photo — ${photo.outletName || "Outlet Visit"}`,
      subtitle: `${photo.fileName} · Visit ${photo.visitId.slice(0, 8)}`,
      queuedAt: photo.queuedAt,
      photoPreviewUrl: photo.dataUrl,
      status: meta?.status ?? "pending",
      retryCount: meta?.retryCount ?? 0,
      lastAttemptAt: meta?.lastAttemptAt,
      lastError: meta?.lastError,
      conflictType: meta?.conflictType,
      conflictResolutionHint: meta?.conflictResolutionHint,
      rawPayload: photo,
    });
  });

  const salesCount = items.filter((i) => i.kind === "sale").length;
  const visitsCount = items.filter(
    (i) => i.kind === "visit_checkin" || i.kind === "visit_checkout"
  ).length;
  const photosCount = items.filter((i) => i.kind === "photo").length;
  const conflictsCount = items.filter((i) => i.status === "conflict").length;
  const errorsCount = items.filter((i) => i.status === "error").length;

  return {
    isOnline,
    isSyncing: isRunningGlobalSync,
    lastSyncedAt: state.lastSyncedAt,
    lastSyncResult: state.lastSyncResult,
    items,
    counts: {
      total: items.length,
      sales: salesCount,
      visits: visitsCount,
      photos: photosCount,
      conflicts: conflictsCount,
      errors: errorsCount,
    },
  };
}

/** Syncs a single queued item by key. Returns true if synced and removed from queue. */
export async function retrySyncItem(key: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    updateItemMeta(key, {
      status: "error",
      lastAttemptAt: new Date().toISOString(),
      lastError: "Device is currently offline.",
      conflictType: "network",
      conflictResolutionHint: "Reconnect to the internet and try again.",
    });
    return false;
  }

  const [kind, ...rest] = key.split(":");
  const rawId = rest.join(":");
  const prevMeta = readSyncState().items[key];
  const nextRetry = (prevMeta?.retryCount ?? 0) + 1;
  const attemptIso = new Date().toISOString();

  updateItemMeta(key, {
    status: "syncing",
    retryCount: nextRetry,
    lastAttemptAt: attemptIso,
  });

  try {
    if (kind === "sale") {
      const allSales = getPendingSales();
      const idx = allSales.findIndex((s, i) => getSaleQueueId(s, i) === rawId);
      if (idx === -1) {
        updateItemMeta(key, null);
        return true;
      }
      const payload = sanitizeQueuedSalePayload(allSales[idx]);
      const { error } = await supabase.from("sales").insert([payload]).select();
      if (!error) {
        const nextList = allSales.filter((_, i) => i !== idx);
        savePendingSales(nextList);
        updateItemMeta(key, null);
        return true;
      }
      const classified = classifySupabaseSyncError(error);
      updateItemMeta(key, {
        status: classified.status,
        retryCount: nextRetry,
        lastAttemptAt: attemptIso,
        lastError: classified.message,
        conflictType: classified.conflictType,
        conflictResolutionHint: classified.hint,
      });
      return false;
    }

    if (kind === "visit_checkin") {
      const allVisits = getPendingVisits();
      const idx = allVisits.findIndex(
        (v, i) => String(v?.id || v?.payload?.id || `visit_${i}`) === rawId
      );
      if (idx === -1) {
        updateItemMeta(key, null);
        return true;
      }
      const item = allVisits[idx];
      const { error } = await (supabase.from("visits") as any)
        .insert(item.payload)
        .select("id")
        .single();
      if (!error) {
        savePendingVisits(allVisits.filter((_, i) => i !== idx));
        updateItemMeta(key, null);
        return true;
      }
      const classified = classifySupabaseSyncError(error);
      updateItemMeta(key, {
        status: classified.status,
        retryCount: nextRetry,
        lastAttemptAt: attemptIso,
        lastError: classified.message,
        conflictType: classified.conflictType,
        conflictResolutionHint: classified.hint,
      });
      return false;
    }

    if (kind === "visit_checkout") {
      const allCheckouts = getPendingCheckouts();
      const idx = allCheckouts.findIndex(
        (c, i) => String(c?.visitId || `checkout_${i}`) === rawId
      );
      if (idx === -1) {
        updateItemMeta(key, null);
        return true;
      }
      const item = allCheckouts[idx];
      const payload = { ...item.payload };

      // If checkout carried an embedded data URL photo, upload it to Storage first
      if (
        typeof payload.sign_out_photo_url === "string" &&
        payload.sign_out_photo_url.startsWith("data:image/")
      ) {
        const blob = await dataUrlToBlob(payload.sign_out_photo_url);
        const path = `${item.visitId}/${crypto.randomUUID()}.jpg`;
        const { error: uploadErr } = await supabase.storage
          .from("visit-photos")
          .upload(path, blob, { contentType: blob.type || "image/jpeg", upsert: true });
        if (uploadErr) {
          const classified = classifySupabaseSyncError(uploadErr);
          updateItemMeta(key, {
            status: classified.status,
            retryCount: nextRetry,
            lastAttemptAt: attemptIso,
            lastError: `Photo upload failed: ${classified.message}`,
            conflictType: classified.conflictType,
            conflictResolutionHint: classified.hint,
          });
          return false;
        }
        const { data: pubData } = supabase.storage.from("visit-photos").getPublicUrl(path);
        payload.sign_out_photo_url = pubData?.publicUrl || path;
      }

      const { error } = await (supabase.from("visits") as any)
        .update(payload)
        .eq("id", item.visitId);
      if (!error) {
        savePendingCheckouts(allCheckouts.filter((_, i) => i !== idx));
        updateItemMeta(key, null);
        return true;
      }
      const classified = classifySupabaseSyncError(error);
      updateItemMeta(key, {
        status: classified.status,
        retryCount: nextRetry,
        lastAttemptAt: attemptIso,
        lastError: classified.message,
        conflictType: classified.conflictType,
        conflictResolutionHint: classified.hint,
      });
      return false;
    }

    if (kind === "photo") {
      const allPhotos = getPendingPhotos();
      const idx = allPhotos.findIndex((p) => p.id === rawId);
      if (idx === -1) {
        updateItemMeta(key, null);
        return true;
      }
      const photo = allPhotos[idx];
      const blob = await dataUrlToBlob(photo.dataUrl, photo.mimeType || "image/jpeg");
      const ext = photo.fileName.split(".").pop()?.toLowerCase() || "jpg";
      const path = `${photo.visitId}/${crypto.randomUUID()}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from("visit-photos")
        .upload(path, blob, { contentType: photo.mimeType || "image/jpeg", upsert: true });
      if (uploadErr) {
        const classified = classifySupabaseSyncError(uploadErr);
        updateItemMeta(key, {
          status: classified.status,
          retryCount: nextRetry,
          lastAttemptAt: attemptIso,
          lastError: classified.message,
          conflictType: classified.conflictType,
          conflictResolutionHint: classified.hint,
        });
        return false;
      }

      const { data: pubData } = supabase.storage.from("visit-photos").getPublicUrl(path);
      const publicUrl = pubData?.publicUrl || path;

      const { error: dbErr } = await (supabase.from("visits") as any)
        .update({ sign_out_photo_url: publicUrl })
        .eq("id", photo.visitId);

      if (dbErr) {
        const classified = classifySupabaseSyncError(dbErr);
        updateItemMeta(key, {
          status: classified.status,
          retryCount: nextRetry,
          lastAttemptAt: attemptIso,
          lastError: classified.message,
          conflictType: classified.conflictType,
          conflictResolutionHint: classified.hint,
        });
        return false;
      }

      savePendingPhotos(allPhotos.filter((_, i) => i !== idx));
      updateItemMeta(key, null);
      return true;
    }

    return false;
  } catch (err) {
    const classified = classifySupabaseSyncError(err);
    updateItemMeta(key, {
      status: classified.status,
      retryCount: nextRetry,
      lastAttemptAt: attemptIso,
      lastError: classified.message,
      conflictType: classified.conflictType,
      conflictResolutionHint: classified.hint,
    });
    return false;
  }
}

/** Discards a single local queued item (e.g. duplicate or resolved conflict). */
export function discardQueueItem(key: string): void {
  const [kind, ...rest] = key.split(":");
  const rawId = rest.join(":");

  if (kind === "sale") {
    const allSales = getPendingSales();
    savePendingSales(allSales.filter((s, i) => getSaleQueueId(s, i) !== rawId));
  } else if (kind === "visit_checkin") {
    const allVisits = getPendingVisits();
    savePendingVisits(
      allVisits.filter((v, i) => String(v?.id || v?.payload?.id || `visit_${i}`) !== rawId)
    );
  } else if (kind === "visit_checkout") {
    const allCheckouts = getPendingCheckouts();
    savePendingCheckouts(
      allCheckouts.filter((c, i) => String(c?.visitId || `checkout_${i}`) !== rawId)
    );
  } else if (kind === "photo") {
    const allPhotos = getPendingPhotos();
    savePendingPhotos(allPhotos.filter((p) => p.id !== rawId));
  }

  updateItemMeta(key, null);
}

/** Runs a full per-item sync across all offline queues (visits → checkouts → photos → sales). */
export async function syncAllOfflineQueues(): Promise<{
  synced: number;
  failed: number;
  remaining: number;
}> {
  if (isRunningGlobalSync) {
    const snap = getSyncQueueSnapshot();
    return { synced: 0, failed: 0, remaining: snap.counts.total };
  }
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    const snap = getSyncQueueSnapshot();
    return { synced: 0, failed: snap.counts.total, remaining: snap.counts.total };
  }

  isRunningGlobalSync = true;
  notifySyncQueueChanged();

  let synced = 0;
  let failed = 0;

  try {
    const snapshot = getSyncQueueSnapshot();
    // Order: visit check-ins first, then check-outs, then photos, then sales
    const orderedKeys = [
      ...snapshot.items.filter((i) => i.kind === "visit_checkin").map((i) => i.key),
      ...snapshot.items.filter((i) => i.kind === "visit_checkout").map((i) => i.key),
      ...snapshot.items.filter((i) => i.kind === "photo").map((i) => i.key),
      ...snapshot.items.filter((i) => i.kind === "sale").map((i) => i.key),
    ];

    for (const key of orderedKeys) {
      const ok = await retrySyncItem(key);
      if (ok) synced += 1;
      else failed += 1;
    }

    const nextState = readSyncState();
    nextState.lastSyncedAt = new Date().toISOString();
    nextState.lastSyncResult =
      failed === 0 ? "success" : synced > 0 ? "partial" : "error";
    writeSyncState(nextState);

    const remaining = getSyncQueueSnapshot().counts.total;
    return { synced, failed, remaining };
  } finally {
    isRunningGlobalSync = false;
    notifySyncQueueChanged();
  }
}

/** Downloads a JSON backup of all currently queued offline items before conflict resolution/discard. */
export function exportQueueBackupJson(): void {
  const snapshot = getSyncQueueSnapshot();
  const payload = {
    exportedAt: new Date().toISOString(),
    deviceOnline: snapshot.isOnline,
    lastSyncedAt: snapshot.lastSyncedAt,
    counts: snapshot.counts,
    items: snapshot.items,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `penedge-offline-queue-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function formatRelativeSyncTime(iso: string | null | undefined): string {
  if (!iso) return "Not synced yet";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "Recently";
  const diffSec = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 1000));
  if (diffSec < 15) return "Just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

// Keep storage keys referenced so bundlers preserve exports
void STORAGE_KEY_PENDING_SALES;
void STORAGE_KEY_PENDING_VISITS;
void STORAGE_KEY_PENDING_CHECKOUTS;
