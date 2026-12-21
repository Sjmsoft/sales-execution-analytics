import {
  ArrowLeftRight,
  BookOpen,
  Boxes,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  History,
  Info,
  LayoutDashboard,
  PackagePlus,
  Store,
  TrendingUp,
  Warehouse,
} from "lucide-react";

type GuideTargetTab =
  | "overview"
  | "warehouses"
  | "stock"
  | "receive"
  | "transfers"
  | "orders"
  | "adjustments"
  | "financial"
  | "ledger";

interface InventoryUserGuideTabProps {
  onNavigateTab: (tab: GuideTargetTab) => void;
}

const WORKFLOW_STEPS = [
  {
    step: "1",
    title: "Verify Warehouses & Products",
    desc: "Confirm your Main Warehouse and Regional Hubs (Port Harcourt, Abuja, Lagos Mainland) are Active under Warehouses, and verify each product's Bottles per Case in Settings → Drinks & Products.",
    tab: "warehouses" as GuideTargetTab,
    cta: "Open Warehouses",
  },
  {
    step: "2",
    title: "Receive Stock (GRN) into Main Warehouse",
    desc: "Record incoming supplier deliveries into the Main Company Warehouse with unit cost, optional batch number, and expiry date. Weighted Average Cost (WAC) recalculates automatically.",
    tab: "receive" as GuideTargetTab,
    cta: "Receive Stock",
  },
  {
    step: "3",
    title: "Transfer to Regional Hubs & Confirm Receipt",
    desc: "Dispatch transfers from Main to Port Harcourt, Abuja, or Lagos Mainland. Shipments stay In Transit until the receiving hub clicks Confirm Received (recording any transit damage or shortage).",
    tab: "transfers" as GuideTargetTab,
    cta: "Open Transfers",
  },
  {
    step: "4",
    title: "Fulfill Outlet Orders (MT Direct vs Regional)",
    desc: "Select any outlet. Outlets marked Modern Trade automatically route directly to the Main Warehouse; standard outlets automatically route to their matching active Regional Warehouse.",
    tab: "orders" as GuideTargetTab,
    cta: "Outlet Orders",
  },
  {
    step: "5",
    title: "Reconcile Stock & Review Financials",
    desc: "Run periodic physical stocktakes, dispose of damaged bottles, and track Gross Profit (COGS), Cash Recovery, and Sell-Through % under Financial Summary.",
    tab: "financial" as GuideTargetTab,
    cta: "Financial Summary",
  },
];

const TAB_GUIDES: {
  tab: GuideTargetTab;
  title: string;
  icon: React.ReactNode;
  summary: string;
  bullets: string[];
}[] = [
  {
    tab: "overview",
    title: "Overview",
    icon: <LayoutDashboard size={16} color="#059669" />,
    summary: "Executive control tower showing live stock health across the entire network.",
    bullets: [
      "Top KPI cards track Total Valuation (WAC), Main vs Regional balances, In-Transit stock, Days of Cover (DOH), and 30-day Sell-Through %.",
      "Warehouse Network Summary shows active/inactive status, capacity utilization bars, and reorder alerts per hub.",
      "FEFO Expiry Watchlist highlights batches expiring within 90 days (expired batches appear in red).",
    ],
  },
  {
    tab: "warehouses",
    title: "Warehouses",
    icon: <Warehouse size={16} color="#0284c7" />,
    summary: "Manage all company and regional warehouse hubs and contact details.",
    bullets: [
      "Add new regional hubs or click Edit to update manager name, phone, email, address, capacity, operating hours, and lead time.",
      "Toggle Active / Inactive safely — inactive hubs are hidden from new GRN, transfer, and order forms while keeping history intact.",
      "Export the full warehouse directory to CSV.",
    ],
  },
  {
    tab: "stock",
    title: "Stock Levels",
    icon: <Boxes size={16} color="#7c3aed" />,
    summary: "SKU-by-SKU balances and replenishment thresholds per warehouse.",
    bullets: [
      "Filter by warehouse, health status (Out of Stock, Critical, Low, Healthy, Overstock), or product search.",
      "Click Set on any row to customize Reorder Point (ROP), Safety Stock, Max/Par Level, and Lead Time.",
      "Quantities display clearly in Cases and loose Bottles (using each product's bottles per case).",
    ],
  },
  {
    tab: "receive",
    title: "Receive (GRN)",
    icon: <PackagePlus size={16} color="#059669" />,
    summary: "Log incoming supplier or factory deliveries into a warehouse.",
    bullets: [
      "Enter quantity in Cases or Bottles — a live conversion preview confirms total bottles and total cost before saving.",
      "Unit cost updates Weighted Average Cost (WAC) atomically.",
      "Optional Batch Number and Expiry Date feed the FEFO Expiry Watchlist.",
    ],
  },
  {
    tab: "transfers",
    title: "Transfers",
    icon: <ArrowLeftRight size={16} color="#0284c7" />,
    summary: "Two-step stock movement between Main and Regional warehouses.",
    bullets: [
      "Live Source & Destination stock snapshot shows current balances and remaining stock after transfer.",
      "Dispatched stock deducts from the source immediately and moves to In-Transit Shipments.",
      "Click Confirm Received on arrival to enter Good Bottles, Damaged in Transit, and notes — any missing bottles are auto-logged as a transit shortage variance.",
    ],
  },
  {
    tab: "orders",
    title: "Outlet Orders",
    icon: <Store size={16} color="#7c3aed" />,
    summary: "Dispatch orders to outlets with automatic Modern Trade vs Regional routing.",
    bullets: [
      "Search outlets by name, region, or [Modern Trade] tag.",
      "Modern Trade outlets default to Main Company Warehouse; standard outlets default to their Regional Warehouse.",
      "Review all dispatched orders in the Outlet Orders Summary List below the form, filter by channel, or export CSV.",
    ],
  },
  {
    tab: "adjustments",
    title: "Stocktake & Adj.",
    icon: <ClipboardCheck size={16} color="#d97706" />,
    summary: "Audited physical counts, breakage logging, and damaged stock disposal.",
    bullets: [
      "Physical Stocktake Count: enter actual counted cases/bottles; live preview shows exact variance and ₦ impact.",
      "Mark Damaged / Breakage: moves stock out of Available (ATP) into Damaged.",
      "Dispose Damaged Stock: permanently removes discarded damaged bottles from both On-Hand and Damaged.",
      "Every adjustment requires a mandatory reason for audit compliance.",
    ],
  },
  {
    tab: "financial",
    title: "Financial Summary",
    icon: <TrendingUp size={16} color="#059669" />,
    summary: "Compare Main Warehouse receipts against total sales across all outlets.",
    bullets: [
      "Gross Profit (COGS Basis) & Margin % measure true profitability on sold units (Sold Revenue − Sold Qty × Avg Unit Cost).",
      "Cash Recovery compares total outlet revenue against total Main Warehouse purchase cost.",
      "Filter by date range or product and export to CSV.",
    ],
  },
  {
    tab: "ledger",
    title: "Ledger",
    icon: <History size={16} color="#475569" />,
    summary: "Immutable audit trail of every stock movement.",
    bullets: [
      "Search by reference (GRN-, TRF-, MTO-, DSP-, STK-, DMG-, ADJ-), product, outlet, or batch.",
      "Filter by movement type and date range, browse paginated entries, or export CSV for accounting.",
    ],
  },
];

const METRICS_GLOSSARY = [
  { term: "Available (ATP)", formula: "On-Hand − Reserved − Damaged", meaning: "Stock actually available to transfer or dispatch right now." },
  { term: "WAC (Weighted Average Cost)", formula: "(Old Qty × Old Cost + New Qty × New Cost) ÷ Total Qty", meaning: "Automatically recalculated on every GRN receipt for accurate inventory valuation and COGS." },
  { term: "Days of Cover (DOH)", formula: "Available Bottles ÷ Avg Daily Outflow (30d)", meaning: "How many days current stock will last at recent demand speed (<7d Critical, <14d Low)." },
  { term: "Reorder Point (ROP)", formula: "(Avg Daily Demand × Lead Time Days) + Safety Stock", meaning: "Stock threshold that triggers a Low Stock reorder alert." },
  { term: "Sell-Through Rate (%)", formula: "(Units Sold or Dispatched ÷ Units Received) × 100", meaning: "Percentage of received inventory converted into outlet sales/dispatches." },
  { term: "Gross Profit vs Cash Recovery", formula: "Gross Profit = Revenue − COGS | Cash Recovery = Revenue − Total Received Cost", meaning: "Gross Profit shows margin on sold units; Cash Recovery shows how much of your total stock purchase cost has been recouped." },
];

export function InventoryUserGuideTab({ onNavigateTab }: InventoryUserGuideTabProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Intro Banner */}
      <section style={{ ...cardStyle, background: "#f0fdf4", borderColor: "#bbf7d0" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: "#059669", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <BookOpen size={20} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: 16.5, fontWeight: 800, color: "#064e3b" }}>
              Inventory &amp; Warehouse Control — User Guide
            </h2>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "#065f46", lineHeight: 1.55 }}>
              This module is restricted to <strong>Administrators</strong> and <strong>National Sales Managers (NSM)</strong>. Every receipt, transfer, outlet dispatch, and adjustment is executed atomically in the database and logged in an immutable audit ledger.
            </p>
          </div>
        </div>
      </section>

      {/* 5-Step Quick Start */}
      <section style={cardStyle}>
        <h3 style={sectionTitleStyle}>Quick Start Workflow</h3>
        <p style={sectionSubStyle}>Follow these 5 steps for day-to-day warehouse operations.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
          {WORKFLOW_STEPS.map((s) => (
            <div key={s.step} style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: 14, background: "#f8fafc", display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ width: 24, height: 24, borderRadius: 999, background: "#059669", color: "#fff", fontSize: 12, fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                  {s.step}
                </span>
                <strong style={{ fontSize: 13.5, color: "#0f172a" }}>{s.title}</strong>
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: "#475569", lineHeight: 1.5, flex: 1 }}>{s.desc}</p>
              <button
                type="button"
                onClick={() => onNavigateTab(s.tab)}
                style={{ alignSelf: "flex-start", background: "none", border: "none", padding: 0, color: "#059669", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
              >
                {s.cta} →
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Tab-by-Tab Reference */}
      <section style={cardStyle}>
        <h3 style={sectionTitleStyle}>Tab-by-Tab Reference</h3>
        <p style={sectionSubStyle}>What each tab does and how to use it effectively.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 12 }}>
          {TAB_GUIDES.map((g) => (
            <div key={g.tab} style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: 14, background: "#ffffff", display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {g.icon}
                  <strong style={{ fontSize: 14, color: "#0f172a" }}>{g.title}</strong>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab(g.tab)}
                  style={{ padding: "4px 9px", borderRadius: 7, border: "1px solid #cbd5e1", background: "#f8fafc", color: "#334155", fontSize: 11.5, fontWeight: 600, cursor: "pointer" }}
                >
                  Open →
                </button>
              </div>
              <div style={{ fontSize: 12.5, color: "#475569", fontWeight: 500 }}>{g.summary}</div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: "#64748b", lineHeight: 1.55, display: "flex", flexDirection: "column", gap: 4 }}>
                {g.bullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* Metrics & Formulas Glossary */}
      <section style={cardStyle}>
        <h3 style={{ ...sectionTitleStyle, display: "flex", alignItems: "center", gap: 8 }}>
          <Calculator size={16} color="#0284c7" />
          Key Calculations &amp; Metrics
        </h3>
        <p style={sectionSubStyle}>How the Inventory Control page calculates stock health and financial numbers.</p>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>
                <th style={thStyle}>Metric</th>
                <th style={thStyle}>Formula</th>
                <th style={thStyle}>What It Means</th>
              </tr>
            </thead>
            <tbody>
              {METRICS_GLOSSARY.map((m) => (
                <tr key={m.term} style={{ borderBottom: "1px solid #f1f5f9" }}>
                  <td style={{ ...tdStyle, fontWeight: 700, color: "#0f172a", whiteSpace: "nowrap" }}>{m.term}</td>
                  <td style={{ ...tdStyle, fontFamily: "monospace", fontSize: 11.5, color: "#0369a1" }}>{m.formula}</td>
                  <td style={{ ...tdStyle, color: "#475569" }}>{m.meaning}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Tips & Best Practices */}
      <section style={cardStyle}>
        <h3 style={{ ...sectionTitleStyle, display: "flex", alignItems: "center", gap: 8 }}>
          <Info size={16} color="#7c3aed" />
          Tips &amp; Best Practices
        </h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 10, marginTop: 10 }}>
          {[
            "Check each product's Bottles per Case in Settings → Drinks & Products before receiving large GRNs so Cases convert accurately to Bottles.",
            "Tag hypermarkets & chains as Modern Trade in the Outlets Directory so their orders automatically route directly to the Main Company Warehouse.",
            "Always confirm In-Transit transfers upon physical arrival and record any broken bottles so transit shortages are audited automatically.",
            "Press Esc at any time to close an open modal dialog quickly.",
          ].map((tip, idx) => (
            <div key={idx} style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "10px 12px", borderRadius: 10, background: "#f8fafc", border: "1px solid #f1f5f9", fontSize: 12.5, color: "#334155", lineHeight: 1.5 }}>
              <CheckCircle2 size={15} color="#059669" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{tip}</span>
            </div>
          ))}
        </div>
      </section>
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

const sectionTitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 15.5,
  fontWeight: 800,
  color: "#0f172a",
};

const sectionSubStyle: React.CSSProperties = {
  margin: "4px 0 14px",
  fontSize: 12.5,
  color: "#64748b",
};

const thStyle: React.CSSProperties = { padding: "8px 10px", whiteSpace: "nowrap" };
const tdStyle: React.CSSProperties = { padding: "10px", verticalAlign: "top" };
