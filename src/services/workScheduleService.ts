import { supabase } from "../lib/supabase";

export interface WorkSchedule {
  id: string;
  name: string;
  description: string | null;
  channel: string;
  /** 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat */
  working_days: number[];
  days_per_week: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface WorkScheduleInput {
  name: string;
  description?: string | null;
  channel?: string;
  working_days: number[];
  is_active?: boolean;
}

export interface WorkScheduleProgress {
  schedule: WorkSchedule | null;
  scheduleName: string;
  isFallbackDaily: boolean;
  workingDays: number[];
  daysPerWeek: number;
  isScheduledToday: boolean;
  daysRequired: number;
  daysDone: number;
  scheduledDaysDone: number;
  extraDaysDone: number;
  balanceDays: number;
  completionPct: number;
  periodLabel: string;
}

export const DAY_OPTIONS: { day: number; short: string; full: string }[] = [
  { day: 1, short: "Mon", full: "Monday" },
  { day: 2, short: "Tue", full: "Tuesday" },
  { day: 3, short: "Wed", full: "Wednesday" },
  { day: 4, short: "Thu", full: "Thursday" },
  { day: 5, short: "Fri", full: "Friday" },
  { day: 6, short: "Sat", full: "Saturday" },
  { day: 0, short: "Sun", full: "Sunday" },
];

export const CHANNEL_OPTIONS = ["ONT", "KA", "All", "MT", "Field"] as const;

const STORAGE_KEY_SCHEDULES = "penedge_work_schedules_v1";

function readCachedSchedules(): WorkSchedule[] {
  try {
    const raw =
      typeof localStorage !== "undefined"
        ? localStorage.getItem(STORAGE_KEY_SCHEDULES)
        : null;
    return raw ? (JSON.parse(raw) as WorkSchedule[]) : [];
  } catch {
    return [];
  }
}

function writeCachedSchedules(items: WorkSchedule[]): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY_SCHEDULES, JSON.stringify(items));
    }
  } catch {
    // ignore storage errors
  }
}

/** True ONLY for active Administrator, HR, or National Sales Manager (NSM). */
export function canManageWorkSchedules(
  staff?: { assigned_role?: string | null; user_roles?: { key?: string | null; name?: string | null } | null } | null,
  role?: { key?: string | null; name?: string | null } | null
): boolean {
  const rKey = (
    role?.key ||
    staff?.user_roles?.key ||
    staff?.assigned_role ||
    ""
  )
    .toString()
    .trim()
    .toLowerCase();
  const rName = (role?.name || staff?.user_roles?.name || "")
    .toString()
    .trim()
    .toLowerCase();

  return (
    rKey === "administrator" ||
    rKey === "admin" ||
    rKey === "hr" ||
    rKey === "human_resources" ||
    rKey === "national_sales_manager" ||
    rKey === "nsm" ||
    rKey === "a0000000-0000-4000-8000-000000000001" ||
    rKey === "a0000000-0000-4000-8000-000000000002" ||
    rKey === "a0000000-0000-4000-8000-000000000003" ||
    rName.includes("admin") ||
    rName.includes("human resource") ||
    rName.includes("national sales manager")
  );
}

function normalizeScheduleRow(row: Record<string, unknown>): WorkSchedule {
  const days: number[] = Array.isArray(row.working_days)
    ? Array.from(
        new Set<number>(
          row.working_days
            .map((n: unknown) => Number(n))
            .filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 6)
        )
      )
    : [1, 2, 3, 4, 5, 6];
  return {
    id: String(row.id ?? ""),
    name: String(row.name ?? "").trim(),
    description: typeof row.description === "string" ? row.description : null,
    channel: String(row.channel ?? "All").trim(),
    working_days: days,
    days_per_week: Number(row.days_per_week || days.length) || days.length,
    is_active: row.is_active !== false,
    created_at: typeof row.created_at === "string" ? row.created_at : undefined,
    updated_at: typeof row.updated_at === "string" ? row.updated_at : undefined,
  };
}

export function formatWorkingDaysShort(workingDays: number[]): string {
  const set = new Set(workingDays);
  const labels = DAY_OPTIONS.filter((d) => set.has(d.day)).map((d) => d.short);
  if (labels.length === 7) return "Daily (Mon–Sun)";
  return labels.join(", ");
}

export async function getWorkSchedules(): Promise<WorkSchedule[]> {
  try {
    const { data, error } = await supabase
      .from("work_schedules")
      .select("*")
      .order("days_per_week", { ascending: true })
      .order("name", { ascending: true });

    if (!error && Array.isArray(data)) {
      const normalized = (data as Record<string, unknown>[]).map(normalizeScheduleRow);
      writeCachedSchedules(normalized);
      return normalized;
    }
    if (error) {
      console.warn("getWorkSchedules notice:", error.message);
    }
  } catch (err) {
    console.warn("getWorkSchedules exception:", err);
  }
  return readCachedSchedules();
}

function formatScheduleDbError(
  error: { code?: string; message?: string } | null | undefined,
  fallback: string
): string {
  const msg = String(error?.message || "");
  if (error?.code === "23505" || /duplicate key|unique constraint/i.test(msg)) {
    return "A work schedule with this name already exists. Please choose a different name.";
  }
  if (error?.code === "42501" || /row-level security|permission denied/i.test(msg)) {
    return "Permission denied. Only HR, Admin, and NSM can create or modify work schedules.";
  }
  return msg || fallback;
}

export async function createWorkSchedule(input: WorkScheduleInput): Promise<WorkSchedule> {
  const cleanName = input.name.trim();
  const uniqueDays = Array.from(
    new Set(input.working_days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
  );
  if (!cleanName) throw new Error("Schedule name is required.");
  if (uniqueDays.length === 0) throw new Error("Select at least one working day.");

  const { data, error } = await supabase
    .from("work_schedules")
    .insert({
      name: cleanName,
      description: input.description?.trim() || null,
      channel: (input.channel || "All").trim(),
      working_days: uniqueDays,
      days_per_week: uniqueDays.length,
      is_active: input.is_active !== false,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      formatScheduleDbError(
        error,
        "Failed to create work schedule. Only HR, Admin, and NSM can manage schedules."
      )
    );
  }

  const created = normalizeScheduleRow(data as Record<string, unknown>);
  const cached = readCachedSchedules().filter((s) => s.id !== created.id);
  writeCachedSchedules([...cached, created]);
  return created;
}

export async function updateWorkSchedule(
  id: string,
  input: WorkScheduleInput
): Promise<WorkSchedule> {
  const cleanName = input.name.trim();
  const uniqueDays = Array.from(
    new Set(input.working_days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
  );
  if (!cleanName) throw new Error("Schedule name is required.");
  if (uniqueDays.length === 0) throw new Error("Select at least one working day.");

  const { data, error } = await supabase
    .from("work_schedules")
    .update({
      name: cleanName,
      description: input.description?.trim() || null,
      channel: (input.channel || "All").trim(),
      working_days: uniqueDays,
      days_per_week: uniqueDays.length,
      is_active: input.is_active !== false,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      formatScheduleDbError(
        error,
        "Failed to update work schedule. Only HR, Admin, and NSM can modify schedules."
      )
    );
  }

  const updated = normalizeScheduleRow(data as Record<string, unknown>);
  const cached = readCachedSchedules().map((s) => (s.id === id ? updated : s));
  writeCachedSchedules(cached);
  return updated;
}

export async function deleteWorkSchedule(id: string): Promise<void> {
  const { error } = await supabase
    .from("work_schedules")
    .delete()
    .eq("id", id);

  if (error) {
    throw new Error(error.message || "Failed to delete work schedule.");
  }

  writeCachedSchedules(readCachedSchedules().filter((s) => s.id !== id));
}

export async function assignStaffWorkSchedule(
  staffId: string,
  workScheduleId: string | null
): Promise<{ success: boolean; message: string }> {
  const { data, error } = await supabase.rpc("assign_staff_work_schedule", {
    p_staff_id: staffId,
    p_work_schedule_id: workScheduleId || null,
  });

  if (error) {
    return {
      success: false,
      message: error.message || "Failed to assign work schedule.",
    };
  }
  const res = data as { success?: boolean; message?: string } | null;
  if (!res || res.success !== true) {
    return {
      success: false,
      message: res?.message || "Only HR, Admin, or NSM can assign work schedules.",
    };
  }
  return {
    success: true,
    message: res.message || "Work schedule assigned.",
  };
}

/** Parses YYYY-MM-DD strictly in local time. */
function parseLocalIso(iso: string): Date {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(iso);
}

/** Formats local Date as YYYY-MM-DD. */
export function toLocalYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Default daily schedule when no custom work schedule is assigned to a staff member. */
export function getDefaultWorkingDaysForRole(roleKey?: string | null): number[] {
  const k = (roleKey || "").trim().toLowerCase();
  if (k === "brand_ambassador" || k === "ba") {
    return [0, 1, 2, 3, 4, 5, 6]; // Daily Mon–Sun
  }
  return [1, 2, 3, 4, 5, 6]; // Standard field Mon–Sat
}

/** Counts how many calendar dates in [startIso, endIso] fall on the given working_days array. */
export function countScheduledDaysInRange(
  startIso: string,
  endIso: string,
  workingDays: number[]
): number {
  const start = parseLocalIso(startIso);
  const end = parseLocalIso(endIso);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return 0;

  const allowed = new Set(workingDays);
  let count = 0;
  const cur = new Date(start);
  while (cur <= end) {
    if (allowed.has(cur.getDay())) count += 1;
    cur.setDate(cur.getDate() + 1);
  }
  return count;
}

/**
 * Computes a staff member's work schedule progress for any date range (e.g. current month):
 * - Uses assigned schedule's `working_days` if assigned, or reverts to role's daily schedule.
 * - Workers can freely work outside their scheduled days; off-schedule work days are counted
 *   towards `daysDone` and also broken out as `extraDaysDone`.
 */
export function computeWorkScheduleProgress(params: {
  schedule: WorkSchedule | null;
  roleKey?: string | null;
  startIso: string;
  endIso: string;
  activeWorkDates: Iterable<string>; // YYYY-MM-DD dates where staff logged at least 1 check-in/visit
  periodLabel?: string;
}): WorkScheduleProgress {
  const { schedule, roleKey, startIso, endIso, activeWorkDates, periodLabel } = params;
  const isFallbackDaily = !schedule;
  const workingDays = schedule?.working_days?.length
    ? schedule.working_days
    : getDefaultWorkingDaysForRole(roleKey);
  const allowedSet = new Set(workingDays);

  const daysRequired = countScheduledDaysInRange(startIso, endIso, workingDays);

  const uniqueDatesInRange = new Set<string>();
  for (const d of activeWorkDates) {
    const clean = (d || "").slice(0, 10);
    if (clean && clean >= startIso && clean <= endIso) {
      uniqueDatesInRange.add(clean);
    }
  }

  let scheduledDaysDone = 0;
  let extraDaysDone = 0;
  uniqueDatesInRange.forEach((iso) => {
    const dow = parseLocalIso(iso).getDay();
    if (allowedSet.has(dow)) scheduledDaysDone += 1;
    else extraDaysDone += 1;
  });

  const daysDone = uniqueDatesInRange.size;
  const balanceDays = Math.max(0, daysRequired - daysDone);
  const completionPct =
    daysRequired > 0 ? Math.min(100, Math.round((daysDone / daysRequired) * 100)) : 100;

  const todayDow = new Date().getDay();
  const isScheduledToday = allowedSet.has(todayDow);

  const scheduleName = schedule
    ? schedule.name
    : workingDays.length === 7
    ? "Daily Schedule (Mon–Sun)"
    : "Standard Field Schedule (Mon–Sat)";

  return {
    schedule,
    scheduleName,
    isFallbackDaily,
    workingDays,
    daysPerWeek: schedule?.days_per_week ?? workingDays.length,
    isScheduledToday,
    daysRequired,
    daysDone,
    scheduledDaysDone,
    extraDaysDone,
    balanceDays,
    completionPct,
    periodLabel:
      periodLabel ||
      new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" }),
  };
}
