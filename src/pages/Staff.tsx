import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import {
  Users,
  TrendingUp,
  ClipboardCheck,
  Activity,
  Search,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  Download,
  RotateCcw,
  RefreshCw,
  MessageSquare,
  Phone,
  AlertCircle,
} from "lucide-react";
import "../team-activity.css";
import LogoLoader from "../components/brand/LogoLoader";
import { useMinimumLoading } from "../hooks/useMinimumLoading";
import { loadUserAccounts } from "../services/userManagementService";
import { getSales, getSaleGroupKey, type Sale } from "../services/salesService";
import { getVisits, type VisitRecord } from "../services/visitsService";
import { sanitizePhoneNumber } from "../services/referenceService";
import { formatCurrencyNaira } from "../services/teamActivityService";
import { formatRoleName } from "../services/messagingService";
import {
  getUserScope,
  filterStaffByScope,
  filterSalesByScope,
  filterVisitsByScope,
} from "../services/dataScopeService";

interface TeamDirectoryMember {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  roleKey: string;
  region: string;
  regionsList: string[];
  salesCount: number;
  revenue: number;
  outletVisitsCount: number;
  attendanceLogsCount: number;
  totalVisitsCount: number;
  lastActivity: string;
  lastActivityIso: string;
  activeIn7Days: boolean;
  avatarColor: string;
  initials: string;
  isActive: boolean;
}

type StatusFilter = "active" | "all" | "inactive";
type SortOption = "revenue" | "sales" | "visits" | "name" | "region";

function formatLocalIsoDate(isoDate: string): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    const fallback = new Date(isoDate);
    if (Number.isNaN(fallback.getTime())) return isoDate;
    return fallback.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }
  const localDate = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return localDate.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function getLocalSevenDaysAgoIso(): string {
  const d = new Date();
  d.setDate(d.getDate() - 7);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function Staff() {
  const { staff, role } = useAuth();
  const userScope = useMemo(() => getUserScope(staff, role), [staff, role]);

  const navigate = useNavigate();
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const visibleLoading = useMinimumLoading(loading, 600);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [selectedRole, setSelectedRole] = useState("All roles");
  const [selectedRegion, setSelectedRegion] = useState("All regions");
  const [sortBy, setSortBy] = useState<SortOption>("revenue");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const [members, setMembers] = useState<TeamDirectoryMember[]>([]);

  const loadData = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setLoadError("");

      try {
        const [rawUsers, rawSales, rawVisits] = await Promise.all([
          loadUserAccounts(),
          getSales().catch((err) => {
            console.warn("Team directory sales fetch notice:", err);
            return [] as Sale[];
          }),
          getVisits().catch((err) => {
            console.warn("Team directory visits fetch notice:", err);
            return [] as VisitRecord[];
          }),
        ]);

        const users = filterStaffByScope(rawUsers, userScope);
        const sales = filterSalesByScope(rawSales, userScope);
        const visits = filterVisitsByScope(rawVisits, userScope);

        // Build canonical lookup maps (ID-first, trimmed lowercase name fallback)
        const directoryIdSet = new Set<string>();
        const directoryNameToId = new Map<string, string>();
        users.forEach((u) => {
          const idKey = (u.id || "").trim().toLowerCase();
          const nameKey = (u.name || "").trim().toLowerCase();
          if (idKey) directoryIdSet.add(idKey);
          if (nameKey && idKey) directoryNameToId.set(nameKey, idKey);
        });

        const resolveMemberId = (id?: string | null, name?: string | null): string | null => {
          const idKey = (id || "").trim().toLowerCase();
          if (idKey && directoryIdSet.has(idKey)) return idKey;
          const nameKey = (name || "").trim().toLowerCase();
          if (nameKey && directoryNameToId.has(nameKey)) {
            return directoryNameToId.get(nameKey)!;
          }
          return null;
        };

        const sevenDaysIso = getLocalSevenDaysAgoIso();

        // Aggregate sales by canonical memberId (distinct transactions via getSaleGroupKey + exact total revenue)
        const memberSalesMap = new Map<
          string,
          { txnKeys: Set<string>; revenue: number; lastDate: string; active7d: boolean }
        >();

        sales.forEach((s) => {
          const memberId = resolveMemberId(s.staff_id, s.staff);
          if (!memberId) return;

          if (!memberSalesMap.has(memberId)) {
            memberSalesMap.set(memberId, {
              txnKeys: new Set<string>(),
              revenue: 0,
              lastDate: "",
              active7d: false,
            });
          }
          const rec = memberSalesMap.get(memberId)!;
          rec.txnKeys.add(getSaleGroupKey(s));
          rec.revenue += Number(s.total_amount ?? 0);

          const saleDate = (s.sale_date || s.created_at || "").slice(0, 10);
          if (saleDate) {
            if (!rec.lastDate || saleDate > rec.lastDate) {
              rec.lastDate = saleDate;
            }
            if (saleDate >= sevenDaysIso) {
              rec.active7d = true;
            }
          }
        });

        // Aggregate visits & attendance logs by canonical memberId (staffId-first, name fallback)
        const memberVisitsMap = new Map<
          string,
          { outletCount: number; attendanceCount: number; lastDate: string; active7d: boolean }
        >();

        visits.forEach((v) => {
          const memberId = resolveMemberId(v.staffId, v.staff);
          if (!memberId) return;

          if (!memberVisitsMap.has(memberId)) {
            memberVisitsMap.set(memberId, {
              outletCount: 0,
              attendanceCount: 0,
              lastDate: "",
              active7d: false,
            });
          }
          const rec = memberVisitsMap.get(memberId)!;
          if (v.type === "attendance") {
            rec.attendanceCount += 1;
          } else {
            rec.outletCount += 1;
          }

          const visitDate = (v.date || "").slice(0, 10);
          if (visitDate) {
            if (!rec.lastDate || visitDate > rec.lastDate) {
              rec.lastDate = visitDate;
            }
            if (visitDate >= sevenDaysIso) {
              rec.active7d = true;
            }
          }
        });

        const colorPalette = [
          "#092c1f",
          "#044e33",
          "#052e16",
          "#064e3b",
          "#0f5132",
          "#14532d",
          "#065f46",
          "#047857",
        ];

        const mappedMembers: TeamDirectoryMember[] = users.map((u, idx) => {
          const idKey = (u.id || "").trim().toLowerCase();
          const nameTrim = (u.name || "").trim();
          const parts = nameTrim.split(/\s+/).filter(Boolean);
          const initials =
            parts.length > 1
              ? (parts[0][0] + parts[1][0]).toUpperCase()
              : (parts[0]?.[0] || "U").toUpperCase();

          const sStats = memberSalesMap.get(idKey);
          const vStats = memberVisitsMap.get(idKey);

          const lastSaleDate = sStats?.lastDate || "";
          const lastVisitDate = vStats?.lastDate || "";
          const latestActivityIso =
            lastSaleDate && lastVisitDate
              ? lastSaleDate > lastVisitDate
                ? lastSaleDate
                : lastVisitDate
              : lastSaleDate || lastVisitDate;

          let lastAct = "No activity";
          if (latestActivityIso) {
            lastAct = formatLocalIsoDate(latestActivityIso);
          } else if (u.is_active) {
            lastAct = "No logs yet";
          } else {
            lastAct = "Inactive";
          }

          // Clean territory / region list (split pipe/comma-delimited strings and deduplicate case-insensitively)
          const splitRegionTokens = (val?: string | null) =>
            String(val || "")
              .split(/[|,]/)
              .map((r) => r.trim())
              .filter(Boolean);

          const rawRegionTokens = [
            ...(Array.isArray(u.assigned_regions)
              ? u.assigned_regions.flatMap((r) => splitRegionTokens(r))
              : []),
            ...splitRegionTokens(u.region),
          ].filter(
            (r) =>
              !["all region", "all regions", "unassigned", "none", "null"].includes(
                r.toLowerCase()
              )
          );

          const seenRegions = new Set<string>();
          const combinedRegions: string[] = [];
          rawRegionTokens.forEach((r) => {
            const key = r.toLowerCase();
            if (!seenRegions.has(key)) {
              seenRegions.add(key);
              combinedRegions.push(r);
            }
          });

          const isNationalRole = ["administrator", "hr", "national_sales_manager"].includes(
            (u.role_key || "").toLowerCase()
          );
          const displayRegion =
            combinedRegions.length > 0
              ? combinedRegions.join(", ")
              : isNationalRole
              ? "National"
              : "Unassigned";

          const outletVisitsCount = vStats?.outletCount ?? 0;
          const attendanceLogsCount = vStats?.attendanceCount ?? 0;

          return {
            id: u.id,
            name: nameTrim || "Staff Member",
            email: (u.email || "").trim() || "—",
            phone: sanitizePhoneNumber(u.phone),
            role: formatRoleName(u.role_key),
            roleKey: (u.role_key || "").toLowerCase(),
            region: displayRegion,
            regionsList: combinedRegions,
            salesCount: sStats?.txnKeys.size ?? 0,
            revenue: sStats?.revenue ?? 0,
            outletVisitsCount,
            attendanceLogsCount,
            totalVisitsCount: outletVisitsCount + attendanceLogsCount,
            lastActivity: lastAct,
            lastActivityIso: latestActivityIso,
            activeIn7Days: Boolean(sStats?.active7d || vStats?.active7d),
            avatarColor: colorPalette[idx % colorPalette.length],
            initials,
            isActive: Boolean(u.is_active),
          };
        });

        setMembers(mappedMembers);
      } catch (err) {
        console.error("Error loading team directory from Supabase:", err);
        setLoadError(
          err instanceof Error
            ? err.message
            : "Unable to load the field team directory. Please try again."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [userScope]
  );

  // Only load directory data when user explicitly chooses to load or clicks refresh
  useEffect(() => {
    if (!hasLoaded) return;
    void loadData(false);
  }, [hasLoaded, loadData]);

  // Filter dropdown options
  const roles = useMemo(() => {
    const set = new Set<string>();
    members.forEach((m) => {
      if (m.role) set.add(m.role);
    });
    return ["All roles", ...Array.from(set).sort()];
  }, [members]);

  const regions = useMemo(() => {
    const set = new Set<string>();
    members.forEach((m) => {
      if (m.regionsList.length > 0) {
        m.regionsList.forEach((r) => set.add(r));
      } else if (m.region) {
        set.add(m.region);
      }
    });
    return ["All regions", ...Array.from(set).sort()];
  }, [members]);

  const hasActiveFilters =
    Boolean(search.trim()) ||
    statusFilter !== "active" ||
    selectedRole !== "All roles" ||
    selectedRegion !== "All regions";

  // Filtered & sorted members list
  const filteredMembers = useMemo(() => {
    const filtered = members.filter((m) => {
      if (statusFilter === "active" && !m.isActive) return false;
      if (statusFilter === "inactive" && m.isActive) return false;
      if (selectedRole !== "All roles" && m.role !== selectedRole) return false;
      if (selectedRegion !== "All regions") {
        const matchesRegion =
          m.region === selectedRegion || m.regionsList.includes(selectedRegion);
        if (!matchesRegion) return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase().trim();
        const matches =
          m.name.toLowerCase().includes(q) ||
          m.email.toLowerCase().includes(q) ||
          (m.phone || "").toLowerCase().includes(q) ||
          m.region.toLowerCase().includes(q) ||
          m.role.toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === "revenue") return b.revenue - a.revenue || a.name.localeCompare(b.name);
      if (sortBy === "sales") return b.salesCount - a.salesCount || b.revenue - a.revenue || a.name.localeCompare(b.name);
      if (sortBy === "visits") return b.totalVisitsCount - a.totalVisitsCount || a.name.localeCompare(b.name);
      if (sortBy === "region") return a.region.localeCompare(b.region) || a.name.localeCompare(b.name);
      return a.name.localeCompare(b.name);
    });
  }, [members, statusFilter, selectedRole, selectedRegion, search, sortBy]);

  // Reset to page 1 when filters or sort change
  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, selectedRole, selectedRegion, sortBy, pageSize]);

  // Dynamic KPIs derived directly from the active filtered view
  const kpis = useMemo(() => {
    const activeCount = filteredMembers.filter((m) => m.isActive).length;
    const regionSet = new Set<string>();
    let salesTxns = 0;
    let salesRev = 0;
    let outletVisits = 0;
    let attendanceLogs = 0;
    let active7dCount = 0;

    filteredMembers.forEach((m) => {
      m.regionsList.forEach((r) => regionSet.add(r));
      salesTxns += m.salesCount;
      salesRev += m.revenue;
      outletVisits += m.outletVisitsCount;
      attendanceLogs += m.attendanceLogsCount;
      if (m.activeIn7Days) active7dCount += 1;
    });

    const totalCheckins = outletVisits + attendanceLogs;
    const activeRatePct =
      filteredMembers.length > 0
        ? Math.min(100, Math.round((active7dCount / filteredMembers.length) * 100))
        : 0;

    return {
      activeCount,
      distinctRegionsCount: regionSet.size || (filteredMembers.length > 0 ? 1 : 0),
      salesTxns,
      salesRev,
      outletVisits,
      attendanceLogs,
      totalCheckins,
      active7dCount,
      activeRatePct,
    };
  }, [filteredMembers]);

  // Pagination slice
  const totalPages = Math.max(1, Math.ceil(filteredMembers.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedMembers = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredMembers.slice(start, start + pageSize);
  }, [filteredMembers, safePage, pageSize]);

  const totalActiveInDirectory = useMemo(
    () => members.filter((m) => m.isActive).length,
    [members]
  );
  const totalInactiveInDirectory = members.length - totalActiveInDirectory;

  function handleExportCsv() {
    const headers = [
      "Name",
      "Email",
      "Phone",
      "Role",
      "Region",
      "Status",
      "Sales Transactions",
      "Revenue (NGN)",
      "Outlet Visits",
      "Attendance Shifts",
      "Last Activity",
    ];
    const rows = filteredMembers.map((m) => [
      `"${m.name.replace(/"/g, '""')}"`,
      `"${m.email.replace(/"/g, '""')}"`,
      `"${(m.phone || "").replace(/"/g, '""')}"`,
      `"${m.role.replace(/"/g, '""')}"`,
      `"${m.region.replace(/"/g, '""')}"`,
      m.isActive ? "Active" : "Inactive",
      m.salesCount,
      m.revenue,
      m.outletVisitsCount,
      m.attendanceLogsCount,
      `"${m.lastActivity}"`,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pen-edge-team-directory-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="team-activity-container">
      {/* ── 1. PAGE HEADER ── */}
      <div className="team-header-box">
        <div>
          <h1 className="team-header-title">Field Team Directory</h1>
          <p className="team-header-subtitle">
            Monitor active staff, field visits, and sales contribution by role and region.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <button
            type="button"
            className={`ta-btn-refresh ${refreshing ? "spinning" : ""}`}
            onClick={() => {
              if (!hasLoaded) {
                setHasLoaded(true);
              } else {
                void loadData(true);
              }
            }}
            disabled={refreshing || loading}
            title="Load / refresh live directory data"
            aria-label="Refresh directory"
          >
            <RefreshCw size={15} />
          </button>

          <button
            type="button"
            onClick={() => navigate("/visits/activity")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              background: "#092c1f",
              color: "#ffffff",
              padding: "10px 18px",
              borderRadius: "8px",
              border: "none",
              fontSize: "13.5px",
              fontWeight: 600,
              cursor: "pointer",
              boxShadow: "0 2px 6px rgba(9, 44, 31, 0.25)",
              transition: "all 0.15s ease",
            }}
          >
            <span>Open activity report</span>
            <ArrowRight size={15} />
          </button>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            padding: "12px 16px",
            borderRadius: "10px",
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#991b1b",
            fontSize: "13px",
            fontWeight: 500,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <AlertCircle size={16} />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadData(true)}
            style={{
              padding: "6px 12px",
              borderRadius: "6px",
              border: "1px solid #fca5a5",
              background: "#ffffff",
              color: "#991b1b",
              fontSize: "12px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Retry
          </button>
        </div>
      )}

      {!hasLoaded ? (
        <div
          style={{
            background: "#ffffff",
            border: "1px dashed #cbd5e1",
            borderRadius: 16,
            padding: "48px 24px",
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 12,
          }}
        >
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: 14,
              background: "#ecfdf5",
              color: "#047857",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Users size={24} />
          </div>
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: "#0f172a" }}>
            Choose which team members to load
          </h3>
          <p style={{ margin: 0, maxWidth: 460, fontSize: 13.5, color: "#64748b", lineHeight: 1.5 }}>
            Select an option below to load field team KPIs, visits, and sales contribution.
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center", marginTop: 6 }}>
            <button
              type="button"
              onClick={() => {
                setStatusFilter("active");
                setHasLoaded(true);
              }}
              style={{ padding: "9px 18px", borderRadius: 9, border: 0, background: "#047857", color: "#ffffff", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
            >
              Load Active Staff
            </button>
            <button
              type="button"
              onClick={() => {
                setStatusFilter("all");
                setHasLoaded(true);
              }}
              style={{ padding: "9px 16px", borderRadius: 9, border: "1px solid #cbd5e1", background: "#ffffff", color: "#334155", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
            >
              Load All Staff
            </button>
            <button
              type="button"
              onClick={() => {
                setStatusFilter("inactive");
                setHasLoaded(true);
              }}
              style={{ padding: "9px 16px", borderRadius: 9, border: "1px solid #cbd5e1", background: "#ffffff", color: "#334155", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
            >
              Inactive Only
            </button>
          </div>
        </div>
      ) : (
        <>
      {/* ── 2. TOP 4 OVERVIEW KPI CARDS (Filter-Aware) ── */}
      <div className="ta-kpi-grid">
        {/* Active staff */}
        <div className="ta-kpi-card">
          <div className="ta-kpi-top">
            <span className="ta-kpi-label">
              {statusFilter === "inactive" ? "Inactive staff" : "Active staff"}
            </span>
            <span className="ta-kpi-icon-pill">
              <Users size={18} />
            </span>
          </div>
          <div className="ta-kpi-bottom">
            <div className="ta-kpi-value">
              {statusFilter === "inactive" ? filteredMembers.length : kpis.activeCount}
            </div>
            <div className="ta-kpi-subtext">
              Across {kpis.distinctRegionsCount} region{kpis.distinctRegionsCount === 1 ? "" : "s"}
              {statusFilter === "all" && totalInactiveInDirectory > 0
                ? ` · ${filteredMembers.length} total`
                : ""}
            </div>
          </div>
        </div>

        {/* Sales captured */}
        <div className="ta-kpi-card">
          <div className="ta-kpi-top">
            <span className="ta-kpi-label">Sales captured</span>
            <span className="ta-kpi-icon-pill">
              <TrendingUp size={18} />
            </span>
          </div>
          <div className="ta-kpi-bottom">
            <div className="ta-kpi-value">{kpis.salesTxns.toLocaleString()}</div>
            <div className="ta-kpi-subtext">{formatCurrencyNaira(kpis.salesRev)} total value</div>
          </div>
        </div>

        {/* Field check-ins (Outlet visits + Attendance shifts) */}
        <div className="ta-kpi-card">
          <div className="ta-kpi-top">
            <span className="ta-kpi-label">Field check-ins</span>
            <span className="ta-kpi-icon-pill">
              <ClipboardCheck size={18} />
            </span>
          </div>
          <div className="ta-kpi-bottom">
            <div className="ta-kpi-value">{kpis.totalCheckins.toLocaleString()}</div>
            <div className="ta-kpi-subtext">
              {kpis.outletVisits.toLocaleString()} outlet visits · {kpis.attendanceLogs.toLocaleString()} shifts
            </div>
          </div>
        </div>

        {/* 7-day activity */}
        <div className="ta-kpi-card">
          <div className="ta-kpi-top">
            <span className="ta-kpi-label">7-day activity</span>
            <span className="ta-kpi-icon-pill">
              <Activity size={18} />
            </span>
          </div>
          <div className="ta-kpi-bottom">
            <div className="ta-kpi-value">{kpis.activeRatePct}%</div>
            <div className="ta-kpi-subtext" style={{ marginBottom: "6px" }}>
              {kpis.active7dCount} of {filteredMembers.length} active this week
            </div>
            <div className="ta-progress-track" style={{ height: "6px" }}>
              <div
                className="ta-progress-fill"
                style={{ width: `${Math.min(100, kpis.activeRatePct)}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* ── 3. TEAM DIRECTORY SECTION ── */}
      <div className="ta-content-card">
        {/* Directory Title & Actions */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "10px",
            paddingBottom: "4px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <h3 className="team-directory-title" style={{ margin: 0 }}>
              Team directory
            </h3>
            <span
              style={{
                fontSize: "12px",
                fontWeight: 600,
                padding: "2px 9px",
                borderRadius: "999px",
                background: "#ecfdf5",
                color: "#065f46",
                border: "1px solid #a7f3d0",
              }}
            >
              {filteredMembers.length} {filteredMembers.length === 1 ? "member" : "members"}
            </span>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredMembers.length === 0}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "7px 13px",
              borderRadius: "8px",
              border: "1px solid #d1d5db",
              background: "#ffffff",
              color: "#334155",
              fontSize: "12.5px",
              fontWeight: 600,
              cursor: filteredMembers.length === 0 ? "not-allowed" : "pointer",
              opacity: filteredMembers.length === 0 ? 0.55 : 1,
            }}
          >
            <Download size={14} />
            <span>Export CSV</span>
          </button>
        </div>

        {/* Search and Filters Bar */}
        <div
          style={{
            display: "flex",
            gap: "10px",
            flexWrap: "wrap",
            alignItems: "center",
          }}
        >
          {/* Search bar */}
          <div style={{ flex: "1 1 250px", position: "relative", display: "flex", alignItems: "center" }}>
            <Search size={15} style={{ position: "absolute", left: "12px", color: "#94a3b8" }} />
            <input
              type="text"
              className="ta-search-input"
              style={{ width: "100%", paddingLeft: "36px" }}
              placeholder="Search by name, email, phone, region, or role"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {/* Status Filter (Default: Active Only) */}
          <div className="ta-filter-select-wrapper">
            <select
              className="ta-filter-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              aria-label="Filter by staff status"
            >
              <option value="active">Active Only ({totalActiveInDirectory})</option>
              <option value="all">All Statuses ({members.length})</option>
              <option value="inactive">Inactive ({totalInactiveInDirectory})</option>
            </select>
            <ChevronDown size={14} className="ta-select-chevron" />
          </div>

          {/* Role Filter */}
          <div className="ta-filter-select-wrapper">
            <select
              className="ta-filter-select"
              value={selectedRole}
              onChange={(e) => setSelectedRole(e.target.value)}
              aria-label="Filter by role"
            >
              {roles.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <ChevronDown size={14} className="ta-select-chevron" />
          </div>

          {/* Region Filter */}
          <div className="ta-filter-select-wrapper">
            <select
              className="ta-filter-select"
              value={selectedRegion}
              onChange={(e) => setSelectedRegion(e.target.value)}
              aria-label="Filter by region"
            >
              {regions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <ChevronDown size={14} className="ta-select-chevron" />
          </div>

          {/* Sort By */}
          <div className="ta-filter-select-wrapper">
            <select
              className="ta-filter-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              aria-label="Sort team members"
            >
              <option value="revenue">Sort: Top Revenue</option>
              <option value="sales">Sort: Most Sales</option>
              <option value="visits">Sort: Most Visits</option>
              <option value="name">Sort: Name (A–Z)</option>
              <option value="region">Sort: Region</option>
            </select>
            <ChevronDown size={14} className="ta-select-chevron" />
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setStatusFilter("active");
                setSelectedRole("All roles");
                setSelectedRegion("All regions");
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                padding: "8px 12px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                background: "#f8fafc",
                color: "#475569",
                fontSize: "12.5px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <RotateCcw size={13} />
              <span>Reset</span>
            </button>
          )}
        </div>

        {/* Directory Table */}
        <div className="ta-table-scroll-container">
          <table className="ta-table">
            <thead>
              <tr>
                <th style={{ width: "26%" }}>Member</th>
                <th style={{ width: "15%" }}>Role</th>
                <th style={{ width: "14%" }}>Region</th>
                <th style={{ width: "8%", textAlign: "right" }}>Visits</th>
                <th style={{ width: "7%", textAlign: "right" }}>Sales</th>
                <th style={{ width: "12%", textAlign: "right" }}>Revenue</th>
                <th style={{ width: "10%", textAlign: "right" }}>Last activity</th>
                <th style={{ width: "8%", textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleLoading ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: "center", padding: "40px" }}>
                    <LogoLoader
                      variant="section"
                      message="Loading team directory"
                      hint="Fetching staff roster, role permissions, and regional assignments"
                    />
                  </td>
                </tr>
              ) : paginatedMembers.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: "center", padding: "40px", color: "#64748b" }}>
                    No team members match your current filters.
                  </td>
                </tr>
              ) : (
                paginatedMembers.map((member) => {
                  const isSelf = Boolean(staff?.id && member.id === staff.id);
                  return (
                    <tr
                      key={member.id}
                      style={{ opacity: member.isActive ? 1 : 0.72 }}
                    >
                      {/* Member (Avatar + Name + Status + Email + Phone) */}
                      <td>
                        <div className="ta-staff-cell">
                          <div
                            className="ta-staff-avatar"
                            style={{
                              background: member.isActive ? member.avatarColor : "#64748b",
                            }}
                          >
                            {member.initials}
                          </div>
                          <div className="ta-staff-info">
                            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                              <span className="ta-staff-name" style={{ fontSize: "13.5px" }}>
                                {member.name}
                              </span>
                              {!member.isActive && (
                                <span
                                  style={{
                                    fontSize: "10.5px",
                                    fontWeight: 700,
                                    padding: "1px 6px",
                                    borderRadius: "999px",
                                    background: "#f1f5f9",
                                    color: "#64748b",
                                    border: "1px solid #cbd5e1",
                                  }}
                                >
                                  Inactive
                                </span>
                              )}
                            </div>
                            <span className="ta-staff-email" style={{ fontSize: "12px" }}>
                              {member.email}
                            </span>
                            {member.phone && (
                              <a
                                href={`tel:${member.phone}`}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                  fontSize: "11.5px",
                                  color: "#0f766e",
                                  textDecoration: "none",
                                  marginTop: "2px",
                                  fontWeight: 500,
                                }}
                              >
                                <Phone size={10.5} />
                                <span>{member.phone}</span>
                              </a>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Role Badge */}
                      <td>
                        <span className="ta-badge-role">{member.role}</span>
                      </td>

                      {/* Region */}
                      <td>
                        <span className="ta-member-region" style={{ fontSize: "13px" }}>
                          {member.region}
                        </span>
                      </td>

                      {/* Visits */}
                      <td
                        style={{ textAlign: "right", fontWeight: 600, fontSize: "13px", color: "#334155" }}
                        title={`${member.outletVisitsCount} outlet visits · ${member.attendanceLogsCount} attendance shifts`}
                      >
                        {member.totalVisitsCount}
                      </td>

                      {/* Sales */}
                      <td style={{ textAlign: "right", fontWeight: 600, fontSize: "13px" }}>
                        {member.salesCount}
                      </td>

                      {/* Revenue */}
                      <td style={{ textAlign: "right" }}>
                        <span className="ta-amount-cell" style={{ fontSize: "13px" }}>
                          {member.revenue > 0 ? formatCurrencyNaira(member.revenue) : "₦0"}
                        </span>
                      </td>

                      {/* Last activity */}
                      <td style={{ textAlign: "right", fontSize: "12.5px" }}>
                        <span className="ta-member-last-act">{member.lastActivity}</span>
                      </td>

                      {/* Quick Actions */}
                      <td style={{ textAlign: "right" }}>
                        {isSelf ? (
                          <span
                            style={{
                              display: "inline-block",
                              padding: "4px 9px",
                              borderRadius: "999px",
                              background: "#ecfdf5",
                              color: "#065f46",
                              border: "1px solid #a7f3d0",
                              fontSize: "11.5px",
                              fontWeight: 600,
                            }}
                          >
                            You
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => navigate(`/messages?userId=${encodeURIComponent(member.id)}`)}
                            title={`Message or call ${member.name}`}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "5px",
                              padding: "5px 10px",
                              borderRadius: "6px",
                              border: "1px solid #cbd5e1",
                              background: "#ffffff",
                              color: "#092c1f",
                              fontSize: "12px",
                              fontWeight: 600,
                              cursor: "pointer",
                            }}
                          >
                            <MessageSquare size={12} />
                            <span>Message</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {!visibleLoading && filteredMembers.length > 0 && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "12px",
              paddingTop: "12px",
              borderTop: "1px solid #e2e8f0",
              fontSize: "12.5px",
              color: "#475569",
            }}
          >
            <div>
              Showing{" "}
              <strong>{(safePage - 1) * pageSize + 1}</strong>–
              <strong>{Math.min(safePage * pageSize, filteredMembers.length)}</strong> of{" "}
              <strong>{filteredMembers.length}</strong>{" "}
              {filteredMembers.length === 1 ? "member" : "members"}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                <span>Rows:</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  style={{
                    height: "32px",
                    padding: "0 8px",
                    borderRadius: "6px",
                    border: "1px solid #cbd5e1",
                    background: "#ffffff",
                    color: "#0f172a",
                    fontSize: "12.5px",
                    fontWeight: 600,
                  }}
                >
                  <option value={10}>10</option>
                  <option value={15}>15</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                </select>
              </label>

              <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  aria-label="Previous page"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: "32px",
                    height: "32px",
                    borderRadius: "6px",
                    border: "1px solid #cbd5e1",
                    background: "#ffffff",
                    color: safePage <= 1 ? "#cbd5e1" : "#334155",
                    cursor: safePage <= 1 ? "not-allowed" : "pointer",
                  }}
                >
                  <ChevronLeft size={15} />
                </button>
                <span style={{ fontWeight: 600, color: "#0f172a", padding: "0 4px" }}>
                  Page {safePage} of {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  aria-label="Next page"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: "32px",
                    height: "32px",
                    borderRadius: "6px",
                    border: "1px solid #cbd5e1",
                    background: "#ffffff",
                    color: safePage >= totalPages ? "#cbd5e1" : "#334155",
                    cursor: safePage >= totalPages ? "not-allowed" : "pointer",
                  }}
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
        </>
      )}
    </div>
  );
}
