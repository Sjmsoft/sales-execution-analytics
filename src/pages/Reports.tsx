import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { getSales, type Sale } from "../services/salesService";
import { getUserScope, filterSalesByScope } from "../services/dataScopeService";
import { formatRoleName } from "../services/messagingService";
import { formatCompactCurrency } from "../services/teamActivityService";
import { isUserAdminOrHR } from "../services/visitsService";
import { SearchableSelect } from "../components/ui/SearchableSelect";
import { AttendanceComplianceReport } from "../components/reports/AttendanceComplianceReport";
import {
  Activity,
  AlertCircle,
  Calendar,
  CalendarCheck,
  FileText,
  MapPin,
  Package,
  Printer,
  RefreshCw,
  ShieldCheck,
  Store,
  TrendingUp,
  Users,
  DollarSign,
  Download,
} from "lucide-react";
import "../reports.css";
import "../sales-tracker.css";
import LogoLoader from "../components/brand/LogoLoader";
import { useMinimumLoading } from "../hooks/useMinimumLoading";

function formatLocalYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

function getPeriodDateRange(periodKey: string): { start: string; end: string } {
  const now = new Date();

  switch (periodKey) {
    case "today": {
      const todayStr = formatLocalYmd(now);
      return { start: todayStr, end: todayStr };
    }
    case "this_week": {
      const day = now.getDay();
      const diffToMonday = (day === 0 ? -6 : 1) - day;
      const monday = new Date(now);
      monday.setDate(now.getDate() + diffToMonday);
      return { start: formatLocalYmd(monday), end: formatLocalYmd(now) };
    }
    case "this_month": {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      return { start: formatLocalYmd(firstDay), end: formatLocalYmd(now) };
    }
    case "last_month": {
      const firstDay = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const lastDay = new Date(now.getFullYear(), now.getMonth(), 0);
      return { start: formatLocalYmd(firstDay), end: formatLocalYmd(lastDay) };
    }
    case "this_quarter": {
      const quarterMonth = Math.floor(now.getMonth() / 3) * 3;
      const firstDay = new Date(now.getFullYear(), quarterMonth, 1);
      return { start: formatLocalYmd(firstDay), end: formatLocalYmd(now) };
    }
    case "this_year": {
      const firstDay = new Date(now.getFullYear(), 0, 1);
      return { start: formatLocalYmd(firstDay), end: formatLocalYmd(now) };
    }
    default:
      return { start: "", end: "" };
  }
}

export default function Reports() {
  const { staff, role } = useAuth();
  const userScope = useMemo(() => getUserScope(staff, role), [staff, role]);
  const canViewHrAttendanceAudit = useMemo(() => {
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

  const [activeReportTab, setActiveReportTab] = useState<"sales" | "attendance_audit">("sales");

  useEffect(() => {
    if (!canViewHrAttendanceAudit && activeReportTab === "attendance_audit") {
      setActiveReportTab("sales");
    }
  }, [canViewHrAttendanceAudit, activeReportTab]);

  const initialBounds = useMemo(() => getPeriodDateRange("this_month"), []);
  const [allSales, setAllSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const visibleLoading = useMinimumLoading(loading, 800);
  const [period, setPeriod] = useState("this_month");
  const [startDate, setStartDate] = useState(initialBounds.start);
  const [endDate, setEndDate] = useState(initialBounds.end);
  const [regionFilter, setRegionFilter] = useState("all");
  const [repFilter, setRepFilter] = useState("all");

  const handlePeriodChange = (nextPeriod: string) => {
    setPeriod(nextPeriod);
    if (nextPeriod !== "custom") {
      const bounds = getPeriodDateRange(nextPeriod);
      setStartDate(bounds.start);
      setEndDate(bounds.end);
    }
  };

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const effectiveStart =
        startDate && endDate && startDate > endDate ? endDate : startDate;
      const effectiveEnd =
        startDate && endDate && startDate > endDate ? startDate : endDate;
      const data = await getSales(effectiveStart || undefined, effectiveEnd || undefined);
      const scoped = filterSalesByScope(data || [], userScope);
      setAllSales(scoped);
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Unable to load sales report data.");
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, userScope]);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      setLoading(true);
      setError("");
      try {
        const effectiveStart =
          startDate && endDate && startDate > endDate ? endDate : startDate;
        const effectiveEnd =
          startDate && endDate && startDate > endDate ? startDate : endDate;
        const data = await getSales(effectiveStart || undefined, effectiveEnd || undefined);
        if (cancelled) return;
        const scoped = filterSalesByScope(data || [], userScope);
        setAllSales(scoped);
      } catch (err: unknown) {
        if (cancelled) return;
        console.error(err);
        setError(err instanceof Error ? err.message : "Unable to load sales report data.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [startDate, endDate, userScope]);

  // Filter options derived from loaded scoped sales
  const regionOptions = useMemo(() => {
    const set = new Set<string>();
    allSales.forEach((s) => {
      const reg = s.outlet_region || s.staff_region || s.outlet_state;
      if (reg) set.add(reg);
    });
    return Array.from(set).sort();
  }, [allSales]);

  const repOptions = useMemo(() => {
    const map = new Map<string, { name: string; role?: string }>();
    allSales.forEach((s) => {
      const name = (s.staff || "").trim();
      if (name && !map.has(name)) {
        map.set(name, {
          name,
          role: s.staff_role ? formatRoleName(s.staff_role) : undefined,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [allSales]);

  const sales = useMemo(() => {
    return allSales.filter((s) => {
      if (regionFilter !== "all") {
        const reg = s.outlet_region || s.staff_region || s.outlet_state || "National";
        if (reg !== regionFilter) return false;
      }
      if (repFilter !== "all" && (s.staff || "").trim() !== repFilter) {
        return false;
      }
      return true;
    });
  }, [allSales, regionFilter, repFilter]);

  // --- KPI Calculations ---
  const totalRevenue = useMemo(
    () => sales.reduce((acc, s) => acc + Number(s.total_amount ?? 0), 0),
    [sales]
  );
  const totalUnits = useMemo(
    () => sales.reduce((acc, s) => acc + Number(s.quantity ?? 0), 0),
    [sales]
  );
  const casesCount = useMemo(
    () =>
      sales
        .filter((s) => s.unit_type === 2)
        .reduce((acc, s) => acc + Number(s.quantity ?? 0), 0),
    [sales]
  );
  const bottlesCount = useMemo(
    () =>
      sales
        .filter((s) => s.unit_type !== 2)
        .reduce((acc, s) => acc + Number(s.quantity ?? 0), 0),
    [sales]
  );
  const totalCash = useMemo(
    () => sales.reduce((acc, s) => acc + Number(s.amount_paid ?? 0), 0),
    [sales]
  );
  const collectionEfficiency =
    totalRevenue > 0 ? Math.min(100, Math.round((totalCash / totalRevenue) * 100)) : 0;
  const avgOrderValue = sales.length > 0 ? Math.round(totalRevenue / sales.length) : 0;

  // --- Reports Data Computations ---

  // 1. Daily Breakdown (Revenue & Units — keep latest 30 active days for crisp chart rendering)
  const allDailyBreakdown = useMemo(() => {
    const map = new Map<string, { date: string; revenue: number; units: number }>();
    sales.forEach((s) => {
      const d = s.sale_date || (s.created_at ? s.created_at.split("T")[0] : "Recent");
      if (!map.has(d)) map.set(d, { date: d, revenue: 0, units: 0 });
      const item = map.get(d)!;
      item.revenue += Number(s.total_amount ?? 0);
      item.units += Number(s.quantity ?? 0);
    });
    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
  }, [sales]);

  const dailyBreakdown = useMemo(
    () => allDailyBreakdown.slice(-30),
    [allDailyBreakdown]
  );

  // 2. Individual Sales Performance (Reps)
  const repPerformance = useMemo(() => {
    const map = new Map<
      string,
      { name: string; role: string; revenue: number; units: number; orders: number; paid: number }
    >();
    sales.forEach((s) => {
      const name = s.staff || "Direct Sales";
      const roleLabel = s.staff_role ? formatRoleName(s.staff_role) : "Sales Rep";
      if (!map.has(name)) {
        map.set(name, { name, role: roleLabel, revenue: 0, units: 0, orders: 0, paid: 0 });
      }
      const item = map.get(name)!;
      item.revenue += Number(s.total_amount ?? 0);
      item.units += Number(s.quantity ?? 0);
      item.paid += Number(s.amount_paid ?? 0);
      item.orders += 1;
    });
    return Array.from(map.values())
      .map((r) => ({
        ...r,
        collectionRate:
          r.revenue > 0 ? Math.min(100, Math.round((r.paid / r.revenue) * 100)) : 0,
      }))
      .sort((a, b) => b.revenue - a.revenue);
  }, [sales]);

  // 3. Sales in Regions
  const regionPerformance = useMemo(() => {
    const map = new Map<string, { region: string; revenue: number; units: number }>();
    sales.forEach((s) => {
      const reg = s.outlet_region || s.staff_region || s.outlet_state || "National";
      if (!map.has(reg)) map.set(reg, { region: reg, revenue: 0, units: 0 });
      const item = map.get(reg)!;
      item.revenue += Number(s.total_amount ?? 0);
      item.units += Number(s.quantity ?? 0);
    });
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [sales]);

  // 4. Sales by Products
  const productPerformance = useMemo(() => {
    const map = new Map<string, { product: string; revenue: number; units: number }>();
    sales.forEach((s) => {
      const prod = s.drink_type || "General Beverage";
      if (!map.has(prod)) map.set(prod, { product: prod, revenue: 0, units: 0 });
      const item = map.get(prod)!;
      item.revenue += Number(s.total_amount ?? 0);
      item.units += Number(s.quantity ?? 0);
    });
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [sales]);

  // 5. Top Outlets
  const outletPerformance = useMemo(() => {
    const map = new Map<string, { outlet: string; revenue: number; orders: number }>();
    sales.forEach((s) => {
      const out = s.outlet || "Unknown Store";
      if (!map.has(out)) map.set(out, { outlet: out, revenue: 0, orders: 0 });
      const item = map.get(out)!;
      item.revenue += Number(s.total_amount ?? 0);
      item.orders += 1;
    });
    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 10);
  }, [sales]);

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency: "NGN",
      maximumFractionDigits: 0,
    }).format(val);

  const maxDailyRevenue = Math.max(...dailyBreakdown.map((d) => d.revenue), 100);

  const handlePrint = () => {
    window.print();
  };

  const handleExportCsv = () => {
    const headers = [
      "Date",
      "Staff",
      "Role",
      "Region",
      "Outlet",
      "Product",
      "Unit Type",
      "Quantity",
      "Total Amount (NGN)",
      "Amount Paid (NGN)",
      "Balance Due (NGN)",
    ];
    const rows = sales.map((s) => {
      const total = Number(s.total_amount ?? 0);
      const paid = Number(s.amount_paid ?? 0);
      const bal = Math.max(0, Number(s.balance ?? total - paid));
      return [
        s.sale_date || (s.created_at ? s.created_at.split("T")[0] : ""),
        `"${(s.staff || "Direct Sales").replace(/"/g, '""')}"`,
        `"${(s.staff_role ? formatRoleName(s.staff_role) : "").replace(/"/g, '""')}"`,
        `"${(s.outlet_region || s.staff_region || s.outlet_state || "National").replace(/"/g, '""')}"`,
        `"${(s.outlet || "Store").replace(/"/g, '""')}"`,
        `"${(s.drink_type || "Beverage").replace(/"/g, '""')}"`,
        s.unit_type === 2 ? "Cases" : "Bottles",
        Number(s.quantity ?? 0),
        total,
        paid,
        bal,
      ];
    });
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pen-edge-sales-report-${period}-${formatLocalYmd(new Date())}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="reports-page">
      {/* HEADER */}
      <div className="reports-header-box">
        <div className="reports-title-wrap">
          <div className="reports-icon-box">
            <FileText size={24} />
          </div>
          <div>
            <h2>Sales &amp; Performance Reports</h2>
            <p>
              Comprehensive analytics of commercial execution, territory performance, and
              representative KPIs
            </p>
          </div>
        </div>
        <div className="reports-controls" style={{ flexWrap: "wrap", alignItems: "center" }}>
          {activeReportTab === "sales" && (
            <>
              <div style={{ minWidth: 185 }}>
                <SearchableSelect
                  value={period}
                  onChange={handlePeriodChange}
                  icon={<Calendar size={14} />}
                  placeholder="This Month"
                  searchPlaceholder="Search period..."
                  allOptionValue="all"
                  ariaLabel="Filter by period"
                  options={[
                    { value: "all", label: "All Time History" },
                    { value: "today", label: "Today" },
                    { value: "this_week", label: "This Week" },
                    { value: "this_month", label: "This Month" },
                    { value: "last_month", label: "Last Month" },
                    { value: "this_quarter", label: "This Quarter" },
                    { value: "this_year", label: "This Year" },
                    { value: "custom", label: "Custom Date Range" },
                  ]}
                />
              </div>

              <div style={{ minWidth: 180 }}>
                <SearchableSelect
                  value={regionFilter}
                  onChange={setRegionFilter}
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

              <div style={{ minWidth: 190 }}>
                <SearchableSelect
                  value={repFilter}
                  onChange={setRepFilter}
                  icon={<Users size={14} />}
                  placeholder="All Sales Reps"
                  searchPlaceholder="Search rep or role..."
                  ariaLabel="Filter by sales representative"
                  options={[
                    { value: "all", label: "All Sales Reps" },
                    ...repOptions.map((r) => ({
                      value: r.name,
                      label: r.name,
                      sublabel: r.role,
                      keywords: r.role,
                    })),
                  ]}
                />
              </div>

              {period === "custom" && (
                <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    aria-label="Start date"
                    style={{
                      padding: "7px 10px",
                      borderRadius: 8,
                      border: "1px solid #cbd5e1",
                      fontSize: "0.82rem",
                      background: "#ffffff",
                    }}
                  />
                  <span style={{ fontSize: "0.8rem", color: "#64748b" }}>to</span>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    aria-label="End date"
                    style={{
                      padding: "7px 10px",
                      borderRadius: 8,
                      border: "1px solid #cbd5e1",
                      fontSize: "0.82rem",
                      background: "#ffffff",
                    }}
                  />
                </div>
              )}
              <button
                type="button"
                className="report-print-btn"
                onClick={handleExportCsv}
                disabled={sales.length === 0}
                style={{ background: "#ffffff", color: "#092c1f", border: "1px solid #cbd5e1" }}
              >
                <Download size={15} />
                <span>Export CSV</span>
              </button>
              <button type="button" className="report-print-btn" onClick={handlePrint}>
                <Printer size={15} />
                <span>Print Report</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* REPORT SUITE SWITCHER (HR & Admin see the restricted Attendance & Visits Audit tab) */}
      {canViewHrAttendanceAudit && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
            background: "#ffffff",
            border: "1px solid #e0e8e4",
            borderRadius: 12,
            padding: "8px 12px",
          }}
        >
          <button
            type="button"
            onClick={() => setActiveReportTab("sales")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 7,
              padding: "8px 14px",
              borderRadius: 8,
              border: activeReportTab === "sales" ? "1px solid #075544" : "1px solid transparent",
              background: activeReportTab === "sales" ? "#075544" : "transparent",
              color: activeReportTab === "sales" ? "#ffffff" : "#475569",
              fontSize: 13,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            <FileText size={15} />
            <span>Commercial Sales Report</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveReportTab("attendance_audit")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 7,
              padding: "8px 14px",
              borderRadius: 8,
              border:
                activeReportTab === "attendance_audit"
                  ? "1px solid #075544"
                  : "1px solid transparent",
              background: activeReportTab === "attendance_audit" ? "#075544" : "transparent",
              color: activeReportTab === "attendance_audit" ? "#ffffff" : "#475569",
              fontSize: 13,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            <CalendarCheck size={15} />
            <span>Workforce Attendance &amp; Visits Audit</span>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 3,
                fontSize: 10.5,
                fontWeight: 700,
                padding: "1px 7px",
                borderRadius: 999,
                background:
                  activeReportTab === "attendance_audit"
                    ? "rgba(255,255,255,0.2)"
                    : "#ecfdf5",
                color: activeReportTab === "attendance_audit" ? "#ffffff" : "#065f46",
              }}
            >
              <ShieldCheck size={11} /> HR, Admin &amp; NSM
            </span>
          </button>
        </div>
      )}

      {canViewHrAttendanceAudit && activeReportTab === "attendance_audit" ? (
        <AttendanceComplianceReport />
      ) : (
        <>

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
            onClick={() => void fetchData()}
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
          message="Compiling analytical report"
          hint="Aggregating regional revenue, volume, and payment collections"
        />
      ) : (
        <div className="reports-content-container">
          {/* PRIMARY KPI SUMMARY STRIP */}
          <div className="report-kpi-strip">
            <div className="report-kpi-item">
              <span className="rkpi-label">Total Revenue Generated</span>
              <strong className="rkpi-value">{formatCurrency(totalRevenue)}</strong>
              <div className="rkpi-footer">
                <DollarSign size={13} /> <span>Top Line Value</span>
              </div>
            </div>
            <div className="report-kpi-item">
              <span className="rkpi-label">Volume Distributed</span>
              <strong className="rkpi-value">{totalUnits.toLocaleString()} Units</strong>
              <div className="rkpi-footer">
                <Package size={13} />{" "}
                <span>
                  {casesCount.toLocaleString()} Cases · {bottlesCount.toLocaleString()} Bottles
                </span>
              </div>
            </div>
            <div className="report-kpi-item">
              <span className="rkpi-label">Collection Efficiency</span>
              <strong className="rkpi-value">{collectionEfficiency}%</strong>
              <div className="rkpi-footer">
                <Activity size={13} /> <span>{formatCurrency(totalCash)} Recovered</span>
              </div>
            </div>
            <div className="report-kpi-item">
              <span className="rkpi-label">Average Order Value</span>
              <strong className="rkpi-value">{formatCurrency(avgOrderValue)}</strong>
              <div className="rkpi-footer">
                <TrendingUp size={13} /> <span>Across {sales.length} Deals</span>
              </div>
            </div>
          </div>

          <div className="report-grid-2col">
            {/* DAILY BREAKDOWN CHART */}
            <div className="report-card full-span">
              <div className="rcard-head">
                <h3>Daily Revenue Progression</h3>
                <span className="rcard-meta">
                  {allDailyBreakdown.length > 30
                    ? `Latest 30 of ${allDailyBreakdown.length} active days`
                    : "Chronological transaction velocity"}
                </span>
              </div>
              <div className="rcard-body">
                {dailyBreakdown.length === 0 ? (
                  <div className="rcard-empty">No activity found for this period.</div>
                ) : (
                  <div className="report-bar-chart-wrap">
                    <svg
                      viewBox="0 0 800 220"
                      className="report-bar-chart"
                      preserveAspectRatio="none"
                    >
                      <line x1="56" y1="16" x2="790" y2="16" stroke="#f1f5f9" strokeDasharray="3 3" />
                      <line x1="56" y1="103" x2="790" y2="103" stroke="#f1f5f9" strokeDasharray="3 3" />
                      <line x1="56" y1="190" x2="790" y2="190" stroke="#e2e8f0" />

                      <text x="50" y="20" textAnchor="end" fontSize="10" fill="#64748b">
                        {formatCompactCurrency(maxDailyRevenue)}
                      </text>
                      <text x="50" y="107" textAnchor="end" fontSize="10" fill="#64748b">
                        {formatCompactCurrency(maxDailyRevenue / 2)}
                      </text>
                      <text x="50" y="193" textAnchor="end" fontSize="10" fill="#64748b">
                        ₦0
                      </text>

                      {dailyBreakdown.map((d, i) => {
                        const plotWidth = 724;
                        const slot = plotWidth / Math.max(1, dailyBreakdown.length);
                        const barWidth = Math.max(4, Math.min(38, slot * 0.72));
                        const x = 62 + i * slot + (slot - barWidth) / 2;
                        const height = Math.max(3, (d.revenue / maxDailyRevenue) * 172);
                        const y = 190 - height;
                        return (
                          <g key={d.date} className="report-chart-group">
                            <rect
                              x={x}
                              y={y}
                              width={barWidth}
                              height={height}
                              fill="#075544"
                              rx="2"
                              className="report-chart-rect"
                            />
                            <title>
                              {d.date}: {formatCurrency(d.revenue)} ({d.units.toLocaleString()}{" "}
                              Units)
                            </title>
                          </g>
                        );
                      })}

                      <text x="62" y="210" textAnchor="start" fontSize="10" fill="#64748b">
                        {dailyBreakdown[0]?.date}
                      </text>
                      {dailyBreakdown.length > 2 && (
                        <text x="424" y="210" textAnchor="middle" fontSize="10" fill="#64748b">
                          {dailyBreakdown[Math.floor(dailyBreakdown.length / 2)]?.date}
                        </text>
                      )}
                      {dailyBreakdown.length > 1 && (
                        <text x="786" y="210" textAnchor="end" fontSize="10" fill="#64748b">
                          {dailyBreakdown[dailyBreakdown.length - 1]?.date}
                        </text>
                      )}
                    </svg>
                  </div>
                )}
              </div>
            </div>

            {/* REPRESENTATIVE PERFORMANCE */}
            <div className="report-card">
              <div className="rcard-head">
                <h3>
                  <Users size={16} /> Individual Rep Performance
                </h3>
              </div>
              <div className="rcard-body scrollable">
                <table className="report-data-table">
                  <thead>
                    <tr>
                      <th>Sales Representative</th>
                      <th className="num-col">Revenue</th>
                      <th className="num-col">Collection</th>
                    </tr>
                  </thead>
                  <tbody>
                    {repPerformance.length === 0 ? (
                      <tr>
                        <td
                          colSpan={3}
                          style={{ textAlign: "center", padding: "24px", color: "#64748b" }}
                        >
                          No representative sales recorded for this period.
                        </td>
                      </tr>
                    ) : (
                      repPerformance.map((rep) => (
                        <tr key={rep.name}>
                          <td>
                            <strong>{rep.name}</strong>
                            <span className="table-sub">
                              {rep.role} · {rep.orders} Orders · {rep.units.toLocaleString()} Units
                            </span>
                          </td>
                          <td className="num-col">
                            <strong>{formatCurrency(rep.revenue)}</strong>
                          </td>
                          <td className="num-col">
                            <span
                              className={`rep-collect-badge ${
                                rep.collectionRate >= 90
                                  ? "good"
                                  : rep.collectionRate >= 70
                                  ? "avg"
                                  : "poor"
                              }`}
                            >
                              {rep.collectionRate}%
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* REGIONAL / TERRITORY DISTRIBUTION */}
            <div className="report-card">
              <div className="rcard-head">
                <h3>
                  <MapPin size={16} /> Territory Performance
                </h3>
              </div>
              <div className="rcard-body scrollable">
                <table className="report-data-table">
                  <thead>
                    <tr>
                      <th>Region / State</th>
                      <th className="num-col">Volume (Units)</th>
                      <th className="num-col">Total Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {regionPerformance.length === 0 ? (
                      <tr>
                        <td
                          colSpan={3}
                          style={{ textAlign: "center", padding: "24px", color: "#64748b" }}
                        >
                          No regional data recorded for this period.
                        </td>
                      </tr>
                    ) : (
                      regionPerformance.map((reg) => (
                        <tr key={reg.region}>
                          <td>
                            <strong>{reg.region}</strong>
                          </td>
                          <td className="num-col">{reg.units.toLocaleString()}</td>
                          <td className="num-col">
                            <strong>{formatCurrency(reg.revenue)}</strong>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* PRODUCT CONTRIBUTION */}
            <div className="report-card">
              <div className="rcard-head">
                <h3>
                  <Package size={16} /> Beverage Product Mix
                </h3>
              </div>
              <div className="rcard-body scrollable">
                {productPerformance.length === 0 ? (
                  <div className="rcard-empty">No product sales recorded for this period.</div>
                ) : (
                  <div className="report-list-blocks">
                    {productPerformance.map((prod, idx) => (
                      <div className="report-list-block" key={prod.product}>
                        <div className="rlb-left">
                          <div className="rlb-index">#{idx + 1}</div>
                          <div>
                            <strong>{prod.product}</strong>
                            <span>{prod.units.toLocaleString()} Units Sold</span>
                          </div>
                        </div>
                        <div className="rlb-right">
                          <strong>{formatCurrency(prod.revenue)}</strong>
                          <span>
                            {totalRevenue > 0
                              ? Math.round((prod.revenue / totalRevenue) * 100)
                              : 0}
                            % Share
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* TOP 10 RETAIL OUTLETS */}
            <div className="report-card">
              <div className="rcard-head">
                <h3>
                  <Store size={16} /> Top 10 Retail Outlets
                </h3>
              </div>
              <div className="rcard-body scrollable">
                {outletPerformance.length === 0 ? (
                  <div className="rcard-empty">
                    No outlet transactions recorded for this period.
                  </div>
                ) : (
                  <div className="report-list-blocks">
                    {outletPerformance.map((out, idx) => (
                      <div className="report-list-block" key={out.outlet}>
                        <div className="rlb-left">
                          <div className="rlb-index">#{idx + 1}</div>
                          <div>
                            <strong>{out.outlet}</strong>
                            <span>{out.orders} Transactions</span>
                          </div>
                        </div>
                        <div className="rlb-right">
                          <strong>{formatCurrency(out.revenue)}</strong>
                          <span>
                            {totalRevenue > 0
                              ? Math.round((out.revenue / totalRevenue) * 100)
                              : 0}
                            % Share
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}
