import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { getSales, type Sale } from "../services/salesService";
import { getUserScope, filterSalesByScope } from "../services/dataScopeService";
import { formatCompactCurrency } from "../services/teamActivityService";
import { SearchableSelect } from "../components/ui/SearchableSelect";
import {
  Activity,
  AlertCircle,
  Calendar,
  MapPin,
  Package,
  Printer,
  RefreshCw,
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

const FIELD_ROLES = ["brand_ambassador", "vsr", "market_sitter"] as const;
type FieldRoleKey = (typeof FIELD_ROLES)[number];

const ROLE_LABELS: Record<FieldRoleKey, string> = {
  brand_ambassador: "Brand Ambassador (BA)",
  vsr: "Van Sales Rep (VSR)",
  market_sitter: "Market Sitter (MS)",
};

function normalizeFieldRoleKey(raw: string | null | undefined): FieldRoleKey | null {
  const k = (raw || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (k === "brand_ambassador" || k === "ba") return "brand_ambassador";
  if (k === "vsr" || k === "van_sales_rep" || k === "van_sales_representative") return "vsr";
  if (k === "market_sitter" || k === "ms") return "market_sitter";
  return null;
}

export default function FieldPerformance() {
  const { staff, role } = useAuth();
  const userScope = useMemo(() => getUserScope(staff, role), [staff, role]);

  const initialBounds = useMemo(() => getPeriodDateRange("this_month"), []);
  const [allSales, setAllSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const visibleLoading = useMinimumLoading(loading, 800);
  const [period, setPeriod] = useState("this_month");
  const [startDate, setStartDate] = useState(initialBounds.start);
  const [endDate, setEndDate] = useState(initialBounds.end);
  const [roleFilter, setRoleFilter] = useState("all");
  const [regionFilter, setRegionFilter] = useState("all");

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
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load field team performance data."
      );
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
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load field team performance data."
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [startDate, endDate, userScope]);

  // Base field team sales (BA, VSR, MS with normalized role matching)
  const fieldSalesAll = useMemo(() => {
    return allSales.filter((s) => normalizeFieldRoleKey(s.staff_role) !== null);
  }, [allSales]);

  // Available region options from field team sales
  const regionOptions = useMemo(() => {
    const set = new Set<string>();
    fieldSalesAll.forEach((s) => {
      const reg = s.outlet_region || s.staff_region || s.outlet_state;
      if (reg) set.add(reg);
    });
    return Array.from(set).sort();
  }, [fieldSalesAll]);

  // Apply role & region filters
  const sales = useMemo(() => {
    return fieldSalesAll.filter((s) => {
      const normRole = normalizeFieldRoleKey(s.staff_role);
      if (roleFilter !== "all" && normRole !== roleFilter) return false;
      if (regionFilter !== "all") {
        const reg = s.outlet_region || s.staff_region || s.outlet_state || "National";
        if (reg !== regionFilter) return false;
      }
      return true;
    });
  }, [fieldSalesAll, roleFilter, regionFilter]);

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

  // 1. Role Contribution (BA vs VSR vs MS)
  const rolePerformance = useMemo(() => {
    const map = new Map<
      FieldRoleKey,
      { role: FieldRoleKey; revenue: number; units: number; orders: number }
    >();
    FIELD_ROLES.forEach((r) => map.set(r, { role: r, revenue: 0, units: 0, orders: 0 }));

    sales.forEach((s) => {
      const roleKey = normalizeFieldRoleKey(s.staff_role);
      if (roleKey && map.has(roleKey)) {
        const item = map.get(roleKey)!;
        item.revenue += Number(s.total_amount ?? 0);
        item.units += Number(s.quantity ?? 0);
        item.orders += 1;
      }
    });
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [sales]);

  // 2. Individual Sales Performance (Reps)
  const repPerformance = useMemo(() => {
    const map = new Map<
      string,
      { name: string; role: string; revenue: number; units: number; orders: number; paid: number }
    >();
    sales.forEach((s) => {
      const name = s.staff || "Unknown Agent";
      const roleKey = normalizeFieldRoleKey(s.staff_role);
      const roleLabel = roleKey ? ROLE_LABELS[roleKey] : s.staff_role || "Field Rep";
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

  // 3. Daily Breakdown (Revenue & Units — keep latest 30 active days for crisp chart rendering)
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

  // 4. Sales in Regions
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

  // 5. Sales by Products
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
      const normRole = normalizeFieldRoleKey(s.staff_role);
      const roleLabel = normRole ? ROLE_LABELS[normRole] : s.staff_role || "";
      const total = Number(s.total_amount ?? 0);
      const paid = Number(s.amount_paid ?? 0);
      const bal = Math.max(0, Number(s.balance ?? total - paid));
      return [
        s.sale_date || (s.created_at ? s.created_at.split("T")[0] : ""),
        `"${(s.staff || "Field Rep").replace(/"/g, '""')}"`,
        `"${roleLabel.replace(/"/g, '""')}"`,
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
    a.download = `pen-edge-field-performance-${period}-${formatLocalYmd(new Date())}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="reports-page">
      {/* HEADER */}
      <div className="reports-header-box">
        <div className="reports-title-wrap">
          <div className="reports-icon-box">
            <Users size={24} />
          </div>
          <div>
            <h2>Field Team Performance (BA, VSR, MS)</h2>
            <p>
              Execution tracking, details, and trends strictly for Brand Ambassadors, Van Sales
              Reps, and Market Sitters.
            </p>
          </div>
        </div>
        <div className="reports-controls" style={{ flexWrap: "wrap", alignItems: "center" }}>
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

          <div style={{ minWidth: 190 }}>
            <SearchableSelect
              value={roleFilter}
              onChange={setRoleFilter}
              icon={<Users size={14} />}
              placeholder="All Field Roles"
              searchPlaceholder="Search role..."
              ariaLabel="Filter by field role"
              options={[
                { value: "all", label: "All Field Roles" },
                ...FIELD_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] })),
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
          message="Compiling field team report"
          hint="Aggregating performance metrics and revenue by representative"
        />
      ) : (
        <div className="reports-content-container">
          {/* PRIMARY KPI SUMMARY STRIP */}
          <div className="report-kpi-strip">
            <div className="report-kpi-item">
              <span className="rkpi-label">Field Team Revenue</span>
              <strong className="rkpi-value">{formatCurrency(totalRevenue)}</strong>
              <div className="rkpi-footer">
                <DollarSign size={13} /> <span>Top Line Value</span>
              </div>
            </div>
            <div className="report-kpi-item">
              <span className="rkpi-label">Total Volume Sold</span>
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
              <span className="rkpi-label">Average Deal Size</span>
              <strong className="rkpi-value">{formatCurrency(avgOrderValue)}</strong>
              <div className="rkpi-footer">
                <TrendingUp size={13} /> <span>Across {sales.length} Deals</span>
              </div>
            </div>
          </div>

          <div className="report-grid-2col">
            {/* ROLE CONTRIBUTION OVERVIEW */}
            <div className="report-card full-span">
              <div className="rcard-head">
                <h3>
                  <Users size={16} /> Role Contribution (BA vs VSR vs MS)
                </h3>
              </div>
              <div className="rcard-body scrollable">
                <div
                  className="report-list-blocks"
                  style={{ display: "flex", flexDirection: "row", flexWrap: "wrap" }}
                >
                  {rolePerformance.map((roleInfo) => (
                    <div
                      className="report-list-block"
                      style={{
                        flex: "1 1 250px",
                        borderBottom: "none",
                        borderRight: "1px solid #f1f5f9",
                      }}
                      key={roleInfo.role}
                    >
                      <div
                        className="rlb-left"
                        style={{ flexDirection: "column", alignItems: "flex-start", gap: "8px" }}
                      >
                        <strong>{ROLE_LABELS[roleInfo.role]}</strong>
                        <span style={{ fontSize: "13px" }}>
                          {roleInfo.orders} Transactions · {roleInfo.units.toLocaleString()} Units
                        </span>
                      </div>
                      <div className="rlb-right" style={{ textAlign: "left", marginTop: "12px" }}>
                        <strong style={{ fontSize: "20px" }}>
                          {formatCurrency(roleInfo.revenue)}
                        </strong>
                        <span
                          style={{
                            display: "inline-block",
                            background: "#ecfdf5",
                            color: "#065f46",
                            padding: "2px 8px",
                            borderRadius: "10px",
                            fontSize: "12px",
                            marginTop: "6px",
                          }}
                        >
                          {totalRevenue > 0
                            ? Math.round((roleInfo.revenue / totalRevenue) * 100)
                            : 0}
                          % Share
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* DAILY BREAKDOWN CHART */}
            <div className="report-card full-span">
              <div className="rcard-head">
                <h3>Daily Revenue Progression (Field Teams)</h3>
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
                          No field team sales recorded for this period.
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
            <div className="report-card full-span">
              <div className="rcard-head">
                <h3>
                  <Package size={16} /> Beverage Product Mix (Field Teams)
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
          </div>
        </div>
      )}
    </div>
  );
}
