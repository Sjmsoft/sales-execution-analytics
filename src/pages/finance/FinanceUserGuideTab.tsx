import {
  BookOpen,
  Boxes,
  Calculator,
  CheckCircle2,
  FileMinus2,
  FileSpreadsheet,
  FileText,
  Info,
  Landmark,
  LayoutDashboard,
  ShoppingBag,
} from "lucide-react";

type FinGuideTarget =
  | "overview"
  | "invoicing"
  | "credit_notes"
  | "purchase_orders"
  | "inventory"
  | "banking"
  | "reports";

interface FinanceUserGuideTabProps {
  onNavigate: (tab: FinGuideTarget) => void;
}

const WORKFLOW_STEPS = [
  {
    step: "1",
    title: "Set Up Bank Accounts",
    desc: "Add each company bank account with its opening balance under Bank & Recon. so book and statement balances stay synchronized.",
    tab: "banking" as FinGuideTarget,
    cta: "Open Bank & Recon.",
  },
  {
    step: "2",
    title: "Monitor Invoicing & AR Aging",
    desc: "Track paid, partial, and unpaid outlet invoices. Use the AR Aging cards (0–30d, 31–60d, 61–90d, 90+d) to prioritize collections.",
    tab: "invoicing" as FinGuideTarget,
    cta: "Open Invoicing",
  },
  {
    step: "3",
    title: "Process Credit Notes",
    desc: "Draft credit notes (with optional 7.5% VAT), approve them, and click Apply to Invoice to automatically reduce the outlet's open balance.",
    tab: "credit_notes" as FinGuideTarget,
    cta: "Open Credit Notes",
  },
  {
    step: "4",
    title: "Manage Purchase Orders → GRN",
    desc: "Issue supplier POs (with optional 7.5% VAT). Mark Ordered once sent to the supplier, then click Receive → GRN to update warehouse stock atomically.",
    tab: "purchase_orders" as FinGuideTarget,
    cta: "Open Purchase Orders",
  },
  {
    step: "5",
    title: "Reconcile & Export Reports",
    desc: "Enter your bank PDF closing balance to verify zero variance, then generate and export Profit & Loss, Balance Sheet, and Cash Flow reports.",
    tab: "reports" as FinGuideTarget,
    cta: "Open Reports",
  },
];

const MENU_GUIDE: {
  tab: FinGuideTarget;
  title: string;
  icon: React.ReactNode;
  summary: string;
  bullets: string[];
}[] = [
  {
    tab: "overview",
    title: "Finance Hub (Overview)",
    icon: <LayoutDashboard size={16} color="#0284c7" />,
    summary: "Executive snapshot with 8 KPIs and 3 visual charts.",
    bullets: [
      "Tracks Net Revenue, Gross Profit & Margin %, Net Profit, Collection Rate %, Cash & Bank, AR, Inventory Value (WAC), and Open Liabilities.",
      "Includes P&L comparison bars, AR Aging stacked distribution, and Asset Composition chart.",
    ],
  },
  {
    tab: "invoicing",
    title: "Invoicing",
    icon: <FileText size={16} color="#059669" />,
    summary: "Paginated sales invoices ledger with AR Aging buckets.",
    bullets: [
      "Search by reference, outlet, product, or rep and filter by Paid / Partial / Unpaid.",
      "Choose 15, 30, or 60 rows per page and export filtered invoices to CSV.",
      "Click Open Full Sales / Invoice Hub to email PDF receipts or edit payment records.",
    ],
  },
  {
    tab: "credit_notes",
    title: "Credit Notes",
    icon: <FileMinus2 size={16} color="#7c3aed" />,
    summary: "Outlet returns, rebates, and price adjustments with optional 7.5% VAT.",
    bullets: [
      "Follows Draft → Approved → Applied (or Void with mandatory audit reason).",
      "Clicking Apply to Invoice automatically reduces the matching sale's open balance and updates its payment status.",
    ],
  },
  {
    tab: "purchase_orders",
    title: "Purchase Orders",
    icon: <ShoppingBag size={16} color="#d97706" />,
    summary: "Supplier procurement with direct warehouse GRN integration.",
    bullets: [
      "Create POs linked to a target warehouse, SKU, unit cost, and optional 7.5% VAT.",
      "Clicking Receive → GRN posts the stock atomically via inv_receive_grn and stamps the GRN# on the PO to prevent double receipt.",
    ],
  },
  {
    tab: "inventory",
    title: "Inventory",
    icon: <Boxes size={16} color="#059669" />,
    summary: "Paginated live warehouse stock and WAC valuation view.",
    bullets: [
      "Shows On-Hand, Damaged, Avg Unit Cost, and Total Valuation (WAC) across all warehouses.",
      "Use Open Full Inventory Control for GRNs, transfers, outlet orders, waybills, and stocktakes.",
    ],
  },
  {
    tab: "banking",
    title: "Bank & Recon.",
    icon: <Landmark size={16} color="#0284c7" />,
    summary: "Bank accounts, cashbook transactions, and statement reconciliation.",
    bullets: [
      "Log Credit (inflow) and Debit (outflow) transactions; book balances recalculate automatically.",
      "Click Reconcile / Unmatch to match against your bank statement.",
      "Select a specific account to enter Statement Date & Closing Balance and confirm ₦0 variance.",
    ],
  },
  {
    tab: "reports",
    title: "Reports",
    icon: <FileSpreadsheet size={16} color="#0f172a" />,
    summary: "Live Profit & Loss, Balance Sheet, and Cash Flow Statement.",
    bullets: [
      "Filter by custom From / To date range.",
      "Export any statement cleanly to CSV for board packs, auditors, or tax filings.",
    ],
  },
];

const GLOSSARY = [
  { term: "Net Revenue", formula: "Gross Sales − Approved/Applied Credit Notes", meaning: "Actual revenue earned after returns and rebates." },
  { term: "COGS", formula: "Sold Bottles × Weighted Average Cost (WAC)", meaning: "Direct cost of the inventory sold during the period." },
  { term: "Gross Profit / Margin", formula: "Net Revenue − COGS  (÷ Net Revenue × 100)", meaning: "Profitability before operating expenses and damage write-offs." },
  { term: "Net Profit / (Loss)", formula: "Gross Profit − Damages − Operating Bank Debits", meaning: "Bottom-line operating result." },
  { term: "VAT (Nigeria 7.5%)", formula: "Subtotal × 0.075", meaning: "Optional statutory Value Added Tax calculated on Credit Notes and Purchase Orders." },
  { term: "Collection Rate (%)", formula: "(Cash Collected ÷ Gross Sales) × 100", meaning: "Share of billed sales already collected in cash/transfers." },
  { term: "AR Aging", formula: "Unpaid Balance grouped by invoice age (days)", meaning: "Identifies overdue receivables in 0–30, 31–60, 61–90, and 90+ day buckets." },
  { term: "Recon. Variance", formula: "Bank Statement Balance − Reconciled Book Balance", meaning: "Target ₦0 variance after matching all statement lines." },
];

export function FinanceUserGuideTab({ onNavigate }: FinanceUserGuideTabProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Banner */}
      <section style={{ ...cardStyle, background: "#f0f9ff", borderColor: "#bae6fd" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: "#0284c7", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <BookOpen size={20} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: 16.5, fontWeight: 800, color: "#0c4a6e" }}>
              Finance &amp; Accounts Hub (FIN) — User Guide
            </h2>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "#0369a1", lineHeight: 1.55 }}>
              Manage all accounting records — Credit Notes, Purchase Orders, Bank Accounts, Bank Transactions, and Reconciliation statuses — from one workspace.
            </p>
          </div>
        </div>
      </section>

      {/* 5-Step Workflow */}
      <section style={cardStyle}>
        <h3 style={sectionTitle}>Quick Start Accounting Workflow</h3>
        <p style={sectionSub}>Recommended sequence for clean, audit-ready monthly books.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(235px, 1fr))", gap: 12 }}>
          {WORKFLOW_STEPS.map((s) => (
            <div key={s.step} style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: 14, background: "#f8fafc", display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ width: 24, height: 24, borderRadius: 999, background: "#0284c7", color: "#fff", fontSize: 12, fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                  {s.step}
                </span>
                <strong style={{ fontSize: 13.5, color: "#0f172a" }}>{s.title}</strong>
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: "#475569", lineHeight: 1.5, flex: 1 }}>{s.desc}</p>
              <button type="button" onClick={() => onNavigate(s.tab)} style={{ alignSelf: "flex-start", background: "none", border: "none", padding: 0, color: "#0284c7", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                {s.cta} →
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Menu Reference */}
      <section style={cardStyle}>
        <h3 style={sectionTitle}>Menu-by-Menu Reference</h3>
        <p style={sectionSub}>Quick guide to every item in your Finance &amp; Accounts sidebar.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 12 }}>
          {MENU_GUIDE.map((g) => (
            <div key={g.tab} style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: 14, background: "#fff", display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {g.icon}
                  <strong style={{ fontSize: 14, color: "#0f172a" }}>{g.title}</strong>
                </div>
                <button type="button" onClick={() => onNavigate(g.tab)} style={{ padding: "4px 9px", borderRadius: 7, border: "1px solid #cbd5e1", background: "#f8fafc", color: "#334155", fontSize: 11.5, fontWeight: 600, cursor: "pointer" }}>
                  Open →
                </button>
              </div>
              <div style={{ fontSize: 12.5, color: "#475569", fontWeight: 500 }}>{g.summary}</div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: "#64748b", lineHeight: 1.55, display: "flex", flexDirection: "column", gap: 4 }}>
                {g.bullets.map((b, i) => <li key={i}>{b}</li>)}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* Glossary */}
      <section style={cardStyle}>
        <h3 style={{ ...sectionTitle, display: "flex", alignItems: "center", gap: 8 }}>
          <Calculator size={16} color="#0284c7" />
          Key Financial Formulas
        </h3>
        <p style={sectionSub}>How figures across your dashboard and statements are calculated.</p>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>
                <th style={thStyle}>Metric</th>
                <th style={thStyle}>Formula</th>
                <th style={thStyle}>Meaning</th>
              </tr>
            </thead>
            <tbody>
              {GLOSSARY.map((m) => (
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

      {/* Best Practices */}
      <section style={cardStyle}>
        <h3 style={{ ...sectionTitle, display: "flex", alignItems: "center", gap: 8 }}>
          <Info size={16} color="#7c3aed" />
          Internal Control &amp; Best Practices
        </h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 10, marginTop: 10 }}>
          {[
            "Always enter the exact Sale Reference on Credit Notes so Apply to Invoice reduces the right customer balance automatically.",
            "Receive supplier deliveries via Purchase Orders → Receive → GRN so stock quantities and WAC stay locked to the PO.",
            "Reconcile each bank account weekly against the bank PDF statement until Variance reads ₦0.",
            "Export CSV copies of P&L, Balance Sheet, and Cash Flow after every month-end close for archival.",
          ].map((tip, i) => (
            <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "10px 12px", borderRadius: 10, background: "#f8fafc", border: "1px solid #f1f5f9", fontSize: 12.5, color: "#334155", lineHeight: 1.5 }}>
              <CheckCircle2 size={15} color="#059669" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{tip}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

const cardStyle: React.CSSProperties = { background: "#fff", border: "1px solid #e2e8f0", borderRadius: 14, padding: "18px 20px", boxShadow: "0 2px 10px rgba(15,23,42,0.04)" };
const sectionTitle: React.CSSProperties = { margin: 0, fontSize: 15.5, fontWeight: 800, color: "#0f172a" };
const sectionSub: React.CSSProperties = { margin: "4px 0 14px", fontSize: 12.5, color: "#64748b" };
const thStyle: React.CSSProperties = { padding: "8px 10px", whiteSpace: "nowrap" };
const tdStyle: React.CSSProperties = { padding: "10px", verticalAlign: "top" };
