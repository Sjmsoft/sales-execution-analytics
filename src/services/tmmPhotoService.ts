import { supabase } from "../lib/supabase";
import { compressImage, compressImageToDataUrl } from "../utils/imageCompression";
import { resolveVisitPhotoUrl } from "./visitsService";

export interface OutletPhotoReport {
  id: string;
  outletId?: string | null;
  outletName: string;
  region?: string | null;
  staffId?: string | null;
  staffName: string;
  staffRole?: string | null;
  photoUrl: string; // storage path, public URL, or data URL
  resolvedUrl?: string | null; // displayable URL for UI
  comment: string;
  visitId?: string | null;
  sharedToWhatsappAt?: string | null;
  createdAt: string;
}

const STORAGE_KEY_PHOTOS = "penedge_tmm_outlet_photos_v1";
const MAX_LOCAL_PHOTOS = 40;

function readLocalPhotos(): OutletPhotoReport[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(STORAGE_KEY_PHOTOS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalPhotos(items: OutletPhotoReport[]) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(
      STORAGE_KEY_PHOTOS,
      JSON.stringify(items.slice(0, MAX_LOCAL_PHOTOS))
    );
  } catch {
    // Ignore storage quota errors
  }
}

function generateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function mapDbRow(row: any): OutletPhotoReport {
  return {
    id: row.id,
    outletId: row.outlet_id ?? null,
    outletName: row.outlet_name ?? "Outlet",
    region: row.region ?? null,
    staffId: row.staff_id ?? null,
    staffName: row.staff_name ?? "Unknown Staff",
    staffRole: row.staff_role ?? null,
    photoUrl: row.photo_url ?? "",
    resolvedUrl: row.photo_url?.startsWith("data:") || row.photo_url?.startsWith("http")
      ? row.photo_url
      : null,
    comment: row.comment ?? "",
    visitId: row.visit_id ?? null,
    sharedToWhatsappAt: row.shared_to_whatsapp_at ?? null,
    createdAt: row.created_at ?? new Date().toISOString(),
  };
}

/**
 * Loads outlet photo reports from Supabase `outlet_field_photos`, falling back
 * to the local cache if the table is not yet migrated or the device is offline.
 */
export async function loadOutletPhotoReports(): Promise<OutletPhotoReport[]> {
  const local = readLocalPhotos();
  let items: OutletPhotoReport[] = local;

  try {
    const { data, error } = await (supabase.from("outlet_field_photos") as any)
      .select(
        "id, outlet_id, outlet_name, region, staff_id, staff_name, staff_role, photo_url, comment, visit_id, shared_to_whatsapp_at, created_at"
      )
      .order("created_at", { ascending: false })
      .limit(100);

    if (!error && Array.isArray(data)) {
      const remote = data.map(mapDbRow);
      // Merge any local-only records that haven't synced
      const remoteIds = new Set(remote.map((r) => r.id));
      const merged = [...remote, ...local.filter((l) => !remoteIds.has(l.id))].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      items = merged;
      writeLocalPhotos(merged);
    }
  } catch {
    // Offline or table not created yet — use local cache
  }

  // Resolve displayable URLs for storage paths
  const resolved = await Promise.all(
    items.map(async (item) => {
      if (item.resolvedUrl) return item;
      if (item.photoUrl.startsWith("data:") || item.photoUrl.startsWith("http")) {
        return { ...item, resolvedUrl: item.photoUrl };
      }
      const url = await resolveVisitPhotoUrl(item.photoUrl).catch(() => null);
      return { ...item, resolvedUrl: url || item.photoUrl };
    })
  );

  return resolved;
}

/**
 * Compresses & uploads an outlet photo and saves its report record with comments.
 */
export async function createOutletPhotoReport(params: {
  file: File;
  outletId?: string | null;
  outletName: string;
  region?: string | null;
  staffId?: string | null;
  staffName: string;
  staffRole?: string | null;
  comment: string;
  visitId?: string | null;
}): Promise<{ report: OutletPhotoReport; savedRemotely: boolean; warning?: string }> {
  const id = generateId();
  const createdAt = new Date().toISOString();
  let photoRef = "";
  let resolvedUrl = "";

  // 1. Compress image for fast mobile upload and low bandwidth
  let compressedBlob: Blob = params.file;
  try {
    compressedBlob = await compressImage(params.file, {
      maxWidth: 1280,
      maxHeight: 1280,
      quality: 0.8,
      mimeType: "image/jpeg",
    });
  } catch {
    compressedBlob = params.file;
  }

  // 2. Try uploading to existing `visit-photos` Supabase storage bucket
  if (navigator.onLine) {
    try {
      const storagePath = `tmm-outlets/${id}.jpg`;
      const { error: uploadError } = await supabase.storage
        .from("visit-photos")
        .upload(storagePath, compressedBlob, {
          contentType: "image/jpeg",
          upsert: true,
        });

      if (!uploadError) {
        photoRef = storagePath;
        const { data: pubData } = supabase.storage
          .from("visit-photos")
          .getPublicUrl(storagePath);
        if (pubData?.publicUrl) {
          resolvedUrl = pubData.publicUrl;
        } else {
          resolvedUrl = (await resolveVisitPhotoUrl(storagePath).catch(() => null)) || storagePath;
        }
      }
    } catch {
      // Fallback to data URL below
    }
  }

  // 3. Fallback to compressed data URL if storage upload failed or offline
  if (!photoRef) {
    try {
      const compressed = await compressImageToDataUrl(params.file, {
        maxWidth: 960,
        maxHeight: 960,
        quality: 0.72,
      });
      photoRef = compressed.dataUrl;
      resolvedUrl = compressed.dataUrl;
    } catch {
      photoRef = URL.createObjectURL(compressedBlob);
      resolvedUrl = photoRef;
    }
  }

  const report: OutletPhotoReport = {
    id,
    outletId: params.outletId ?? null,
    outletName: params.outletName.trim(),
    region: params.region?.trim() || null,
    staffId: params.staffId ?? null,
    staffName: params.staffName.trim(),
    staffRole: params.staffRole?.trim() || "Trade Marketing Manager",
    photoUrl: photoRef,
    resolvedUrl,
    comment: params.comment.trim(),
    visitId: params.visitId ?? null,
    sharedToWhatsappAt: null,
    createdAt,
  };

  // Update local cache immediately
  const existing = readLocalPhotos();
  writeLocalPhotos([report, ...existing]);

  // Persist to Supabase table
  try {
    const { error } = await (supabase.from("outlet_field_photos") as any).insert({
      id: report.id,
      outlet_id: report.outletId,
      outlet_name: report.outletName,
      region: report.region,
      staff_id: report.staffId,
      staff_name: report.staffName,
      staff_role: report.staffRole,
      photo_url: report.photoUrl,
      comment: report.comment,
      visit_id: report.visitId,
      created_at: report.createdAt,
    });

    if (error) {
      return {
        report,
        savedRemotely: false,
        warning: `Photo saved locally. Run the TMM migration in Supabase to sync across all devices (${error.message}).`,
      };
    }

    return { report, savedRemotely: true };
  } catch (err: any) {
    return {
      report,
      savedRemotely: false,
      warning: err?.message
        ? `Photo saved locally (offline): ${err.message}`
        : "Photo saved locally (offline mode).",
    };
  }
}

/**
 * Marks a photo report as shared to the company WhatsApp group.
 */
export async function markPhotoSharedToWhatsApp(photoId: string): Promise<string> {
  const timestamp = new Date().toISOString();
  const local = readLocalPhotos().map((p) =>
    p.id === photoId ? { ...p, sharedToWhatsappAt: timestamp } : p
  );
  writeLocalPhotos(local);

  try {
    await (supabase.from("outlet_field_photos") as any)
      .update({ shared_to_whatsapp_at: timestamp })
      .eq("id", photoId);
  } catch {
    // ignore remote errors when offline
  }

  return timestamp;
}

/**
 * Deletes an outlet photo report from Supabase and local cache.
 */
export async function deleteOutletPhotoReport(photoId: string): Promise<void> {
  const local = readLocalPhotos().filter((p) => p.id !== photoId);
  writeLocalPhotos(local);

  try {
    await (supabase.from("outlet_field_photos") as any)
      .delete()
      .eq("id", photoId);
  } catch {
    // ignore remote errors
  }
}

/**
 * Builds a clean WhatsApp caption for an outlet photo report.
 */
export function formatOutletPhotoCaption(params: {
  outletName: string;
  region?: string | null;
  staffName: string;
  comment: string;
  createdAt?: string;
  groupName?: string;
}): string {
  const dateText = params.createdAt
    ? new Date(params.createdAt).toLocaleString("en-NG", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : new Date().toLocaleString("en-NG", {
        dateStyle: "medium",
        timeStyle: "short",
      });

  const lines = [
    `*Outlet Field Update*`,
    `Outlet: ${params.outletName}`,
    params.region ? `Region: ${params.region}` : null,
    `Captured by: ${params.staffName}`,
    `Time: ${dateText}`,
    params.comment ? `\nComment: ${params.comment}` : null,
  ].filter(Boolean);

  return lines.join("\n");
}

/**
 * Attempts to share the actual outlet image + comment to WhatsApp:
 * - On mobile / Web Share API Level 2 browsers: invokes native share sheet with the image file + caption
 *   so the user picks WhatsApp -> Company Group directly.
 * - Fallback (desktop): copies the caption to clipboard, downloads the image if possible so it can be
 *   dropped right into the WhatsApp group chat, and opens the company WhatsApp group link (if configured)
 *   or `https://wa.me/?text=...`.
 */
export async function shareOutletPhotoToWhatsApp(params: {
  report: OutletPhotoReport;
  groupUrl?: string;
  groupName?: string;
  rawFile?: File | null;
}): Promise<{ method: "native_share" | "group_link" | "whatsapp_web"; message: string }> {
  const caption = formatOutletPhotoCaption({
    outletName: params.report.outletName,
    region: params.report.region,
    staffName: params.report.staffName,
    comment: params.report.comment,
    createdAt: params.report.createdAt,
    groupName: params.groupName,
  });

  const imgUrl = params.report.resolvedUrl || params.report.photoUrl;
  const fullCaption =
    imgUrl && /^https?:\/\//i.test(imgUrl)
      ? `${caption}\n\nPhoto: ${imgUrl}`
      : caption;

  // 1. Prepare File object for native sharing if supported
  let shareFile: File | null = params.rawFile ?? null;
  if (!shareFile && imgUrl) {
    try {
      const resp = await fetch(imgUrl);
      if (resp.ok) {
        const blob = await resp.blob();
        const safeName = params.report.outletName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .slice(0, 32);
        shareFile = new File([blob], `${safeName || "outlet"}-photo.jpg`, {
          type: blob.type || "image/jpeg",
        });
      }
    } catch {
      shareFile = null;
    }
  }

  // 2. Native Web Share API with image file (best on Android/iOS for WhatsApp groups)
  if (
    shareFile &&
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [shareFile] })
  ) {
    try {
      await navigator.share({
        title: `Outlet Update: ${params.report.outletName}`,
        text: caption,
        files: [shareFile],
      });
      return {
        method: "native_share",
        message: "Shared outlet photo and comment via device share sheet.",
      };
    } catch (err: any) {
      if (err?.name === "AbortError") {
        throw err;
      }
      // Fall through to WhatsApp link fallback
    }
  }

  // 3. Copy caption to clipboard for effortless paste in group chat
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(fullCaption);
    }
  } catch {
    // ignore clipboard permission errors
  }

  // 4. Open configured Company WhatsApp Group invite link, or wa.me pre-filled text
  const cleanGroupUrl = (params.groupUrl || "").trim();
  if (cleanGroupUrl && /^https?:\/\//i.test(cleanGroupUrl)) {
    window.open(cleanGroupUrl, "_blank", "noopener,noreferrer");
    return {
      method: "group_link",
      message: `Caption copied! Opened ${params.groupName || "company WhatsApp group"} — paste the caption and attach the photo.`,
    };
  }

  const waUrl = `https://wa.me/?text=${encodeURIComponent(fullCaption)}`;
  window.open(waUrl, "_blank", "noopener,noreferrer");
  return {
    method: "whatsapp_web",
    message: "Opened WhatsApp with your outlet comment and photo link pre-filled. Select your company group to send.",
  };
}
