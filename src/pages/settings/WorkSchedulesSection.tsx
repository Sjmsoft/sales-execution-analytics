import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpDown,
  Calendar,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  Edit3,
  Filter,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import {
  CHANNEL_OPTIONS,
  DAY_OPTIONS,
  assignStaffWorkSchedule,
  canManageWorkSchedules,
  computeWorkScheduleProgress,
  countScheduledDaysInRange,
  createWorkSchedule,
  deleteWorkSchedule,
  formatWorkingDaysShort,
  getWorkSchedules,
  toLocalYmd,
  updateWorkSchedule,
  type WorkSchedule,
} from "../../services/workScheduleService";
import {
  loadUserAccounts,
  type UserAccount,
} from "../../services/userManagementService";
import { getVisits, type VisitRecord } from "../../services/visitsService";
import { formatRoleName } from "../../services/messagingService";

function getMonthOptions(): { value: string; label: string }[] {
  const opts: { value: string; label: string }[] = [];
  const now = new Date();
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const label = d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    opts.push({ value: val, label });
  }
  return opts;
}

function getMonthBounds(monthKey: string): {
  start: string;
  end: string;
  effectiveMtdEnd: string;
  label: string;
  isCurrentMonth: boolean;
} {
  const [yStr, mStr] = monthKey.split("-");
  const now = new Date();
  const year = Number(yStr) || now.getFullYear();
  const monthIdx = Math.max(0, Math.min(11, (Number(mStr) || now.getMonth() + 1) - 1));
  const first = new Date(year, monthIdx, 1);
  const last = new Date(year, monthIdx + 1, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const isCurrentMonth =
    year === today.getFullYear() && monthIdx === today.getMonth();
  const mtdEnd = last > today && first <= today ? today : last;
  return {
    start: toLocalYmd(first),
    end: toLocalYmd(last),
    effectiveMtdEnd: toLocalYmd(mtdEnd),
    label: first.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
    isCurrentMonth,
  };
}

function csvCell(val: string | number | null | undefined): string {
  const s = String(val ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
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

export function WorkSchedulesSection() {
  const { staff, role } = useAuth();
  const canManage = useMemo(() => canManageWorkSchedules(staff, role), [staff, role]);

  const monthOptions = useMemo(() => getMonthOptions(), []);
  const [selectedMonth, setSelectedMonth] = useState<string>(
    () => monthOptions[0]?.value || ""
  );
  const [progressMode, setProgressMode] = useState<"full" | "mtd">("full");

  const monthMeta = useMemo(
    () => getMonthBounds(selectedMonth),
    [selectedMonth]
  );

  const [schedules, setSchedules] = useState<WorkSchedule[]>([]);
  const [staffList, setStaffList] = useState<UserAccount[]>([]);
  const [monthVisits, setMonthVisits] = useState<VisitRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Add / Edit schedule template modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<WorkSchedule | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [channel, setChannel] = useState<string>("ONT");
  const [workingDays, setWorkingDays] = useState<number[]>([5, 6, 0]);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  // Staff Roster filters, sorting, pagination & multi-select bulk assignment
  const [searchQuery, setSearchQuery] = useState("");
  const [scheduleFilter, setScheduleFilter] = useState<string>("");
  const [roleFilter, setRoleFilter] = useState<string>("");
  const [regionFilter, setRegionFilter] = useState<string>("");
  const [sortBy, setSortBy] = useState<"name" | "daysDone" | "balance">("name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [selectedStaffIds, setSelectedStaffIds] = useState<Set<string>>(new Set());
  const [bulkTargetScheduleId, setBulkTargetScheduleId] = useState<string>("");
  const [bulkAssigning, setBulkAssigning] = useState(false);
  const [inlineSavingId, setInlineSavingId] = useState<string | null>(null);

  // Bulk Assign Modal (triggered from a specific Schedule Card)
  const [assignModalSchedule, setAssignModalSchedule] = useState<WorkSchedule | null>(null);
  const [assignModalSearch, setAssignModalSearch] = useState("");
  const [assignModalRole, setAssignModalRole] = useState("all");
  const [assignModalRegion, setAssignModalRegion] = useState("all");
  const [assignModalSelected, setAssignModalSelected] = useState<Set<string>>(new Set());
  const [assignModalSaving, setAssignModalSaving] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [list, users, visits] = await Promise.all([
        getWorkSchedules(),
        loadUserAccounts().catch(() => [] as UserAccount[]),
        getVisits(monthMeta.start, monthMeta.end).catch(() => [] as VisitRecord[]),
      ]);
      setSchedules(list);
      setStaffList(users.filter((u) => u.is_active !== false));
      setMonthVisits(visits);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load work schedules.");
    } finally {
      setLoading(false);
    }
  }, [monthMeta.start, monthMeta.end]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getWorkSchedules(),
      loadUserAccounts().catch(() => [] as UserAccount[]),
      getVisits(monthMeta.start, monthMeta.end).catch(() => [] as VisitRecord[]),
    ])
      .then(([list, users, visits]) => {
        if (cancelled) return;
        setSchedules(list);
        setStaffList(users.filter((u) => u.is_active !== false));
        setMonthVisits(visits);
        setError("");
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Unable to load work schedules.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [monthMeta.start, monthMeta.end]);

  const scheduleById = useMemo(() => {
    const map = new Map<string, WorkSchedule>();
    schedules.forEach((s) => map.set(s.id, s));
    return map;
  }, [schedules]);

  const assignedCounts = useMemo(() => {
    const map = new Map<string, number>();
    staffList.forEach((u) => {
      if (u.work_schedule_id) {
        map.set(u.work_schedule_id, (map.get(u.work_schedule_id) || 0) + 1);
      }
    });
    return map;
  }, [staffList]);

  // Pre-compute visits by staff for selected month
  const visitsByStaff = useMemo(() => {
    const byId = new Map<string, Set<string>>();
    const byName = new Map<string, Set<string>>();
    const endCutoff =
      progressMode === "mtd" ? monthMeta.effectiveMtdEnd : monthMeta.end;
    monthVisits.forEach((v) => {
      if (!v.date || v.date < monthMeta.start || v.date > endCutoff) return;
      if (v.staffId) {
        const s = byId.get(v.staffId) || new Set<string>();
        s.add(v.date);
        byId.set(v.staffId, s);
      }
      const nk = (v.staff || "").trim().toLowerCase();
      if (nk) {
        const s = byName.get(nk) || new Set<string>();
        s.add(v.date);
        byName.set(nk, s);
      }
    });
    return { byId, byName };
  }, [monthVisits, monthMeta.start, monthMeta.end, monthMeta.effectiveMtdEnd, progressMode]);

  const effectivePeriodEnd =
    progressMode === "mtd" ? monthMeta.effectiveMtdEnd : monthMeta.end;

  const staffProgressRows = useMemo(() => {
    return staffList.map((u) => {
      const sched = u.work_schedule_id ? scheduleById.get(u.work_schedule_id) ?? null : null;
      const dates = new Set<string>();
      visitsByStaff.byId.get(u.id)?.forEach((d) => dates.add(d));
      visitsByStaff.byName
        .get((u.name || "").trim().toLowerCase())
        ?.forEach((d) => dates.add(d));

      const progress = computeWorkScheduleProgress({
        schedule: sched,
        roleKey: u.role_key,
        startIso: monthMeta.start,
        endIso: effectivePeriodEnd,
        activeWorkDates: dates,
        periodLabel: monthMeta.label,
      });

      return {
        user: u,
        schedule: sched,
        roleLabel: formatRoleName(u.role_key),
        progress,
      };
    });
  }, [staffList, scheduleById, visitsByStaff, monthMeta.start, effectivePeriodEnd, monthMeta.label]);

  const roleOptions = useMemo(() => {
    const map = new Map<string, string>();
    staffList.forEach((u) => map.set(u.role_key, formatRoleName(u.role_key)));
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [staffList]);

  const regionOptions = useMemo(() => {
    const set = new Set<string>();
    staffList.forEach((u) => {
      if (u.region) set.add(u.region);
    });
    return Array.from(set).sort();
  }, [staffList]);

  const hasActiveFilters =
    searchQuery.trim() !== "" ||
    scheduleFilter !== "" ||
    roleFilter !== "" ||
    regionFilter !== "";

  function handleResetFilters() {
    setSearchQuery("");
    setScheduleFilter("");
    setRoleFilter("");
    setRegionFilter("");
    setSelectedStaffIds(new Set());
    setCurrentPage(1);
  }

  function handleToggleSort(col: "name" | "daysDone" | "balance") {
    setCurrentPage(1);
    if (sortBy === col) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortDir(col === "name" ? "asc" : "desc");
    }
  }

  const filteredStaffRows = useMemo(() => {
    if (!hasActiveFilters) return [];
    const q = searchQuery.trim().toLowerCase();
    const filtered = staffProgressRows.filter(({ user, schedule, roleLabel }) => {
      if (scheduleFilter === "unassigned" && user.work_schedule_id) return false;
      if (
        scheduleFilter !== "" &&
        scheduleFilter !== "all" &&
        scheduleFilter !== "unassigned" &&
        user.work_schedule_id !== scheduleFilter
      ) {
        return false;
      }
      if (roleFilter !== "" && roleFilter !== "all" && user.role_key !== roleFilter) return false;
      if (regionFilter !== "" && regionFilter !== "all" && user.region !== regionFilter) return false;
      if (q) {
        const hay = `${user.name} ${user.email} ${user.region} ${roleLabel} ${schedule?.name || "daily default"}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const mult = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortBy === "daysDone") {
        return (
          mult * (a.progress.daysDone - b.progress.daysDone) ||
          a.user.name.localeCompare(b.user.name)
        );
      }
      if (sortBy === "balance") {
        return (
          mult * (a.progress.balanceDays - b.progress.balanceDays) ||
          a.user.name.localeCompare(b.user.name)
        );
      }
      return mult * a.user.name.localeCompare(b.user.name);
    });
  }, [hasActiveFilters, staffProgressRows, searchQuery, scheduleFilter, roleFilter, regionFilter, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredStaffRows.length / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, filteredStaffRows.length);
  const paginatedStaffRows = useMemo(
    () => filteredStaffRows.slice(startIndex, endIndex),
    [filteredStaffRows, startIndex, endIndex]
  );
  const paginationItems = useMemo(
    () => buildPaginationItems(safePage, totalPages),
    [safePage, totalPages]
  );

  const summaryStats = useMemo(() => {
    const activeSchedulesCount = schedules.filter((s) => s.is_active !== false).length;
    const customScheduledCount = staffList.filter((u) => Boolean(u.work_schedule_id)).length;
    const defaultDailyCount = staffList.length - customScheduledCount;
    return {
      activeSchedulesCount,
      totalStaff: staffList.length,
      customScheduledCount,
      defaultDailyCount,
    };
  }, [schedules, staffList]);

  // Bulk Assign Modal live change delta
  const assignModalDelta = useMemo(() => {
    if (!assignModalSchedule) return { toAssign: [] as string[], toUnassign: [] as string[] };
    const schedId = assignModalSchedule.id;
    const toAssign = staffList
      .filter((u) => assignModalSelected.has(u.id) && u.work_schedule_id !== schedId)
      .map((u) => u.id);
    const toUnassign = staffList
      .filter((u) => !assignModalSelected.has(u.id) && u.work_schedule_id === schedId)
      .map((u) => u.id);
    return { toAssign, toUnassign };
  }, [assignModalSchedule, staffList, assignModalSelected]);

  function flashSuccess(msg: string) {
    setSuccessMsg(msg);
    window.setTimeout(() => setSuccessMsg(""), 5000);
  }

  function openCreateModal() {
    if (!canManage) return;
    setEditing(null);
    setName("");
    setDescription("");
    setChannel("ONT");
    setWorkingDays([5, 6, 0]);
    setIsActive(true);
    setError("");
    setModalOpen(true);
  }

  function openEditModal(sched: WorkSchedule) {
    if (!canManage) return;
    setEditing(sched);
    setName(sched.name);
    setDescription(sched.description || "");
    setChannel(sched.channel || "All");
    setWorkingDays([...sched.working_days]);
    setIsActive(sched.is_active !== false);
    setError("");
    setModalOpen(true);
  }

  function openAssignModal(sched: WorkSchedule) {
    if (!canManage) return;
    setAssignModalSchedule(sched);
    setAssignModalSearch("");
    setAssignModalRole("all");
    setAssignModalRegion("all");
    const currentlyAssigned = new Set<string>(
      staffList.filter((u) => u.work_schedule_id === sched.id).map((u) => u.id)
    );
    setAssignModalSelected(currentlyAssigned);
    setError("");
  }

  function toggleDay(dayNum: number) {
    setWorkingDays((prev) =>
      prev.includes(dayNum) ? prev.filter((d) => d !== dayNum) : [...prev, dayNum]
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage) return;
    const cleanName = name.trim();
    if (!cleanName) {
      setError("Please enter a schedule name.");
      return;
    }
    if (workingDays.length === 0) {
      setError("Please select at least one working day.");
      return;
    }
    const duplicate = schedules.find(
      (s) =>
        s.name.trim().toLowerCase() === cleanName.toLowerCase() &&
        (!editing || s.id !== editing.id)
    );
    if (duplicate) {
      setError(`A work schedule named "${duplicate.name}" already exists. Please use a unique name.`);
      return;
    }

    setSaving(true);
    setError("");
    try {
      if (editing) {
        await updateWorkSchedule(editing.id, {
          name: cleanName,
          description: description.trim() || null,
          channel,
          working_days: workingDays,
          is_active: isActive,
        });
        flashSuccess(`Updated work schedule "${cleanName}".`);
      } else {
        await createWorkSchedule({
          name: cleanName,
          description: description.trim() || null,
          channel,
          working_days: workingDays,
          is_active: isActive,
        });
        flashSuccess(`Created work schedule "${cleanName}".`);
      }
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save work schedule.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(sched: WorkSchedule) {
    if (!canManage) return;
    const count = assignedCounts.get(sched.id) || 0;
    const msg =
      count > 0
        ? `Delete "${sched.name}"? ${count} staff member(s) currently assigned to this schedule will revert to the default daily schedule.`
        : `Delete work schedule "${sched.name}"?`;
    if (!window.confirm(msg)) return;
    setError("");
    try {
      await deleteWorkSchedule(sched.id);
      flashSuccess(`Deleted work schedule "${sched.name}".`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete work schedule.");
    }
  }

  async function handleInlineReassign(staffMember: UserAccount, nextScheduleId: string) {
    if (!canManage) return;
    const normalizedNext = nextScheduleId || null;
    if ((staffMember.work_schedule_id || null) === normalizedNext) return;
    setInlineSavingId(staffMember.id);
    setError("");
    try {
      const res = await assignStaffWorkSchedule(staffMember.id, normalizedNext);
      if (!res.success) {
        setError(res.message);
        return;
      }
      setStaffList((prev) =>
        prev.map((u) =>
          u.id === staffMember.id ? { ...u, work_schedule_id: normalizedNext } : u
        )
      );
      const targetName = normalizedNext
        ? scheduleById.get(normalizedNext)?.name || "selected schedule"
        : "Daily Schedule (Default)";
      flashSuccess(`Assigned ${staffMember.name} to ${targetName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reassign schedule.");
    } finally {
      setInlineSavingId(null);
    }
  }

  async function handleBulkAssignFromTable() {
    if (!canManage || selectedStaffIds.size === 0) return;
    const targetId = bulkTargetScheduleId || null;
    const ids = Array.from(selectedStaffIds);
    setBulkAssigning(true);
    setError("");
    try {
      const results = await Promise.all(
        ids.map((id) => assignStaffWorkSchedule(id, targetId))
      );
      const failures = results.filter((r) => !r.success);
      const successCount = results.length - failures.length;

      if (successCount > 0) {
        const succeededIds = new Set(ids.filter((_, idx) => results[idx].success));
        setStaffList((prev) =>
          prev.map((u) =>
            succeededIds.has(u.id) ? { ...u, work_schedule_id: targetId } : u
          )
        );
        setSelectedStaffIds(new Set());
        const targetLabel = targetId
          ? scheduleById.get(targetId)?.name || "selected schedule"
          : "Daily Schedule (Default)";
        flashSuccess(
          `Assigned ${successCount} staff member${successCount === 1 ? "" : "s"} to "${targetLabel}".`
        );
      }
      if (failures.length > 0) {
        setError(`${failures.length} assignment(s) failed: ${failures[0].message}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bulk assignment failed.");
    } finally {
      setBulkAssigning(false);
    }
  }

  const assignModalFilteredStaff = useMemo(() => {
    const q = assignModalSearch.trim().toLowerCase();
    return staffList
      .filter((u) => {
        if (assignModalRole !== "all" && u.role_key !== assignModalRole) return false;
        if (assignModalRegion !== "all" && u.region !== assignModalRegion) return false;
        if (q) {
          const schedName = u.work_schedule_id
            ? scheduleById.get(u.work_schedule_id)?.name || ""
            : "daily default";
          const hay = `${u.name} ${u.email} ${u.region} ${formatRoleName(u.role_key)} ${schedName}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [staffList, assignModalSearch, assignModalRole, assignModalRegion, scheduleById]);

  async function handleSaveAssignModal() {
    if (!canManage || !assignModalSchedule) return;
    const schedId = assignModalSchedule.id;
    const { toAssign, toUnassign } = assignModalDelta;

    if (toAssign.length === 0 && toUnassign.length === 0) {
      setAssignModalSchedule(null);
      return;
    }

    setAssignModalSaving(true);
    setError("");
    try {
      const ops = [
        ...toAssign.map((id) => ({ id, next: schedId as string | null })),
        ...toUnassign.map((id) => ({ id, next: null as string | null })),
      ];
      const results = await Promise.all(
        ops.map((op) => assignStaffWorkSchedule(op.id, op.next))
      );
      const failures = results.filter((r) => !r.success);
      const updates = new Map<string, string | null>();
      ops.forEach((op, idx) => {
        if (results[idx].success) updates.set(op.id, op.next);
      });

      if (updates.size > 0) {
        setStaffList((prev) =>
          prev.map((u) =>
            updates.has(u.id) ? { ...u, work_schedule_id: updates.get(u.id) ?? null } : u
          )
        );
        const parts: string[] = [];
        if (toAssign.length > 0) parts.push(`${toAssign.length} assigned`);
        if (toUnassign.length > 0) parts.push(`${toUnassign.length} moved to daily default`);
        flashSuccess(`Updated "${assignModalSchedule.name}": ${parts.join(", ")}.`);
      }

      if (failures.length > 0) {
        setError(`${failures.length} update(s) failed: ${failures[0].message}`);
      } else {
        setAssignModalSchedule(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save schedule assignments.");
    } finally {
      setAssignModalSaving(false);
    }
  }

  function handleExportCsv() {
    const modeLabel = progressMode === "mtd" ? "Month-to-Date" : "Full Month";
    const headers = [
      "Staff Name",
      "Email",
      "Role",
      "Region",
      "Assigned Work Schedule",
      "Channel",
      "Working Days",
      "Days/Week",
      `Days Required (${modeLabel})`,
      "Days Done",
      "Extra Off-Schedule Days",
      "Balance Days",
      "Completion %",
    ];
    const rows = filteredStaffRows.map(({ user, schedule, roleLabel, progress }) => [
      user.name,
      user.email,
      roleLabel,
      user.region || "National",
      progress.scheduleName,
      schedule?.channel || "Default",
      formatWorkingDaysShort(progress.workingDays),
      progress.daysPerWeek,
      progress.daysRequired,
      progress.daysDone,
      progress.extraDaysDone,
      progress.balanceDays,
      `${progress.completionPct}%`,
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map(csvCell).join(","))
      .join("\r\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `work-schedules-roster-${selectedMonth}-${progressMode}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const allPageSelected =
    paginatedStaffRows.length > 0 &&
    paginatedStaffRows.every((r) => selectedStaffIds.has(r.user.id));

  function toggleSelectAllOnPage() {
    if (allPageSelected) {
      setSelectedStaffIds((prev) => {
        const next = new Set(prev);
        paginatedStaffRows.forEach((r) => next.delete(r.user.id));
        return next;
      });
    } else {
      setSelectedStaffIds((prev) => {
        const next = new Set(prev);
        paginatedStaffRows.forEach((r) => next.add(r.user.id));
        return next;
      });
    }
  }

  function toggleSelectOne(id: string) {
    setSelectedStaffIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  if (!canManage) {
    return (
      <div
        style={{
          background: "#ffffff",
          borderRadius: 14,
          border: "1px solid #e2e8f0",
          padding: "32px 24px",
          textAlign: "center",
          color: "#475569",
        }}
      >
        <Lock size={28} style={{ color: "#94a3b8", marginBottom: 10 }} />
        <h3 style={{ margin: "0 0 6px", color: "#0f172a" }}>Restricted Access</h3>
        <p style={{ margin: 0, fontSize: "0.86rem" }}>
          Work Schedule management is restricted to HR, Administrator, and National Sales Manager (NSM) roles. You can view your own schedule and monthly progress on the Check-In &amp; Attendance page.
        </p>
      </div>
    );
  }

  const editingAssignedCount = editing ? assignedCounts.get(editing.id) || 0 : 0;

  return (
    <div className="user-management-container" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 12,
          padding: "20px 22px",
          background: "#ffffff",
          borderRadius: 14,
          border: "1px solid #e2e8f0",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 11,
              background: "#ecfdf5",
              color: "#075544",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              border: "1px solid #a7f3d0",
              flexShrink: 0,
            }}
          >
            <CalendarDays size={21} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: "1.12rem", fontWeight: 800, color: "#0f172a" }}>
              Staff Work Schedules &amp; Roster Assignment
            </h2>
            <p style={{ margin: "2px 0 0", fontSize: "0.82rem", color: "#64748b" }}>
              Create schedules, bulk-assign staff, and monitor {monthMeta.label} required vs. completed days (HR, Admin &amp; NSM only).
            </p>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={loading || filteredStaffRows.length === 0}
            className="secondary-button"
            style={{ height: 38, padding: "0 12px", gap: 6, fontSize: "0.8rem" }}
            title="Export filtered staff schedule roster to CSV"
          >
            <Download size={14} />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="secondary-button"
            style={{ height: 38, padding: "0 12px" }}
            title="Refresh schedules and staff assignments"
          >
            <RefreshCw size={14} className={loading ? "spin" : ""} />
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="primary-button"
            style={{ height: 38, padding: "0 16px", gap: 6 }}
          >
            <Plus size={15} />
            <span>Add Work Schedule</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
          gap: 12,
        }}
      >
        <div
          style={{
            background: "#ffffff",
            borderRadius: 12,
            border: "1px solid #e2e8f0",
            padding: "14px 16px",
          }}
        >
          <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.04em" }}>
            Active Schedules
          </div>
          <div style={{ fontSize: "1.45rem", fontWeight: 800, color: "#0f172a", marginTop: 2 }}>
            {summaryStats.activeSchedulesCount}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#64748b" }}>
            {schedules.length} total template{schedules.length === 1 ? "" : "s"}
          </div>
        </div>

        <div
          style={{
            background: "#ffffff",
            borderRadius: 12,
            border: "1px solid #e2e8f0",
            padding: "14px 16px",
          }}
        >
          <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.04em" }}>
            Active Staff
          </div>
          <div style={{ fontSize: "1.45rem", fontWeight: 800, color: "#0f172a", marginTop: 2 }}>
            {summaryStats.totalStaff}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#64748b" }}>
            Included in roster
          </div>
        </div>

        <div
          style={{
            background: "#ecfdf5",
            borderRadius: 12,
            border: "1px solid #a7f3d0",
            padding: "14px 16px",
          }}
        >
          <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#065f46", textTransform: "uppercase", letterSpacing: "0.04em" }}>
            Custom Scheduled
          </div>
          <div style={{ fontSize: "1.45rem", fontWeight: 800, color: "#047857", marginTop: 2 }}>
            {summaryStats.customScheduledCount}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#065f46" }}>
            Assigned to a specific pattern
          </div>
        </div>

        <div
          style={{
            background: "#f8fafc",
            borderRadius: 12,
            border: "1px solid #e2e8f0",
            padding: "14px 16px",
          }}
        >
          <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#475569", textTransform: "uppercase", letterSpacing: "0.04em" }}>
            Daily Schedule (Default)
          </div>
          <div style={{ fontSize: "1.45rem", fontWeight: 800, color: "#334155", marginTop: 2 }}>
            {summaryStats.defaultDailyCount}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#64748b" }}>
            Reverts to role daily schedule
          </div>
        </div>
      </div>

      {successMsg && (
        <div
          role="status"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            padding: "10px 14px",
            borderRadius: 10,
            background: "#ecfdf5",
            border: "1px solid #a7f3d0",
            color: "#065f46",
            fontSize: "0.84rem",
            fontWeight: 600,
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <CheckCircle2 size={15} />
            {successMsg}
          </span>
          <button
            type="button"
            onClick={() => setSuccessMsg("")}
            style={{ background: "none", border: "none", color: "#065f46", cursor: "pointer", padding: 2 }}
            aria-label="Dismiss"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {error && !modalOpen && !assignModalSchedule && (
        <div
          role="alert"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "10px 14px",
            borderRadius: 10,
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#991b1b",
            fontSize: "0.84rem",
            fontWeight: 600,
          }}
        >
          <AlertCircle size={15} />
          <span>{error}</span>
        </div>
      )}

      {/* Schedules Grid */}
      <div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <h3 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 800, color: "#0f172a" }}>
            Work Schedule Templates ({schedules.length})
          </h3>
          <span style={{ fontSize: "0.78rem", color: "#64748b" }}>
            Click <strong>Assign Staff</strong> on any card to bulk-assign multiple users
          </span>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
            gap: 14,
          }}
        >
          {loading ? (
            <div
              style={{
                gridColumn: "1 / -1",
                textAlign: "center",
                padding: 40,
                background: "#ffffff",
                borderRadius: 12,
                border: "1px solid #e2e8f0",
                color: "#64748b",
              }}
            >
              Loading work schedules…
            </div>
          ) : schedules.length === 0 ? (
            <div
              style={{
                gridColumn: "1 / -1",
                textAlign: "center",
                padding: 40,
                background: "#ffffff",
                borderRadius: 12,
                border: "1px dashed #cbd5e1",
                color: "#64748b",
              }}
            >
              No work schedules configured yet. Click <strong>Add Work Schedule</strong> to create one.
            </div>
          ) : (
            schedules.map((sched) => {
              const daySet = new Set(sched.working_days);
              const staffCount = assignedCounts.get(sched.id) || 0;
              const monthReqDays = countScheduledDaysInRange(
                monthMeta.start,
                effectivePeriodEnd,
                sched.working_days
              );
              const isFiltered = scheduleFilter === sched.id;
              return (
                <div
                  key={sched.id}
                  style={{
                    background: "#ffffff",
                    borderRadius: 14,
                    border: isFiltered ? "1.5px solid #075544" : "1px solid #e2e8f0",
                    padding: "16px 18px",
                    display: "flex",
                    flexDirection: "column",
                    gap: 12,
                    opacity: sched.is_active ? 1 : 0.72,
                    boxShadow: isFiltered
                      ? "0 4px 12px rgba(7, 85, 68, 0.1)"
                      : "0 1px 3px rgba(15, 23, 42, 0.04)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <strong style={{ fontSize: "0.95rem", color: "#0f172a" }}>
                          {sched.name}
                        </strong>
                        <span
                          style={{
                            fontSize: "0.7rem",
                            fontWeight: 700,
                            padding: "2px 7px",
                            borderRadius: 999,
                            background: "#eff6ff",
                            color: "#1d4ed8",
                            border: "1px solid #bfdbfe",
                          }}
                        >
                          {sched.channel || "All"}
                        </span>
                        {!sched.is_active && (
                          <span
                            style={{
                              fontSize: "0.7rem",
                              fontWeight: 700,
                              padding: "2px 7px",
                              borderRadius: 999,
                              background: "#f1f5f9",
                              color: "#64748b",
                            }}
                          >
                            Inactive
                          </span>
                        )}
                      </div>
                      {sched.description && (
                        <p style={{ margin: "4px 0 0", fontSize: "0.78rem", color: "#64748b", lineHeight: 1.4 }}>
                          {sched.description}
                        </p>
                      )}
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 3 }}>
                      <span
                        style={{
                          fontSize: "0.75rem",
                          fontWeight: 800,
                          padding: "3px 9px",
                          borderRadius: 8,
                          background: "#ecfdf5",
                          color: "#065f46",
                          border: "1px solid #a7f3d0",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {sched.days_per_week}d / wk
                      </span>
                      <span style={{ fontSize: "0.7rem", color: "#64748b", fontWeight: 600, whiteSpace: "nowrap" }}>
                        {monthReqDays}d {progressMode === "mtd" ? "MTD" : monthMeta.label.split(" ")[0]}
                      </span>
                    </div>
                  </div>

                  {/* Day Pills */}
                  <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                    {DAY_OPTIONS.map((d) => {
                      const active = daySet.has(d.day);
                      return (
                        <span
                          key={d.day}
                          style={{
                            padding: "4px 8px",
                            borderRadius: 6,
                            fontSize: "0.72rem",
                            fontWeight: 700,
                            background: active ? "#075544" : "#f8fafc",
                            color: active ? "#ffffff" : "#94a3b8",
                            border: `1px solid ${active ? "#075544" : "#e2e8f0"}`,
                          }}
                        >
                          {d.short}
                        </span>
                      );
                    })}
                  </div>

                  {/* Footer */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      paddingTop: 10,
                      borderTop: "1px solid #f1f5f9",
                      flexWrap: "wrap",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setScheduleFilter((prev) => (prev === sched.id ? "" : sched.id))
                      }
                      style={{
                        background: "none",
                        border: "none",
                        padding: 0,
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        fontSize: "0.78rem",
                        fontWeight: 700,
                        color: isFiltered ? "#075544" : "#475569",
                        textDecoration: isFiltered ? "underline" : "none",
                      }}
                      title="Filter staff roster below by this schedule"
                    >
                      <Users size={13} />
                      {staffCount} assigned staff
                    </button>

                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        onClick={() => openAssignModal(sched)}
                        className="secondary-button"
                        style={{
                          height: 30,
                          padding: "0 10px",
                          fontSize: "0.76rem",
                          gap: 4,
                          background: "#ecfdf5",
                          color: "#065f46",
                          borderColor: "#a7f3d0",
                          fontWeight: 700,
                        }}
                        title="Bulk assign or remove multiple staff for this schedule"
                      >
                        <UserPlus size={12} />
                        Assign Staff
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(sched)}
                        className="secondary-button"
                        style={{ height: 30, padding: "0 9px", fontSize: "0.76rem", gap: 4 }}
                        title="Edit schedule template"
                      >
                        <Edit3 size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(sched)}
                        className="secondary-button"
                        style={{
                          height: 30,
                          padding: "0 8px",
                          fontSize: "0.76rem",
                          color: "#b91c1c",
                          borderColor: "#fecaca",
                        }}
                        title="Delete schedule"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Staff Schedule Roster & Bulk Reassignment Table */}
      <div
        style={{
          background: "#ffffff",
          borderRadius: 14,
          border: "1px solid #e2e8f0",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            padding: "16px 20px",
            borderBottom: "1px solid #e2e8f0",
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <UserCheck size={17} style={{ color: "#075544" }} />
              <h3 style={{ margin: 0, fontSize: "0.98rem", fontWeight: 800, color: "#0f172a" }}>
                Staff Schedule Assignments{" "}
                {hasActiveFilters
                  ? `(${filteredStaffRows.length} of ${staffList.length})`
                  : `(${staffList.length} active staff)`}
              </h3>
            </div>

            {/* Period Selector & Full-Month vs Month-to-Date Toggle */}
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <Calendar size={13} style={{ color: "#64748b" }} />
                <select
                  className="user-modal-select"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  style={{ height: 32, fontSize: "0.78rem", padding: "0 8px", minWidth: 145 }}
                  aria-label="Select month for progress metrics"
                >
                  {monthOptions.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div
                role="group"
                aria-label="Progress calculation window"
                style={{
                  display: "inline-flex",
                  borderRadius: 8,
                  border: "1px solid #cbd5e1",
                  overflow: "hidden",
                  background: "#f8fafc",
                }}
              >
                <button
                  type="button"
                  onClick={() => setProgressMode("full")}
                  style={{
                    border: "none",
                    padding: "5px 10px",
                    fontSize: "0.74rem",
                    fontWeight: 700,
                    cursor: "pointer",
                    background: progressMode === "full" ? "#075544" : "transparent",
                    color: progressMode === "full" ? "#ffffff" : "#475569",
                  }}
                  title="Count all scheduled days in the selected month"
                >
                  Full Month
                </button>
                <button
                  type="button"
                  onClick={() => setProgressMode("mtd")}
                  style={{
                    border: "none",
                    padding: "5px 10px",
                    fontSize: "0.74rem",
                    fontWeight: 700,
                    cursor: "pointer",
                    background: progressMode === "mtd" ? "#075544" : "transparent",
                    color: progressMode === "mtd" ? "#ffffff" : "#475569",
                  }}
                  title="Count scheduled days up to today (matches Attendance Audit Report)"
                >
                  Month-to-Date
                </button>
              </div>
            </div>
          </div>

          {/* Responsive Search & Filters */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))",
              gap: 10,
            }}
          >
            <div style={{ position: "relative" }}>
              <Search
                size={14}
                style={{
                  position: "absolute",
                  left: 11,
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "#94a3b8",
                }}
              />
              <input
                type="text"
                className="user-modal-input"
                placeholder="Search staff name, email, or schedule…"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                style={{ paddingLeft: 32, height: 36, fontSize: "0.82rem" }}
              />
            </div>

            <select
              className="user-modal-select"
              value={scheduleFilter}
              onChange={(e) => {
                setScheduleFilter(e.target.value);
                setCurrentPage(1);
              }}
              style={{ height: 36, fontSize: "0.82rem" }}
              aria-label="Filter by work schedule"
            >
              <option value="">-- Select Schedule --</option>
              <option value="all">All Schedules ({staffList.length})</option>
              <option value="unassigned">Daily Schedule (Default — {summaryStats.defaultDailyCount})</option>
              {schedules.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({assignedCounts.get(s.id) || 0})
                </option>
              ))}
            </select>

            <select
              className="user-modal-select"
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setCurrentPage(1);
              }}
              style={{ height: 36, fontSize: "0.82rem" }}
              aria-label="Filter by role"
            >
              <option value="">-- Select Role --</option>
              <option value="all">All Roles</option>
              {roleOptions.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>

            <select
              className="user-modal-select"
              value={regionFilter}
              onChange={(e) => {
                setRegionFilter(e.target.value);
                setCurrentPage(1);
              }}
              style={{ height: 36, fontSize: "0.82rem" }}
              aria-label="Filter by region"
            >
              <option value="">-- Select Region --</option>
              <option value="all">All Regions</option>
              {regionOptions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          {hasActiveFilters && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.76rem", color: "#64748b" }}>
              <span>
                Showing <strong>{filteredStaffRows.length}</strong> filtered staff member{filteredStaffRows.length === 1 ? "" : "s"}
              </span>
              <button
                type="button"
                onClick={handleResetFilters}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  background: "none",
                  border: "none",
                  color: "#075544",
                  fontWeight: 700,
                  cursor: "pointer",
                  padding: 0,
                  fontSize: "0.76rem",
                }}
              >
                <RotateCcw size={12} />
                Reset Filters
              </button>
            </div>
          )}

          {/* Bulk Action Bar when staff are checked */}
          {selectedStaffIds.size > 0 && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 10,
                padding: "10px 14px",
                borderRadius: 10,
                background: "#ecfdf5",
                border: "1px solid #6ee7b7",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span
                  style={{
                    background: "#075544",
                    color: "#ffffff",
                    fontSize: "0.76rem",
                    fontWeight: 800,
                    padding: "3px 9px",
                    borderRadius: 999,
                  }}
                >
                  {selectedStaffIds.size} selected
                </span>
                {filteredStaffRows.length > paginatedStaffRows.length &&
                  selectedStaffIds.size < filteredStaffRows.length && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedStaffIds(new Set(filteredStaffRows.map((r) => r.user.id)))
                      }
                      style={{
                        background: "none",
                        border: "none",
                        color: "#047857",
                        fontSize: "0.78rem",
                        fontWeight: 700,
                        cursor: "pointer",
                        textDecoration: "underline",
                      }}
                    >
                      Select all {filteredStaffRows.length} matching
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => setSelectedStaffIds(new Set())}
                  style={{
                    background: "none",
                    border: "none",
                    color: "#065f46",
                    fontSize: "0.78rem",
                    fontWeight: 600,
                    cursor: "pointer",
                    textDecoration: "underline",
                  }}
                >
                  Clear selection
                </button>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <select
                  className="user-modal-select"
                  value={bulkTargetScheduleId}
                  onChange={(e) => setBulkTargetScheduleId(e.target.value)}
                  style={{ height: 34, fontSize: "0.8rem", minWidth: 230, background: "#ffffff" }}
                  aria-label="Target work schedule for bulk assignment"
                >
                  <option value="">Daily Schedule (Default — Clear custom schedule)</option>
                  {schedules
                    .filter((s) => s.is_active !== false)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} — {s.days_per_week}d/wk ({s.channel})
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => void handleBulkAssignFromTable()}
                  disabled={bulkAssigning}
                  style={{ height: 34, padding: "0 14px", fontSize: "0.8rem", gap: 6 }}
                >
                  {bulkAssigning ? <Loader2 size={14} className="spin" /> : <Check size={14} />}
                  <span>
                    {bulkAssigning
                      ? "Assigning…"
                      : `Assign to ${selectedStaffIds.size} Staff`}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Table */}
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 860, fontSize: "0.82rem" }}>
            <thead>
              <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0", textAlign: "left" }}>
                <th style={{ padding: "10px 14px", width: 38 }}>
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    disabled={paginatedStaffRows.length === 0}
                    onChange={toggleSelectAllOnPage}
                    aria-label="Select all staff on this page"
                    style={{ cursor: paginatedStaffRows.length === 0 ? "not-allowed" : "pointer" }}
                  />
                </th>
                <th style={{ padding: "10px 12px", color: "#475569", fontWeight: 700 }}>
                  <button
                    type="button"
                    onClick={() => handleToggleSort("name")}
                    style={{ all: "unset", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
                  >
                    Staff Member <ArrowUpDown size={11} />
                  </button>
                </th>
                <th style={{ padding: "10px 12px", color: "#475569", fontWeight: 700 }}>Role &amp; Region</th>
                <th style={{ padding: "10px 12px", color: "#475569", fontWeight: 700, minWidth: 240 }}>
                  Assigned Schedule (Quick Reassign)
                </th>
                <th style={{ padding: "10px 12px", color: "#475569", fontWeight: 700 }}>Schedule Days</th>
                <th style={{ padding: "10px 14px", color: "#475569", fontWeight: 700, minWidth: 205 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <button
                      type="button"
                      onClick={() => handleToggleSort("daysDone")}
                      style={{ all: "unset", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
                    >
                      {progressMode === "mtd" ? "MTD" : monthMeta.label.split(" ")[0]} Done <ArrowUpDown size={11} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleSort("balance")}
                      style={{ all: "unset", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
                    >
                      Balance <ArrowUpDown size={11} />
                    </button>
                  </div>
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} style={{ padding: 36, textAlign: "center", color: "#64748b" }}>
                    Loading staff schedule assignments…
                  </td>
                </tr>
              ) : !hasActiveFilters ? (
                <tr>
                  <td colSpan={6} style={{ padding: "44px 20px", textAlign: "center" }}>
                    <div
                      style={{
                        display: "inline-flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: 8,
                        maxWidth: 440,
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
                      <strong style={{ fontSize: "0.92rem", color: "#0f172a" }}>
                        Select a filter to view staff assignments
                      </strong>
                      <span style={{ fontSize: "0.8rem", color: "#64748b", lineHeight: 1.45 }}>
                        Choose a <strong>Schedule</strong>, <strong>Role</strong>, or <strong>Region</strong> above, search by name/email, or click the assigned staff count on any schedule template card.
                      </span>
                    </div>
                  </td>
                </tr>
              ) : filteredStaffRows.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: 36, textAlign: "center", color: "#64748b" }}>
                    No staff match your current filters.
                  </td>
                </tr>
              ) : (
                paginatedStaffRows.map(({ user, schedule, roleLabel, progress }) => {
                  const isChecked = selectedStaffIds.has(user.id);
                  const isSavingRow = inlineSavingId === user.id;
                  return (
                    <tr
                      key={user.id}
                      style={{
                        borderBottom: "1px solid #f1f5f9",
                        background: isChecked ? "#f0fdf9" : "#ffffff",
                      }}
                    >
                      <td style={{ padding: "10px 14px" }}>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelectOne(user.id)}
                          aria-label={`Select ${user.name}`}
                          style={{ cursor: "pointer" }}
                        />
                      </td>
                      <td style={{ padding: "10px 12px" }}>
                        <div style={{ fontWeight: 700, color: "#0f172a" }}>{user.name}</div>
                        <div style={{ fontSize: "0.74rem", color: "#64748b" }}>{user.email}</div>
                      </td>
                      <td style={{ padding: "10px 12px" }}>
                        <div style={{ fontWeight: 600, color: "#1e293b" }}>{roleLabel}</div>
                        <div style={{ fontSize: "0.74rem", color: "#64748b" }}>{user.region || "National"}</div>
                      </td>
                      <td style={{ padding: "10px 12px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <select
                            className="user-modal-select"
                            value={user.work_schedule_id || ""}
                            disabled={isSavingRow}
                            onChange={(e) => void handleInlineReassign(user, e.target.value)}
                            style={{
                              height: 32,
                              fontSize: "0.78rem",
                              padding: "0 8px",
                              borderColor: schedule ? "#a7f3d0" : "#cbd5e1",
                              background: schedule ? "#f0fdf9" : "#ffffff",
                              fontWeight: schedule ? 600 : 500,
                              color: schedule ? "#065f46" : "#334155",
                              flex: 1,
                            }}
                            aria-label={`Work schedule for ${user.name}`}
                          >
                            <option value="">Daily Schedule (Default)</option>
                            {schedules
                              .filter((s) => s.is_active !== false || s.id === user.work_schedule_id)
                              .map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name} ({s.days_per_week}d/wk · {s.channel})
                                  {s.is_active === false ? " [Inactive]" : ""}
                                </option>
                              ))}
                          </select>
                          {isSavingRow && (
                            <Loader2 size={14} className="spin" style={{ color: "#075544", flexShrink: 0 }} />
                          )}
                        </div>
                      </td>
                      <td style={{ padding: "10px 12px" }}>
                        <div style={{ fontWeight: 600, color: "#334155", fontSize: "0.78rem" }}>
                          {formatWorkingDaysShort(progress.workingDays)}
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
                          <span style={{ fontSize: "0.72rem", color: "#64748b" }}>
                            {progress.daysPerWeek}d/wk
                          </span>
                          {schedule?.channel && (
                            <span
                              style={{
                                fontSize: "0.66rem",
                                fontWeight: 700,
                                padding: "1px 6px",
                                borderRadius: 4,
                                background: "#eff6ff",
                                color: "#1d4ed8",
                              }}
                            >
                              {schedule.channel}
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={{ padding: "10px 14px" }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.76rem", marginBottom: 4 }}>
                          <span>
                            <strong style={{ color: "#0f172a" }}>{progress.daysDone}</strong>
                            <span style={{ color: "#64748b" }}> / {progress.daysRequired}d</span>
                            {progress.extraDaysDone > 0 && (
                              <span style={{ color: "#047857", fontWeight: 600 }}>
                                {" "}(+{progress.extraDaysDone})
                              </span>
                            )}
                          </span>
                          <span
                            style={{
                              fontWeight: 700,
                              color: progress.balanceDays === 0 ? "#059669" : "#b45309",
                            }}
                          >
                            {progress.balanceDays === 0 ? "Target met" : `${progress.balanceDays}d left`}
                          </span>
                        </div>
                        <div style={{ height: 5, borderRadius: 999, background: "#e2e8f0", overflow: "hidden" }}>
                          <div
                            style={{
                              height: "100%",
                              width: `${Math.min(100, progress.completionPct)}%`,
                              borderRadius: 999,
                              background:
                                progress.completionPct >= 100
                                  ? "#059669"
                                  : progress.completionPct >= 50
                                  ? "#075544"
                                  : "#d97706",
                            }}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {hasActiveFilters && filteredStaffRows.length > 0 && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 12,
              padding: "12px 18px",
              borderTop: "1px solid #e2e8f0",
              background: "#f8fafc",
              fontSize: "0.8rem",
              color: "#475569",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <span>
                Showing <strong>{startIndex + 1}–{endIndex}</strong> of{" "}
                <strong>{filteredStaffRows.length}</strong> staff
              </span>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span>Rows:</span>
                <select
                  className="user-modal-select"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  style={{ height: 30, fontSize: "0.78rem", padding: "0 8px", width: "auto", minWidth: 64 }}
                  aria-label="Rows per page"
                >
                  {[10, 20, 50, 100].map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setCurrentPage(1)}
                disabled={safePage <= 1}
                style={{ height: 30, width: 30, padding: 0, justifyContent: "center" }}
                aria-label="First page"
                title="First page"
              >
                <ChevronsLeft size={14} />
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                style={{ height: 30, width: 30, padding: 0, justifyContent: "center" }}
                aria-label="Previous page"
                title="Previous page"
              >
                <ChevronLeft size={14} />
              </button>

              {paginationItems.map((item, idx) =>
                item === "ellipsis" ? (
                  <span key={`el-${idx}`} style={{ padding: "0 6px", color: "#94a3b8" }}>
                    …
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setCurrentPage(item)}
                    style={{
                      height: 30,
                      minWidth: 30,
                      padding: "0 8px",
                      borderRadius: 7,
                      fontSize: "0.78rem",
                      fontWeight: item === safePage ? 800 : 600,
                      cursor: "pointer",
                      border: item === safePage ? "1px solid #075544" : "1px solid #cbd5e1",
                      background: item === safePage ? "#075544" : "#ffffff",
                      color: item === safePage ? "#ffffff" : "#334155",
                    }}
                    aria-current={item === safePage ? "page" : undefined}
                  >
                    {item}
                  </button>
                )
              )}

              <button
                type="button"
                className="secondary-button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                style={{ height: 30, width: 30, padding: 0, justifyContent: "center" }}
                aria-label="Next page"
                title="Next page"
              >
                <ChevronRight size={14} />
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setCurrentPage(totalPages)}
                disabled={safePage >= totalPages}
                style={{ height: 30, width: 30, padding: 0, justifyContent: "center" }}
                aria-label="Last page"
                title="Last page"
              >
                <ChevronsRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bulk Assign Staff to Schedule Modal */}
      {assignModalSchedule && (
        <div
          className="new-sale-backdrop"
          role="presentation"
          onClick={() => !assignModalSaving && setAssignModalSchedule(null)}
        >
          <section
            className="user-modal-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={`Assign Staff to ${assignModalSchedule.name}`}
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 640 }}
          >
            <header className="user-modal-header">
              <div>
                <h3>Assign Staff — {assignModalSchedule.name}</h3>
                <p>
                  {formatWorkingDaysShort(assignModalSchedule.working_days)} ({assignModalSchedule.days_per_week}d/wk · {assignModalSchedule.channel}) — Check staff to assign to this schedule.
                </p>
              </div>
              <button
                type="button"
                className="user-modal-close"
                onClick={() => setAssignModalSchedule(null)}
                disabled={assignModalSaving}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </header>

            <div className="user-modal-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))",
                  gap: 8,
                }}
              >
                <input
                  type="text"
                  className="user-modal-input"
                  placeholder="Search staff name or email…"
                  value={assignModalSearch}
                  onChange={(e) => setAssignModalSearch(e.target.value)}
                  style={{ height: 34, fontSize: "0.8rem" }}
                />
                <select
                  className="user-modal-select"
                  value={assignModalRole}
                  onChange={(e) => setAssignModalRole(e.target.value)}
                  style={{ height: 34, fontSize: "0.8rem" }}
                >
                  <option value="all">All Roles</option>
                  {roleOptions.map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
                <select
                  className="user-modal-select"
                  value={assignModalRegion}
                  onChange={(e) => setAssignModalRegion(e.target.value)}
                  style={{ height: 34, fontSize: "0.8rem" }}
                >
                  <option value="all">All Regions</option>
                  {regionOptions.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, fontSize: "0.78rem", color: "#475569" }}>
                <span>
                  <strong>{assignModalSelected.size}</strong> staff checked for this schedule
                </span>
                <div style={{ display: "flex", gap: 10 }}>
                  <button
                    type="button"
                    onClick={() =>
                      setAssignModalSelected((prev) => {
                        const next = new Set(prev);
                        assignModalFilteredStaff.forEach((u) => next.add(u.id));
                        return next;
                      })
                    }
                    style={{ background: "none", border: "none", color: "#075544", fontWeight: 700, cursor: "pointer", padding: 0 }}
                  >
                    Select Visible ({assignModalFilteredStaff.length})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setAssignModalSelected((prev) => {
                        const next = new Set(prev);
                        assignModalFilteredStaff.forEach((u) => next.delete(u.id));
                        return next;
                      })
                    }
                    style={{ background: "none", border: "none", color: "#64748b", fontWeight: 600, cursor: "pointer", padding: 0 }}
                  >
                    Unselect Visible
                  </button>
                </div>
              </div>

              <div
                style={{
                  maxHeight: 310,
                  overflowY: "auto",
                  border: "1px solid #e2e8f0",
                  borderRadius: 10,
                }}
              >
                {assignModalFilteredStaff.length === 0 ? (
                  <div style={{ padding: 24, textAlign: "center", color: "#64748b", fontSize: "0.82rem" }}>
                    No staff match your filter.
                  </div>
                ) : (
                  assignModalFilteredStaff.map((u) => {
                    const checked = assignModalSelected.has(u.id);
                    const currentSched = u.work_schedule_id
                      ? scheduleById.get(u.work_schedule_id)
                      : null;
                    const isDifferentSched =
                      currentSched && currentSched.id !== assignModalSchedule.id;
                    return (
                      <label
                        key={u.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 10,
                          padding: "9px 12px",
                          borderBottom: "1px solid #f1f5f9",
                          background: checked ? "#f0fdf9" : "#ffffff",
                          cursor: "pointer",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setAssignModalSelected((prev) => {
                                const next = new Set(prev);
                                if (next.has(u.id)) next.delete(u.id);
                                else next.add(u.id);
                                return next;
                              })
                            }
                          />
                          <div>
                            <div style={{ fontSize: "0.83rem", fontWeight: 700, color: "#0f172a" }}>
                              {u.name}
                            </div>
                            <div style={{ fontSize: "0.73rem", color: "#64748b" }}>
                              {formatRoleName(u.role_key)} · {u.region || "National"}
                            </div>
                          </div>
                        </div>

                        <span
                          style={{
                            fontSize: "0.7rem",
                            fontWeight: 600,
                            padding: "2px 7px",
                            borderRadius: 6,
                            background: isDifferentSched
                              ? "#fffbeb"
                              : currentSched
                              ? "#ecfdf5"
                              : "#f1f5f9",
                            color: isDifferentSched
                              ? "#92400e"
                              : currentSched
                              ? "#065f46"
                              : "#64748b",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {currentSched ? currentSched.name : "Daily Default"}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>

              {/* Live Change Summary Preview */}
              {(assignModalDelta.toAssign.length > 0 || assignModalDelta.toUnassign.length > 0) && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    flexWrap: "wrap",
                    padding: "8px 12px",
                    borderRadius: 8,
                    background: "#f8fafc",
                    border: "1px solid #cbd5e1",
                    fontSize: "0.78rem",
                    color: "#334155",
                  }}
                >
                  <strong>Pending changes:</strong>
                  {assignModalDelta.toAssign.length > 0 && (
                    <span style={{ color: "#047857", fontWeight: 700 }}>
                      +{assignModalDelta.toAssign.length} to assign
                    </span>
                  )}
                  {assignModalDelta.toUnassign.length > 0 && (
                    <span style={{ color: "#b45309", fontWeight: 700 }}>
                      −{assignModalDelta.toUnassign.length} to move to Daily Default
                    </span>
                  )}
                </div>
              )}

              {error && (
                <div className="user-hierarchy-error-banner" role="alert">
                  <AlertCircle size={16} />
                  <span>{error}</span>
                </div>
              )}

              <div className="user-modal-footer">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setAssignModalSchedule(null)}
                  disabled={assignModalSaving}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => void handleSaveAssignModal()}
                  disabled={
                    assignModalSaving ||
                    (assignModalDelta.toAssign.length === 0 &&
                      assignModalDelta.toUnassign.length === 0)
                  }
                >
                  {assignModalSaving ? <Loader2 size={15} className="spin" /> : <Check size={15} />}
                  <span>{assignModalSaving ? "Saving Assignments…" : "Save Assignments"}</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Add / Edit Schedule Template Modal */}
      {modalOpen && (
        <div className="new-sale-backdrop" role="presentation" onClick={() => !saving && setModalOpen(false)}>
          <section
            className="user-modal-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={editing ? "Edit Work Schedule" : "Add Work Schedule"}
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 500 }}
          >
            <header className="user-modal-header">
              <div>
                <h3>{editing ? "Edit Work Schedule" : "Add New Work Schedule"}</h3>
                <p>Configure weekly working days for field or key account teams</p>
              </div>
              <button
                type="button"
                className="user-modal-close"
                onClick={() => setModalOpen(false)}
                disabled={saving}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </header>

            <form onSubmit={handleSave} className="user-modal-body">
              <div className="user-form-section">
                <label className="user-field-label" htmlFor="ws-name">
                  Schedule Name *
                </label>
                <input
                  id="ws-name"
                  type="text"
                  className="user-modal-input"
                  placeholder="e.g., Fridays, Saturdays & Sundays"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>

              <div className="user-form-section">
                <label className="user-field-label" htmlFor="ws-channel">
                  Channel / Category
                </label>
                <select
                  id="ws-channel"
                  className="user-modal-select"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value)}
                >
                  {CHANNEL_OPTIONS.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
              </div>

              <div className="user-form-section">
                <label className="user-field-label">
                  Working Days ({workingDays.length} {workingDays.length === 1 ? "day" : "days"}/week) *
                </label>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                  {DAY_OPTIONS.map((d) => {
                    const selected = workingDays.includes(d.day);
                    return (
                      <button
                        key={d.day}
                        type="button"
                        onClick={() => toggleDay(d.day)}
                        style={{
                          padding: "8px 12px",
                          borderRadius: 8,
                          fontSize: "0.8rem",
                          fontWeight: 700,
                          cursor: "pointer",
                          border: `1.5px solid ${selected ? "#075544" : "#cbd5e1"}`,
                          background: selected ? "#075544" : "#ffffff",
                          color: selected ? "#ffffff" : "#334155",
                        }}
                      >
                        {d.short}
                      </button>
                    );
                  })}
                </div>
                <p className="user-field-hint" style={{ marginTop: 6 }}>
                  Staff assigned this schedule will have their monthly required days computed from these days, while still being allowed to work extra days outside their schedule.
                </p>
              </div>

              <div className="user-form-section">
                <label className="user-field-label" htmlFor="ws-desc">
                  Description (Optional)
                </label>
                <input
                  id="ws-desc"
                  type="text"
                  className="user-modal-input"
                  placeholder="e.g., Weekend On-Trade activation shift"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: "0.84rem", fontWeight: 600, color: "#334155", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                <span>Active (available for assignment on staff profiles)</span>
              </label>

              {editing && !isActive && editingAssignedCount > 0 && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 8,
                    padding: "8px 10px",
                    borderRadius: 8,
                    background: "#fffbeb",
                    border: "1px solid #fde68a",
                    color: "#92400e",
                    fontSize: "0.78rem",
                  }}
                >
                  <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>
                    <strong>{editingAssignedCount}</strong> staff member{editingAssignedCount === 1 ? " is" : "s are"} currently assigned to this schedule. Marking it inactive hides it from new assignments until reassigned.
                  </span>
                </div>
              )}

              {error && (
                <div className="user-hierarchy-error-banner" role="alert">
                  <AlertCircle size={16} />
                  <span>{error}</span>
                </div>
              )}

              <div className="user-modal-footer">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button type="submit" className="primary-button" disabled={saving}>
                  <Check size={15} />
                  <span>{saving ? "Saving…" : editing ? "Save Changes" : "Create Schedule"}</span>
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
