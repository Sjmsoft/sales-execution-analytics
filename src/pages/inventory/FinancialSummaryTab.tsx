import { useMemo, useState } from "react";
import { Download, Search } from "lucide-react";
import type { DrinkType } from "../../services/referenceService";
import type { Sale } from "../../services/salesService";
import {
  formatCasesAndBottles,
  type InventoryStockRecord,
  type StockMovement,
  type Warehouse,
} from "../../services/inventoryService";
import { UNIT_TYPE_VALUES } from "../../config/choices";

interface FinancialSummaryTabProps {
  warehouses: Warehouse[];
  stock: InventoryStockRecord[];
  movements: StockMovement[];
  sales: Sale[];
  drinks: DrinkType[];
  unitMode: "cases" | "bottles";
}

function formatNaira(v: number): string {
  return `₦${Number(v || 0).toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;
}

function formatCaseTotal(cases: number): string {
  const rounded = Math.round(cases * 100) / 100;
  return `${rounded.toLocaleString("en-NG", { maximumFractionDigits: 2 })} cs`;
}

function formatStock(bottles: number, bpc: number, mode: "cases" | "bottles"): string {
  if (mode === "bottles") return `${Math.round(bottles).toLocaleString("en-NG")} btl`;
  return formatCasesAndBottles(bottles, bpc);
}

export function FinancialSummaryTab({
  warehouses,
  stock,
  movements,
  sales,
  drinks,
  unitMode,
}: FinancialSummaryTabProps) {
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [search, setSearch] = useState("");

  const summary = useMemo(() => {
    const mainWhIds = new Set(
      warehouses.filter((w) => w.warehouseType === "main").map((w) => w.id)
    );
    const fromTs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toTs = dateTo ? new Date(`${dateTo}T23:59:59`).getTime() : null;
    const q = search.trim().toLowerCase();

    const drinkByName = new Map(drinks.map((d) => [d.name.trim().toLowerCase(), d]));

    // Build fallback WAC unit cost per product name from current stock rows
    const stockCostByName = new Map<string, { costSum: number; qtySum: number }>();
    for (const s of stock) {
      if (s.avgUnitCost <= 0) continue;
      const key = s.productName.trim().toLowerCase();
      const prev = stockCostByName.get(key) || { costSum: 0, qtySum: 0 };
      const w = Math.max(1, s.onHandBottles);
      stockCostByName.set(key, {
        costSum: prev.costSum + s.avgUnitCost * w,
        qtySum: prev.qtySum + w,
      });
    }

    type Row = {
      key: string;
      productName: string;
      bottlesPerCase: number;
      receivedBottles: number;
      receivedCost: number;
      soldBottles: number;
      soldRevenue: number;
      soldCount: number;
    };

    const byProduct = new Map<string, Row>();
    const ensureRow = (name: string, bpc?: number): Row => {
      const clean = (name || "Unknown Product").trim();
      const key = clean.toLowerCase();
      let row = byProduct.get(key);
      if (!row) {
        const matched = drinkByName.get(key);
        row = {
          key,
          productName: matched?.name || clean,
          bottlesPerCase: Math.max(1, Number(matched?.bottles_per_case || bpc || 12)),
          receivedBottles: 0,
          receivedCost: 0,
          soldBottles: 0,
          soldRevenue: 0,
          soldCount: 0,
        };
        byProduct.set(key, row);
      }
      return row;
    };

    // 1. Goods Received into Main Warehouse
    for (const m of movements) {
      if (m.movementType !== "receipt") continue;
      if (m.destinationWarehouseId && mainWhIds.size > 0 && !mainWhIds.has(m.destinationWarehouseId)) {
        continue;
      }
      const ts = new Date(m.createdAt).getTime();
      if (fromTs !== null && ts < fromTs) continue;
      if (toTs !== null && ts > toTs) continue;

      const row = ensureRow(m.productName, m.bottlesPerCase);
      const qty = Math.max(0, Number(m.quantityBottles || 0));
      row.receivedBottles += qty;
      row.receivedCost += qty * Number(m.unitCost || 0);
    }

    // 2. Total Sold by All Outlets
    for (const s of sales) {
      const dateStr = (s.sale_date || s.created_at || "").slice(0, 10);
      if (dateStr) {
        const ts = new Date(`${dateStr}T12:00:00`).getTime();
        if (fromTs !== null && ts < fromTs) continue;
        if (toTs !== null && ts > toTs) continue;
      }
      const row = ensureRow(s.drink_type || "Unknown Product");
      const rawQty = Math.max(0, Number(s.quantity || 0));
      const qtyBottles =
        s.unit_type === UNIT_TYPE_VALUES.cases ? rawQty * row.bottlesPerCase : rawQty;
      row.soldBottles += qtyBottles;
      row.soldRevenue += Math.max(0, Number(s.total_amount || 0));
      row.soldCount += 1;
    }

    const rows = Array.from(byProduct.values())
      .filter((r) => !q || r.productName.toLowerCase().includes(q))
      .map((r) => {
        const fallbackStock = stockCostByName.get(r.key);
        const avgUnitCost =
          r.receivedBottles > 0 && r.receivedCost > 0
            ? r.receivedCost / r.receivedBottles
            : fallbackStock && fallbackStock.qtySum > 0
            ? fallbackStock.costSum / fallbackStock.qtySum
            : 0;

        const cogs = r.soldBottles * avgUnitCost;
        const grossProfit = r.soldRevenue - cogs;
        const grossMarginPct =
          r.soldRevenue > 0 ? Math.round((grossProfit / r.soldRevenue) * 1000) / 10 : 0;

        const cashRecovery = r.soldRevenue - r.receivedCost;
        const sellThroughPct =
          r.receivedBottles > 0
            ? Math.min(999, Math.round((r.soldBottles / r.receivedBottles) * 1000) / 10)
            : 0;
        const recoveryPct =
          r.receivedCost > 0
            ? Math.round((r.soldRevenue / r.receivedCost) * 1000) / 10
            : 0;

        return {
          ...r,
          avgUnitCost,
          cogs,
          grossProfit,
          grossMarginPct,
          cashRecovery,
          sellThroughPct,
          recoveryPct,
          receivedCases: Math.round((r.receivedBottles / r.bottlesPerCase) * 100) / 100,
          soldCases: Math.round((r.soldBottles / r.bottlesPerCase) * 100) / 100,
          remainingBottles: r.receivedBottles - r.soldBottles,
        };
      })
      .sort((a, b) => Math.max(b.soldRevenue, b.receivedCost) - Math.max(a.soldRevenue, a.receivedCost));

    const totals = rows.reduce(
      (acc, r) => {
        acc.receivedBottles += r.receivedBottles;
        acc.receivedCases += r.receivedCases;
        acc.receivedCost += r.receivedCost;
        acc.soldBottles += r.soldBottles;
        acc.soldCases += r.soldCases;
        acc.soldRevenue += r.soldRevenue;
        acc.soldCount += r.soldCount;
        acc.cogs += r.cogs;
        acc.grossProfit += r.grossProfit;
        return acc;
      },
      {
        receivedBottles: 0,
        receivedCases: 0,
        receivedCost: 0,
        soldBottles: 0,
        soldCases: 0,
        soldRevenue: 0,
        soldCount: 0,
        cogs: 0,
        grossProfit: 0,
      }
    );

    const grossMarginPct =
      totals.soldRevenue > 0
        ? Math.round((totals.grossProfit / totals.soldRevenue) * 1000) / 10
        : 0;
    const cashRecovery = totals.soldRevenue - totals.receivedCost;
    const costRecoveryPct =
      totals.receivedCost > 0
        ? Math.round((totals.soldRevenue / totals.receivedCost) * 1000) / 10
        : 0;
    const volumeSellThroughPct =
      totals.receivedBottles > 0
        ? Math.round((totals.soldBottles / totals.receivedBottles) * 1000) / 10
        : 0;

    return { rows, totals, grossMarginPct, cashRecovery, costRecoveryPct, volumeSellThroughPct };
  }, [warehouses, stock, movements, sales, drinks, dateFrom, dateTo, search]);

  function exportCsv() {
    const header = [
      "Product", "Bottles per Case", "Received Qty (Btl)", "Received Cost (NGN)",
      "Sold Qty (Btl)", "Sold Revenue (NGN)", "COGS (NGN)", "Gross Profit (NGN)",
      "Gross Margin (%)", "Cash Recovery (NGN)", "Volume Sell-Through (%)",
      "Est Remaining (Btl)",
    ];
    const rows = summary.rows.map((r) => [
      r.productName,
      String(r.bottlesPerCase),
      String(r.receivedBottles),
      String(Math.round(r.receivedCost)),
      String(r.soldBottles),
      String(Math.round(r.soldRevenue)),
      String(Math.round(r.cogs)),
      String(Math.round(r.grossProfit)),
      String(r.grossMarginPct),
      String(Math.round(r.cashRecovery)),
      String(r.sellThroughPct),
      String(r.remainingBottles),
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `inventory-financial-summary-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Filter Bar */}
      <div style={{ ...cardStyle, padding: "14px 18px", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, flex: 1 }}>
          <div style={{ position: "relative", flex: "1 1 200px", maxWidth: 260 }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by product..."
              style={{ ...inputStyle, paddingLeft: 32 }}
            />
          </div>
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} style={{ ...inputStyle, width: "auto" }} aria-label="From date" />
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} style={{ ...inputStyle, width: "auto" }} aria-label="To date" />
          {(dateFrom || dateTo || search) && (
            <button type="button" onClick={() => { setDateFrom(""); setDateTo(""); setSearch(""); }} style={secondaryBtnStyle}>
              Clear
            </button>
          )}
        </div>
        <button type="button" onClick={exportCsv} style={secondaryBtnStyle}>
          <Download size={14} />
          <span>Export CSV</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14 }}>
        <KpiCard
          label="Received into Main (Cost)"
          value={formatNaira(summary.totals.receivedCost)}
          sub={
            unitMode === "cases"
              ? `${formatCaseTotal(summary.totals.receivedCases)} (${summary.totals.receivedBottles.toLocaleString()} btl)`
              : `${summary.totals.receivedBottles.toLocaleString()} btl (${formatCaseTotal(summary.totals.receivedCases)})`
          }
        />
        <KpiCard
          label="Total Sold (All Outlets)"
          value={formatNaira(summary.totals.soldRevenue)}
          sub={`${formatCaseTotal(summary.totals.soldCases)} • ${summary.totals.soldCount.toLocaleString()} sales`}
        />
        <KpiCard
          label="Gross Profit (COGS Basis)"
          value={`${summary.totals.grossProfit >= 0 ? "+" : ""}${formatNaira(summary.totals.grossProfit)}`}
          sub={`Margin: ${summary.grossMarginPct}% • COGS: ${formatNaira(summary.totals.cogs)}`}
        />
        <KpiCard
          label="Cash Recovery (Sales − Cost)"
          value={`${summary.cashRecovery >= 0 ? "+" : ""}${formatNaira(summary.cashRecovery)}`}
          sub={`Cost recovered: ${summary.costRecoveryPct}% • Sell-through: ${summary.volumeSellThroughPct}%`}
        />
      </div>

      {/* Per-Product Financial Comparison Table */}
      <section style={cardStyle}>
        <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 800, color: "#0f172a" }}>
          Main Warehouse Received vs Total Sold (All Outlets)
        </h2>
        <p style={{ margin: "4px 0 14px", fontSize: 12.5, color: "#64748b" }}>
          Shows both <strong>Gross Profit (COGS)</strong> on units sold and <strong>Cash Recovery</strong> against total stock received into the Main Company Warehouse.
        </p>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>
                <th style={thStyle}>Product (SKU)</th>
                <th style={thStyle}>Received Qty</th>
                <th style={thStyle}>Received Cost</th>
                <th style={thStyle}>Sold Qty</th>
                <th style={thStyle}>Sold Revenue</th>
                <th style={thStyle}>COGS</th>
                <th style={thStyle}>Gross Profit / Margin</th>
                <th style={thStyle}>Cash Recovery</th>
                <th style={thStyle}>Sell-Through</th>
                <th style={thStyle}>Est. Rem.</th>
              </tr>
            </thead>
            <tbody>
              {summary.rows.map((r) => {
                const barPct = Math.min(100, Math.max(0, r.sellThroughPct));
                return (
                  <tr key={r.key} style={{ borderBottom: "1px solid #f1f5f9" }}>
                    <td style={tdStyle}>
                      <div style={{ fontWeight: 700, color: "#0f172a" }}>{r.productName}</div>
                      <div style={{ fontSize: 11, color: "#64748b" }}>{r.bottlesPerCase} btl/cs • Avg {formatNaira(r.avgUnitCost)}/btl</div>
                    </td>
                    <td style={tdStyle}>{formatStock(r.receivedBottles, r.bottlesPerCase, unitMode)}</td>
                    <td style={tdStyle}>{formatNaira(r.receivedCost)}</td>
                    <td style={tdStyle}>{formatStock(r.soldBottles, r.bottlesPerCase, unitMode)}</td>
                    <td style={{ ...tdStyle, fontWeight: 700, color: "#065f46" }}>{formatNaira(r.soldRevenue)}</td>
                    <td style={tdStyle}>{formatNaira(r.cogs)}</td>
                    <td style={{ ...tdStyle, fontWeight: 700, color: r.grossProfit >= 0 ? "#065f46" : "#b91c1c" }}>
                      {r.grossProfit >= 0 ? "+" : ""}{formatNaira(r.grossProfit)}
                      <div style={{ fontSize: 11, fontWeight: 600, color: "#64748b" }}>{r.grossMarginPct}% margin</div>
                    </td>
                    <td style={{ ...tdStyle, fontWeight: 600, color: r.cashRecovery >= 0 ? "#065f46" : "#b45309" }}>
                      {r.cashRecovery >= 0 ? "+" : ""}{formatNaira(r.cashRecovery)}
                    </td>
                    <td style={{ ...tdStyle, minWidth: 115 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <div style={{ flex: 1, height: 6, background: "#e2e8f0", borderRadius: 999, overflow: "hidden" }}>
                          <div style={{ width: `${barPct}%`, height: "100%", background: barPct >= 80 ? "#059669" : barPct >= 40 ? "#0284c7" : "#d97706" }} />
                        </div>
                        <span style={{ fontSize: 11, fontWeight: 700, color: "#334155" }}>{r.sellThroughPct}%</span>
                      </div>
                    </td>
                    <td style={{ ...tdStyle, color: r.remainingBottles < 0 ? "#b91c1c" : "#334155", fontWeight: 600 }}>
                      {formatStock(r.remainingBottles, r.bottlesPerCase, unitMode)}
                    </td>
                  </tr>
                );
              })}
              {summary.rows.length === 0 && (
                <tr>
                  <td colSpan={10} style={{ padding: 24, textAlign: "center", color: "#94a3b8" }}>
                    No receipts or sales found for the selected period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function KpiCard({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div style={cardStyle}>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.03em" }}>{label}</div>
      <div style={{ fontSize: 21, fontWeight: 800, color: "#0f172a", marginTop: 6, letterSpacing: "-0.02em" }}>{value}</div>
      <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 4 }}>{sub}</div>
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  background: "#ffffff",
  border: "1px solid #e2e8f0",
  borderRadius: 14,
  padding: "18px 20px",
  boxShadow: "0 2px 10px rgba(15,23,42,0.04)",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "8px 10px",
  borderRadius: 8,
  border: "1px solid #cbd5e1",
  background: "#ffffff",
  fontSize: 13,
  color: "#0f172a",
  boxSizing: "border-box",
};

const secondaryBtnStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 5,
  padding: "6px 10px",
  borderRadius: 8,
  border: "1px solid #cbd5e1",
  background: "#ffffff",
  color: "#334155",
  fontSize: 12,
  fontWeight: 600,
  cursor: "pointer",
};

const thStyle: React.CSSProperties = { padding: "8px 10px", whiteSpace: "nowrap" };
const tdStyle: React.CSSProperties = { padding: "10px", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };
