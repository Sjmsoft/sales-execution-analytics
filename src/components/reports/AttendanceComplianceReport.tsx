import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { loadUserAccounts, type UserAccount } from "../../services/userManagementService";
import { getVisits, isUserAdminOrHR, type VisitRecord } from "../../services/visitsService";
import { formatRoleName } from "../../services/messagingService";
import { getCachedCompanyDetails } from "../../services/companyDetailsService";
import {
  getWorkSchedules,
  countScheduledDaysInRange,
  type WorkSchedule,
} from "../../services/workScheduleService";
import { SearchableSelect } from "../ui/SearchableSelect";
import LogoLoader from "../brand/LogoLoader";
import { useMinimumLoading } from "../../hooks/useMinimumLoading";
import {
  AlertCircle,
  ArrowUpDown,
  Calendar,
  CalendarCheck,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  FileSpreadsheet,
  FileText,
  Filter,
  MapPin,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Store,
  Target,
  UserCheck,
  Users,
} from "lucide-react";

interface RoleAllocationPolicy {
  dailyQuota: number;
  label: string;
  tier: "ba" | "manager" | "vsr" | "exempt";
}

function getRoleAllocationPolicy(roleKeyRaw: string): RoleAllocationPolicy {
  const k = (roleKeyRaw || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (k === "brand_ambassador" || k === "ba" || k === "market_sitter" || k === "ms") {
    return { dailyQuota: 1, label: "1 / day", tier: "ba" };
  }
  if (k === "vsr" || k === "van_sales_rep" || k === "van_sales_representative") {
    return { dailyQuota: 10, label: "Min 10 / day", tier: "vsr" };
  }
  if (
    k === "sales_executive" ||
    k === "tm" ||
    k === "trade_manager" ||
    k === "regional_sales_manager" ||
    k === "rsm" ||
    k === "national_sales_manager" ||
    k === "nsm" ||
    k === "area_sales_manager" ||
    k === "territory_manager"
  ) {
    return { dailyQuota: 10, label: "10 / day", tier: "manager" };
  }
  return { dailyQuota: 0, label: "Non-Field", tier: "exempt" };
}

interface StaffMonthlyRow {
  staffId: string;
  name: string;
  email: string;
  roleKey: string;
  roleLabel: string;
  region: string;
  workScheduleId: string | null;
  scheduleName: string;
  isCustomSchedule: boolean;
  policy: RoleAllocationPolicy;
  activeDays: number;
  workingDays: number;
  attendanceRatePct: number;
  monthlyTarget: number;
  uniqueQualifiedCount: number;
  quotaAttainmentPct: number;
  avgPerActiveDay: number;
  daysMetDailyQuota: number;
  attendanceCount: number;
  outletVisitCount: number;
  totalLogs: number;
  completedLogs: number;
  totalMinutes: number;
  gpsVerifiedCount: number;
  gpsPct: number;
  photoCount: number;
  lastActivityDate: string;
  logs: VisitRecord[];
}

function formatLocalYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function getMonthDateBounds(monthKey: string): { start: string; end: string; label: string } {
  const [yStr, mStr] = monthKey.split("-");
  const year = Number(yStr) || new Date().getFullYear();
  const monthIdx = Math.max(0, Math.min(11, (Number(mStr) || 1) - 1));
  const firstDay = new Date(year, monthIdx, 1);
  const lastDay = new Date(year, monthIdx + 1, 0);
  const label = firstDay.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  return {
    start: formatLocalYmd(firstDay),
    end: formatLocalYmd(lastDay),
    label,
  };
}

function computeRangeMeta(
  startIso: string,
  endIso: string,
  selectedMonth: string
): {
  start: string;
  end: string;
  label: string;
  workingDays: number;
  baWorkingDays: number;
  effectiveWorkingEndIso: string;
  fileTag: string;
} {
  const effectiveStart = startIso && endIso && startIso > endIso ? endIso : startIso;
  const effectiveEnd = startIso && endIso && startIso > endIso ? startIso : endIso;

  const parseLocal = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y || 2026, (m || 1) - 1, d || 1);
  };

  const startDt = parseLocal(effectiveStart);
  const endDt = parseLocal(effectiveEnd);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Cap working-day count at today when the range extends into the future
  const effectiveWorkingEnd = endDt > today && startDt <= today ? today : endDt;

  let workingDays = 0; // Mon–Sat (Managers & VSRs)
  let baWorkingDays = 0; // Mon–Sun incl. Saturday & Sunday (BAs)
  const cursor = new Date(startDt);
  while (cursor <= effectiveWorkingEnd) {
    baWorkingDays += 1;
    if (cursor.getDay() !== 0) workingDays += 1;
    cursor.setDate(cursor.getDate() + 1);
  }

  let label: string;
  let fileTag: string;
  if (selectedMonth !== "custom") {
    label = getMonthDateBounds(selectedMonth).label;
    fileTag = selectedMonth;
  } else {
    const fmtDisplay = (d: Date) =>
      d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    label =
      effectiveStart === effectiveEnd
        ? fmtDisplay(startDt)
        : `${fmtDisplay(startDt)} – ${fmtDisplay(endDt)}`;
    fileTag = `${effectiveStart}_to_${effectiveEnd}`;
  }

  return {
    start: effectiveStart,
    end: effectiveEnd,
    label,
    workingDays: Math.max(1, workingDays),
    baWorkingDays: Math.max(1, baWorkingDays),
    effectiveWorkingEndIso: formatLocalYmd(effectiveWorkingEnd),
    fileTag,
  };
}

function buildMonthOptions(): { value: string; label: string }[] {
  const opts: { value: string; label: string }[] = [];
  const now = new Date();
  for (let i = 0; i < 24; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const label = d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    opts.push({ value: val, label });
  }
  return opts;
}

function parseDurationMinutes(duration: string): number {
  if (!duration || duration.toLowerCase() === "active") return 0;
  const m = duration.match(/(\d+)/);
  return m ? Number(m[1]) : 0;
}

function formatHoursMinutes(totalMinutes: number): string {
  if (totalMinutes <= 0) return "0h 0m";
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
}

function escapeXml(value: string | number | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildPaginationItems(current: number, total: number): (number | "ellipsis")[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: (number | "ellipsis")[] = [1];
  if (current > 3) pages.push("ellipsis");
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  for (let p = start; p <= end; p++) pages.push(p);
  if (current < total - 2) pages.push("ellipsis");
  pages.push(total);
  return pages;
}

export function AttendanceComplianceReport() {
  const { staff, role } = useAuth();

  const canAccess = useMemo(() => {
    const rawRole = (
      role?.key ||
      staff?.assigned_role ||
      (staff as any)?.user_roles?.key ||
      (staff as any)?.user_roles?.name ||
      ""
    )
      .toString()
      .toLowerCase()
      .trim();
    const roleName = (role?.name || (staff as any)?.user_roles?.name || "").toLowerCase();
    const isNsm =
      rawRole === "national_sales_manager" ||
      rawRole === "nsm" ||
      roleName.includes("national sales manager");
    return (
      isNsm ||
      isUserAdminOrHR(
        role,
        staff?.assigned_role ||
          (staff as any)?.user_roles?.key ||
          (staff as any)?.user_roles?.name
      )
    );
  }, [role, staff]);

  const monthOptions = useMemo(
    () => [{ value: "custom", label: "Custom Date Range" }, ...buildMonthOptions()],
    []
  );
  const initialMonthKey = useMemo(() => getCurrentMonthKey(), []);
  const initialRange = useMemo(() => getMonthDateBounds(initialMonthKey), [initialMonthKey]);

  const [selectedMonth, setSelectedMonth] = useState<string>(initialMonthKey);
  const [startDate, setStartDate] = useState<string>(initialRange.start);
  const [endDate, setEndDate] = useState<string>(initialRange.end);
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [regionFilter, setRegionFilter] = useState<string>("all");
  const [scheduleFilter, setScheduleFilter] = useState<string>("all");
  const [repFilter, setRepFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "on_target" | "below_target" | "zero">(
    "all"
  );
  const [hasRequestedTable, setHasRequestedTable] = useState<boolean>(false);
  const [expandedStaffId, setExpandedStaffId] = useState<string | null>(null);

  const handleMonthChange = (nextMonth: string) => {
    setSelectedMonth(nextMonth);
    if (nextMonth !== "custom") {
      const b = getMonthDateBounds(nextMonth);
      setStartDate(b.start);
      setEndDate(b.end);
    }
  };

  // Modern pagination & sorting state
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(15);
  const [sortBy, setSortBy] = useState<"quota" | "pace" | "activeDays" | "name">("quota");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");

  const handleToggleSort = (col: "quota" | "pace" | "activeDays" | "name") => {
    if (sortBy === col) {
      setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      setSortBy(col);
      setSortDir(col === "name" ? "asc" : "desc");
    }
  };

  const hasActiveFilters =
    roleFilter !== "all" ||
    regionFilter !== "all" ||
    scheduleFilter !== "all" ||
    repFilter !== "all" ||
    statusFilter !== "all" ||
    selectedMonth !== initialMonthKey;

  const showTableRows = hasActiveFilters || hasRequestedTable;

  const handleResetFilters = () => {
    setSelectedMonth(initialMonthKey);
    setStartDate(initialRange.start);
    setEndDate(initialRange.end);
    setRoleFilter("all");
    setRegionFilter("all");
    setScheduleFilter("all");
    setRepFilter("all");
    setStatusFilter("all");
    setHasRequestedTable(false);
    setSortBy("quota");
    setSortDir("desc");
    setCurrentPage(1);
  };

  const [activeUsers, setActiveUsers] = useState<UserAccount[]>([]);
  const [monthVisits, setMonthVisits] = useState<VisitRecord[]>([]);
  const [workSchedules, setWorkSchedules] = useState<WorkSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const visibleLoading = useMinimumLoading(loading, 600);
  const requestIdRef = useRef(0);

  const monthBounds = useMemo(
    () => computeRangeMeta(startDate, endDate, selectedMonth),
    [startDate, endDate, selectedMonth]
  );

  const loadReportData = useCallback(async () => {
    if (!canAccess) return;
    const reqId = ++requestIdRef.current;
    setLoading(true);
    setError("");
    try {
      const [users, visits, schedules] = await Promise.all([
        loadUserAccounts(),
        getVisits(monthBounds.start, monthBounds.end),
        getWorkSchedules().catch(() => [] as WorkSchedule[]),
      ]);
      if (reqId !== requestIdRef.current) return;
      const onlyActive = (users || []).filter((u) => u.is_active !== false);
      const scopedVisits = (visits || []).filter(
        (v) => v.date >= monthBounds.start && v.date <= monthBounds.end
      );
      setActiveUsers(onlyActive);
      setMonthVisits(scopedVisits);
      setWorkSchedules(schedules || []);
    } catch (err: unknown) {
      if (reqId !== requestIdRef.current) return;
      console.error("Failed to load Monthly Attendance & Visits Audit:", err);
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load attendance and visits history for this period."
      );
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [canAccess, monthBounds.start, monthBounds.end]);

  useEffect(() => {
    void loadReportData();
  }, [loadReportData]);

  // Reset pagination to page 1 when filters or date range change
  useEffect(() => {
    setCurrentPage(1);
    setExpandedStaffId(null);
  }, [selectedMonth, startDate, endDate, roleFilter, regionFilter, scheduleFilter, repFilter, statusFilter, pageSize]);

  // Build per-active-staff summary rows with role-based daily/monthly allocations
  const allStaffRows = useMemo<StaffMonthlyRow[]>(() => {
    const scheduleById = new Map<string, WorkSchedule>();
    workSchedules.forEach((ws) => scheduleById.set(ws.id, ws));

    const visitsByStaffId = new Map<string, VisitRecord[]>();
    const visitsByStaffName = new Map<string, VisitRecord[]>();

    monthVisits.forEach((v) => {
      if (v.staffId) {
        const list = visitsByStaffId.get(v.staffId) || [];
        list.push(v);
        visitsByStaffId.set(v.staffId, list);
      }
      const nameKey = (v.staff || "").trim().toLowerCase();
      if (nameKey) {
        const list = visitsByStaffName.get(nameKey) || [];
        list.push(v);
        visitsByStaffName.set(nameKey, list);
      }
    });

    return activeUsers
      .map((u) => {
        const nameKey = (u.name || "").trim().toLowerCase();
        const byId = visitsByStaffId.get(u.id) || [];
        const byName = visitsByStaffName.get(nameKey) || [];
        const logMap = new Map<string, VisitRecord>();
        [...byId, ...byName].forEach((v) => logMap.set(v.id, v));
        const logs = Array.from(logMap.values()).sort((a, b) =>
          b.date.localeCompare(a.date)
        );

        const roleKey = (u.role_key || "").toLowerCase();
        const policy = getRoleAllocationPolicy(roleKey);

        // Count UNIQUE outlets visited per distinct date so duplicate same-day check-ins
        // to the same outlet cannot pad the daily 10-outlet compliance quota.
        const uniqueLogsPerDay = new Map<string, Set<string>>();
        logs.forEach((l) => {
          if (!l.date) return;
          const set = uniqueLogsPerDay.get(l.date) || new Set<string>();
          const dedupKey =
            l.type === "outlet"
              ? `outlet:${(l.outletId || l.outlet || l.id).trim().toLowerCase()}`
              : `att:${l.id}`;
          set.add(dedupKey);
          uniqueLogsPerDay.set(l.date, set);
        });

        const activeDays = uniqueLogsPerDay.size;
        const uniqueQualifiedCount = Array.from(uniqueLogsPerDay.values()).reduce(
          (sum, s) => sum + s.size,
          0
        );
        const attendanceCount = logs.filter((l) => l.type === "attendance").length;
        const outletVisitCount = logs.filter((l) => l.type === "outlet").length;
        const completedLogs = logs.filter((l) => l.status === "Completed").length;
        const totalMinutes = logs.reduce(
          (sum, l) => sum + parseDurationMinutes(l.duration),
          0
        );
        const gpsVerifiedCount = logs.filter(
          (l) => l.gps && !(l.notes || "").includes("[Uncalibrated Outlet GPS]")
        ).length;
        const photoCount = logs.filter((l) => l.photo).length;
        const lastActivityDate = logs[0]?.date || "";

        const assignedSchedule = u.work_schedule_id
          ? scheduleById.get(u.work_schedule_id) ?? null
          : null;
        const hasCustomSchedule = Boolean(
          assignedSchedule && assignedSchedule.working_days.length > 0
        );
        const roleWorkingDays = hasCustomSchedule
          ? Math.max(
              1,
              countScheduledDaysInRange(
                monthBounds.start,
                monthBounds.effectiveWorkingEndIso,
                assignedSchedule!.working_days
              )
            )
          : policy.tier === "ba"
          ? monthBounds.baWorkingDays
          : monthBounds.workingDays;
        const scheduleName = hasCustomSchedule
          ? `${assignedSchedule!.name} (${assignedSchedule!.days_per_week}d/wk)`
          : "Daily Schedule (Default)";
        const monthlyTarget = policy.dailyQuota * roleWorkingDays;
        const quotaAttainmentPct =
          monthlyTarget > 0 ? Math.round((uniqueQualifiedCount / monthlyTarget) * 100) : 0;
        const avgPerActiveDay =
          activeDays > 0 ? Math.round((uniqueQualifiedCount / activeDays) * 10) / 10 : 0;
        const daysMetDailyQuota =
          policy.dailyQuota > 0
            ? Array.from(uniqueLogsPerDay.values()).filter((set) => set.size >= policy.dailyQuota).length
            : 0;

        const attendanceRatePct = Math.min(
          100,
          Math.round((activeDays / roleWorkingDays) * 100)
        );
        const gpsPct =
          logs.length > 0 ? Math.round((gpsVerifiedCount / logs.length) * 100) : 0;

        return {
          staffId: u.id,
          name: u.name || "Staff Member",
          email: u.email || "—",
          roleKey,
          roleLabel: formatRoleName(u.role_key || ""),
          region: u.region || "National",
          workScheduleId: u.work_schedule_id || null,
          scheduleName,
          isCustomSchedule: hasCustomSchedule,
          policy,
          activeDays,
          workingDays: roleWorkingDays,
          attendanceRatePct,
          monthlyTarget,
          uniqueQualifiedCount,
          quotaAttainmentPct,
          avgPerActiveDay,
          daysMetDailyQuota,
          attendanceCount,
          outletVisitCount,
          totalLogs: logs.length,
          completedLogs,
          totalMinutes,
          gpsVerifiedCount,
          gpsPct,
          photoCount,
          lastActivityDate,
          logs,
        };
      })
      .sort(
        (a, b) =>
          b.quotaAttainmentPct - a.quotaAttainmentPct ||
          b.totalLogs - a.totalLogs ||
          a.name.localeCompare(b.name)
      );
  }, [
    activeUsers,
    monthVisits,
    workSchedules,
    monthBounds.start,
    monthBounds.effectiveWorkingEndIso,
    monthBounds.workingDays,
    monthBounds.baWorkingDays,
  ]);

  // Filter options
  const roleOptions = useMemo(() => {
    const map = new Map<string, string>();
    allStaffRows.forEach((r) => {
      if (r.roleKey) map.set(r.roleKey, r.roleLabel);
    });
    return Array.from(map.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [allStaffRows]);

  const regionOptions = useMemo(() => {
    const set = new Set<string>();
    allStaffRows.forEach((r) => {
      if (r.region) set.add(r.region);
    });
    return Array.from(set).sort();
  }, [allStaffRows]);

  const repOptions = useMemo(() => {
    return allStaffRows
      .filter((r) => {
        if (roleFilter !== "all" && r.roleKey !== roleFilter) return false;
        if (regionFilter !== "all" && r.region !== regionFilter) return false;
        return true;
      })
      .map((r) => ({
        value: r.staffId,
        label: r.name,
        sublabel: `${r.roleLabel} · ${r.region}`,
        keywords: `${r.roleLabel} ${r.region} ${r.email}`,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [allStaffRows, roleFilter, regionFilter]);

  const scheduleFilterOptions = useMemo(() => {
    const opts: { value: string; label: string }[] = [
      { value: "all", label: "All Schedules" },
      { value: "default", label: "Daily Schedule (Default)" },
    ];
    workSchedules.forEach((ws) => {
      opts.push({ value: ws.id, label: `${ws.name} (${ws.days_per_week}d/wk)` });
    });
    return opts;
  }, [workSchedules]);

  // Base filtered (Role, Region, Schedule, Rep) for status pill counts
  const baseFilteredRows = useMemo(() => {
    return allStaffRows.filter((r) => {
      if (roleFilter !== "all" && r.roleKey !== roleFilter) return false;
      if (regionFilter !== "all" && r.region !== regionFilter) return false;
      if (scheduleFilter === "default" && r.isCustomSchedule) return false;
      if (
        scheduleFilter !== "all" &&
        scheduleFilter !== "default" &&
        r.workScheduleId !== scheduleFilter
      ) {
        return false;
      }
      if (repFilter !== "all" && r.staffId !== repFilter) return false;
      return true;
    });
  }, [allStaffRows, roleFilter, regionFilter, scheduleFilter, repFilter]);

  const statusCounts = useMemo(() => {
    let onTarget = 0;
    let belowTarget = 0;
    let zero = 0;
    baseFilteredRows.forEach((r) => {
      if (r.policy.tier === "exempt") return; // Compliance buckets evaluate field-allocated roles only
      if (r.totalLogs === 0) zero++;
      else if (r.quotaAttainmentPct >= 80) onTarget++;
      else belowTarget++;
    });
    return { all: baseFilteredRows.length, onTarget, belowTarget, zero };
  }, [baseFilteredRows]);

  // Final filtered & sorted rows
  const filteredRows = useMemo(() => {
    const filtered = baseFilteredRows.filter((r) => {
      if (statusFilter === "on_target") {
        return r.policy.tier !== "exempt" && r.totalLogs > 0 && r.quotaAttainmentPct >= 80;
      }
      if (statusFilter === "below_target") {
        return r.policy.tier !== "exempt" && r.totalLogs > 0 && r.quotaAttainmentPct < 80;
      }
      if (statusFilter === "zero") {
        return r.policy.tier !== "exempt" && r.totalLogs === 0;
      }
      return true;
    });

    const mult = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortBy === "name") return mult * a.name.localeCompare(b.name);
      if (sortBy === "pace") {
        return mult * (a.avgPerActiveDay - b.avgPerActiveDay) || a.name.localeCompare(b.name);
      }
      if (sortBy === "activeDays") {
        return mult * (a.activeDays - b.activeDays) || a.name.localeCompare(b.name);
      }
      // Default: quota attainment (keep exempt rows below field rows on desc)
      const aScore = a.policy.tier === "exempt" ? -1 : a.quotaAttainmentPct;
      const bScore = b.policy.tier === "exempt" ? -1 : b.quotaAttainmentPct;
      return (
        mult * (aScore - bScore) ||
        mult * (a.totalLogs - b.totalLogs) ||
        a.name.localeCompare(b.name)
      );
    });
  }, [baseFilteredRows, statusFilter, sortBy, sortDir]);

  // Pagination calculations
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, filteredRows.length);
  const paginatedRows = useMemo(
    () => filteredRows.slice(startIndex, endIndex),
    [filteredRows, startIndex, endIndex]
  );
  const paginationItems = useMemo(
    () => buildPaginationItems(safePage, totalPages),
    [safePage, totalPages]
  );

  // KPI Aggregates (across all filteredRows)
  const kpis = useMemo(() => {
    const totalStaff = filteredRows.length;
    const fieldStaff = filteredRows.filter((r) => r.policy.tier !== "exempt");
    const reportingStaff = filteredRows.filter((r) => r.totalLogs > 0).length;
    const zeroActivityStaff = totalStaff - reportingStaff;
    const participationPct =
      totalStaff > 0 ? Math.round((reportingStaff / totalStaff) * 100) : 0;

    const totalAttendance = filteredRows.reduce((s, r) => s + r.attendanceCount, 0);
    const totalOutletVisits = filteredRows.reduce((s, r) => s + r.outletVisitCount, 0);
    const totalLogs = totalAttendance + totalOutletVisits;

    const totalAllocatedTarget = fieldStaff.reduce((s, r) => s + r.monthlyTarget, 0);
    const fieldActualLogs = fieldStaff.reduce((s, r) => s + r.uniqueQualifiedCount, 0);
    const overallQuotaPct =
      totalAllocatedTarget > 0
        ? Math.round((fieldActualLogs / totalAllocatedTarget) * 100)
        : 0;
    const staffOnTargetCount = fieldStaff.filter((r) => r.quotaAttainmentPct >= 80).length;
    const customScheduledCount = filteredRows.filter((r) => r.isCustomSchedule).length;
    const defaultScheduledCount = filteredRows.length - customScheduledCount;

    const totalGps = filteredRows.reduce((s, r) => s + r.gpsVerifiedCount, 0);
    const totalPhotos = filteredRows.reduce((s, r) => s + r.photoCount, 0);
    const gpsRate = totalLogs > 0 ? Math.round((totalGps / totalLogs) * 100) : 0;

    return {
      totalStaff,
      fieldStaffCount: fieldStaff.length,
      reportingStaff,
      zeroActivityStaff,
      participationPct,
      totalAttendance,
      totalOutletVisits,
      totalLogs,
      totalAllocatedTarget,
      fieldActualLogs,
      overallQuotaPct,
      staffOnTargetCount,
      customScheduledCount,
      defaultScheduledCount,
      gpsRate,
      totalPhotos,
    };
  }, [filteredRows]);

  const filterSummaryText = useMemo(() => {
    const periodPrefix = selectedMonth === "custom" ? "Date Range" : "Month";
    const parts = [
      `${periodPrefix}: ${monthBounds.label} (Calculated per assigned Work Schedule · Default fallback: BA ${monthBounds.baWorkingDays}d Mon–Sun / Mgr & VSR ${monthBounds.workingDays}d Mon–Sat)`,
    ];
    if (roleFilter !== "all") {
      parts.push(`Role: ${roleOptions.find((r) => r.value === roleFilter)?.label || roleFilter}`);
    }
    if (regionFilter !== "all") parts.push(`Region: ${regionFilter}`);
    if (scheduleFilter !== "all") {
      const schedLbl =
        scheduleFilter === "default"
          ? "Daily Schedule (Default)"
          : workSchedules.find((s) => s.id === scheduleFilter)?.name || scheduleFilter;
      parts.push(`Schedule: ${schedLbl}`);
    }
    if (repFilter !== "all") {
      parts.push(`Staff: ${allStaffRows.find((r) => r.staffId === repFilter)?.name || repFilter}`);
    }
    if (statusFilter === "on_target") parts.push("Status: On Target (≥80%)");
    if (statusFilter === "below_target") parts.push("Status: Below Target (<80%)");
    if (statusFilter === "zero") parts.push("Status: Zero Activity (Field)");
    return parts.join("  |  ");
  }, [
    selectedMonth,
    monthBounds.label,
    monthBounds.workingDays,
    monthBounds.baWorkingDays,
    roleFilter,
    roleOptions,
    regionFilter,
    scheduleFilter,
    workSchedules,
    repFilter,
    allStaffRows,
    statusFilter,
  ]);

  // ── Export to Multi-Sheet Excel (.xls SpreadsheetML) ──
  const handleDownloadExcel = () => {
    const generatedAt = new Date().toLocaleString("en-NG");

    const summaryRowsXml = filteredRows
      .map(
        (r) => `
      <Row>
        <Cell><Data ss:Type="String">${escapeXml(r.name)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(r.email)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(r.roleLabel)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(r.region)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(r.scheduleName)}</Data></Cell>
        <Cell><Data ss:Type="Number">${r.workingDays}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(r.policy.label)}</Data></Cell>
        <Cell><Data ss:Type="Number">${r.monthlyTarget}</Data></Cell>
        <Cell><Data ss:Type="Number">${r.uniqueQualifiedCount}</Data></Cell>
        <Cell><Data ss:Type="String">${
          r.policy.tier === "exempt" ? "N/A" : `${r.quotaAttainmentPct}%`
        }</Data></Cell>
        <Cell><Data ss:Type="Number">${r.avgPerActiveDay}</Data></Cell>
        <Cell><Data ss:Type="String">${
          r.policy.tier === "exempt"
            ? "N/A"
            : `${r.daysMetDailyQuota} / ${r.workingDays} days`
        }</Data></Cell>
        <Cell><Data ss:Type="String">${r.activeDays} / ${r.workingDays} (${r.attendanceRatePct}%)</Data></Cell>
        <Cell><Data ss:Type="Number">${r.attendanceCount}</Data></Cell>
        <Cell><Data ss:Type="Number">${r.outletVisitCount}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(formatHoursMinutes(r.totalMinutes))}</Data></Cell>
        <Cell><Data ss:Type="String">${r.gpsPct}%</Data></Cell>
        <Cell><Data ss:Type="Number">${r.photoCount}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(r.lastActivityDate || "No Activity")}</Data></Cell>
      </Row>`
      )
      .join("");

    const detailedLogs = filteredRows.flatMap((r) =>
      r.logs.map((log) => ({ row: r, log }))
    );

    const detailRowsXml = detailedLogs
      .map(
        ({ row, log }) => `
      <Row>
        <Cell><Data ss:Type="String">${escapeXml(log.date)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(row.name)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(row.roleLabel)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(row.region)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(
          log.type === "attendance" ? "Daily Attendance" : "Outlet Trade Visit"
        )}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(log.outlet)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(log.time)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(log.duration)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(log.status)}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(log.outcome)}</Data></Cell>
        <Cell><Data ss:Type="String">${log.gps ? "Yes" : "No"}</Data></Cell>
        <Cell><Data ss:Type="String">${log.photo ? "Yes" : "No"}</Data></Cell>
        <Cell><Data ss:Type="String">${escapeXml(log.notes || "")}</Data></Cell>
      </Row>`
      )
      .join("");

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:o="urn:schemas-microsoft-com:office:office"
  xmlns:x="urn:schemas-microsoft-com:office:excel"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Title">
      <Font ss:Bold="1" ss:Size="14" ss:Color="#064E3B"/>
    </Style>
    <Style ss:ID="Subtitle">
      <Font ss:Size="10" ss:Color="#475569"/>
    </Style>
    <Style ss:ID="Header">
      <Font ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#075544" ss:Pattern="Solid"/>
    </Style>
    <Style ss:ID="Total">
      <Font ss:Bold="1" ss:Color="#0F172A"/>
      <Interior ss:Color="#ECFDF5" ss:Pattern="Solid"/>
    </Style>
  </Styles>
  <Worksheet ss:Name="Monthly Staff Summary">
    <Table>
      <Row><Cell ss:StyleID="Title"><Data ss:Type="String">Monthly Workforce Attendance &amp; Field Coverage Audit</Data></Cell></Row>
      <Row><Cell ss:StyleID="Subtitle"><Data ss:Type="String">${escapeXml(filterSummaryText)}  |  Policy: Daily Quota x Assigned Schedule Days (BA 1/day, Managers 10/day, VSR min 10/day)  |  Generated: ${escapeXml(generatedAt)}</Data></Cell></Row>
      <Row/>
      <Row>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Staff Name</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Email</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Role</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Region</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Work Schedule</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Scheduled Days</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Daily Allocation</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Period Target</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Qualified Logs</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Quota Attainment %</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Avg / Active Day</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Days Met Daily Quota</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Active Days</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Daily Attendance</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Outlet Visits</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Field Hours</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">GPS Verified %</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Photo Proofs</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Last Activity</Data></Cell>
      </Row>
      ${summaryRowsXml}
      <Row>
        <Cell ss:StyleID="Total"><Data ss:Type="String">TOTAL (${kpis.totalStaff} Active Staff)</Data></Cell>
        <Cell ss:StyleID="Total"><Data ss:Type="String"></Data></Cell>
        <Cell ss:StyleID="Total"><Data ss:Type="String">${kpis.fieldStaffCount} Field Staff</Data></Cell>
        <Cell ss:StyleID="Total"><Data ss:Type="String"></Data></Cell>
        <Cell ss:StyleID="Total"><Data ss:Type="String">${kpis.customScheduledCount} Custom / ${kpis.defaultScheduledCount} Default</Data></Cell>
        <Cell ss:StyleID="Total"><Data ss:Type="String"></Data></Cell>
        <Cell ss:StyleID="Total"><Data ss:Type="String"></Data></Cell>
        <Cell ss:StyleID="Total"><Data ss:Type="Number">${kpis.totalAllocatedTarget}</Data></Cell>
        <Cell ss:StyleID="Total"><Data ss:Type="Number">${kpis.fieldActualLogs}</Data></Cell>
        <Cell ss:StyleID="Total"><Data ss:Type="String">${kpis.overallQuotaPct}%</Data></Cell>
        <Cell ss:StyleID="Total"><Data ss:Type="String"></Data></Cell>
        <Cell ss:StyleID="Total"><Data ss:Type="String">${kpis.staffOnTargetCount} On Target</Data></Cell>
        <Cell ss:StyleID="Total"><Data ss:Type="String">${kpis.reportingStaff} Reporting</Data></Cell>
        <Cell ss:StyleID="Total"><Data ss:Type="Number">${kpis.totalAttendance}</Data></Cell>
        <Cell ss:StyleID="Total"><Data ss:Type="Number">${kpis.totalOutletVisits}</Data></Cell>
        <Cell ss:StyleID="Total"><Data ss:Type="String"></Data></Cell>
        <Cell ss:StyleID="Total"><Data ss:Type="String">${kpis.gpsRate}%</Data></Cell>
        <Cell ss:StyleID="Total"><Data ss:Type="Number">${kpis.totalPhotos}</Data></Cell>
        <Cell ss:StyleID="Total"><Data ss:Type="String"></Data></Cell>
      </Row>
    </Table>
  </Worksheet>
  <Worksheet ss:Name="Detailed Visit History">
    <Table>
      <Row>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Date</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Staff Name</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Role</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Region</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Category</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Outlet / Duty Station</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Time</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Duration</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Status</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Outcome</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">GPS Verified</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Photo Proof</Data></Cell>
        <Cell ss:StyleID="Header"><Data ss:Type="String">Notes</Data></Cell>
      </Row>
      ${detailRowsXml}
    </Table>
  </Worksheet>
</Workbook>`;

    const blob = new Blob([xml], { type: "application/vnd.ms-excel;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pen-edge-workforce-attendance-audit-${monthBounds.fileTag}.xls`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ── Export to Print-Ready Executive PDF ──
  const handleDownloadPdf = () => {
    const generatedAt = new Date().toLocaleString("en-NG", {
      dateStyle: "medium",
      timeStyle: "short",
    });

    const rowsHtml = filteredRows
      .map((r) => {
        const badgeStyle =
          r.policy.tier === "exempt"
            ? "color:#475569;background:#f1f5f9"
            : r.quotaAttainmentPct >= 80
            ? "color:#065f46;background:#d1fae5"
            : r.quotaAttainmentPct >= 40
            ? "color:#92400e;background:#fef3c7"
            : "color:#991b1b;background:#fee2e2";
        return `
        <tr>
          <td><strong>${escapeHtml(r.name)}</strong><div style="font-size:9.5px;color:#64748b">${escapeHtml(r.roleLabel)} · ${escapeHtml(r.region)}</div><div style="font-size:9px;color:#065f46">${escapeHtml(r.scheduleName)}</div></td>
          <td style="text-align:center">${escapeHtml(r.policy.label)}<div style="font-size:9px;color:#64748b">${r.workingDays} sched. d</div></td>
          <td style="text-align:right"><strong>${r.uniqueQualifiedCount}</strong> / ${r.monthlyTarget || "—"}</td>
          <td style="text-align:center"><span style="padding:2px 7px;border-radius:999px;font-weight:700;font-size:10px;${badgeStyle}">${r.policy.tier === "exempt" ? "Exempt" : `${r.quotaAttainmentPct}%`}</span></td>
          <td style="text-align:right">${r.avgPerActiveDay}/day</td>
          <td style="text-align:center">${r.policy.tier === "exempt" ? "—" : `${r.daysMetDailyQuota}/${r.workingDays}d`}</td>
          <td style="text-align:center">${r.activeDays}/${r.workingDays}d</td>
          <td style="text-align:right">${r.attendanceCount} / ${r.outletVisitCount}</td>
          <td style="text-align:right">${r.gpsPct}% (${r.photoCount}📷)</td>
          <td style="text-align:right">${escapeHtml(r.lastActivityDate || "—")}</td>
        </tr>`;
      })
      .join("");

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Monthly Workforce Attendance &amp; Field Coverage Audit — ${escapeHtml(monthBounds.label)}</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 0; }
    .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #075544; padding-bottom: 10px; margin-bottom: 14px; }
    .hdr h1 { margin: 0; font-size: 17px; color: #064e3b; }
    .hdr p { margin: 4px 0 0; font-size: 10.5px; color: #475569; }
    .meta { text-align: right; font-size: 10px; color: #475569; }
    .policy { background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 6px; padding: 7px 10px; font-size: 10.5px; color: #065f46; margin-bottom: 12px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 14px; }
    .kpi { border: 1px solid #e2e8f0; border-radius: 8px; padding: 9px 11px; background: #f8fafc; }
    .kpi span { display: block; font-size: 9.5px; text-transform: uppercase; color: #64748b; font-weight: 700; }
    .kpi strong { display: block; font-size: 15px; color: #064e3b; margin-top: 3px; }
    .kpi small { font-size: 9.5px; color: #475569; }
    table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
    th { background: #075544; color: #ffffff; text-align: left; padding: 6px 7px; font-weight: 700; }
    td { padding: 6px 7px; border-bottom: 1px solid #e2e8f0; vertical-align: middle; }
    tr:nth-child(even) td { background: #f8fafc; }
    .foot { margin-top: 12px; font-size: 9.5px; color: #64748b; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <h1>Monthly Workforce Attendance &amp; Field Coverage Audit</h1>
      <p>${escapeHtml(filterSummaryText)}</p>
    </div>
    <div class="meta">
      <div><strong>${escapeHtml(getCachedCompanyDetails().companyName)}</strong> • HR, Admin &amp; NSM Confidential</div>
      <div>Generated: ${escapeHtml(generatedAt)}</div>
    </div>
  </div>
  <div class="policy">
    <strong>Schedule-Based Visit Allocation Policy:</strong> Period target = Daily Quota × Assigned Schedule Days. Brand Ambassadors (BA): <strong>1 outlet/day</strong> (default Mon–Sun, ${monthBounds.baWorkingDays}d) &nbsp;•&nbsp; Managers (TM / RSM / NSM): <strong>10 outlets/day</strong> (default Mon–Sat, ${monthBounds.workingDays}d) &nbsp;•&nbsp; Van Sales Reps (VSR): <strong>Min 10 outlets/day</strong> (default Mon–Sat, ${monthBounds.workingDays}d)
  </div>
  <div class="kpis">
    <div class="kpi"><span>Active Staff Reporting</span><strong>${kpis.reportingStaff} / ${kpis.totalStaff}</strong><small>${kpis.participationPct}% active (${kpis.zeroActivityStaff} zero activity)</small></div>
    <div class="kpi"><span>Monthly Quota Attainment</span><strong>${kpis.overallQuotaPct}%</strong><small>${kpis.fieldActualLogs.toLocaleString()} / ${kpis.totalAllocatedTarget.toLocaleString()} allocated visits</small></div>
    <div class="kpi"><span>Total Field Logs</span><strong>${kpis.totalLogs.toLocaleString()}</strong><small>${kpis.totalAttendance} Attendance · ${kpis.totalOutletVisits} Outlet Visits</small></div>
    <div class="kpi"><span>GPS &amp; Photo Proof</span><strong>${kpis.gpsRate}% GPS</strong><small>${kpis.totalPhotos} verified photo sign-outs</small></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Staff Member</th>
        <th style="text-align:center">Daily Quota</th>
        <th style="text-align:right">Actual / Target</th>
        <th style="text-align:center">Attainment</th>
        <th style="text-align:right">Daily Pace</th>
        <th style="text-align:center">Days Met Quota</th>
        <th style="text-align:center">Active Days</th>
        <th style="text-align:right">Att / Visits</th>
        <th style="text-align:right">GPS / Photos</th>
        <th style="text-align:right">Last Activity</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="foot">
    <span>Restricted to HR, Administrator &amp; NSM Roles</span>
    <span>Period: ${escapeHtml(monthBounds.start)} to ${escapeHtml(monthBounds.end)}</span>
  </div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`;

    const popup = window.open("", "_blank", "width=1180,height=780");
    if (popup) {
      popup.document.open();
      popup.document.write(html);
      popup.document.close();
      return;
    }

    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => document.body.removeChild(iframe), 2000);
      }, 300);
    }
  };

  if (!canAccess) {
    return null;
  }

  return (
    <div
      className="reports-content-container"
      style={{ display: "flex", flexDirection: "column", gap: 18 }}
    >
      {/* AUDIT SUB-HEADER + FILTERS + EXPORT CONTROLS */}
      <div
        style={{
          background: "#ffffff",
          border: "1px solid #e0e8e4",
          borderRadius: 12,
          padding: "16px 20px",
          display: "flex",
          flexDirection: "column",
          gap: 14,
          boxShadow: "0 2px 8px rgba(7, 85, 68, 0.03)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: "#064e3b" }}>
                Monthly Workforce Attendance &amp; Field Coverage Audit
              </h3>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  fontSize: 11,
                  fontWeight: 700,
                  padding: "2px 9px",
                  borderRadius: 999,
                  background: "#ecfdf5",
                  color: "#065f46",
                  border: "1px solid #a7f3d0",
                }}
              >
                <ShieldCheck size={12} /> HR, Admin &amp; NSM Only
              </span>
            </div>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "#64748b" }}>
              Evaluates field attendance and outlet visit attainment against each staff member&apos;s
              assigned Work Schedule days ({monthBounds.label} · Default fallback: BA{" "}
              {monthBounds.baWorkingDays}d Mon–Sun · Mgr/VSR {monthBounds.workingDays}d Mon–Sat).
            </p>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="report-print-btn"
              onClick={handleDownloadExcel}
              disabled={filteredRows.length === 0}
              style={{
                background: "#ecfdf5",
                color: "#065f46",
                border: "1px solid #6ee7b7",
              }}
              title="Download multi-sheet Excel workbook (All filtered records + Detailed Visit History)"
            >
              <FileSpreadsheet size={15} />
              <span>Download Excel</span>
            </button>
            <button
              type="button"
              className="report-print-btn"
              onClick={handleDownloadPdf}
              disabled={filteredRows.length === 0}
              title="Generate print-ready executive PDF report (All filtered records)"
            >
              <FileText size={15} />
              <span>Download PDF</span>
            </button>
          </div>
        </div>

        {/* ROLE ALLOCATION BENCHMARK STRIP */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
            padding: "9px 12px",
            borderRadius: 9,
            background: "#f0fdf9",
            border: "1px solid #bbf7d0",
            fontSize: 12,
            color: "#065f46",
          }}
        >
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              fontWeight: 800,
              color: "#064e3b",
            }}
          >
            <Target size={14} /> Daily Allocation Benchmarks:
          </span>
          <span
            style={{
              padding: "2px 8px",
              borderRadius: 6,
              background: "#ffffff",
              border: "1px solid #a7f3d0",
              fontWeight: 600,
            }}
          >
            Brand Ambassadors (BA): <strong>1 outlet / day</strong> × assigned schedule days
          </span>
          <span
            style={{
              padding: "2px 8px",
              borderRadius: 6,
              background: "#ffffff",
              border: "1px solid #a7f3d0",
              fontWeight: 600,
            }}
          >
            Managers (TM / RSM / NSM): <strong>10 outlets / day</strong> × assigned schedule days
          </span>
          <span
            style={{
              padding: "2px 8px",
              borderRadius: 6,
              background: "#ffffff",
              border: "1px solid #a7f3d0",
              fontWeight: 600,
            }}
          >
            Van Sales Reps (VSR): <strong>Min 10 outlets / day</strong> × assigned schedule days
          </span>
          <span
            style={{
              padding: "2px 8px",
              borderRadius: 6,
              background: "#075544",
              color: "#ffffff",
              fontWeight: 700,
              fontSize: 11,
            }}
          >
            {kpis.customScheduledCount} custom scheduled · {kpis.defaultScheduledCount} daily default
          </span>
        </div>

        {/* SEARCHABLE FILTER BAR + DATE RANGE */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 10,
            alignItems: "center",
          }}
        >
          <div style={{ flex: "1 1 185px", minWidth: 175 }}>
            <SearchableSelect
              value={selectedMonth}
              onChange={handleMonthChange}
              icon={<Calendar size={14} />}
              placeholder="Select Month"
              searchPlaceholder="Search month (e.g. Nov 2026)..."
              allOptionValue=""
              ariaLabel="Filter by month"
              options={monthOptions}
            />
          </div>

          <div
            style={{
              flex: "1.5 1 285px",
              minWidth: 270,
              display: "flex",
              alignItems: "center",
              gap: 6,
              height: 40,
              padding: "0 10px",
              borderRadius: 8,
              boxSizing: "border-box",
              border:
                selectedMonth === "custom" ? "1px solid #075544" : "1px solid #e2e8f0",
              background: selectedMonth === "custom" ? "#f0fdf9" : "#ffffff",
            }}
            title="Filter by custom start and end date"
          >
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                if (!e.target.value) return;
                setSelectedMonth("custom");
                setStartDate(e.target.value);
              }}
              aria-label="Start date"
              style={{
                border: "none",
                background: "transparent",
                fontSize: 12.5,
                fontWeight: 600,
                color: "#0f172a",
                outline: "none",
                flex: 1,
                minWidth: 112,
              }}
            />
            <span style={{ fontSize: 11.5, color: "#64748b", flexShrink: 0 }}>to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                if (!e.target.value) return;
                setSelectedMonth("custom");
                setEndDate(e.target.value);
              }}
              aria-label="End date"
              style={{
                border: "none",
                background: "transparent",
                fontSize: 12.5,
                fontWeight: 600,
                color: "#0f172a",
                outline: "none",
                flex: 1,
                minWidth: 112,
              }}
            />
          </div>

          <div style={{ flex: "1 1 175px", minWidth: 165 }}>
            <SearchableSelect
              value={roleFilter}
              onChange={(val) => {
                setRoleFilter(val);
                setRepFilter("all");
              }}
              icon={<Users size={14} />}
              placeholder="All Roles"
              searchPlaceholder="Search role..."
              ariaLabel="Filter by role"
              options={[{ value: "all", label: "All Roles" }, ...roleOptions]}
            />
          </div>

          <div style={{ flex: "1 1 175px", minWidth: 165 }}>
            <SearchableSelect
              value={regionFilter}
              onChange={(val) => {
                setRegionFilter(val);
                setRepFilter("all");
              }}
              icon={<MapPin size={14} />}
              placeholder="All Regions"
              searchPlaceholder="Search region..."
              ariaLabel="Filter by region"
              options={[
                { value: "all", label: "All Regions" },
                ...regionOptions.map((r) => ({ value: r, label: r })),
              ]}
            />
          </div>

          <div style={{ flex: "1 1 185px", minWidth: 175 }}>
            <SearchableSelect
              value={scheduleFilter}
              onChange={(val) => {
                setScheduleFilter(val);
                setRepFilter("all");
              }}
              icon={<CalendarCheck size={14} />}
              placeholder="All Schedules"
              searchPlaceholder="Search work schedule..."
              ariaLabel="Filter by work schedule"
              options={scheduleFilterOptions}
            />
          </div>

          <div style={{ flex: "1 1 185px", minWidth: 175 }}>
            <SearchableSelect
              value={repFilter}
              onChange={setRepFilter}
              icon={<UserCheck size={14} />}
              placeholder="All Active Staff"
              searchPlaceholder="Search staff by name or role..."
              ariaLabel="Filter by sales representative or staff"
              options={[{ value: "all", label: "All Active Staff" }, ...repOptions]}
            />
          </div>
        </div>

        {/* QUICK COMPLIANCE STATUS PILLS */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            {(
              [
                { id: "all", label: `All Active Staff (${statusCounts.all})` },
                { id: "on_target", label: `On Target ≥80% (${statusCounts.onTarget})` },
                { id: "below_target", label: `Below Target (${statusCounts.belowTarget})` },
                { id: "zero", label: `Zero Activity (${statusCounts.zero})` },
              ] as const
            ).map((pill) => {
              const isSelected = statusFilter === pill.id && (pill.id !== "all" || showTableRows);
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => {
                    setStatusFilter(pill.id);
                    setHasRequestedTable(true);
                  }}
                  style={{
                    padding: "5px 12px",
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                    border: isSelected ? "1px solid #075544" : "1px solid #e2e8f0",
                    background: isSelected ? "#075544" : "#f8fafc",
                    color: isSelected ? "#ffffff" : "#475569",
                  }}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            {(hasActiveFilters || hasRequestedTable) && (
              <button
                type="button"
                onClick={handleResetFilters}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "4px 10px",
                  borderRadius: 6,
                  border: "1px solid #fecaca",
                  background: "#fef2f2",
                  color: "#dc2626",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <RotateCcw size={12} /> Reset Filters
              </button>
            )}
            <span style={{ fontSize: 12, color: "#64748b" }}>
              Click any staff row to inspect their individual {monthBounds.label} logs.
            </span>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            padding: "12px 16px",
            borderRadius: 10,
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#991b1b",
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <AlertCircle size={16} />
            {error}
          </span>
          <button
            type="button"
            onClick={() => void loadReportData()}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "5px 10px",
              borderRadius: 6,
              border: "1px solid #fca5a5",
              background: "#ffffff",
              color: "#991b1b",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <RefreshCw size={12} /> Retry
          </button>
        </div>
      )}

      {visibleLoading ? (
        <LogoLoader
          variant="page"
          message={`Compiling ${monthBounds.label} attendance & visits audit`}
          hint="Evaluating active staff visits against daily role allocations"
        />
      ) : (
        <>
          {/* 4 EXECUTIVE KPI CARDS */}
          <div className="report-kpi-strip">
            <div className="report-kpi-item">
              <span className="rkpi-label">Active Staff Reporting</span>
              <strong className="rkpi-value">
                {kpis.reportingStaff} / {kpis.totalStaff}
              </strong>
              <div className="rkpi-footer">
                <Users size={13} />
                <span>
                  {kpis.participationPct}% active · {kpis.zeroActivityStaff} zero logs
                </span>
              </div>
            </div>

            <div className="report-kpi-item">
              <span className="rkpi-label">Monthly Quota Attainment</span>
              <strong className="rkpi-value">{kpis.overallQuotaPct}%</strong>
              <div className="rkpi-footer">
                <Target size={13} />
                <span>
                  {kpis.fieldActualLogs.toLocaleString()} /{" "}
                  {kpis.totalAllocatedTarget.toLocaleString()} allocated visits
                </span>
              </div>
            </div>

            <div className="report-kpi-item">
              <span className="rkpi-label">Total Monthly Logs</span>
              <strong className="rkpi-value">{kpis.totalLogs.toLocaleString()}</strong>
              <div className="rkpi-footer">
                <CalendarCheck size={13} />
                <span>
                  {kpis.totalAttendance} Attendance · {kpis.totalOutletVisits} Outlet Visits
                </span>
              </div>
            </div>

            <div className="report-kpi-item">
              <span className="rkpi-label">GPS &amp; Photo Verification</span>
              <strong className="rkpi-value">{kpis.gpsRate}% GPS</strong>
              <div className="rkpi-footer">
                <Camera size={13} />
                <span>{kpis.totalPhotos.toLocaleString()} photo proofs verified</span>
              </div>
            </div>
          </div>

          {/* STAFF MONTHLY SUMMARY TABLE */}
          <div className="report-card full-span">
            <div className="rcard-head">
              <h3>
                <UserCheck size={16} /> Active Staff Coverage &amp; Quota Summary (
                {filteredRows.length})
              </h3>
              <span className="rcard-meta">
                {monthBounds.label} · {kpis.staffOnTargetCount}/{kpis.fieldStaffCount} field staff
                on target
              </span>
            </div>

            <div className="rcard-body" style={{ overflowX: "auto" }}>
              <table className="report-data-table" style={{ minWidth: 1020 }}>
                <thead>
                  <tr>
                    <th style={{ width: 28 }} />
                    <th>
                      <button
                        type="button"
                        onClick={() => handleToggleSort("name")}
                        style={{
                          all: "unset",
                          cursor: "pointer",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                        title="Sort by staff name"
                      >
                        Staff Member <ArrowUpDown size={11} />
                      </button>
                    </th>
                    <th>Role &amp; Region</th>
                    <th>Daily Quota</th>
                    <th>
                      <button
                        type="button"
                        onClick={() => handleToggleSort("quota")}
                        style={{
                          all: "unset",
                          cursor: "pointer",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                        title="Sort by quota attainment"
                      >
                        Quota Attainment <ArrowUpDown size={11} />
                      </button>
                    </th>
                    <th className="num-col">
                      <button
                        type="button"
                        onClick={() => handleToggleSort("pace")}
                        style={{
                          all: "unset",
                          cursor: "pointer",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                        title="Sort by daily pace"
                      >
                        Daily Pace <ArrowUpDown size={11} />
                      </button>
                    </th>
                    <th className="num-col">Days Met Quota</th>
                    <th className="num-col">
                      <button
                        type="button"
                        onClick={() => handleToggleSort("activeDays")}
                        style={{
                          all: "unset",
                          cursor: "pointer",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                        title="Sort by active days"
                      >
                        Active Days <ArrowUpDown size={11} />
                      </button>
                    </th>
                    <th className="num-col">Att / Visits</th>
                    <th className="num-col">GPS / Photos</th>
                    <th className="num-col">Last Activity</th>
                  </tr>
                </thead>
                <tbody>
                  {!showTableRows ? (
                    <tr>
                      <td
                        colSpan={11}
                        style={{ textAlign: "center", padding: "44px 20px" }}
                      >
                        <div
                          style={{
                            display: "inline-flex",
                            flexDirection: "column",
                            alignItems: "center",
                            gap: 8,
                            maxWidth: 480,
                          }}
                        >
                          <div
                            style={{
                              width: 44,
                              height: 44,
                              borderRadius: 12,
                              background: "#f1f5f9",
                              color: "#64748b",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <Filter size={20} />
                          </div>
                          <strong style={{ fontSize: 14.5, color: "#0f172a" }}>
                            Select a filter to view staff coverage &amp; quota records
                          </strong>
                          <span style={{ fontSize: 12.5, color: "#64748b", lineHeight: 1.5 }}>
                            Choose a <strong>Month</strong>, <strong>Date Range</strong>, <strong>Role</strong>, <strong>Region</strong>, <strong>Work Schedule</strong>, <strong>Staff Member</strong>, or click any status pill above to display matching audit rows.
                          </span>
                          {filteredRows.length > 0 && (
                            <span
                              style={{
                                display: "inline-block",
                                marginTop: 4,
                                padding: "4px 11px",
                                borderRadius: 999,
                                fontSize: 11.5,
                                fontWeight: 700,
                                background: "#ecfdf5",
                                color: "#065f46",
                                border: "1px solid #a7f3d0",
                              }}
                            >
                              {filteredRows.length} staff record{filteredRows.length === 1 ? "" : "s"} available for {monthBounds.label}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : paginatedRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={11}
                        style={{ textAlign: "center", padding: "28px", color: "#64748b" }}
                      >
                        No active staff matched your selected filters for {monthBounds.label}.
                      </td>
                    </tr>
                  ) : (
                    paginatedRows.map((row) => {
                      const isExpanded = expandedStaffId === row.staffId;
                      const isExempt = row.policy.tier === "exempt";
                      const meetsPace =
                        !isExempt && row.avgPerActiveDay >= row.policy.dailyQuota;
                      return (
                        <Fragment key={row.staffId}>
                          <tr
                            onClick={() =>
                              setExpandedStaffId((prev) =>
                                prev === row.staffId ? null : row.staffId
                              )
                            }
                            style={{ cursor: "pointer" }}
                          >
                            <td style={{ color: "#64748b" }}>
                              {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                            </td>
                            <td>
                              <strong>{row.name}</strong>
                              <span className="table-sub">{row.email}</span>
                            </td>
                            <td>
                              <strong>{row.roleLabel}</strong>
                              <span className="table-sub">{row.region}</span>
                              <span
                                style={{
                                  display: "inline-block",
                                  marginTop: 3,
                                  fontSize: 10.5,
                                  fontWeight: 600,
                                  padding: "1px 6px",
                                  borderRadius: 5,
                                  background: row.isCustomSchedule ? "#ecfdf5" : "#f1f5f9",
                                  color: row.isCustomSchedule ? "#065f46" : "#64748b",
                                  border: row.isCustomSchedule
                                    ? "1px solid #a7f3d0"
                                    : "1px solid #e2e8f0",
                                }}
                                title={row.scheduleName}
                              >
                                {row.scheduleName}
                              </span>
                            </td>
                            <td>
                              <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 3 }}>
                                <span
                                  style={{
                                    display: "inline-block",
                                    padding: "2px 8px",
                                    borderRadius: 6,
                                    fontSize: 11.5,
                                    fontWeight: 700,
                                    background: isExempt ? "#f1f5f9" : "#ecfdf5",
                                    color: isExempt ? "#64748b" : "#065f46",
                                    border: isExempt
                                      ? "1px solid #e2e8f0"
                                      : "1px solid #a7f3d0",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {row.policy.label}
                                </span>
                                {!isExempt && (
                                  <span style={{ fontSize: 10.5, color: "#64748b", whiteSpace: "nowrap" }}>
                                    {row.workingDays} sched. d · {row.monthlyTarget} target
                                  </span>
                                )}
                              </div>
                            </td>
                            <td style={{ minWidth: 165 }}>
                              {isExempt ? (
                                <span style={{ fontSize: 12, color: "#64748b" }}>
                                  Exempt ({row.totalLogs} logs)
                                </span>
                              ) : (
                                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                                  <div
                                    style={{
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "space-between",
                                      gap: 8,
                                    }}
                                  >
                                    <span
                                      className={`rep-collect-badge ${
                                        row.quotaAttainmentPct >= 80
                                          ? "good"
                                          : row.quotaAttainmentPct >= 40
                                          ? "avg"
                                          : "poor"
                                      }`}
                                    >
                                      {row.quotaAttainmentPct}%
                                    </span>
                                    <span style={{ fontSize: 11.5, color: "#475569", fontWeight: 600 }}>
                                      {row.uniqueQualifiedCount} / {row.monthlyTarget}
                                    </span>
                                  </div>
                                  <div
                                    style={{
                                      height: 5,
                                      borderRadius: 999,
                                      background: "#e2e8f0",
                                      overflow: "hidden",
                                    }}
                                  >
                                    <div
                                      style={{
                                        height: "100%",
                                        width: `${Math.min(100, row.quotaAttainmentPct)}%`,
                                        borderRadius: 999,
                                        background:
                                          row.quotaAttainmentPct >= 80
                                            ? "#059669"
                                            : row.quotaAttainmentPct >= 40
                                            ? "#d97706"
                                            : "#dc2626",
                                        transition: "width 0.3s ease",
                                      }}
                                    />
                                  </div>
                                </div>
                              )}
                            </td>
                            <td className="num-col">
                              <strong
                                style={{
                                  color: isExempt
                                    ? "#475569"
                                    : meetsPace
                                    ? "#059669"
                                    : row.avgPerActiveDay > 0
                                    ? "#b45309"
                                    : "#94a3b8",
                                }}
                              >
                                {row.avgPerActiveDay}/d
                              </strong>
                            </td>
                            <td className="num-col" style={{ fontSize: 12.5 }}>
                              {isExempt ? (
                                <span style={{ color: "#94a3b8" }}>—</span>
                              ) : (
                                <span>
                                  <strong>{row.daysMetDailyQuota}</strong> / {row.workingDays}d
                                </span>
                              )}
                            </td>
                            <td className="num-col" style={{ fontSize: 12.5 }}>
                              <span>
                                {row.activeDays}/{row.workingDays}d
                              </span>
                              <span
                                style={{
                                  display: "block",
                                  fontSize: 11,
                                  color: "#64748b",
                                }}
                              >
                                {row.attendanceRatePct}% · {formatHoursMinutes(row.totalMinutes)}
                              </span>
                            </td>
                            <td className="num-col" style={{ fontSize: 12.5 }}>
                              <span>{row.attendanceCount}</span>
                              <span style={{ color: "#94a3b8" }}> / </span>
                              <strong>{row.outletVisitCount}</strong>
                            </td>
                            <td className="num-col">
                              <span style={{ fontSize: 12 }}>
                                {row.gpsPct}% · {row.photoCount} 📷
                              </span>
                            </td>
                            <td className="num-col" style={{ fontSize: 12, color: "#475569" }}>
                              {row.lastActivityDate || "No activity"}
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr>
                              <td
                                colSpan={11}
                                style={{
                                  background: "#f8fafc",
                                  padding: "12px 18px",
                                  borderBottom: "1px solid #e2e8f0",
                                }}
                              >
                                {row.logs.length === 0 ? (
                                  <div style={{ fontSize: 12.5, color: "#64748b" }}>
                                    No attendance or outlet trade visits logged by{" "}
                                    <strong>{row.name}</strong> in {monthBounds.label}.
                                  </div>
                                ) : (
                                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                                    <div
                                      style={{
                                        fontSize: 12,
                                        fontWeight: 700,
                                        color: "#064e3b",
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "space-between",
                                        flexWrap: "wrap",
                                        gap: 8,
                                      }}
                                    >
                                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                        <CheckCircle2 size={14} />
                                        {row.name}&apos;s {monthBounds.label} History (
                                        {row.logs.length} records)
                                      </span>
                                      {!isExempt && (
                                        <span style={{ fontSize: 11.5, color: "#475569", fontWeight: 600 }}>
                                          <Clock size={12} style={{ verticalAlign: "middle", marginRight: 4 }} />
                                          Allocation: {row.policy.label} · Target: {row.monthlyTarget} visits
                                        </span>
                                      )}
                                    </div>
                                    <div style={{ overflowX: "auto" }}>
                                      <table
                                        style={{
                                          width: "100%",
                                          borderCollapse: "collapse",
                                          fontSize: 12,
                                          background: "#ffffff",
                                          borderRadius: 8,
                                          overflow: "hidden",
                                          border: "1px solid #e2e8f0",
                                        }}
                                      >
                                        <thead>
                                          <tr style={{ background: "#f1f5f9", color: "#475569" }}>
                                            <th style={{ padding: "6px 10px", textAlign: "left" }}>Date</th>
                                            <th style={{ padding: "6px 10px", textAlign: "left" }}>Type</th>
                                            <th style={{ padding: "6px 10px", textAlign: "left" }}>Outlet / Station</th>
                                            <th style={{ padding: "6px 10px", textAlign: "left" }}>Time</th>
                                            <th style={{ padding: "6px 10px", textAlign: "left" }}>Duration</th>
                                            <th style={{ padding: "6px 10px", textAlign: "left" }}>Outcome</th>
                                            <th style={{ padding: "6px 10px", textAlign: "left" }}>Status</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {row.logs.map((log) => (
                                            <tr
                                              key={log.id}
                                              style={{ borderTop: "1px solid #f1f5f9" }}
                                            >
                                              <td style={{ padding: "6px 10px" }}>{log.date}</td>
                                              <td style={{ padding: "6px 10px" }}>
                                                <span
                                                  style={{
                                                    display: "inline-flex",
                                                    alignItems: "center",
                                                    gap: 4,
                                                    padding: "2px 8px",
                                                    borderRadius: 999,
                                                    fontSize: 11,
                                                    fontWeight: 600,
                                                    background:
                                                      log.type === "attendance"
                                                        ? "#eff6ff"
                                                        : "#ecfdf5",
                                                    color:
                                                      log.type === "attendance"
                                                        ? "#1d4ed8"
                                                        : "#065f46",
                                                  }}
                                                >
                                                  {log.type === "attendance" ? (
                                                    <CalendarCheck size={11} />
                                                  ) : (
                                                    <Store size={11} />
                                                  )}
                                                  {log.type === "attendance"
                                                    ? "Daily Attendance"
                                                    : "Outlet Visit"}
                                                </span>
                                              </td>
                                              <td style={{ padding: "6px 10px", fontWeight: 600 }}>
                                                {log.outlet}
                                              </td>
                                              <td style={{ padding: "6px 10px" }}>{log.time}</td>
                                              <td style={{ padding: "6px 10px" }}>{log.duration}</td>
                                              <td style={{ padding: "6px 10px" }}>{log.outcome}</td>
                                              <td style={{ padding: "6px 10px" }}>{log.status}</td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* MODERN PAGINATION FOOTER */}
            {showTableRows && filteredRows.length > 0 && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 12,
                  padding: "12px 18px",
                  borderTop: "1px solid #f1f5f9",
                  background: "#fafcfb",
                  borderBottomLeftRadius: 12,
                  borderBottomRightRadius: 12,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    flexWrap: "wrap",
                    fontSize: 12.5,
                    color: "#475569",
                  }}
                >
                  <span>
                    Showing <strong>{startIndex + 1}</strong>–<strong>{endIndex}</strong> of{" "}
                    <strong>{filteredRows.length}</strong> active staff
                  </span>
                  <label
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      fontSize: 12,
                      color: "#64748b",
                    }}
                  >
                    <span>Rows:</span>
                    <select
                      value={pageSize}
                      onChange={(e) => setPageSize(Number(e.target.value))}
                      aria-label="Rows per page"
                      style={{
                        height: 30,
                        padding: "0 8px",
                        borderRadius: 6,
                        border: "1px solid #cbd5e1",
                        background: "#ffffff",
                        fontSize: 12,
                        fontWeight: 600,
                        color: "#0f172a",
                        cursor: "pointer",
                      }}
                    >
                      <option value={10}>10</option>
                      <option value={15}>15</option>
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                    </select>
                  </label>
                </div>

                <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <button
                    type="button"
                    onClick={() => setCurrentPage(1)}
                    disabled={safePage <= 1}
                    aria-label="First page"
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 7,
                      border: "1px solid #e2e8f0",
                      background: "#ffffff",
                      color: safePage <= 1 ? "#cbd5e1" : "#334155",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: safePage <= 1 ? "not-allowed" : "pointer",
                    }}
                  >
                    <ChevronsLeft size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={safePage <= 1}
                    aria-label="Previous page"
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 7,
                      border: "1px solid #e2e8f0",
                      background: "#ffffff",
                      color: safePage <= 1 ? "#cbd5e1" : "#334155",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: safePage <= 1 ? "not-allowed" : "pointer",
                    }}
                  >
                    <ChevronLeft size={14} />
                  </button>

                  {paginationItems.map((item, idx) =>
                    item === "ellipsis" ? (
                      <span
                        key={`ellipsis-${idx}`}
                        style={{
                          padding: "0 6px",
                          fontSize: 12,
                          color: "#94a3b8",
                          userSelect: "none",
                        }}
                      >
                        …
                      </span>
                    ) : (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setCurrentPage(item)}
                        aria-current={item === safePage ? "page" : undefined}
                        style={{
                          minWidth: 30,
                          height: 30,
                          padding: "0 8px",
                          borderRadius: 7,
                          border:
                            item === safePage ? "1px solid #075544" : "1px solid #e2e8f0",
                          background: item === safePage ? "#075544" : "#ffffff",
                          color: item === safePage ? "#ffffff" : "#334155",
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        {item}
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safePage >= totalPages}
                    aria-label="Next page"
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 7,
                      border: "1px solid #e2e8f0",
                      background: "#ffffff",
                      color: safePage >= totalPages ? "#cbd5e1" : "#334155",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: safePage >= totalPages ? "not-allowed" : "pointer",
                    }}
                  >
                    <ChevronRight size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentPage(totalPages)}
                    disabled={safePage >= totalPages}
                    aria-label="Last page"
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 7,
                      border: "1px solid #e2e8f0",
                      background: "#ffffff",
                      color: safePage >= totalPages ? "#cbd5e1" : "#334155",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: safePage >= totalPages ? "not-allowed" : "pointer",
                    }}
                  >
                    <ChevronsRight size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
