import { getSales, getSaleGroupKey, type Sale } from "./salesService";
import { getVisits, type VisitRecord } from "./visitsService";
import { loadUserAccounts, type UserAccount } from "./userManagementService";
import { fetchTargets, type TargetRecord } from "./targetsService";
import { formatRoleName } from "./messagingService";
import {
  type UserScope,
  filterSalesByScope,
  filterVisitsByScope,
  filterStaffByScope,
  filterTargetsByScope,
} from "./dataScopeService";

/** Formats a local Date as YYYY-MM-DD without UTC timezone shift. */
function formatLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Parses YYYY-MM-DD strictly in local time to avoid UTC off-by-one shifts. */
function parseLocalYmd(iso: string): Date {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(iso);
}

/** Count working days inclusive between two YYYY-MM-DD dates (minimum 1).
 *  includeSaturday = true for Mon–Sat field roles (TM/RSM/VSR);
 *  includeSunday = true for Mon–Sun roles (BA).
 */
function countWorkingDaysInRange(
  startIso: string,
  endIso: string,
  opts: { includeSaturday?: boolean; includeSunday?: boolean } = {}
): number {
  const start = parseLocalYmd(startIso);
  const end = parseLocalYmd(endIso);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return 1;
  let count = 0;
  const cur = new Date(start);
  while (cur <= end) {
    const day = cur.getDay();
    const isSat = day === 6;
    const isSun = day === 0;
    if ((!isSat || opts.includeSaturday) && (!isSun || opts.includeSunday)) {
      count++;
    }
    cur.setDate(cur.getDate() + 1);
  }
  return Math.max(1, count);
}

function isBrandAmbassadorRole(roleKey?: string | null): boolean {
  const k = (roleKey || "").trim().toLowerCase();
  return k === "brand_ambassador" || k === "ba";
}

function isFieldVisitRole(roleKey?: string | null): boolean {
  const k = (roleKey || "").trim().toLowerCase();
  return (
    k === "vsr" ||
    k === "van_sales_rep" ||
    k === "van_sales_representative" ||
    k === "sales_executive" ||
    k === "tm" ||
    k === "trade_manager" ||
    k === "regional_sales_manager" ||
    k === "rsm" ||
    k === "national_sales_manager" ||
    k === "nsm" ||
    k === "trade_marketing_manager" ||
    k === "tmm"
  );
}

// ── TYPES ───────────────────────────────────────────────────────────────────

export type ActivityType = "sale" | "visit" | "attendance";

export interface ActivityItem {
  id: string;
  timestamp: string; // ISO date-time string
  formattedDate: string; // e.g. "Oct 10, 2026"
  formattedTime: string; // e.g. "01:11"
  type: ActivityType;
  staffName: string;
  staffId?: string;
  staffRole: string;
  staffRegion: string;
  staffEmail?: string;
  description: string;
  subDescription?: string;
  outletName: string;
  amount: number;
  quantity?: number;
  unitType?: string; // "Bottles" | "Cases"
  status?: string;
  gpsAccuracy?: string;
  rawRecord?: any;
}

export interface DailyActivitySummary {
  date: string; // "YYYY-MM-DD"
  formattedDate: string; // "Oct 10"
  dayOfWeek: string; // "Sat", "Fri", etc.
  attendanceStatus: "Present" | "Partial" | "Weekend" | "Off" | "-";
  attendanceCount: number;
  salesCount: number;
  revenue: number;
  visitsCount: number;
  successfulVisitsCount: number;
  successRate: number; // percentage 0 - 100
}

export interface TeamMemberComparison {
  id: string;
  name: string;
  email: string;
  role: string;
  roleKey: string;
  region: string;
  revenue: number;
  salesCount: number;
  attendancePercent: number;
  shiftsLogged: number;
  shiftsExpected: number;
  visitsCompleted: number;
  visitsTotal: number;
  status: "Active" | "Inactive";
  avatarUrl?: string | null;
  lastActiveDate?: string;
}

export interface SalesTargetSummary {
  id: string;
  name: string;
  role: string;
  region: string;
  unitLabel: "cases" | "bottles";
  totalSalesCases: number;
  totalTargetCases: number;
  varianceCases: number; // totalSalesCases - totalTargetCases
  attainmentPercent: number; // (totalSalesCases / totalTargetCases) * 100
  totalRevenue: number;
  bottlesSold: number;
  casesSold: number;
}

export interface TeamActivityMetrics {
  totalRevenue: number;
  salesCount: number;
  unitsMovedTotal: number;
  bottlesCount: number;
  casesCount: number;
  attendanceRatePercent: number;
  shiftsCompleted: number;
  shiftsTotal: number;
  visitsCount: number;
  successfulVisitsCount: number;
  visitSuccessRatePercent: number;
  activeMembersCount: number;
  totalMembersCount: number;
  totalSalesCases: number;
  totalTargetCases: number;
  targetVarianceCases: number;
  targetAttainmentPercent: number;
  dateRangeLabel: string;
}

export interface TeamFilterOptions {
  region: string; // "All Regions" or region name
  staffStatus: "Active Staff" | "All Staff" | "Inactive Staff";
  memberId: string; // "All Members" or specific member ID / name
  activityType: "All Types" | "Sale" | "Visit" | "Attendance";
  dateRange: "today" | "yesterday" | "7d" | "30d" | "this_month" | "last_month" | "custom";
  startDate?: string;
  endDate?: string;
  searchQuery?: string;
}

// ── DATE UTILS ──────────────────────────────────────────────────────────────

export function getDateRangeBounds(period: TeamFilterOptions["dateRange"]): {
  start: string;
  end: string;
  label: string;
} {
  const now = new Date();
  const formatYmd = formatLocalYmd;

  const formatDisplay = (d: Date) =>
    d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

  if (period === "today") {
    const today = formatYmd(now);
    return {
      start: today,
      end: today,
      label: `Today • ${formatDisplay(now)}`,
    };
  }

  if (period === "yesterday") {
    const yest = new Date(now);
    yest.setDate(yest.getDate() - 1);
    const yestStr = formatYmd(yest);
    return {
      start: yestStr,
      end: yestStr,
      label: `Yesterday • ${formatDisplay(yest)}`,
    };
  }

  if (period === "7d") {
    const past7 = new Date(now);
    past7.setDate(past7.getDate() - 6);
    return {
      start: formatYmd(past7),
      end: formatYmd(now),
      label: `${formatDisplay(past7)} - ${formatDisplay(now)}`,
    };
  }

  if (period === "this_month") {
    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
    return {
      start: formatYmd(firstDay),
      end: formatYmd(now),
      label: `${formatDisplay(firstDay)} - ${formatDisplay(now)}`,
    };
  }

  if (period === "last_month") {
    const firstDayLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastDayLastMonth = new Date(now.getFullYear(), now.getMonth(), 0);
    return {
      start: formatYmd(firstDayLastMonth),
      end: formatYmd(lastDayLastMonth),
      label: `${formatDisplay(firstDayLastMonth)} - ${formatDisplay(lastDayLastMonth)}`,
    };
  }

  // Default: Last 30 Days ("30d")
  const past30 = new Date(now);
  past30.setDate(past30.getDate() - 29);
  return {
    start: formatYmd(past30),
    end: formatYmd(now),
    label: `${formatDisplay(past30)} - ${formatDisplay(now)}`,
  };
}

export function formatCurrencyNaira(amount: number): string {
  if (!amount && amount !== 0) return "₦0";
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(amount).replace("NGN", "₦").trim();
}

export function formatCompactCurrency(amount: number): string {
  if (!amount || amount === 0) return "₦0";
  if (amount >= 1_000_000) {
    const millions = (amount / 1_000_000).toFixed(1).replace(/\.0$/, "");
    return `₦${millions}M`;
  }
  if (amount >= 1_000) {
    const thousands = (amount / 1_000).toFixed(0);
    return `₦${thousands}k`;
  }
  return `₦${amount.toLocaleString()}`;
}

export function formatUnitsNumber(units: number): string {
  if (units >= 1000) {
    return `${(units / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  }
  return units.toLocaleString();
}

// ── COMPREHENSIVE SUPABASE DATA FETCHER & AGGREGATOR ─────────────────────────

export async function fetchTeamActivityData(
  filters: TeamFilterOptions,
  scope?: UserScope
): Promise<{
  metrics: TeamActivityMetrics;
  activities: ActivityItem[];
  dailySummaries: DailyActivitySummary[];
  teamMembers: TeamMemberComparison[];
  salesSummaries: SalesTargetSummary[];
  regions: string[];
  staffNames: string[];
}> {
  const { start, end, label } = filters.dateRange === "custom" && filters.startDate && filters.endDate
    ? { start: filters.startDate, end: filters.endDate, label: `${filters.startDate} - ${filters.endDate}` }
    : getDateRangeBounds(filters.dateRange);

  // 1. Fetch live remote data from Supabase concurrently
  const [rawSales, rawVisits, rawStaff, rawTargets] = await Promise.all([
    getSales(start || undefined, end || undefined).catch((err) => {
      console.error("Error loading sales from Supabase:", err);
      return [] as Sale[];
    }),
    getVisits(start || undefined, end || undefined).catch((err) => {
      console.error("Error loading visits from Supabase:", err);
      return [] as VisitRecord[];
    }),
    loadUserAccounts().catch((err) => {
      console.error("Error loading staff accounts from Supabase:", err);
      return [] as UserAccount[];
    }),
    fetchTargets().catch((err) => {
      console.error("Error loading targets from Supabase:", err);
      return [] as TargetRecord[];
    }),
  ]);

  const salesData = scope ? filterSalesByScope(rawSales, scope) : rawSales;
  const visitsData = scope ? filterVisitsByScope(rawVisits, scope) : rawVisits;
  const staffUsers = scope ? filterStaffByScope(rawStaff, scope) : rawStaff;
  const targetsData = scope ? filterTargetsByScope(rawTargets, scope) : rawTargets;

  // Build quick lookup of staff by lowercase name & ID so visits/sales always show accurate canonical roles
  const staffByNameOrId = new Map<string, UserAccount>();
  staffUsers.forEach((u) => {
    if (u.name) staffByNameOrId.set(u.name.trim().toLowerCase(), u);
    if (u.id) staffByNameOrId.set(u.id.trim().toLowerCase(), u);
  });

  const resolveStaffRoleLabel = (name?: string | null, id?: string | null, fallbackRoleKey?: string | null): string => {
    const matched =
      (id ? staffByNameOrId.get(id.trim().toLowerCase()) : undefined) ||
      (name ? staffByNameOrId.get(name.trim().toLowerCase()) : undefined);
    if (matched?.role_key) return formatRoleName(matched.role_key);
    if (fallbackRoleKey) return formatRoleName(fallbackRoleKey);
    return "Field Staff";
  };

  // Extract unique list of regions & staff from actual database records (before applying user filters)
  const regionSet = new Set<string>();
  const staffSet = new Set<string>();

  staffUsers.forEach((u) => {
    if (u.region) regionSet.add(u.region);
    if (u.name) staffSet.add(u.name);
  });

  salesData.forEach((s) => {
    if (s.staff_region) regionSet.add(s.staff_region);
    if (s.outlet_region) regionSet.add(s.outlet_region);
    if (s.staff) staffSet.add(s.staff);
  });

  visitsData.forEach((v) => {
    if (v.staffRegion) regionSet.add(v.staffRegion);
    if (v.outletRegion) regionSet.add(v.outletRegion);
    if (v.outletState) regionSet.add(v.outletState);
    if (v.staff) staffSet.add(v.staff);
  });

  const regions = ["All Regions", ...Array.from(regionSet).filter(Boolean).sort()];
  const staffNames = ["All Members", ...Array.from(staffSet).filter(Boolean).sort()];

  // Apply global Region, Staff Status, and Member filters consistently across ALL datasets
  const matchesRegionFilter = (reg?: string | null): boolean => {
    if (!filters.region || filters.region === "All Regions") return true;
    return (reg || "").toLowerCase().includes(filters.region.toLowerCase());
  };

  const matchesMemberFilter = (name?: string | null): boolean => {
    if (!filters.memberId || filters.memberId === "All Members") return true;
    return (name || "").trim().toLowerCase() === filters.memberId.trim().toLowerCase();
  };

  const filteredStaffUsers = staffUsers.filter((u) => {
    if (!matchesRegionFilter(u.region)) return false;
    if (!matchesMemberFilter(u.name)) return false;
    if (filters.staffStatus === "Active Staff" && !u.is_active) return false;
    if (filters.staffStatus === "Inactive Staff" && u.is_active) return false;
    return true;
  });

  const allowedStaffNames = new Set(
    filteredStaffUsers.map((u) => (u.name || "").trim().toLowerCase()).filter(Boolean)
  );
  const allowedStaffIds = new Set(
    filteredStaffUsers.map((u) => (u.id || "").trim().toLowerCase()).filter(Boolean)
  );

  const matchesStaffStatusFilter = (name?: string | null, id?: string | null): boolean => {
    if (filters.staffStatus === "All Staff") return true;
    const nKey = (name || "").trim().toLowerCase();
    const idKey = (id || "").trim().toLowerCase();
    return (Boolean(nKey) && allowedStaffNames.has(nKey)) || (Boolean(idKey) && allowedStaffIds.has(idKey));
  };

  const filteredSalesData = salesData.filter((s) => {
    const reg = s.staff_region || s.outlet_region || "National";
    if (!matchesRegionFilter(reg)) return false;
    if (!matchesMemberFilter(s.staff)) return false;
    if (!matchesStaffStatusFilter(s.staff, s.staff_id)) return false;
    return true;
  });

  const filteredVisitsData = visitsData.filter((v) => {
    const reg = v.staffRegion || v.outletRegion || v.outletState || "National";
    if (!matchesRegionFilter(reg)) return false;
    if (!matchesMemberFilter(v.staff)) return false;
    if (!matchesStaffStatusFilter(v.staff, v.staffId)) return false;
    return true;
  });

  const filteredTargetsData = targetsData.filter((t) => {
    if (!matchesRegionFilter(t.salesRep?.region)) return false;
    if (!matchesMemberFilter(t.salesRep?.name)) return false;
    if (!matchesStaffStatusFilter(t.salesRep?.name, t.salesRep?.id)) return false;
    return true;
  });

  // 2. Map filtered sales & visits into unified ActivityItem feed
  const mappedActivities: ActivityItem[] = [];

  // Map Sales
  filteredSalesData.forEach((s) => {
    const rawDate = s.sale_date || s.created_at || formatLocalYmd(new Date());
    const dt = /^\d{4}-\d{2}-\d{2}$/.test(rawDate.trim())
      ? parseLocalYmd(rawDate.trim())
      : new Date(rawDate);
    const isCase = s.unit_type === 2;
    const unit = isCase ? "Cases" : "Bottles";
    const qty = s.quantity ?? 1;
    const amt = Number(s.total_amount ?? 0);
    const timeStr = s.created_at
      ? new Date(s.created_at).toLocaleTimeString("en-US", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        })
      : "—";

    mappedActivities.push({
      id: `sale-${s.id}`,
      timestamp: (s.created_at ? new Date(s.created_at) : dt).toISOString(),
      formattedDate: dt.toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" }),
      formattedTime: timeStr,
      type: "sale",
      staffName: s.staff || "Field Rep",
      staffId: s.staff_id || undefined,
      staffRole: resolveStaffRoleLabel(s.staff, s.staff_id, s.staff_role),
      staffRegion: s.staff_region || s.outlet_region || "National",
      description: `Recorded sale of ${qty} ${unit.toLowerCase()}`,
      subDescription: `${s.drink_type || "Product order"} • ${formatCurrencyNaira(amt)}`,
      outletName: s.outlet || "Field Outlet",
      amount: amt,
      quantity: qty,
      unitType: unit,
      status: "Completed",
      rawRecord: s,
    });
  });

  // Map Visits
  filteredVisitsData.forEach((v) => {
    const dt = parseLocalYmd(v.date || formatLocalYmd(new Date()));
    const isAttendance = v.type === "attendance";

    mappedActivities.push({
      id: `visit-${v.id}`,
      timestamp: dt.toISOString(),
      formattedDate: dt.toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" }),
      formattedTime: v.time || dt.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false }),
      type: isAttendance ? "attendance" : "visit",
      staffName: v.staff || "Field Rep",
      staffId: v.staffId || undefined,
      staffRole: resolveStaffRoleLabel(v.staff, v.staffId, isAttendance ? "brand_ambassador" : "sales_executive"),
      staffRegion: v.staffRegion || v.outletRegion || v.outletState || "National",
      description: isAttendance
        ? `Shift Check-in: ${v.status || "Completed"}`
        : `Outlet visit: ${v.outcome || v.status || "Completed"}`,
      subDescription: v.notes || (v.gps ? "GPS location verified" : "Field activity log"),
      outletName: v.outlet || (isAttendance ? "Depot Check-in" : "Retail Store"),
      amount: 0,
      status: v.outcome || v.status,
      gpsAccuracy: v.gps ? "GPS Verified" : undefined,
      rawRecord: v,
    });
  });

  // Sort activities chronologically (newest first)
  mappedActivities.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  // 4. Filter activities by activityType & searchQuery
  let filteredActivities = [...mappedActivities];

  if (filters.activityType && filters.activityType !== "All Types") {
    const targetType = filters.activityType.toLowerCase();
    filteredActivities = filteredActivities.filter((a) => a.type === targetType);
  }

  if (filters.searchQuery && filters.searchQuery.trim()) {
    const q = filters.searchQuery.toLowerCase().trim();
    filteredActivities = filteredActivities.filter(
      (a) =>
        a.staffName.toLowerCase().includes(q) ||
        a.outletName.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        (a.subDescription && a.subDescription.toLowerCase().includes(q))
    );
  }

  // 5. Build Team Member Performance from filtered Supabase data (canonical ID-first resolution)
  const resolveCanonicalStaffId = (id?: string | null, name?: string | null): string => {
    const idKey = (id || "").trim().toLowerCase();
    if (idKey && staffByNameOrId.has(idKey)) return staffByNameOrId.get(idKey)!.id.trim().toLowerCase();
    const nameKey = (name || "").trim().toLowerCase();
    if (nameKey && staffByNameOrId.has(nameKey)) return staffByNameOrId.get(nameKey)!.id.trim().toLowerCase();
    return idKey || nameKey || "unknown";
  };

  const staffSalesMap = new Map<
    string,
    { revenue: number; txnKeys: Set<string>; bottles: number; cases: number }
  >();
  filteredSalesData.forEach((s) => {
    const staffKey = resolveCanonicalStaffId(s.staff_id, s.staff);
    if (!staffSalesMap.has(staffKey)) {
      staffSalesMap.set(staffKey, { revenue: 0, txnKeys: new Set<string>(), bottles: 0, cases: 0 });
    }
    const rec = staffSalesMap.get(staffKey)!;
    rec.revenue += Number(s.total_amount ?? 0);
    rec.txnKeys.add(getSaleGroupKey(s));
    if (s.unit_type === 2) {
      rec.cases += Number(s.quantity ?? 1);
    } else {
      rec.bottles += Number(s.quantity ?? 1);
    }
  });

  const staffVisitsMap = new Map<
    string,
    {
      total: number;
      completed: number;
      attendanceLogs: number;
      attendanceDays: Set<string>;
      activeFieldDays: Set<string>;
    }
  >();
  filteredVisitsData.forEach((v) => {
    const staffKey = resolveCanonicalStaffId(v.staffId, v.staff);
    if (!staffVisitsMap.has(staffKey)) {
      staffVisitsMap.set(staffKey, {
        total: 0,
        completed: 0,
        attendanceLogs: 0,
        attendanceDays: new Set<string>(),
        activeFieldDays: new Set<string>(),
      });
    }
    const vRec = staffVisitsMap.get(staffKey)!;
    const dayIso = (v.date || "").slice(0, 10);
    if (dayIso) vRec.activeFieldDays.add(dayIso);

    if (v.type === "attendance") {
      vRec.attendanceLogs += 1;
      if (dayIso) vRec.attendanceDays.add(dayIso);
    } else {
      vRec.total += 1;
      if (v.status === "Completed" || v.outcome === "Successful") {
        vRec.completed += 1;
      }
    }
  });

  const baWorkingDaysInPeriod = countWorkingDaysInRange(start, end, {
    includeSaturday: true,
    includeSunday: true,
  });
  const fieldWorkingDaysInPeriod = countWorkingDaysInRange(start, end, {
    includeSaturday: true,
    includeSunday: false,
  });

  let totalFieldDaysLogged = 0;
  let totalFieldDaysExpected = 0;

  const teamMembers: TeamMemberComparison[] = filteredStaffUsers.map((u) => {
    const staffKeyId = (u.id || "").trim().toLowerCase();
    const sStats = staffSalesMap.get(staffKeyId);
    const vStats = staffVisitsMap.get(staffKeyId);

    const isBA = isBrandAmbassadorRole(u.role_key);
    const isFieldRole = isBA || isFieldVisitRole(u.role_key);
    const expectedDays = isBA ? baWorkingDaysInPeriod : fieldWorkingDaysInPeriod;
    // BAs log daily shift attendance; TM/RSM/VSR log outlet visits — measure active field days fairly for both
    const loggedDays = isBA
      ? vStats?.attendanceDays.size ?? 0
      : vStats?.activeFieldDays.size ?? 0;

    if (u.is_active && isFieldRole) {
      totalFieldDaysLogged += Math.min(expectedDays, loggedDays);
      totalFieldDaysExpected += expectedDays;
    }

    const attendancePct =
      u.is_active && expectedDays > 0
        ? Math.min(100, Math.round((loggedDays / expectedDays) * 100))
        : 0;

    return {
      id: u.id,
      name: u.name || "Staff User",
      email: u.email || `${u.id}@penedge.com`,
      role: formatRoleName(u.role_key),
      roleKey: u.role_key,
      region: u.region || "National",
      revenue: sStats?.revenue ?? 0,
      salesCount: sStats?.txnKeys.size ?? 0,
      attendancePercent: attendancePct,
      shiftsLogged: loggedDays,
      shiftsExpected: expectedDays,
      visitsCompleted: vStats?.completed ?? 0,
      visitsTotal: vStats?.total ?? 0,
      status: u.is_active ? "Active" : "Inactive",
      avatarUrl: u.avatar_url,
    };
  });

  // 6. Build Sales Target Summary from filtered Supabase targets & staff (handles both Bottles & Cases)
  const staffTargetMap = new Map<string, { qty: number; isBottleUnit: boolean }>();
  filteredTargetsData.forEach((t) => {
    const repKey = resolveCanonicalStaffId(t.salesRep?.id, t.salesRep?.name);
    if (repKey && repKey !== "unknown") {
      const prev = staffTargetMap.get(repKey) || { qty: 0, isBottleUnit: false };
      const unitStr = (t.unit || "").toLowerCase();
      staffTargetMap.set(repKey, {
        qty: prev.qty + Number(t.targetQuantity ?? 0),
        isBottleUnit: prev.isBottleUnit || unitStr.includes("bottle"),
      });
    }
  });

  const salesSummaries: SalesTargetSummary[] = filteredStaffUsers.map((u) => {
    const staffKeyId = (u.id || "").trim().toLowerCase();
    const sStats = staffSalesMap.get(staffKeyId);
    const targetInfo = staffTargetMap.get(staffKeyId);
    const targetQty = targetInfo?.qty || 0;
    const isBaOrBottleTarget = isBrandAmbassadorRole(u.role_key) || Boolean(targetInfo?.isBottleUnit);
    const bottlesSold = sStats?.bottles ?? 0;
    const casesSold = sStats?.cases ?? 0;
    // Match actual units to target units so Brand Ambassadors (Bottles) are not scored against 0 Cases
    const actualUnits = isBaOrBottleTarget ? bottlesSold + casesSold : casesSold;
    const variance = actualUnits - targetQty;
    const attainment = targetQty > 0 ? Math.round((actualUnits / targetQty) * 1000) / 10 : 0;

    return {
      id: u.id,
      name: u.name,
      role: formatRoleName(u.role_key),
      region: u.region || "National",
      unitLabel: isBaOrBottleTarget ? "bottles" : "cases",
      totalSalesCases: actualUnits,
      totalTargetCases: targetQty,
      varianceCases: variance,
      attainmentPercent: attainment,
      totalRevenue: sStats?.revenue ?? 0,
      bottlesSold,
      casesSold,
    };
  });

  // 7. Build Daily Activity Summary strictly from filtered database rows within date range
  const dailyMap = new Map<string, {
    date: string;
    formattedDate: string;
    dayOfWeek: string;
    attendanceCount: number;
    salesTxnKeys: Set<string>;
    revenue: number;
    visitsCount: number;
    successfulVisitsCount: number;
  }>();

  const startDateObj = parseLocalYmd(start);
  const endDateObj = parseLocalYmd(end);
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  // Initialize day rows for the range (local date arithmetic — no UTC drift)
  const currDay = new Date(endDateObj);
  while (currDay >= startDateObj) {
    const dateIso = formatLocalYmd(currDay);
    const formattedDate = currDay.toLocaleDateString("en-US", { month: "short", day: "2-digit" });
    const dayOfWeek = dayNames[currDay.getDay()];

    dailyMap.set(dateIso, {
      date: dateIso,
      formattedDate,
      dayOfWeek,
      attendanceCount: 0,
      salesTxnKeys: new Set<string>(),
      revenue: 0,
      visitsCount: 0,
      successfulVisitsCount: 0,
    });

    currDay.setDate(currDay.getDate() - 1);
  }

  // Aggregate filtered sales into days
  filteredSalesData.forEach((s) => {
    const sDate = (s.sale_date || (s.created_at ? s.created_at.split("T")[0] : "")).slice(0, 10);
    if (dailyMap.has(sDate)) {
      const dRec = dailyMap.get(sDate)!;
      dRec.salesTxnKeys.add(getSaleGroupKey(s));
      dRec.revenue += Number(s.total_amount ?? 0);
    }
  });

  // Aggregate filtered visits into days
  filteredVisitsData.forEach((v) => {
    const vDate = (v.date || "").slice(0, 10);
    if (dailyMap.has(vDate)) {
      const dRec = dailyMap.get(vDate)!;
      if (v.type === "attendance") {
        dRec.attendanceCount += 1;
      } else {
        dRec.visitsCount += 1;
        if (v.status === "Completed" || v.outcome === "Successful") {
          dRec.successfulVisitsCount += 1;
        }
      }
    }
  });

  const dailySummaries: DailyActivitySummary[] = Array.from(dailyMap.values()).map((d) => {
    const salesCount = d.salesTxnKeys.size;
    const isSunday = d.dayOfWeek === "Sun";
    let attStatus: DailyActivitySummary["attendanceStatus"] = "-";
    if (d.attendanceCount > 0 || d.visitsCount > 0) {
      attStatus = "Present";
    } else if (salesCount > 0) {
      attStatus = "Partial";
    } else if (isSunday) {
      attStatus = "Off";
    }

    const successRate = d.visitsCount > 0
      ? Math.round((d.successfulVisitsCount / d.visitsCount) * 100)
      : 0;

    return {
      date: d.date,
      formattedDate: d.formattedDate,
      dayOfWeek: d.dayOfWeek,
      attendanceCount: d.attendanceCount,
      salesCount,
      revenue: d.revenue,
      visitsCount: d.visitsCount,
      successfulVisitsCount: d.successfulVisitsCount,
      attendanceStatus: attStatus,
      successRate,
    };
  });

  // 8. Compute Overall Aggregate Metrics strictly from FILTERED data so KPI cards always match the table
  const totalRevenue = filteredSalesData.reduce((sum, s) => sum + Number(s.total_amount ?? 0), 0);
  const distinctSalesTxns = new Set(filteredSalesData.map((s) => getSaleGroupKey(s))).size;
  const totalUnitsMoved = filteredSalesData.reduce((sum, s) => sum + Number(s.quantity ?? 0), 0);
  const bottlesCount = filteredSalesData
    .filter((s) => s.unit_type !== 2)
    .reduce((sum, s) => sum + Number(s.quantity ?? 0), 0);
  const casesCount = filteredSalesData
    .filter((s) => s.unit_type === 2)
    .reduce((sum, s) => sum + Number(s.quantity ?? 0), 0);

  const activeStaff = filteredStaffUsers.filter((u) => u.is_active);
  const outletVisits = filteredVisitsData.filter((v) => v.type !== "attendance");
  const successfulVisits = outletVisits.filter(
    (v) => v.status === "Completed" || v.outcome === "Successful"
  ).length;
  const visitSuccessRate = outletVisits.length > 0
    ? Math.round((successfulVisits / outletVisits.length) * 100)
    : 0;

  const totalSalesCases = salesSummaries.reduce((sum, s) => sum + s.totalSalesCases, 0);
  const totalTargetCases = salesSummaries.reduce((sum, s) => sum + s.totalTargetCases, 0);
  const targetVariance = totalSalesCases - totalTargetCases;
  const targetAttainment = totalTargetCases > 0
    ? Math.round((totalSalesCases / totalTargetCases) * 1000) / 10
    : 0;

  const attendanceRate =
    totalFieldDaysExpected > 0
      ? Math.min(100, Math.round((totalFieldDaysLogged / totalFieldDaysExpected) * 100))
      : 0;

  const metrics: TeamActivityMetrics = {
    totalRevenue,
    salesCount: distinctSalesTxns,
    unitsMovedTotal: totalUnitsMoved,
    bottlesCount,
    casesCount,
    attendanceRatePercent: attendanceRate,
    shiftsCompleted: totalFieldDaysLogged,
    shiftsTotal: totalFieldDaysExpected,
    visitsCount: outletVisits.length,
    successfulVisitsCount: successfulVisits,
    visitSuccessRatePercent: visitSuccessRate,
    activeMembersCount: activeStaff.length,
    totalMembersCount: filteredStaffUsers.length,
    totalSalesCases,
    totalTargetCases,
    targetVarianceCases: targetVariance,
    targetAttainmentPercent: targetAttainment,
    dateRangeLabel: label,
  };

  return {
    metrics,
    activities: filteredActivities,
    dailySummaries,
    teamMembers,
    salesSummaries,
    regions,
    staffNames,
  };
}

// ── CSV EXPORT HELPERS ───────────────────────────────────────────────────────

export function exportActivitiesToCsv(activities: ActivityItem[], filename = "Team_Activities_Log.csv") {
  const headers = ["Date & Time", "Activity Type", "Staff Member", "Role", "Region", "Outlet", "Description", "Details", "Amount (NGN)"];
  const rows = activities.map((a) => [
    `"${a.formattedDate} ${a.formattedTime}"`,
    `"${a.type.toUpperCase()}"`,
    `"${a.staffName}"`,
    `"${a.staffRole}"`,
    `"${a.staffRegion}"`,
    `"${a.outletName.replace(/"/g, '""')}"`,
    `"${a.description.replace(/"/g, '""')}"`,
    `"${(a.subDescription || "").replace(/"/g, '""')}"`,
    a.amount,
  ]);

  downloadCsv(headers, rows, filename);
}

export function exportDailyToCsv(daily: DailyActivitySummary[], filename = "Daily_Activity_Summary.csv") {
  const headers = ["Date", "Day", "Attendance", "Sales Count", "Revenue (NGN)", "Total Visits", "Successful Visits", "Success Rate (%)"];
  const rows = daily.map((d) => [
    `"${d.formattedDate} (${d.date})"`,
    `"${d.dayOfWeek}"`,
    `"${d.attendanceStatus}"`,
    d.salesCount,
    d.revenue,
    d.visitsCount,
    d.successfulVisitsCount,
    `${d.successRate}%`,
  ]);

  downloadCsv(headers, rows, filename);
}

export function exportTeamComparisonToCsv(team: TeamMemberComparison[], filename = "Team_Performance_Comparison.csv") {
  const headers = ["Staff Member", "Role", "Region", "Revenue (NGN)", "Sales Count", "Attendance (%)", "Visits Ratio", "Status"];
  const rows = team.map((m) => [
    `"${m.name}"`,
    `"${m.role}"`,
    `"${m.region}"`,
    m.revenue,
    m.salesCount,
    `${m.attendancePercent}%`,
    `"${m.visitsCompleted}/${m.visitsTotal}"`,
    `"${m.status}"`,
  ]);

  downloadCsv(headers, rows, filename);
}

export function exportSalesSummaryToCsv(sales: SalesTargetSummary[], filename = "Sales_Target_Summary.csv") {
  const headers = ["Team Member", "Role", "Region", "Unit", "Total Sales", "Total Target", "Variance", "Attainment (%)", "Total Revenue (NGN)"];
  const rows = sales.map((s) => [
    `"${s.name.replace(/"/g, '""')}"`,
    `"${s.role.replace(/"/g, '""')}"`,
    `"${s.region.replace(/"/g, '""')}"`,
    `"${s.unitLabel}"`,
    s.totalSalesCases,
    s.totalTargetCases,
    s.varianceCases,
    `${s.attainmentPercent}%`,
    s.totalRevenue,
  ]);

  downloadCsv(headers, rows, filename);
}

function downloadCsv(headers: string[], rows: (string | number)[][], filename: string) {
  const csvBody = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  const blob = new Blob([csvBody], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
