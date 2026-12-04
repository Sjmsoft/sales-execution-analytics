import { useState, useMemo } from "react";
import { Download, Search } from "lucide-react";
import type { SalesTargetSummary, TeamActivityMetrics } from "../../services/teamActivityService";
import {
  exportSalesSummaryToCsv,
  formatCurrencyNaira,
} from "../../services/teamActivityService";

interface TabSalesSummaryProps {
  salesSummaries: SalesTargetSummary[];
  metrics: TeamActivityMetrics;
}

export default function TabSalesSummary({
  salesSummaries,
  metrics,
}: TabSalesSummaryProps) {
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    if (!search.trim()) return salesSummaries;
    const q = search.toLowerCase().trim();
    return salesSummaries.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.role.toLowerCase().includes(q) ||
        s.region.toLowerCase().includes(q)
    );
  }, [salesSummaries, search]);

  const filteredTotals = useMemo(() => {
    const totalSales = filtered.reduce((sum, s) => sum + s.totalSalesCases, 0);
    const totalTarget = filtered.reduce((sum, s) => sum + s.totalTargetCases, 0);
    const variance = totalSales - totalTarget;
    const allBottles = filtered.length > 0 && filtered.every((s) => s.unitLabel === "bottles");
    const allCases = filtered.length > 0 && filtered.every((s) => s.unitLabel === "cases");
    const unitWord = allBottles ? "bottles" : allCases ? "cases" : "units";
    return { totalSales, totalTarget, variance, unitWord };
  }, [filtered]);

  const handleExportCsv = () => {
    exportSalesSummaryToCsv(filtered, "Sales_Target_Variance_Summary.csv");
  };

  return (
    <div>
      {/* 3 Summary KPI Cards */}
      <div className="ta-target-kpi-grid">
        {/* Total Sales */}
        <div className="ta-target-kpi-card">
          <div className="ta-target-kpi-title">Total Sales</div>
          <div className="ta-target-kpi-value">
            {filteredTotals.totalSales.toLocaleString()} {filteredTotals.unitWord}
          </div>
          <div className="ta-target-kpi-sub">
            Across {filtered.length} team {filtered.length === 1 ? "member" : "members"}
          </div>
        </div>

        {/* Total Target */}
        <div className="ta-target-kpi-card">
          <div className="ta-target-kpi-title">Total Target</div>
          <div className="ta-target-kpi-value">
            {filteredTotals.totalTarget.toLocaleString()} {filteredTotals.unitWord}
          </div>
          <div className="ta-target-kpi-sub">For {metrics.dateRangeLabel}</div>
        </div>

        {/* Target Variance */}
        <div className="ta-target-kpi-card">
          <div className="ta-target-kpi-title">Target Variance</div>
          <div
            className={`ta-target-kpi-value ${
              filteredTotals.variance < 0 ? "variance-neg" : ""
            }`}
            style={{
              color: filteredTotals.variance >= 0 ? "#059669" : undefined,
            }}
          >
            {filteredTotals.variance > 0
              ? `+${filteredTotals.variance.toLocaleString()}`
              : filteredTotals.variance.toLocaleString()}{" "}
            {filteredTotals.unitWord}
          </div>
          <div className="ta-target-kpi-sub">Sold minus target</div>
        </div>
      </div>

      {/* Main Table Content Card */}
      <div className="ta-content-card">
        <div className="ta-card-header">
          <div className="ta-card-title-wrap">
            <h3>Sales Summary</h3>
            <div className="ta-card-subtitle">
              Sales, target, and variance for each visible team member in the selected date range.
            </div>
          </div>

          <div className="ta-card-controls">
            <div className="ta-search-input-wrap">
              <Search size={15} className="ta-search-icon" />
              <input
                type="text"
                className="ta-search-input"
                placeholder="Filter sales by rep or region..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <button
              type="button"
              className="ta-btn-secondary"
              onClick={handleExportCsv}
            >
              <Download size={14} />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Table */}
        <div className="ta-table-scroll-container">
          <table className="ta-table">
            <thead>
              <tr>
                <th style={{ width: "20%" }}>Team member</th>
                <th style={{ width: "16%" }}>Role</th>
                <th style={{ width: "15%" }}>Region</th>
                <th style={{ width: "11%", textAlign: "right" }}>Total sales</th>
                <th style={{ width: "11%", textAlign: "right" }}>Total target</th>
                <th style={{ width: "11%", textAlign: "right" }}>Variance</th>
                <th style={{ width: "8%", textAlign: "right" }}>Attain.</th>
                <th style={{ width: "12%", textAlign: "right" }}>Revenue</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: "center", padding: "40px", color: "#64748b" }}>
                    No sales target records found.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const isNegative = item.varianceCases < 0;
                  return (
                    <tr key={item.id}>
                      {/* Member */}
                      <td>
                        <span className="ta-staff-name" style={{ fontSize: "13.5px" }}>
                          {item.name}
                        </span>
                      </td>

                      {/* Role */}
                      <td>
                        <span style={{ color: "#334155", fontWeight: 500, fontSize: "13px" }}>
                          {item.role}
                        </span>
                      </td>

                      {/* Region */}
                      <td>
                        <span style={{ color: "#475569", fontSize: "13px" }}>
                          {item.region}
                        </span>
                      </td>

                      {/* Total Sales */}
                      <td style={{ textAlign: "right", fontWeight: 700, color: "#1e293b", fontSize: "13px" }}>
                        {item.totalSalesCases.toLocaleString()} {item.unitLabel}
                      </td>

                      {/* Total Target */}
                      <td style={{ textAlign: "right", fontWeight: 600, color: "#475569", fontSize: "13px" }}>
                        {item.totalTargetCases.toLocaleString()} {item.unitLabel}
                      </td>

                      {/* Variance */}
                      <td style={{ textAlign: "right" }}>
                        <span className={`ta-variance-pill ${isNegative ? "negative" : "positive"}`}>
                          {item.varianceCases > 0 ? `+${item.varianceCases.toLocaleString()}` : item.varianceCases.toLocaleString()} {item.unitLabel}
                        </span>
                      </td>

                      {/* Attainment % */}
                      <td style={{ textAlign: "right", fontWeight: 600, fontSize: "13px", color: item.attainmentPercent >= 100 ? "#059669" : "#334155" }}>
                        {item.totalTargetCases > 0 ? `${item.attainmentPercent}%` : "—"}
                      </td>

                      {/* Revenue */}
                      <td style={{ textAlign: "right" }}>
                        <span className="ta-amount-cell" style={{ fontSize: "13px" }}>
                          {formatCurrencyNaira(item.totalRevenue)}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
