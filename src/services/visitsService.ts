import { supabase } from "../lib/supabase";
import { isValidUuid, generateUuid, toIntegerOutletType } from "./referenceService";
import { compressImage, compressImageToDataUrl } from "../utils/imageCompression";

export type VisitRecord = {
  id: string;
  outletId?: string;
  staffId?: string;
  staffRegion?: string;
  staffAssignedRegions?: string[];
  outletRegion?: string;
  outletState?: string;
  outlet: string;
  staff: string;
  date: string;
  time: string;
  duration: string;
  status: "Completed" | "Active" | "Pending";
  outcome: string;
  gps: boolean;
  gpsLatitude?: number | null;
  gpsLongitude?: number | null;
  checkInIso?: string | null;
  checkOutIso?: string | null;
  durationSeconds?: number | null;
  photo: boolean;
  photoUrl: string | null;
  signOutPhotoRef?: string | null;
  type: VisitType;
  notes?: string | null;
};

export type VisitType = "attendance" | "outlet";

export const VISIT_COLUMNS =
  "id, outlet_id, staff_id, check_in_at, check_out_at, status, outcome, visit_type, gps_latitude, gps_longitude, sign_out_photo_url, notes, outlets(id, name, region_id, state), staff(id, name, region, assigned_regions)";

export type ActiveVisit = VisitRecord & {
  checkInAt: string;
};

type VisitRow = {
  id: string;
  outlet_id?: string;
  staff_id?: string;
  check_in_at: string;
  check_out_at: string | null;
  status: VisitRecord["status"];
  outcome: string;
  gps_latitude: number;
  gps_longitude: number;
  sign_out_photo_url?: string | null;
  notes?: string | null;
  visit_type?: VisitType | null;
  outlets: { id?: string; name: string; region_id?: string; state?: string } | null;
  staff: { id?: string; name: string; region?: string; assigned_regions?: string[] } | null;
};

function formatTime(value: string, endValue: string | null) {
  const start = new Date(value);
  const end = endValue ? new Date(endValue) : null;
  const startText = start.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" });
  if (!end) return startText;
  const endText = end.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" });
  return `${startText} - ${endText}`;
}

function formatDuration(value: string, endValue: string | null) {
  if (!endValue) return "Active";
  const minutes = Math.max(1, Math.round((new Date(endValue).getTime() - new Date(value).getTime()) / 60000));
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

function mapVisit(row: VisitRow): VisitRecord {
  const staffObj = Array.isArray(row.staff) ? row.staff[0] : row.staff;
  const outletObj = Array.isArray(row.outlets) ? row.outlets[0] : row.outlets;
  const durationSeconds =
    row.check_in_at && row.check_out_at
      ? Math.max(
          0,
          Math.round(
            (new Date(row.check_out_at).getTime() - new Date(row.check_in_at).getTime()) / 1000
          )
        )
      : null;

  return {
    id: row.id,
    outletId: row.outlet_id || outletObj?.id,
    staffId: row.staff_id || staffObj?.id,
    staffRegion: staffObj?.region ?? undefined,
    staffAssignedRegions: Array.isArray(staffObj?.assigned_regions) ? staffObj.assigned_regions : undefined,
    outletRegion: outletObj?.region_id || outletObj?.state || undefined,
    outletState: outletObj?.state ?? undefined,
    outlet: outletObj?.name ?? "Unknown outlet",
    staff: staffObj?.name ?? "Unknown staff",
    date: row.check_in_at.slice(0, 10),
    time: formatTime(row.check_in_at, row.check_out_at),
    duration: formatDuration(row.check_in_at, row.check_out_at),
    status: row.status,
    outcome: row.outcome ?? "Successful",
    gps: row.gps_latitude !== null && row.gps_longitude !== null,
    gpsLatitude: row.gps_latitude ?? null,
    gpsLongitude: row.gps_longitude ?? null,
    checkInIso: row.check_in_at ?? null,
    checkOutIso: row.check_out_at ?? null,
    durationSeconds,
    photo: Boolean(row.sign_out_photo_url),
    photoUrl: null,
    signOutPhotoRef: row.sign_out_photo_url ?? null,
    type: row.visit_type ?? "outlet",
    notes: row.notes ?? null,
  };
}

/**
 * Resolves a visit photo reference (storage path, direct URL, or data URL) into a displayable URL.
 */
export async function resolveVisitPhotoUrl(photoRef?: string | null): Promise<string | null> {
  if (!photoRef) return null;
  const raw = photoRef.trim();
  if (!raw) return null;

  // 1. Full web URL or base64 Data URL or Blob URL
  if (
    raw.startsWith("http://") ||
    raw.startsWith("https://") ||
    raw.startsWith("data:") ||
    raw.startsWith("blob:")
  ) {
    return raw;
  }

  // 2. Check local fallback cache (used when offline or if storage upload warned)
  try {
    const cached = localStorage.getItem(`visit_photo_${raw}`);
    if (cached) return cached;
  } catch {}

  // 3. If it starts with "photo_", it was an old offline/warning fallback string.
  // Check if anything in localStorage matches this visit's photo
  if (raw.startsWith("photo_")) {
    try {
      const keys = Object.keys(localStorage);
      for (const k of keys) {
        if (k.startsWith("visit_photo_") && k.includes(raw)) {
          const val = localStorage.getItem(k);
          if (val) return val;
        }
      }
    } catch {}
    // If no image data exists for this dummy string, return null
    return null;
  }

  // 4. Try public URL from visit-photos bucket
  try {
    const { data: pubData } = supabase.storage.from("visit-photos").getPublicUrl(raw);
    if (pubData?.publicUrl) {
      // Also attempt signed URL if bucket is private
      try {
        const { data: signedPhoto, error: signErr } = await supabase.storage
          .from("visit-photos")
          .createSignedUrl(raw, 60 * 60 * 24);
        if (!signErr && signedPhoto?.signedUrl) {
          return signedPhoto.signedUrl;
        }
      } catch {}

      return pubData.publicUrl;
    }
  } catch {}

  // 5. Try signed URL directly
  try {
    const { data: signedPhoto, error: signErr } = await supabase.storage
      .from("visit-photos")
      .createSignedUrl(raw, 60 * 60 * 24);
    if (!signErr && signedPhoto?.signedUrl) {
      return signedPhoto.signedUrl;
    }
  } catch {}

  return null;
}

export const STORAGE_KEY_VISITS = "penedge_configured_visits_v1";
export const STORAGE_KEY_PENDING_VISITS = "penedge_pending_visits_v1";
export const STORAGE_KEY_PENDING_CHECKOUTS = "penedge_pending_checkouts_v1";

export function getLocalVisits(): VisitRecord[] {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY_VISITS) : null;
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveLocalVisits(visits: VisitRecord[]): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY_VISITS, JSON.stringify(visits));
    }
  } catch (e) {
    console.warn("saveLocalVisits notice:", e);
  }
}

export function getPendingVisits(): any[] {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY_PENDING_VISITS) : null;
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function savePendingVisits(items: any[]): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY_PENDING_VISITS, JSON.stringify(items));
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("penedge:sync-queue-updated"));
    }
  } catch (e) {
    console.warn("savePendingVisits notice:", e);
  }
}

export function getPendingCheckouts(): any[] {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY_PENDING_CHECKOUTS) : null;
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function savePendingCheckouts(items: any[]): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY_PENDING_CHECKOUTS, JSON.stringify(items));
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("penedge:sync-queue-updated"));
    }
  } catch (e) {
    console.warn("savePendingCheckouts notice:", e);
  }
}

let isSyncingVisits = false;
export async function syncPendingVisits(): Promise<void> {
  if (isSyncingVisits || (typeof navigator !== "undefined" && !navigator.onLine)) return;
  isSyncingVisits = true;
  try {
    // 1. Sync pending created visits
    const pendingVisits = getPendingVisits();
    if (pendingVisits.length > 0) {
      const remaining: any[] = [];
      for (const item of pendingVisits) {
        try {
          const { error } = await (supabase.from("visits") as any)
            .insert(item.payload)
            .select("id")
            .single();
          if (error && !String(error.message || "").includes("duplicate key")) {
            remaining.push(item);
          }
        } catch {
          remaining.push(item);
        }
      }
      savePendingVisits(remaining);
    }

    // 2. Sync pending checkouts
    const pendingCheckouts = getPendingCheckouts();
    if (pendingCheckouts.length > 0) {
      const remainingCheckouts: any[] = [];
      for (const item of pendingCheckouts) {
        try {
          const { error } = await (supabase.from("visits") as any)
            .update(item.payload)
            .eq("id", item.visitId);
          if (error) {
            remainingCheckouts.push(item);
          }
        } catch {
          remainingCheckouts.push(item);
        }
      }
      savePendingCheckouts(remainingCheckouts);
    }
  } finally {
    isSyncingVisits = false;
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    void syncPendingVisits();
  });
}

export async function getVisits(startDate?: string, endDate?: string) {
  const localVisits = getLocalVisits();

  if (typeof navigator === "undefined" || navigator.onLine) {
    try {
      void syncPendingVisits();

      const runQuery = async (columns: string) => {
        let query = (supabase.from("visits") as any)
          .select(columns)
          .order("check_in_at", { ascending: false });

        if (startDate) query = query.gte("check_in_at", `${startDate}T00:00:00`);
        if (endDate) {
          const exclusiveEnd = new Date(`${endDate}T00:00:00`);
          exclusiveEnd.setDate(exclusiveEnd.getDate() + 1);
          query = query.lt("check_in_at", exclusiveEnd.toISOString());
        }
        return query;
      };

      const { data, error } = await runQuery(VISIT_COLUMNS);

      if (!error && data) {
        const mappedRemote = await Promise.all(((data ?? []) as unknown as VisitRow[]).map(async (row) => {
          const visit = mapVisit(row);
          if (!row.sign_out_photo_url) return visit;
          const photoUrl = await resolveVisitPhotoUrl(row.sign_out_photo_url);
          return {
            ...visit,
            photo: Boolean(photoUrl || row.sign_out_photo_url),
            photoUrl,
          };
        }));

        // Preserve any pending offline visits not yet in Supabase
        const pending = getPendingVisits();
        const pendingIds = new Set(pending.map((p) => p.id));
        const pendingLocal = localVisits.filter((v) => pendingIds.has(v.id));

        const mergedMap = new Map<string, VisitRecord>();
        mappedRemote.forEach((v) => mergedMap.set(v.id, v));
        pendingLocal.forEach((v) => {
          if (!mergedMap.has(v.id)) mergedMap.set(v.id, v);
        });

        const merged = Array.from(mergedMap.values());
        saveLocalVisits(merged);
        return merged;
      }
    } catch (err) {
      console.warn("getVisits remote query notice (falling back to local cache):", err);
    }
  }

  // Fallback to local visits if offline or if remote fails
  return localVisits.filter((v) => {
    if (startDate && v.date && v.date < startDate) return false;
    if (endDate && v.date && v.date > endDate) return false;
    return true;
  });
}

/**
 * Retrieves attendance records exclusively for a specific staff member.
 * Used for BA (Brand Ambassador) attendance history where the user sees only their own attendance history.
 */
export async function getStaffAttendanceHistory(
  staffId: string,
  limit = 100
): Promise<VisitRecord[]> {
  if (typeof navigator === "undefined" || navigator.onLine) {
    try {
      const runQuery = async (columns: string) => {
        return (supabase.from("visits") as any)
          .select(columns)
          .eq("staff_id", staffId)
          .eq("visit_type", "attendance")
          .order("check_in_at", { ascending: false })
          .limit(limit);
      };

      const { data, error } = await runQuery(VISIT_COLUMNS);
      if (!error && data) {
        return Promise.all(((data ?? []) as unknown as VisitRow[]).map(async (row) => {
          const visit = mapVisit(row);
          if (!row.sign_out_photo_url) return visit;
          const photoUrl = await resolveVisitPhotoUrl(row.sign_out_photo_url);
          return {
            ...visit,
            photo: Boolean(photoUrl || row.sign_out_photo_url),
            photoUrl,
            signOutPhotoRef: row.sign_out_photo_url ?? null,
          };
        }));
      }
    } catch (err) {
      console.warn("Failed to load staff attendance history remotely, falling back to local:", err);
    }
  }

  // Fallback to local cached visits
  return getLocalVisits()
    .filter((v) => v.staffId === staffId && v.type === "attendance")
    .slice(0, limit);
}

/**
 * Retrieves all check-in records (both attendance and outlet visits) for a specific staff member.
 */
export async function getStaffCheckInHistory(
  staffId: string,
  limit = 100
): Promise<VisitRecord[]> {
  if (typeof navigator === "undefined" || navigator.onLine) {
    try {
      const runQuery = async (columns: string) => {
        return (supabase.from("visits") as any)
          .select(columns)
          .eq("staff_id", staffId)
          .order("check_in_at", { ascending: false })
          .limit(limit);
      };

      const { data, error } = await runQuery(VISIT_COLUMNS);
      if (!error && data) {
        return Promise.all(((data ?? []) as unknown as VisitRow[]).map(async (row) => {
          const visit = mapVisit(row);
          if (!row.sign_out_photo_url) return visit;
          const photoUrl = await resolveVisitPhotoUrl(row.sign_out_photo_url);
          return {
            ...visit,
            photo: Boolean(photoUrl || row.sign_out_photo_url),
            photoUrl,
            signOutPhotoRef: row.sign_out_photo_url ?? null,
          };
        }));
      }
    } catch (err) {
      console.warn("Failed to load staff check-in history remotely, falling back to local:", err);
    }
  }

  // Fallback to local cached visits
  return getLocalVisits()
    .filter((v) => v.staffId === staffId)
    .slice(0, limit);
}

export function isUserAdminOrHR(
  role?: { key?: string; name?: string; hierarchy_level?: number } | null,
  assignedRole?: string
): boolean {
  const roleKey = (role?.key || assignedRole || "").toLowerCase();
  const roleName = (role?.name || "").toLowerCase();
  const isAdmin =
    roleKey === "administrator" ||
    roleKey === "admin" ||
    roleKey.includes("admin") ||
    roleName.includes("admin") ||
    role?.hierarchy_level === 1 ||
    roleKey === "a0000000-0000-4000-8000-000000000001";
  const isHR =
    roleKey === "hr" ||
    roleKey.includes("human_resource") ||
    roleKey.includes("human resource") ||
    roleName.includes("human resource") ||
    roleName.includes("hr") ||
    roleKey === "a0000000-0000-4000-8000-000000000002" ||
    (roleKey.includes("hr") && !roleKey.includes("rsm") && !roleKey.includes("vsr"));
  return Boolean(isAdmin || isHR);
}

export async function getAllActiveVisits(visitType?: VisitType): Promise<ActiveVisit[]> {
  try {
    let query = (supabase.from("visits") as any)
      .select(VISIT_COLUMNS)
      .is("check_out_at", null)
      .order("check_in_at", { ascending: false });

    if (visitType) {
      query = query.eq("visit_type", visitType);
    }

    const { data, error } = await query;
    if (error) {
      console.error("Failed to load active visits:", error);
      return [];
    }

    return ((data ?? []) as unknown as VisitRow[]).map((row) => {
      const mapped = mapVisit(row);
      return { ...mapped, checkInAt: row.check_in_at };
    });
  } catch (err) {
    console.error("Error fetching all active visits:", err);
    return [];
  }
}

export async function getActiveVisit(
  staffId: string,
  visitType?: VisitType
): Promise<ActiveVisit | null> {
  if (typeof navigator === "undefined" || navigator.onLine) {
    try {
      const runQuery = async (columns: string) => {
        let query = (supabase.from("visits") as any)
          .select(columns)
          .eq("staff_id", staffId)
          .is("check_out_at", null);

        if (visitType) {
          query = query.eq("visit_type", visitType);
        }

        return query
          .order("check_in_at", { ascending: false })
          .limit(1)
          .maybeSingle();
      };

      const { data, error } = await runQuery(VISIT_COLUMNS);

      if (!error && data) {
        const row = data as unknown as VisitRow;
        return { ...mapVisit(row), checkInAt: row.check_in_at };
      }
    } catch (err) {
      console.warn("getActiveVisit remote query notice (falling back to local):", err);
    }
  }

  // Fallback to local active visit
  const local = getLocalVisits();
  const matched = local.find(
    (v) =>
      v.staffId === staffId &&
      v.status === "Active" &&
      (!visitType || v.type === visitType)
  );

  if (matched) {
    return {
      ...matched,
      checkInAt: `${matched.date}T${matched.time ? matched.time.slice(0, 5) : "12:00"}:00`,
    };
  }

  return null;
}

const LOCAL_OUTLETS_KEY = "penedge_configured_outlets_v1";

function readLocalOutlets(): any[] {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(LOCAL_OUTLETS_KEY) : null;
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function remapLocalOutletId(oldId: string, newId: string) {
  if (oldId === newId) return;
  try {
    const list = readLocalOutlets().map((o) => (o.id === oldId ? { ...o, id: newId } : o));
    localStorage.setItem(LOCAL_OUTLETS_KEY, JSON.stringify(list));
  } catch (err) {
    console.warn("Updating local outlet cache notice:", err);
  }
}

/**
 * Returns an outlet ID that is guaranteed to exist in public.outlets, syncing a
 * locally cached (offline-created) outlet to Supabase when necessary.
 */
async function resolveRemoteOutletId(outletId: string): Promise<string> {
  // 1. Fast path: the ID already exists remotely.
  if (isValidUuid(outletId)) {
    const { data: existing } = await supabase
      .from("outlets")
      .select("id")
      .eq("id", outletId)
      .maybeSingle();
    if (existing?.id) return existing.id as string;
  }

  const cached = readLocalOutlets().find((o) => o.id === outletId);
  if (!cached?.name) {
    throw new Error(
      "The selected outlet could not be found in the database. Please refresh the outlet list and try again."
    );
  }

  // 2. Match an existing remote outlet by name (case-insensitive).
  const { data: matches } = await supabase
    .from("outlets")
    .select("id")
    .ilike("name", String(cached.name).trim())
    .limit(1);
  const matchId = (matches as { id: string }[] | null)?.[0]?.id;
  if (matchId) {
    remapLocalOutletId(outletId, matchId);
    return matchId;
  }

  // 3. Sync the local-only outlet to Supabase, keeping its registered GPS.
  const newId = isValidUuid(outletId) ? outletId : generateUuid();
  const basePayload: Record<string, unknown> = {
    id: newId,
    name: String(cached.name).trim(),
    state: cached.state || null,
    lga: cached.lga || null,
    address: cached.address || null,
    outlet_type: toIntegerOutletType(cached.outlet_type),
    listing_status: Number(cached.listing_status) || 0,
    gpslatitude: cached.gpslatitude ?? null,
    gpslongitude: cached.gpslongitude ?? null,
    registrationaccuracymeters: cached.registrationaccuracymeters ?? null,
    registration_location_captured_on: cached.registration_location_captured_on ?? null,
    contact_person_name: cached.contact_person_name || null,
    contact_person_phone: cached.contact_person_phone || null,
    contact_person_email: cached.contact_person_email || null,
    assigned_manager: cached.assigned_manager || null,
    visit_remarks: cached.visit_remarks || null,
  };

  let { data: inserted, error: insertError } = await supabase
    .from("outlets")
    .insert({ ...basePayload, region_id: cached.region_id || null } as any)
    .select("id")
    .maybeSingle();

  if (insertError && (insertError.code === "22P02" || /invalid input syntax for type uuid/i.test(insertError.message))) {
    const retry = await supabase
      .from("outlets")
      .insert({ ...basePayload, region_id: isValidUuid(cached.region_id) ? cached.region_id : null } as any)
      .select("id")
      .maybeSingle();
    inserted = retry.data;
    insertError = retry.error;
  }

  if (insertError || !inserted?.id) {
    console.warn("Syncing local outlet to Supabase failed:", insertError);
    throw new Error(
      `"${cached.name}" exists only on this device and could not be saved to the database` +
        (insertError?.message ? ` (${insertError.message})` : "") +
        ". Please re-save the outlet from the Outlets page or ask an administrator to register it."
    );
  }

  remapLocalOutletId(outletId, inserted.id as string);
  return inserted.id as string;
}

const STORAGE_KEY_USED_PHOTO_HASHES = "penedge_used_photo_hashes_v1";
const PHOTO_HASH_RETENTION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

type UsedPhotoHashEntry = {
  staffId: string;
  hash: string;
  outletName: string;
  recordedAt: string;
};

function readUsedPhotoHashes(): UsedPhotoHashEntry[] {
  try {
    const raw =
      typeof localStorage !== "undefined"
        ? localStorage.getItem(STORAGE_KEY_USED_PHOTO_HASHES)
        : null;
    if (!raw) return [];
    const parsed = JSON.parse(raw) as UsedPhotoHashEntry[];
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - PHOTO_HASH_RETENTION_MS;
    return parsed.filter((e) => new Date(e.recordedAt).getTime() >= cutoff);
  } catch {
    return [];
  }
}

export function recordUsedVisitPhotoHash(
  staffId: string,
  fullHash: string,
  outletName: string
): void {
  if (!staffId || !fullHash) return;
  const shortHash = fullHash.slice(0, 16).toLowerCase();
  const existing = readUsedPhotoHashes().filter(
    (e) => !(e.staffId === staffId && e.hash === shortHash)
  );
  existing.push({
    staffId,
    hash: shortHash,
    outletName,
    recordedAt: new Date().toISOString(),
  });
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY_USED_PHOTO_HASHES, JSON.stringify(existing.slice(-200)));
    }
  } catch {
    // ignore quota errors
  }
}

/**
 * Checks whether a rep has already submitted the exact same photo file within the past 7 days
 * (both in local device cache and in recent Supabase visit records across devices).
 */
export async function checkDuplicateVisitPhoto(
  staffId: string,
  fullHash: string
): Promise<{ isDuplicate: boolean; previousOutlet?: string }> {
  if (!staffId || !fullHash) return { isDuplicate: false };
  const shortHash = fullHash.slice(0, 16).toLowerCase();

  // 1. Fast local check
  const localMatch = readUsedPhotoHashes().find(
    (e) => e.staffId === staffId && e.hash === shortHash
  );
  if (localMatch) {
    return { isDuplicate: true, previousOutlet: localMatch.outletName };
  }

  // 2. Cross-device Supabase check over the last 7 days
  if (typeof navigator === "undefined" || navigator.onLine) {
    try {
      const sevenDaysAgo = new Date(Date.now() - PHOTO_HASH_RETENTION_MS).toISOString();
      const { data } = await (supabase.from("visits") as any)
        .select("id, notes, outlets(name)")
        .eq("staff_id", staffId)
        .gte("check_in_at", sevenDaysAgo)
        .ilike("notes", `%[PhotoHash:${shortHash}]%`)
        .limit(1);

      if (Array.isArray(data) && data.length > 0) {
        const outletRel = data[0]?.outlets;
        const prevName = Array.isArray(outletRel) ? outletRel[0]?.name : outletRel?.name;
        return { isDuplicate: true, previousOutlet: prevName || "a previous outlet" };
      }
    } catch {
      // non-blocking remote check
    }
  }

  return { isDuplicate: false };
}

export class ActiveVisitExistsError extends Error {
  activeVisit: ActiveVisit;

  constructor(activeVisit: ActiveVisit) {
    const label = activeVisit.type === "attendance" ? "shift attendance" : "outlet visit";
    const where = activeVisit.outlet || "your previous location";
    super(
      `You still have an active ${label} at ${where}. Please complete check-out with a photo before starting a new check-in.`
    );
    this.name = "ActiveVisitExistsError";
    this.activeVisit = activeVisit;
  }
}

export async function createVisit(input: {
  outletId: string;
  staffId: string;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  distance: number;
  visitType: VisitType;
  notes?: string | null;
}) {
  // 1. Block new check-in if this staff member already has an unclosed active visit.
  // Never silently auto-close a prior visit without check-out & photo evidence.
  const existingActive = await getActiveVisit(input.staffId);
  if (existingActive) {
    throw new ActiveVisitExistsError(existingActive);
  }

  let resolvedOutletId = input.outletId;
  if (typeof navigator === "undefined" || navigator.onLine) {
    try {
      resolvedOutletId = await resolveRemoteOutletId(input.outletId);
    } catch (resErr) {
      console.warn("Outlet remote resolution notice:", resErr);
    }
  }

  // 2. Prevent same-day duplicate outlet check-ins for Outlet Trade Visits
  if (input.visitType === "outlet") {
    const nowLocal = new Date();
    const todayLocalYmd = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, "0")}-${String(nowLocal.getDate()).padStart(2, "0")}`;
    const startOfTodayIso = new Date(nowLocal.getFullYear(), nowLocal.getMonth(), nowLocal.getDate()).toISOString();
    const outletObjForMsg = readLocalOutlets().find((o) => o.id === input.outletId || o.id === resolvedOutletId);
    const outletLabel = outletObjForMsg?.name || "this outlet";

    const localDup = getLocalVisits().find(
      (v) =>
        v.staffId === input.staffId &&
        v.type === "outlet" &&
        (v.outletId === resolvedOutletId || v.outletId === input.outletId) &&
        v.date === todayLocalYmd
    );
    if (localDup) {
      throw new Error(
        `You have already logged a visit to ${outletLabel} today. Duplicate same-day check-ins to the same outlet are not permitted.`
      );
    }

    if (typeof navigator === "undefined" || navigator.onLine) {
      try {
        const { data: existingToday } = await (supabase.from("visits") as any)
          .select("id")
          .eq("staff_id", input.staffId)
          .eq("outlet_id", resolvedOutletId)
          .eq("visit_type", "outlet")
          .gte("check_in_at", startOfTodayIso)
          .limit(1);

        if (Array.isArray(existingToday) && existingToday.length > 0) {
          throw new Error(
            `You have already logged a visit to ${outletLabel} today. Duplicate same-day check-ins to the same outlet are not permitted.`
          );
        }
      } catch (dupErr) {
        if (dupErr instanceof Error && dupErr.message.includes("already logged a visit")) {
          throw dupErr;
        }
      }
    }
  }

  const updatedLocal = getLocalVisits();

  const generatedId = generateUuid();
  const nowIso = new Date().toISOString();
  const insertPayload = {
    id: generatedId,
    outlet_id: resolvedOutletId,
    staff_id: input.staffId,
    gps_latitude: input.latitude,
    gps_longitude: input.longitude,
    gps_accuracy_meters: input.accuracy,
    gps_distance_meters: input.distance,
    status: "Active" as const,
    outcome: "Pending",
    visit_type: input.visitType,
    notes: input.notes ?? null,
    check_in_at: nowIso,
  };

  const outletObj = readLocalOutlets().find((o) => o.id === input.outletId);
  const outletName = outletObj?.name || (input.visitType === "attendance" ? "Depot Check-in" : "Field Outlet");

  const localVisitRecord: VisitRecord = {
    id: generatedId,
    outletId: resolvedOutletId,
    staffId: input.staffId,
    outlet: outletName,
    staff: "Staff",
    date: nowIso.slice(0, 10),
    time: new Date(nowIso).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" }),
    duration: "Active",
    status: "Active",
    outcome: "Pending",
    gps: true,
    photo: false,
    photoUrl: null,
    type: input.visitType,
    notes: input.notes ?? null,
  };

  let wasSavedRemotely = false;

  if (typeof navigator === "undefined" || navigator.onLine) {
    try {
      let { data: created, error } = await (supabase.from("visits") as any)
        .insert(insertPayload)
        .select("id")
        .single();

      if (error && String(error.message || "").includes("visits_one_active_visit_per_staff_idx")) {
        const lingeringActive = await getActiveVisit(input.staffId);
        if (lingeringActive) {
          throw new ActiveVisitExistsError(lingeringActive);
        }
        throw new Error(
          "You already have an active check-in in progress. Please check out with a photo before starting a new check-in."
        );
      }

      if (!error && created) {
        wasSavedRemotely = true;
        try {
          const { data: fullRow } = await (supabase.from("visits") as any)
            .select(VISIT_COLUMNS)
            .eq("id", created.id)
            .single();

          if (fullRow) {
            const mapped = mapVisit(fullRow as unknown as VisitRow);
            saveLocalVisits([mapped, ...updatedLocal.filter((v) => v.id !== mapped.id)]);
            return mapped;
          }
        } catch {}
      } else if (error) {
        console.warn("Supabase createVisit notice (queuing for offline sync):", error);
      }
    } catch (netErr) {
      if (netErr instanceof ActiveVisitExistsError) {
        throw netErr;
      }
      if (
        netErr instanceof Error &&
        netErr.message.includes("already have an active check-in")
      ) {
        throw netErr;
      }
      console.warn("createVisit network notice (queuing for offline sync):", netErr);
    }
  }

  // If not confirmed remotely, queue for offline sync
  if (!wasSavedRemotely) {
    savePendingVisits([...getPendingVisits(), { id: generatedId, payload: insertPayload }]);
  }

  saveLocalVisits([localVisitRecord, ...updatedLocal.filter((v) => v.id !== generatedId)]);
  return localVisitRecord;
}

export async function uploadVisitSignOutPhoto(visitId: string, file: File): Promise<string> {
  // 1. Compress image before uploading to storage (fall back to original file if canvas compression fails)
  let uploadFile: File = file;
  try {
    uploadFile = await compressImage(file, {
      maxWidth: 1280,
      maxHeight: 1280,
      quality: 0.75,
      maxSizeMB: 0.45,
    });
  } catch (compErr) {
    console.warn("Image compression notice, using original file for upload:", compErr);
    uploadFile = file;
  }

  // 2. Prepare compact base64 preview for instant local display cache
  let previewDataUrl = "";
  try {
    const { dataUrl } = await compressImageToDataUrl(uploadFile, {
      maxWidth: 800,
      maxHeight: 800,
      quality: 0.72,
    });
    previewDataUrl = dataUrl;
  } catch {}

  const extension = uploadFile.name.split(".").pop()?.toLowerCase() || "jpg";
  const path = `${visitId}/${crypto.randomUUID()}.${extension}`;

  // 3. Upload to Supabase Storage with automatic retries for transient mobile network drops
  const retryDelaysMs = [0, 700, 1600];
  let lastUploadError: unknown = null;

  for (let attempt = 0; attempt < retryDelaysMs.length; attempt++) {
    if (retryDelaysMs[attempt] > 0) {
      await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
    }
    try {
      const { error } = await supabase.storage
        .from("visit-photos")
        .upload(path, uploadFile, {
          contentType: uploadFile.type || "image/jpeg",
          upsert: true,
        });

      if (!error) {
        const { data: pubData } = supabase.storage.from("visit-photos").getPublicUrl(path);
        const publicUrl = pubData?.publicUrl || path;

        try {
          if (previewDataUrl) {
            localStorage.setItem(`visit_photo_${path}`, previewDataUrl);
            localStorage.setItem(`visit_photo_${publicUrl}`, previewDataUrl);
            localStorage.setItem(`visit_photo_${visitId}`, previewDataUrl);
          }
        } catch {}

        return publicUrl;
      }

      lastUploadError = error;
      console.warn(`Storage upload attempt ${attempt + 1} failed:`, error);
    } catch (err) {
      lastUploadError = err;
      console.warn(`Storage upload attempt ${attempt + 1} exception:`, err);
    }
  }

  // 4. Do NOT silently save a fake "photo_..." placeholder string.
  // Surface a clear error so the rep can retry check-out without losing photo proof.
  const detail =
    lastUploadError instanceof Error
      ? lastUploadError.message
      : typeof lastUploadError === "object" &&
        lastUploadError !== null &&
        "message" in lastUploadError
      ? String((lastUploadError as { message?: unknown }).message || "")
      : "";

  throw new Error(
    detail
      ? `Unable to upload evidence photo (${detail}). Please check your internet connection and tap Complete Check-Out again.`
      : "Unable to upload evidence photo. Please check your internet connection and tap Complete Check-Out again."
  );
}

export async function checkOutVisit(
  visitId: string,
  input: {
    outcome: string;
    notes: string;
    photoPath?: string;
    photoHash?: string;
    staffId?: string;
    adminStaffName?: string;
    adminRole?: string;
    checkOutAt?: string;
  }
) {
  const isAdminOverride = Boolean(input.adminStaffName);
  const cleanPhotoPath = input.photoPath?.trim() || "";
  const isPlaceholderPhoto = cleanPhotoPath.startsWith("photo_");

  if (!isAdminOverride && (!cleanPhotoPath || isPlaceholderPhoto)) {
    throw new Error(
      "A verified evidence photo is required to complete check-out. Please capture or upload a photo and try again."
    );
  }
  if (isPlaceholderPhoto) {
    throw new Error(
      "Evidence photo upload did not complete. Please retry uploading the photo."
    );
  }
  const checkOutIso = input.checkOutAt || new Date().toISOString();

  let formattedNotes = input.notes ? input.notes.trim() : "";
  if (input.adminStaffName) {
    const adminTag = `[Admin Check-Out by ${input.adminStaffName}${input.adminRole ? ` (${input.adminRole})` : ""}]`;
    if (!formattedNotes.includes("Admin Check-Out by")) {
      formattedNotes = formattedNotes ? `${formattedNotes} • ${adminTag}` : adminTag;
    }
  }

  if (input.photoHash) {
    const shortHash = input.photoHash.slice(0, 16).toLowerCase();
    const hashTag = `[PhotoHash:${shortHash}]`;
    if (!formattedNotes.includes(hashTag)) {
      formattedNotes = formattedNotes ? `${formattedNotes} ${hashTag}` : hashTag;
    }
  }

  const updatePayload: Record<string, any> = {
    check_out_at: checkOutIso,
    status: "Completed",
    outcome: input.outcome || "Successful",
    notes: formattedNotes || null,
    ...(input.photoPath ? { sign_out_photo_url: input.photoPath } : {}),
  };

  // 1. Update local visits cache immediately so user sees completed status
  const localVisits = getLocalVisits();
  let updatedVisitRecord: VisitRecord | null = null;
  const updatedLocal = localVisits.map((v) => {
    if (v.id === visitId) {
      const updated: VisitRecord = {
        ...v,
        status: "Completed" as const,
        outcome: input.outcome || "Successful",
        duration: "1 minute",
        notes: formattedNotes || v.notes,
        photo: Boolean(input.photoPath || v.photo),
      };
      updatedVisitRecord = updated;
      return updated;
    }
    return v;
  });
  saveLocalVisits(updatedLocal);

  let wasUpdatedRemotely = false;

  // 2. Perform update on Supabase specifically by visit ID if online
  if (typeof navigator === "undefined" || navigator.onLine) {
    try {
      const { error: updateError } = await (supabase.from("visits") as any)
        .update(updatePayload)
        .eq("id", visitId);

      if (!updateError) {
        wasUpdatedRemotely = true;
      } else {
        console.warn("Supabase checkout update notice (queuing for offline sync):", updateError);
      }
    } catch (e) {
      console.warn("Supabase checkout update exception (queuing for offline sync):", e);
    }
  }

  // 3. Queue checkout for offline sync if remote update did not succeed
  if (!wasUpdatedRemotely) {
    savePendingCheckouts([...getPendingCheckouts(), { visitId, payload: updatePayload }]);
  }

  // 4. Fetch full relational record if online
  if (wasUpdatedRemotely) {
    try {
      const { data: fullRow } = await (supabase.from("visits") as any)
        .select(VISIT_COLUMNS)
        .eq("id", visitId)
        .maybeSingle();

      if (fullRow) {
        const mapped = mapVisit(fullRow as unknown as VisitRow);
        const finalRecord = {
          ...mapped,
          outcome: input.outcome || mapped.outcome,
          status: "Completed" as const,
          notes: formattedNotes || mapped.notes,
        };
        saveLocalVisits(updatedLocal.map((v) => (v.id === visitId ? finalRecord : v)));
        return finalRecord;
      }
    } catch (err) {
      console.warn("Supabase checkout fetch notice:", err);
    }
  }

  // 5. Fallback record so checkout is 100% successful even offline
  return updatedVisitRecord || {
    id: visitId,
    outlet: "Outlet",
    staff: "Staff",
    date: checkOutIso.slice(0, 10),
    time: new Date(checkOutIso).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" }),
    duration: "1 minute",
    status: "Completed" as const,
    outcome: input.outcome || "Successful",
    gps: true,
    photo: Boolean(input.photoPath),
    photoUrl: null,
    type: "outlet" as const,
    notes: formattedNotes || null,
  };
}

export type UpdateVisitInput = {
  visitType?: VisitType;
  outletId?: string;
  checkInAt?: string;
  checkOutAt?: string | null;
  status?: VisitRecord["status"];
  outcome?: string;
  notes?: string;
  editReason?: string;
  editedByName?: string;
};

/**
 * Admin-only update for correcting wrong attendance or outlet check-in entries.
 * Persists directly to Supabase and appends a lightweight audit marker to notes.
 */
export async function updateVisitRecord(
  visitId: string,
  input: UpdateVisitInput
): Promise<VisitRecord> {
  if (!visitId) {
    throw new Error("Missing visit ID.");
  }

  if (input.checkInAt && input.checkOutAt) {
    const startMs = new Date(input.checkInAt).getTime();
    const endMs = new Date(input.checkOutAt).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
      throw new Error("Invalid check-in or check-out date/time.");
    }
    if (endMs < startMs) {
      throw new Error("Check-out time cannot be earlier than check-in time.");
    }
  }

  const updatePayload: Record<string, any> = {};
  if (input.visitType) updatePayload.visit_type = input.visitType;
  if (input.outletId && isValidUuid(input.outletId)) updatePayload.outlet_id = input.outletId;
  if (input.checkInAt) updatePayload.check_in_at = input.checkInAt;
  if (input.checkOutAt !== undefined) updatePayload.check_out_at = input.checkOutAt;
  if (input.status) updatePayload.status = input.status;
  if (input.outcome !== undefined) updatePayload.outcome = input.outcome;

  if (input.notes !== undefined || input.editReason) {
    const baseNotes = (input.notes ?? "").trim();
    const reasonText = (input.editReason ?? "").trim();
    if (reasonText) {
      const editor = (input.editedByName || "Admin").trim();
      const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
      const auditTag = `[Admin Edit: ${editor} | ${stamp} | ${reasonText}]`;
      updatePayload.notes = baseNotes ? `${baseNotes} ${auditTag}` : auditTag;
    } else {
      updatePayload.notes = baseNotes;
    }
  }

  const { error: updateError } = await (supabase.from("visits") as any)
    .update(updatePayload)
    .eq("id", visitId);

  if (updateError) {
    throw new Error(updateError.message || "Failed to update record in Supabase.");
  }

  const { data: fullRow, error: fetchError } = await (supabase.from("visits") as any)
    .select(VISIT_COLUMNS)
    .eq("id", visitId)
    .maybeSingle();

  if (fetchError || !fullRow) {
    throw new Error(fetchError?.message || "Record was updated, but could not be reloaded.");
  }

  const mapped = mapVisit(fullRow as unknown as VisitRow);
  const photoUrl = mapped.signOutPhotoRef
    ? await resolveVisitPhotoUrl(mapped.signOutPhotoRef)
    : null;
  const finalRecord: VisitRecord = {
    ...mapped,
    photo: Boolean(photoUrl || mapped.signOutPhotoRef),
    photoUrl,
  };

  // Sync local cache
  const localVisits = getLocalVisits();
  if (localVisits.some((v) => v.id === visitId)) {
    saveLocalVisits(localVisits.map((v) => (v.id === visitId ? finalRecord : v)));
  }

  return finalRecord;
}

export async function deleteVisit(visitId: string) {
  const { error } = await supabase.from("visits").delete().eq("id", visitId);
  if (error) throw error;
}
