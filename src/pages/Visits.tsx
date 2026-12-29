import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import {
  Activity,
  AlertCircle,
  BarChart3,
  Building2,
  CalendarCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Clock3,
  Download,
  Filter,
  MapPin,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Sparkles,
  Store,
  Trash2,
  Trophy,
  User,
  X,
} from "lucide-react";
import {
  getOutlets,
  isOutletOnTrade,
  isOutletOffTrade,
  type Outlet,
} from "../services/referenceService";
import { getVisitOutcomes } from "../services/visitOutcomeService";
import {
  loadUserAccounts,
  loadRoles,
  SYSTEM_ROLES,
  type UserAccount,
  type RoleDefinition,
} from "../services/userManagementService";
import {
  deleteVisit,
  getVisits,
  isUserAdminOrHR,
  type VisitRecord,
  type ActiveVisit,
} from "../services/visitsService";
import {
  getUserScope,
  filterVisitsByScope,
  filterOutletsByScope,
  filterStaffByScope,
  getEffectiveRoleKey,
  isAdminRole,
  isBrandAmbassadorRole,
  isFieldBaOrVsrRole,
  isTradeMarketingManagerRole,
} from "../services/dataScopeService";
import { FilterSelect, VisitDatePicker, type FilterSelectOption } from "./visits/VisitFilters";
import { VisitsDashboard, type VisitsTab } from "./visits/VisitsDashboard";
import { LeaderboardView } from "./visits/LeaderboardView";
import { VisitsTable, type SortDirection, type SortField } from "./visits/VisitsTable";
import { SignOutDialog } from "./visits/SignOutDialog";
import { EditVisitDialog } from "./visits/EditVisitDialog";
import { VisitsPageSkeleton } from "../components/ui/Skeleton";
import { useMinimumLoading } from "../hooks/useMinimumLoading";
import {
  formatDate,
  parseDate,
  startOfCurrentMonthIsoDate,
  toIsoDate,
  todayIsoDate,
  toErrorMessage,
  visitMetrics,
} from "./visits/visitsUtils";

function normalizeCanonicalRoleKey(raw?: string | null): string {
  const k = (raw ?? "").trim().toLowerCase();
  if (!k) return "";
  if (k === "admin") return "administrator";
  if (k === "nsm") return "national_sales_manager";
  if (k === "rsm") return "regional_sales_manager";
  if (k === "se" || k === "tm" || k === "trade_manager") return "sales_executive";
  if (k === "tmm" || k === "trade_marketing_manager") return "trade_marketing_manager";
  if (k === "fin" || k === "accountant" || k === "finance_accounts_manager") return "finance_accounts_manager";
  if (k === "ba") return "brand_ambassador";
  const byId = SYSTEM_ROLES.find((r) => r.id.toLowerCase() === k);
  if (byId) return byId.key;
  return k;
}

const ALL = {
  userRole: "All user roles",
  user: "All users",
  region: "All regions",
  outletType: "All outlet types",
  outlet: "All outlets",
  status: "All statuses",
  outcome: "All outcomes",
};

const DEFAULT_FILTERS = {
  userRole: ALL.userRole,
  user: ALL.user,
  region: ALL.region,
  outletType: ALL.outletType,
  outlet: ALL.outlet,
  status: ALL.status,
  outcome: ALL.outcome,
  staffSearch: "",
};

/** Fetches outlets once on mount */
function useOutlets() {
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  useEffect(() => {
    void getOutlets().then(setOutlets).catch(console.error);
  }, []);
  return outlets;
}

/** Loads visits for the date range and exposes a reload callback */
function useVisits(
  startDate: string,
  endDate: string,
  onError: (message: string) => void,
) {
  const [visits, setVisits] = useState<VisitRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const visibleLoading = useMinimumLoading(loading, 800);

  const reload = useCallback(() => {
    setLoading(true);
    void getVisits(startDate, endDate)
      .then((data) => {
        setVisits(data);
      })
      .catch((error: unknown) =>
        onError(toErrorMessage(error, "Unable to load visits.")),
      )
      .finally(() => {
        setLoading(false);
      });
  }, [startDate, endDate, onError]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { visits, setVisits, loading: visibleLoading, reload };
}

export default function Visits() {
  const { staff, role } = useAuth();
  const userScope = useMemo(() => getUserScope(staff, role), [staff, role]);
  const roleKey = getEffectiveRoleKey(staff, role);
  const isBA = isFieldBaOrVsrRole(staff, role);
  const isOnlyBA = isBrandAmbassadorRole(staff, role);

  const [searchParams] = useSearchParams();
  const initialTab = (
    isOnlyBA || searchParams.get("tab")?.toLowerCase() === "attendance"
      ? "Attendance"
      : "Visits"
  ) as VisitsTab;
  const [activeTab, setActiveTab] = useState<VisitsTab>(initialTab);

  useEffect(() => {
    if (isOnlyBA && activeTab !== "Attendance") {
      setActiveTab("Attendance");
    }
  }, [isOnlyBA, activeTab]);

  const [startDate, setStartDate] = useState(() => startOfCurrentMonthIsoDate());
  const [endDate, setEndDate] = useState(() => todayIsoDate());
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [hasRequestedList, setHasRequestedList] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [visitError, setVisitError] = useState("");
  const [checkoutSuccessMessage, setCheckoutSuccessMessage] = useState("");
  const [rawUsers, setRawUsers] = useState<UserAccount[]>([]);
  const [roleDefinitions, setRoleDefinitions] = useState<RoleDefinition[]>(SYSTEM_ROLES);

  const isAdmin = useMemo(() => isAdminRole(staff, role), [staff, role]);
  const isTMM = useMemo(() => isTradeMarketingManagerRole(staff, role), [staff, role]);
  const isAdminOrHR = useMemo(
    () =>
      isUserAdminOrHR(
        role,
        staff?.assigned_role ||
        (staff as any)?.user_roles?.key ||
        (staff as any)?.user_roles?.name ||
        (typeof (staff as any)?.role === "string" ? (staff as any).role : undefined)
      ),
    [role, staff]
  );
  const canAdminCheckOut = isAdminOrHR || isTMM;
  const canAdminEdit = isAdmin || isTMM;
  const restrictActionsToAttendance = isTMM && !isAdmin && !isAdminOrHR;
  const [adminCheckoutVisit, setAdminCheckoutVisit] = useState<ActiveVisit | null>(null);
  const [editingVisit, setEditingVisit] = useState<VisitRecord | null>(null);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Sorting state
  const [sortField, setSortField] = useState<SortField>("date");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");

  // Mobile viewport detection
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 768 : false
  );
  const [showMobileFilters, setShowMobileFilters] = useState(true);

  useEffect(() => {
    function handleResize() {
      setIsMobile(window.innerWidth < 768);
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const rawOutlets = useOutlets();
  const outlets = useMemo(() => filterOutletsByScope(rawOutlets, userScope), [rawOutlets, userScope]);

  const { visits: rawVisits, setVisits, loading, reload } = useVisits(
    startDate,
    endDate,
    setVisitError,
  );
  const visits = useMemo(() => filterVisitsByScope(rawVisits, userScope), [rawVisits, userScope]);

  const [outcomeOptions, setOutcomeOptions] = useState<string[]>([
    "All outcomes",
    "Successful",
    "Partial",
    "Pending",
  ]);

  useEffect(() => {
    let active = true;
    getVisitOutcomes()
      .then((items) => {
        if (active) {
          const activeNames = items.filter((i) => i.is_active).map((i) => i.name);
          if (activeNames.length > 0) {
            setOutcomeOptions(["All outcomes", ...activeNames]);
          }
        }
      })
      .catch(console.warn);

    loadUserAccounts()
      .then((users) => {
        if (active) setRawUsers(users);
      })
      .catch(console.warn);

    loadRoles()
      .then((loadedRoles) => {
        if (active && loadedRoles.length > 0) {
          setRoleDefinitions(loadedRoles);
        }
      })
      .catch(console.warn);

    return () => {
      active = false;
    };
  }, []);

  const scopedUsers = useMemo(() => {
    const base = filterStaffByScope(rawUsers, userScope);
    if (staff?.id && !base.some((u) => u.id === staff.id)) {
      const fallbackRoleKey = normalizeCanonicalRoleKey(getEffectiveRoleKey(staff, role)) || "sales_executive";
      return [
        ...base,
        {
          id: staff.id,
          name: staff.name || "Current User",
          email: staff.email || "",
          phone: "",
          role_key: fallbackRoleKey as UserAccount["role_key"],
          region: staff.region || "National",
          assigned_regions: userScope.assignedRegions,
          team: "",
          reports_to_id: null,
          is_active: true,
          created_at: "",
        },
      ];
    }
    return base;
  }, [rawUsers, userScope, staff, role]);

  const roleMetaByKey = useMemo(() => {
    const map = new Map<string, RoleDefinition>();
    SYSTEM_ROLES.forEach((r) => map.set(normalizeCanonicalRoleKey(r.key), r));
    roleDefinitions.forEach((r) => map.set(normalizeCanonicalRoleKey(r.key), r));
    return map;
  }, [roleDefinitions]);

  const staffLookup = useMemo(() => {
    const byId = new Map<string, UserAccount>();
    const byName = new Map<string, UserAccount>();
    rawUsers.forEach((u) => {
      if (u.id) byId.set(u.id, u);
      if (u.name) byName.set(u.name.trim().toLowerCase(), u);
    });
    scopedUsers.forEach((u) => {
      if (u.id) byId.set(u.id, u);
      if (u.name) byName.set(u.name.trim().toLowerCase(), u);
    });
    return { byId, byName };
  }, [rawUsers, scopedUsers]);

  const outletLookup = useMemo(() => {
    const byId = new Map<string, Outlet>();
    const byName = new Map<string, Outlet>();
    rawOutlets.forEach((o) => {
      if (o.id) byId.set(o.id, o);
      if (o.name) byName.set(o.name.trim().toLowerCase(), o);
    });
    return { byId, byName };
  }, [rawOutlets]);

  const setFilter = <K extends keyof typeof DEFAULT_FILTERS>(
    key: K,
    value: (typeof DEFAULT_FILTERS)[K],
  ) => {
    setFilters((current) => {
      const next = { ...current, [key]: value };
      // If user role changed and the selected user does not have that role, reset user selection
      if (key === "userRole" && value !== ALL.userRole && current.user !== ALL.user) {
        const matchedUser =
          staffLookup.byId.get(current.user) ||
          staffLookup.byName.get(current.user.trim().toLowerCase());
        const matchedRoleKey = normalizeCanonicalRoleKey(matchedUser?.role_key);
        if (matchedRoleKey !== value) {
          next.user = ALL.user;
        }
      }
      return next;
    });
    setCurrentPage(1);
  };

  const resetFilters = () => {
    setStartDate(startOfCurrentMonthIsoDate());
    setEndDate(todayIsoDate());
    setFilters(DEFAULT_FILTERS);
    setHasRequestedList(false);
    setSelectedIds([]);
    setCurrentPage(1);
  };

  const applyQuickRange = (preset: "today" | "7d" | "month") => {
    const today = todayIsoDate();
    if (preset === "today") {
      setStartDate(today);
      setEndDate(today);
    } else if (preset === "7d") {
      const d = new Date();
      d.setDate(d.getDate() - 6);
      setStartDate(toIsoDate(d));
      setEndDate(today);
    } else {
      setStartDate(startOfCurrentMonthIsoDate());
      setEndDate(today);
    }
    setHasRequestedList(true);
    setCurrentPage(1);
  };

  const isAttendanceTab = activeTab === "Attendance";

  // Attendance tab shows shift check-ins; every other view is outlet visits.
  const scopedVisits = useMemo(
    () =>
      visits.filter(
        (visit) => visit.type === (isAttendanceTab ? "attendance" : "outlet"),
      ),
    [visits, isAttendanceTab],
  );

  const userRoleOptions = useMemo<FilterSelectOption[]>(() => {
    const activeRoleDefs = roleDefinitions
      .filter((r) => r.is_active !== false)
      .sort((a, b) => (a.hierarchy_level ?? 99) - (b.hierarchy_level ?? 99));

    let visibleRoles = activeRoleDefs;
    if (userScope.isIndividual) {
      const ownKey = normalizeCanonicalRoleKey(getEffectiveRoleKey(staff, role));
      const ownOnly = activeRoleDefs.filter((r) => normalizeCanonicalRoleKey(r.key) === ownKey);
      if (ownOnly.length > 0) visibleRoles = ownOnly;
    } else if (userScope.isRegional && scopedUsers.length > 0) {
      const regionalRoleKeys = new Set(
        scopedUsers.map((u) => normalizeCanonicalRoleKey(u.role_key)).filter(Boolean)
      );
      const filtered = activeRoleDefs.filter((r) =>
        regionalRoleKeys.has(normalizeCanonicalRoleKey(r.key))
      );
      if (filtered.length > 0) visibleRoles = filtered;
    }

    return [
      { value: ALL.userRole, label: ALL.userRole },
      ...visibleRoles.map((r) => {
        const key = normalizeCanonicalRoleKey(r.key);
        const label =
          r.shortName && r.shortName.toLowerCase() !== r.name.toLowerCase()
            ? `${r.name} (${r.shortName})`
            : r.name;
        return { value: key, label };
      }),
    ];
  }, [roleDefinitions, userScope.isIndividual, userScope.isRegional, scopedUsers, staff, role]);

  const userOptions = useMemo<FilterSelectOption[]>(() => {
    const map = new Map<string, { value: string; name: string; roleKey: string; regions: string[] }>();

    scopedUsers.forEach((u) => {
      if (!u.name || u.name === "Unnamed User") return;
      const rKey = normalizeCanonicalRoleKey(u.role_key);
      const regions = [
        ...(u.region ? [u.region] : []),
        ...(Array.isArray(u.assigned_regions) ? u.assigned_regions : []),
      ];
      map.set(u.id || u.name.trim().toLowerCase(), {
        value: u.id || u.name,
        name: u.name.trim(),
        roleKey: rKey,
        regions,
      });
    });

    // Also include any staff referenced directly on scopedVisits so historical authors are selectable
    scopedVisits.forEach((v) => {
      if (!v.staff || v.staff === "Unknown staff") return;
      const existingById = v.staffId ? map.get(v.staffId) : undefined;
      const existingByName = Array.from(map.values()).find(
        (item) => item.name.toLowerCase() === v.staff.trim().toLowerCase()
      );
      if (!existingById && !existingByName) {
        const lookedUp =
          (v.staffId ? staffLookup.byId.get(v.staffId) : undefined) ||
          staffLookup.byName.get(v.staff.trim().toLowerCase());
        const rKey = normalizeCanonicalRoleKey(lookedUp?.role_key);
        const key = v.staffId || v.staff.trim();
        map.set(key, {
          value: key,
          name: v.staff.trim(),
          roleKey: rKey,
          regions: [
            ...(v.staffRegion ? [v.staffRegion] : []),
            ...(Array.isArray(v.staffAssignedRegions) ? v.staffAssignedRegions : []),
          ],
        });
      }
    });

    const filteredUsers = Array.from(map.values())
      .filter((u) => {
        if (filters.userRole !== ALL.userRole && u.roleKey !== filters.userRole) {
          return false;
        }
        if (filters.region !== ALL.region && u.regions.length > 0) {
          const regTarget = filters.region.toLowerCase();
          const inRegion =
            u.regions.some((r) => r.toLowerCase() === "national") ||
            u.regions.some(
              (r) =>
                r.toLowerCase().includes(regTarget) ||
                regTarget.includes(r.toLowerCase())
            );
          if (!inRegion) return false;
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    return [
      { value: ALL.user, label: ALL.user },
      ...filteredUsers.map((u) => {
        const roleDef = roleMetaByKey.get(u.roleKey);
        const badge = roleDef?.shortName || "";
        return {
          value: u.value,
          label: badge ? `${u.name} · ${badge}` : u.name,
        };
      }),
    ];
  }, [scopedUsers, scopedVisits, staffLookup, filters.userRole, filters.region, roleMetaByKey]);

  const regionOptions = useMemo(() => {
    const set = new Set<string>();
    if (userScope.isRegional && userScope.assignedRegions.length > 0) {
      userScope.assignedRegions.forEach((r) => set.add(r));
    }
    scopedVisits.forEach((v) => {
      if (v.staffRegion) set.add(v.staffRegion);
      if (v.outletRegion) set.add(v.outletRegion);
      if (v.staffAssignedRegions) {
        v.staffAssignedRegions.forEach((r) => set.add(r));
      }
    });
    outlets.forEach((o) => {
      if (o.region_id) set.add(o.region_id);
      if (o.region) set.add(o.region);
      if (o.state) set.add(o.state);
    });
    const sorted = Array.from(set).filter(Boolean).sort();
    return [ALL.region, ...sorted];
  }, [userScope, scopedVisits, outlets]);

  const filteredVisits = useMemo(
    () =>
      scopedVisits.filter((visit) => {
        const matchesDate = visit.date >= startDate && visit.date <= endDate;

        const staffAccount =
          (visit.staffId ? staffLookup.byId.get(visit.staffId) : undefined) ||
          staffLookup.byName.get(visit.staff.trim().toLowerCase());
        const visitRoleKey = normalizeCanonicalRoleKey(staffAccount?.role_key);

        const matchesUserRole =
          filters.userRole === ALL.userRole || visitRoleKey === filters.userRole;

        let matchesUser = true;
        if (filters.user !== ALL.user) {
          const selectedAccount =
            staffLookup.byId.get(filters.user) ||
            staffLookup.byName.get(filters.user.trim().toLowerCase());
          const selectedNameNorm = (selectedAccount?.name || filters.user).trim().toLowerCase();
          matchesUser =
            (Boolean(visit.staffId) && visit.staffId === filters.user) ||
            visit.staff.trim().toLowerCase() === selectedNameNorm;
        }

        const q = filters.staffSearch.trim().toLowerCase();
        const matchesSearch =
          !q ||
          visit.staff.toLowerCase().includes(q) ||
          visit.outlet.toLowerCase().includes(q) ||
          Boolean(visit.notes && visit.notes.toLowerCase().includes(q));

        const matchesStatus =
          filters.status === ALL.status || visit.status === filters.status;
        const matchesOutcome =
          filters.outcome === ALL.outcome || visit.outcome === filters.outcome;
        const matchesOutlet =
          filters.outlet === ALL.outlet || visit.outlet === filters.outlet;

        let matchesOutletType = true;
        if (filters.outletType !== ALL.outletType) {
          const matchedOutlet =
            (visit.outletId ? outletLookup.byId.get(visit.outletId) : undefined) ||
            outletLookup.byName.get(visit.outlet.trim().toLowerCase());
          if (!matchedOutlet) {
            matchesOutletType = false;
          } else if (filters.outletType === "ON-TRADE") {
            matchesOutletType = isOutletOnTrade(matchedOutlet.outlet_type);
          } else if (filters.outletType === "OFF-TRADE") {
            matchesOutletType = isOutletOffTrade(matchedOutlet.outlet_type);
          }
        }

        const matchesRegion =
          filters.region === ALL.region ||
          (Boolean(visit.staffRegion) && visit.staffRegion!.toLowerCase().includes(filters.region.toLowerCase())) ||
          (Boolean(visit.outletRegion) && visit.outletRegion!.toLowerCase().includes(filters.region.toLowerCase())) ||
          (Boolean(visit.outletState) && visit.outletState!.toLowerCase().includes(filters.region.toLowerCase())) ||
          (Array.isArray(visit.staffAssignedRegions) &&
            visit.staffAssignedRegions.some((r) => r.toLowerCase().includes(filters.region.toLowerCase())));

        return (
          matchesDate &&
          matchesUserRole &&
          matchesUser &&
          matchesSearch &&
          matchesStatus &&
          matchesOutcome &&
          matchesOutlet &&
          matchesOutletType &&
          matchesRegion
        );
      }),
    [scopedVisits, startDate, endDate, filters, staffLookup, outletLookup],
  );

  // Sort visits based on sortField and sortDirection
  const sortedVisits = useMemo(() => {
    return [...filteredVisits].sort((a, b) => {
      let comparison = 0;
      switch (sortField) {
        case "outlet":
          comparison = a.outlet.localeCompare(b.outlet);
          break;
        case "staff":
          comparison = a.staff.localeCompare(b.staff);
          break;
        case "status":
          comparison = a.status.localeCompare(b.status);
          break;
        case "outcome":
          comparison = a.outcome.localeCompare(b.outcome);
          break;
        case "duration":
          comparison = a.duration.localeCompare(b.duration);
          break;
        case "date":
        default:
          comparison = a.date.localeCompare(b.date);
          break;
      }
      return sortDirection === "asc" ? comparison : -comparison;
    });
  }, [filteredVisits, sortField, sortDirection]);

  // Paginated slice
  const paginatedVisits = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedVisits.slice(start, start + pageSize);
  }, [sortedVisits, currentPage, pageSize]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDirection("asc");
    }
  };

  const toggleSelected = (id: string) =>
    setSelectedIds((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );

  const toggleAllSelected = () => {
    const pageIds = paginatedVisits.map((v) => v.id);
    const allPageSelected = pageIds.every((id) => selectedIds.includes(id));
    if (allPageSelected) {
      setSelectedIds((current) => current.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((current) => [...new Set([...current, ...pageIds])]);
    }
  };

  function handleDeleteVisit(visit: VisitRecord) {
    if (
      !window.confirm(
        `Delete the visit record for ${visit.outlet}? This cannot be undone.`,
      )
    )
      return;
    void deleteVisit(visit.id)
      .then(() => {
        setVisits((current) => current.filter((item) => item.id !== visit.id));
        setSelectedIds((current) => current.filter((id) => id !== visit.id));
      })
      .catch((error: unknown) =>
        setVisitError(toErrorMessage(error, "Unable to delete this visit.")),
      );
  }

  const handleDeleteSelected = async () => {
    if (
      !window.confirm(
        `Delete ${selectedIds.length} selected visit records? This cannot be undone.`,
      )
    )
      return;

    const results = await Promise.allSettled(
      selectedIds.map(async (id) => {
        await deleteVisit(id);
        return id;
      })
    );

    const succeededIds = new Set<string>();
    let failedCount = 0;
    results.forEach((res) => {
      if (res.status === "fulfilled") {
        succeededIds.add(res.value);
      } else {
        failedCount++;
      }
    });

    if (succeededIds.size > 0) {
      setVisits((current) => current.filter((v) => !succeededIds.has(v.id)));
      setSelectedIds((current) => current.filter((id) => !succeededIds.has(id)));
    }
    if (failedCount > 0) {
      setVisitError(`Failed to delete ${failedCount} visit record(s).`);
    }
  };

  const exportVisitsToCsv = () => {
    if (!sortedVisits.length) return;
    const headers = [
      "ID",
      "Type",
      "Outlet",
      "Representative",
      "Date",
      "Time",
      "Duration",
      "Status",
      "Outcome",
      "GPS Verified",
      "Photo Proof",
      "Notes",
    ];

    const rows = sortedVisits.map((r) => [
      r.id,
      r.type,
      `"${r.outlet.replace(/"/g, '""')}"`,
      `"${r.staff.replace(/"/g, '""')}"`,
      r.date,
      `"${r.time.replace(/"/g, '""')}"`,
      `"${r.duration.replace(/"/g, '""')}"`,
      r.status,
      r.outcome,
      r.gps ? "Yes" : "No",
      r.photo ? "Yes" : "No",
      `"${(r.notes || "").replace(/"/g, '""')}"`,
    ]);

    const csvContent = [headers.join(","), ...rows.map((row) => row.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute(
      "download",
      `${isAttendanceTab ? "attendance_checkins" : "outlet_visits"}_${todayIsoDate()}.csv`,
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const metrics = useMemo(() => visitMetrics(filteredVisits), [filteredVisits]);

  // Count active filters (ignoring defaults)
  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (filters.userRole !== ALL.userRole) count++;
    if (filters.user !== ALL.user) count++;
    if (filters.region !== ALL.region) count++;
    if (filters.outletType !== ALL.outletType) count++;
    if (filters.outlet !== ALL.outlet) count++;
    if (filters.status !== ALL.status) count++;
    if (filters.outcome !== ALL.outcome) count++;
    if (filters.staffSearch.trim()) count++;
    return count;
  }, [filters]);

  const currentMonthStart = startOfCurrentMonthIsoDate();
  const currentToday = todayIsoDate();
  const last7DaysStart = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return toIsoDate(d);
  }, []);

  const isDateRangeFiltered = startDate !== currentMonthStart || endDate !== currentToday;
  const activeFiltersTotalCount = activeFiltersCount + (isDateRangeFiltered ? 1 : 0);
  const hasActiveFilters = activeFiltersTotalCount > 0;
  const showTableRecords = hasRequestedList || hasActiveFilters;

  const selectedRoleLabel = useMemo(() => {
    if (filters.userRole === ALL.userRole) return "";
    return roleMetaByKey.get(filters.userRole)?.name || filters.userRole;
  }, [filters.userRole, roleMetaByKey]);

  const selectedUserLabel = useMemo(() => {
    if (filters.user === ALL.user) return "";
    const acc =
      staffLookup.byId.get(filters.user) ||
      staffLookup.byName.get(filters.user.trim().toLowerCase());
    return acc?.name || filters.user;
  }, [filters.user, staffLookup]);

  if (loading && visits.length === 0) {
    return (
      <div className="page visits-page">
        <VisitsPageSkeleton />
      </div>
    );
  }

  return (
    <div className="page visits-page">
      {/* ── Page Header ─────────────────────────────────────────── */}
      <div className="visits-header-pro">
        <div className="visits-header-copy">
          <div className="visits-title-group">
            <h2>Outlet Visits History</h2>
            <span className="visits-count-pill">
              {scopedVisits.length} records
            </span>
          </div>
          <p>
            Complete operational log of field visits, shift attendance check-ins, and GPS audits.
          </p>
        </div>

        <div className="visits-header-actions">
          <button
            type="button"
            className="visits-action-btn-outline"
            onClick={reload}
            disabled={loading}
            title="Refresh visit records"
          >
            <RefreshCw size={15} className={loading ? "spin" : ""} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            className="visits-action-btn-primary"
            onClick={exportVisitsToCsv}
            disabled={!sortedVisits.length}
            title="Export filtered records to CSV"
          >
            <Download size={15} />
            <span>Export CSV ({sortedVisits.length})</span>
          </button>
        </div>
      </div>

      {/* ── Tab Navigation ───────────────────────────────────────── */}
      <div className="visits-tabs-container">
        <div
          className="visits-tabs-pro"
          role="tablist"
          aria-label="Outlet visits views"
        >
          {(
            [
              ...(!isOnlyBA ? ([["Visits", Store]] as const) : []),
              ["Attendance", CalendarCheck],
              ...(!isBA
                ? ([
                  ["Dashboard", BarChart3],
                  ["Leaderboard", Trophy],
                ] as const)
                : []),
            ] as const
          ).map(([label, Icon]) => (
            <button
              key={label}
              type="button"
              role="tab"
              aria-selected={activeTab === label}
              className={`visits-tab-pro-btn ${activeTab === label ? "active" : ""}`}
              onClick={() => {
                setActiveTab(label as VisitsTab);
                setSelectedIds([]);
                setCurrentPage(1);
              }}
            >
              <Icon size={15} />
              <span>{label}</span>
              {label === "Visits" && (
                <span className="tab-badge">
                  {visits.filter((v) => v.type === "outlet").length}
                </span>
              )}
              {label === "Attendance" && (
                <span className="tab-badge">
                  {visits.filter((v) => v.type === "attendance").length}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* ── Feedback Banners ─────────────────────────────────────── */}
      {checkoutSuccessMessage && (
        <div
          role="status"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            background: "#ecfdf5",
            border: "1px solid #a7f3d0",
            color: "#065f46",
            padding: "11px 16px",
            borderRadius: 10,
            marginBottom: 16,
            fontSize: 13.5,
            fontWeight: 600,
            boxShadow: "0 2px 6px rgba(5, 150, 105, 0.08)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Check size={18} color="#059669" />
            <span>{checkoutSuccessMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setCheckoutSuccessMessage("")}
            style={{ border: 0, background: "transparent", color: "#059669", cursor: "pointer", display: "grid", placeItems: "center" }}
            aria-label="Dismiss message"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {visitError && (
        <div className="visits-error-banner" role="alert">
          <AlertCircle size={16} />
          <span>{visitError}</span>
        </div>
      )}

      {/* ── KPI Metric Cards ─────────────────────────────────────── */}
      <div className="visits-kpi-pro-grid">
        <div className="visits-kpi-card">
          <div className="kpi-card-header">
            <span className="kpi-label">
              {isAttendanceTab ? "Total Check-ins" : "Total Visits"}
            </span>
            <div className="kpi-icon-cube">
              <Store size={16} />
            </div>
          </div>
          <strong className="kpi-value">{metrics.total}</strong>
          <small className="kpi-subtext">Scoped to current filters</small>
        </div>

        <div
          className={`visits-kpi-card kpi-card-active ${filters.status === "Active" ? "active-filter-highlight" : ""}`}
          onClick={() => setFilter("status", filters.status === "Active" ? ALL.status : "Active")}
          style={{ cursor: "pointer" }}
          title={filters.status === "Active" ? "Click to clear Active filter" : "Click to view all Active check-ins"}
        >
          <div className="kpi-card-header">
            <span className="kpi-label">Active Right Now</span>
            <div className="kpi-icon-cube icon-active">
              <MapPin size={16} />
            </div>
          </div>
          <strong className="kpi-value">{metrics.pendingOrPartial}</strong>
          <small className="kpi-subtext">
            {filters.status === "Active"
              ? "Filtering: Active check-ins"
              : metrics.pendingOrPartial > 0
                ? canAdminCheckOut
                  ? "Click to view & check out"
                  : "Checkout pending"
                : "No open check-in"}
          </small>
        </div>

        <div className="visits-kpi-card kpi-card-success">
          <div className="kpi-card-header">
            <span className="kpi-label">Successful</span>
            <div className="kpi-icon-cube icon-success">
              <Check size={16} />
            </div>
          </div>
          <strong className="kpi-value">{metrics.successful}</strong>
          <small className="kpi-subtext">Fully verified visits</small>
        </div>

        <div className="visits-kpi-card kpi-card-pending">
          <div className="kpi-card-header">
            <span className="kpi-label">Partial / Pending</span>
            <div className="kpi-icon-cube icon-pending">
              <Clock3 size={16} />
            </div>
          </div>
          <strong className="kpi-value">{metrics.pendingOrPartial}</strong>
          <small className="kpi-subtext">Pending outcomes</small>
        </div>

        <div className="visits-kpi-card kpi-card-rate">
          <div className="kpi-card-header">
            <span className="kpi-label">Success Rate</span>
            <span className="kpi-rate-badge">{metrics.successRate}%</span>
          </div>
          <div className="kpi-progress-bar">
            <span style={{ width: `${metrics.successRate}%` }} />
          </div>
          <small className="kpi-subtext">{metrics.gpsRate}% GPS compliance</small>
        </div>
      </div>

      {/* ── Main View Content ────────────────────────────────────── */}
      {activeTab === "Dashboard" ? (
        <VisitsDashboard visits={scopedVisits} />
      ) : activeTab === "Leaderboard" ? (
        <LeaderboardView visits={scopedVisits} isAttendance={isAttendanceTab} />
      ) : (
        <section className="visits-records-panel-pro">
          {/* Panel Header */}
          <div className="visits-records-header-pro">
            <div className="records-header-left">
              <h3>
                {isAttendanceTab
                  ? "Daily Shift Attendance Records"
                  : "Outlet Visit History"}
              </h3>
              <p>
                {isAttendanceTab
                  ? "Staff check-ins and check-outs with GPS verification and checkout photos."
                  : "Review visit outcomes, durations, GPS compliance, and photo evidence."}
              </p>
            </div>

            <div className="records-header-right">
              {hasActiveFilters && (
                <button
                  type="button"
                  className="header-clear-filters-btn"
                  onClick={resetFilters}
                  title="Clear all active filters and reset dates"
                >
                  <RotateCcw size={13} />
                  <span>Clear Filters ({activeFiltersTotalCount})</span>
                </button>
              )}
              {isMobile && (
                <button
                  type="button"
                  className={`mobile-filter-toggle-btn ${showMobileFilters ? "open" : ""}`}
                  onClick={() => setShowMobileFilters((prev) => !prev)}
                  aria-expanded={showMobileFilters}
                >
                  <Filter size={14} />
                  <span>Filters {activeFiltersTotalCount > 0 ? `(${activeFiltersTotalCount})` : ""}</span>
                  {showMobileFilters ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              )}
              <span className="record-count-chip">
                {filteredVisits.length} records found
              </span>
            </div>
          </div>

          {/* Filter Bar (Collapsible on Mobile, Full on Desktop) */}
          <div className={`visits-filter-suite ${isMobile && !showMobileFilters ? "collapsed" : ""}`}>
            {/* Date Pickers & Quick Presets */}
            <div className="date-picker-row">
              <div className="date-picker-primary-group">
                <VisitDatePicker
                  label="Start date"
                  value={startDate}
                  onChange={(val) => {
                    setStartDate(val);
                    setCurrentPage(1);
                  }}
                  maxDate={parseDate(endDate)}
                />
                <VisitDatePicker
                  label="End date"
                  value={endDate}
                  onChange={(val) => {
                    setEndDate(val);
                    setCurrentPage(1);
                  }}
                  minDate={parseDate(startDate)}
                />
                <div className="date-filter-actions">
                  <button
                    type="button"
                    className="date-apply-btn"
                    onClick={() => {
                      setHasRequestedList(true);
                      reload();
                    }}
                    disabled={loading}
                  >
                    Apply Range
                  </button>
                  <button
                    type="button"
                    className={`clear-filters-btn ${hasActiveFilters || hasRequestedList ? "active" : ""}`}
                    onClick={resetFilters}
                    disabled={!hasActiveFilters && !hasRequestedList}
                    title="Clear all filters and reset start date to the 1st of the current month"
                  >
                    <RotateCcw size={13} />
                    <span>Clear Filters</span>
                    {activeFiltersTotalCount > 0 && (
                      <span className="clear-filters-count">{activeFiltersTotalCount}</span>
                    )}
                  </button>
                </div>
              </div>

              <div className="visits-date-presets" role="group" aria-label="Quick date presets">
                <span className="visits-preset-caption">Quick range:</span>
                <button
                  type="button"
                  className={`visits-preset-pill ${startDate === currentToday && endDate === currentToday ? "active" : ""
                    }`}
                  onClick={() => applyQuickRange("today")}
                >
                  Today
                </button>
                <button
                  type="button"
                  className={`visits-preset-pill ${startDate === last7DaysStart && endDate === currentToday ? "active" : ""
                    }`}
                  onClick={() => applyQuickRange("7d")}
                >
                  Last 7 Days
                </button>
                <button
                  type="button"
                  className={`visits-preset-pill ${startDate === currentMonthStart && endDate === currentToday ? "active" : ""
                    }`}
                  onClick={() => applyQuickRange("month")}
                >
                  This Month
                </button>
              </div>
            </div>

            {/* Structured 4-Column Filter Grid */}
            <div className="dropdown-filter-row dropdown-filter-grid-pro">
              <FilterSelect
                label="User role"
                value={filters.userRole}
                defaultValue={ALL.userRole}
                options={userRoleOptions}
                icon={<Shield size={13.5} />}
                onChange={(value) => setFilter("userRole", value)}
              />
              <FilterSelect
                label="User"
                value={filters.user}
                defaultValue={ALL.user}
                options={userOptions}
                icon={<User size={13.5} />}
                onChange={(value) => setFilter("user", value)}
              />
              <FilterSelect
                label="Region"
                value={filters.region}
                defaultValue={ALL.region}
                options={regionOptions}
                icon={<MapPin size={13.5} />}
                onChange={(value) => setFilter("region", value)}
              />
              <FilterSelect
                label="Outlet type"
                value={filters.outletType}
                defaultValue={ALL.outletType}
                options={["All outlet types", "ON-TRADE", "OFF-TRADE"]}
                icon={<Building2 size={13.5} />}
                onChange={(value) => setFilter("outletType", value)}
              />
              <FilterSelect
                label="Outlet"
                value={filters.outlet}
                defaultValue={ALL.outlet}
                options={["All outlets", ...outlets.map((item) => item.name)]}
                icon={<Store size={13.5} />}
                onChange={(value) => setFilter("outlet", value)}
              />
              <FilterSelect
                label="Status"
                value={filters.status}
                defaultValue={ALL.status}
                options={["All statuses", "Completed", "Active", "Pending"]}
                icon={<Activity size={13.5} />}
                onChange={(value) => setFilter("status", value)}
              />
              <FilterSelect
                label="Outcome"
                value={filters.outcome}
                defaultValue={ALL.outcome}
                options={outcomeOptions}
                icon={<Sparkles size={13.5} />}
                onChange={(value) => setFilter("outcome", value)}
              />
              <div
                className={`visits-filter-field search-filter-field ${filters.staffSearch.trim() ? "filter-active" : ""
                  }`}
              >
                <span className="visits-field-label">Quick search</span>
                <div className="visits-staff-search-box">
                  <Search size={14} className="search-icon" />
                  <input
                    placeholder="Search user, outlet, or notes..."
                    value={filters.staffSearch}
                    onChange={(event) => setFilter("staffSearch", event.target.value)}
                    aria-label="Search user, outlet, or notes"
                  />
                  {filters.staffSearch && (
                    <button
                      type="button"
                      className="search-clear-btn"
                      onClick={() => setFilter("staffSearch", "")}
                      aria-label="Clear search"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Active Filter Summary Chips */}
            {hasActiveFilters && (
              <div className="visits-active-chips-bar" aria-label="Active filters">
                <span className="visits-active-chips-label">Active filters:</span>
                {isDateRangeFiltered && (
                  <span className="visits-active-chip">
                    <span>
                      Period: {formatDate(startDate)} – {formatDate(endDate)}
                    </span>
                    <button
                      type="button"
                      onClick={() => applyQuickRange("month")}
                      aria-label="Reset date range to current month"
                      title="Reset to start of current month"
                    >
                      <X size={11} />
                    </button>
                  </span>
                )}
                {filters.userRole !== ALL.userRole && (
                  <span className="visits-active-chip">
                    <span>Role: {selectedRoleLabel}</span>
                    <button
                      type="button"
                      onClick={() => setFilter("userRole", ALL.userRole)}
                      aria-label="Clear role filter"
                    >
                      <X size={11} />
                    </button>
                  </span>
                )}
                {filters.user !== ALL.user && (
                  <span className="visits-active-chip">
                    <span>User: {selectedUserLabel}</span>
                    <button
                      type="button"
                      onClick={() => setFilter("user", ALL.user)}
                      aria-label="Clear user filter"
                    >
                      <X size={11} />
                    </button>
                  </span>
                )}
                {filters.region !== ALL.region && (
                  <span className="visits-active-chip">
                    <span>Region: {filters.region}</span>
                    <button
                      type="button"
                      onClick={() => setFilter("region", ALL.region)}
                      aria-label="Clear region filter"
                    >
                      <X size={11} />
                    </button>
                  </span>
                )}
                {filters.outletType !== ALL.outletType && (
                  <span className="visits-active-chip">
                    <span>Type: {filters.outletType}</span>
                    <button
                      type="button"
                      onClick={() => setFilter("outletType", ALL.outletType)}
                      aria-label="Clear outlet type filter"
                    >
                      <X size={11} />
                    </button>
                  </span>
                )}
                {filters.outlet !== ALL.outlet && (
                  <span className="visits-active-chip">
                    <span>Outlet: {filters.outlet}</span>
                    <button
                      type="button"
                      onClick={() => setFilter("outlet", ALL.outlet)}
                      aria-label="Clear outlet filter"
                    >
                      <X size={11} />
                    </button>
                  </span>
                )}
                {filters.status !== ALL.status && (
                  <span className="visits-active-chip">
                    <span>Status: {filters.status}</span>
                    <button
                      type="button"
                      onClick={() => setFilter("status", ALL.status)}
                      aria-label="Clear status filter"
                    >
                      <X size={11} />
                    </button>
                  </span>
                )}
                {filters.outcome !== ALL.outcome && (
                  <span className="visits-active-chip">
                    <span>Outcome: {filters.outcome}</span>
                    <button
                      type="button"
                      onClick={() => setFilter("outcome", ALL.outcome)}
                      aria-label="Clear outcome filter"
                    >
                      <X size={11} />
                    </button>
                  </span>
                )}
                {filters.staffSearch.trim() && (
                  <span className="visits-active-chip">
                    <span>Search: &ldquo;{filters.staffSearch.trim()}&rdquo;</span>
                    <button
                      type="button"
                      onClick={() => setFilter("staffSearch", "")}
                      aria-label="Clear search filter"
                    >
                      <X size={11} />
                    </button>
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Action Toolbar */}
          <div className="visits-table-toolbar-pro">
            <div className="toolbar-info">
              <span>
                {selectedIds.length > 0 ? (
                  <strong className="selection-active-text">
                    {selectedIds.length} item{selectedIds.length > 1 ? "s" : ""} selected
                  </strong>
                ) : !showTableRecords ? (
                  <span>Select a filter, search, or click Apply Range above to view records.</span>
                ) : (
                  <span>Showing sorted visit entries. Click headers to reorder.</span>
                )}
              </span>
            </div>

            <div className="toolbar-actions-cluster">
              {hasActiveFilters && (
                <button
                  type="button"
                  className="reset-filters-btn"
                  onClick={resetFilters}
                >
                  <RotateCcw size={13} />
                  <span>Clear Filters ({activeFiltersTotalCount})</span>
                </button>
              )}

              {selectedIds.length > 0 && (
                <button
                  type="button"
                  className="delete-selected-btn"
                  onClick={handleDeleteSelected}
                >
                  <Trash2 size={13} />
                  <span>Delete Selected ({selectedIds.length})</span>
                </button>
              )}
            </div>
          </div>

          {/* ── Table & Pagination Component ───────────────────────── */}
          <VisitsTable
            visits={showTableRecords ? paginatedVisits : []}
            allFilteredCount={showTableRecords ? sortedVisits.length : 0}
            awaitingFilter={!showTableRecords}
            totalAvailableCount={sortedVisits.length}
            selectedIds={selectedIds}
            onToggleSelected={toggleSelected}
            onToggleAll={toggleAllSelected}
            currentPage={currentPage}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
            sortField={sortField}
            sortDirection={sortDirection}
            onSort={toggleSort}
            isMobile={isMobile}
            onDeleteVisit={handleDeleteVisit}
            canAdminEdit={canAdminEdit}
            onEditVisit={(visit) => setEditingVisit(visit)}
            restrictActionsToAttendance={restrictActionsToAttendance}
            onAdminCheckOut={(visit) => {
              setAdminCheckoutVisit({
                ...visit,
                checkInAt: visit.date + "T" + (visit.time.split(" - ")[0] || "08:00:00"),
              });
            }}
            canAdminCheckOut={canAdminCheckOut}
            isAttendanceTab={isAttendanceTab}
            onResetFilters={resetFilters}
            hasActiveFilters={hasActiveFilters}
            loading={loading}
          />
        </section>
      )}

      {/* ── Admin Edit Attendance / Check-In Dialog ─────────────────── */}
      {editingVisit && canAdminEdit && (
        <EditVisitDialog
          visit={editingVisit}
          outlets={rawOutlets}
          adminStaffName={staff?.name}
          onSaved={(updated) => {
            setVisits((current) => current.map((v) => (v.id === updated.id ? updated : v)));
            setEditingVisit(null);
            setCheckoutSuccessMessage(
              `Updated ${updated.type === "attendance" ? "attendance" : "check-in"} entry for ${updated.staff}.`
            );
            setTimeout(() => setCheckoutSuccessMessage(""), 6000);
            reload();
          }}
          onClose={() => setEditingVisit(null)}
        />
      )}

      {/* ── Admin / HR Override Sign-Out Dialog ─────────────────────── */}
      {adminCheckoutVisit && (
        <SignOutDialog
          activeVisit={adminCheckoutVisit}
          forceCheckout={true}
          adminStaffName={staff?.name}
          adminRole={role?.name || (isTMM ? "Trade Marketing Manager" : roleKey === "hr" ? "HR" : "Administrator")}
          onDone={(updated) => {
            setVisits((current) => current.map((v) => (v.id === updated.id ? updated : v)));
            setAdminCheckoutVisit(null);
            setCheckoutSuccessMessage(
              `Successfully checked out ${adminCheckoutVisit.staff} from ${adminCheckoutVisit.outlet}.`
            );
            setTimeout(() => setCheckoutSuccessMessage(""), 6000);
            reload();
          }}
          onClose={() => setAdminCheckoutVisit(null)}
        />
      )}
    </div>
  );
}
