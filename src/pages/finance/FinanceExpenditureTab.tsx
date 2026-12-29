import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileDown,
  List,
  Mail,
  Plus,
  Printer,
  Search,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import {
  EXPENDITURE_CATEGORIES,
  EXPENDITURE_DEPARTMENTS,
  EXPENDITURE_PAYMENT_METHODS,
  createFinanceExpenditure,
  deleteFinanceExpenditure,
  fetchFinanceExpenditures,
  updateFinanceExpenditureStatus,
  type ExpenditureStatus,
  type FinanceExpenditure,
} from "../../services/financeExpenditureService";
import { generateExpenditureReportPdf } from "../../utils/expenditureReportPdf";
import { sendExpenditureReportEmail } from "../../services/expenditureReportEmailService";

function fmtN(v: number): string {
  return `₦${Math.round(Number(v || 0)).toLocaleString("en-NG")}`;
}

const STATUS_STYLE: Record<ExpenditureStatus, { label: string; bg: string; color: string }> = {
  pending: { label: "Pending", bg: "#fef9c3", color: "#854d0e" },
  approved: { label: "Approved", bg: "#e0f2fe", color: "#0369a1" },
  paid: { label: "Paid", bg: "#dcfce7", color: "#166534" },
  rejected: { label: "Rejected", bg: "#fee2e2", color: "#991b1b" },
};

const cardStyle: React.CSSProperties = {
  background: "#ffffff",
  border: "1px solid #e2e8f0",
  borderRadius: 14,
  padding: 18,
  boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "8px 11px",
  borderRadius: 8,
  border: "1px solid #cbd5e1",
  fontSize: 13,
  background: "#ffffff",
  color: "#0f172a",
  boxSizing: "border-box",
};

const labelStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 5,
  fontSize: 12,
  fontWeight: 600,
  color: "#334155",
};

export function FinanceExpenditureTab({
  staffId,
  staffName,
}: {
  staffId?: string | null;
  staffName?: string | null;
}) {
  const [rows, setRows] = useState<FinanceExpenditure[]>([]);
  const [viewMode, setViewMode] = useState<"register" | "report">("register");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Report date range
  const [reportFrom, setReportFrom] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
  });
  const [reportTo, setReportTo] = useState(() => new Date().toISOString().slice(0, 10));

  // Filters & Pagination
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | ExpenditureStatus>("ALL");
  const [page, setPage] = useState(1);
  const pageSize = 12;

  // Report Email Modal
  const [showEmailReport, setShowEmailReport] = useState(false);
  const [emailReportForm, setEmailReportForm] = useState({ to: "", cc: "", message: "" });
  const [sendingReportEmail, setSendingReportEmail] = useState(false);

  // Create Modal
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [applyVat, setApplyVat] = useState(false);
  const [form, setForm] = useState({
    expense_date: new Date().toISOString().slice(0, 10),
    category: EXPENDITURE_CATEGORIES[0],
    description: "",
    vendor_name: "",
    payment_method: EXPENDITURE_PAYMENT_METHODS[0],
    region: "",
    department: EXPENDITURE_DEPARTMENTS[0],
    amount: "",
    notes: "",
  });

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(""), 4500);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchFinanceExpenditures();
      setRows(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load expenditures from Supabase.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (catFilter !== "ALL" && r.category !== catFilter) return false;
      if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
      if (q) {
        const hay = `${r.reference_no} ${r.description} ${r.vendor_name || ""} ${r.category} ${r.department || ""} ${r.region || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, search, catFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const kpis = useMemo(() => {
    const active = rows.filter((r) => r.status !== "rejected");
    const total = active.reduce((s, r) => s + r.total_amount, 0);
    const pending = rows.filter((r) => r.status === "pending").reduce((s, r) => s + r.total_amount, 0);
    const approved = rows.filter((r) => r.status === "approved").reduce((s, r) => s + r.total_amount, 0);
    const paid = rows.filter((r) => r.status === "paid").reduce((s, r) => s + r.total_amount, 0);
    const vat = active.reduce((s, r) => s + r.vat_amount, 0);
    return {
      total,
      pending,
      pendingCount: rows.filter((r) => r.status === "pending").length,
      approved,
      paid,
      vat,
    };
  }, [rows]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    rows
      .filter((r) => r.status !== "rejected")
      .forEach((r) => {
        map.set(r.category, (map.get(r.category) || 0) + r.total_amount);
      });
    return Array.from(map.entries())
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6);
  }, [rows]);

  // Report aggregations scoped to [reportFrom, reportTo], excluding rejected
  const reportData = useMemo(() => {
    const scoped = rows.filter((r) => {
      if (r.status === "rejected") return false;
      if (reportFrom && r.expense_date < reportFrom) return false;
      if (reportTo && r.expense_date > reportTo) return false;
      return true;
    });
    const gross = scoped.reduce((s, r) => s + r.total_amount, 0);
    const net = scoped.reduce((s, r) => s + r.amount, 0);
    const vat = scoped.reduce((s, r) => s + r.vat_amount, 0);
    const paid = scoped.filter((r) => r.status === "paid").reduce((s, r) => s + r.total_amount, 0);
    const avg = scoped.length > 0 ? gross / scoped.length : 0;
    const paidPct = gross > 0 ? Math.round((paid / gross) * 100) : 0;

    const byCat = new Map<string, { count: number; net: number; vat: number; total: number }>();
    const byDept = new Map<string, { count: number; total: number }>();
    const byMethod = new Map<string, { count: number; total: number }>();
    const byMonth = new Map<string, number>();

    scoped.forEach((r) => {
      const c = byCat.get(r.category) || { count: 0, net: 0, vat: 0, total: 0 };
      c.count += 1;
      c.net += r.amount;
      c.vat += r.vat_amount;
      c.total += r.total_amount;
      byCat.set(r.category, c);

      const dKey = r.department || "Unassigned";
      const d = byDept.get(dKey) || { count: 0, total: 0 };
      d.count += 1;
      d.total += r.total_amount;
      byDept.set(dKey, d);

      const mKey = r.payment_method || "Other";
      const m = byMethod.get(mKey) || { count: 0, total: 0 };
      m.count += 1;
      m.total += r.total_amount;
      byMethod.set(mKey, m);

      const ym = (r.expense_date || "").slice(0, 7);
      if (ym) byMonth.set(ym, (byMonth.get(ym) || 0) + r.total_amount);
    });

    return {
      count: scoped.length,
      gross,
      net,
      vat,
      paid,
      avg,
      paidPct,
      categories: Array.from(byCat.entries())
        .map(([category, v]) => ({ category, ...v, share: gross > 0 ? (v.total / gross) * 100 : 0 }))
        .sort((a, b) => b.total - a.total),
      departments: Array.from(byDept.entries())
        .map(([department, v]) => ({ department, ...v }))
        .sort((a, b) => b.total - a.total),
      methods: Array.from(byMethod.entries())
        .map(([method, v]) => ({ method, ...v }))
        .sort((a, b) => b.total - a.total),
      monthly: Array.from(byMonth.entries())
        .map(([month, total]) => ({ month, total }))
        .sort((a, b) => a.month.localeCompare(b.month)),
    };
  }, [rows, reportFrom, reportTo]);

  async function handleDownloadReportPdf() {
    try {
      const pdf = await generateExpenditureReportPdf({
        fromDate: reportFrom,
        toDate: reportTo,
        generatedBy: staffName || "Finance Manager",
        count: reportData.count,
        gross: reportData.gross,
        net: reportData.net,
        vat: reportData.vat,
        paid: reportData.paid,
        avg: reportData.avg,
        paidPct: reportData.paidPct,
        categories: reportData.categories,
        departments: reportData.departments,
        methods: reportData.methods,
      });
      const url = URL.createObjectURL(pdf.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = pdf.fileName;
      a.click();
      URL.revokeObjectURL(url);
      flash(`Downloaded ${pdf.fileName}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to generate PDF.");
    }
  }

  async function handleEmailReportSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!emailReportForm.to.trim()) return;
    setSendingReportEmail(true);
    setError("");
    try {
      const res = await sendExpenditureReportEmail({
        to: emailReportForm.to.trim(),
        cc: emailReportForm.cc.trim() || undefined,
        message: emailReportForm.message.trim() || undefined,
        report: {
          fromDate: reportFrom,
          toDate: reportTo,
          generatedBy: staffName || "Finance Manager",
          count: reportData.count,
          gross: reportData.gross,
          net: reportData.net,
          vat: reportData.vat,
          paid: reportData.paid,
          avg: reportData.avg,
          paidPct: reportData.paidPct,
          categories: reportData.categories,
          departments: reportData.departments,
          methods: reportData.methods,
        },
      });
      if (res.success) {
        flash(res.message);
        setShowEmailReport(false);
        setEmailReportForm({ to: "", cc: "", message: "" });
      } else {
        setError(res.message);
      }
    } finally {
      setSendingReportEmail(false);
    }
  }

  function exportReportCsv() {
    const header = ["Category", "Count", "Net Amount (NGN)", "VAT (NGN)", "Total (NGN)", "Share (%)"];
    const csvRows = reportData.categories.map((c) => [
      c.category,
      String(c.count),
      String(c.net),
      String(c.vat),
      String(c.total),
      c.share.toFixed(1),
    ]);
    csvRows.push(["TOTAL", String(reportData.count), String(reportData.net), String(reportData.vat), String(reportData.gross), "100.0"]);
    const csv = [header, ...csvRows]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `expenditure-report-${reportFrom || "all"}-to-${reportTo || "all"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const numericAmount = Number(form.amount || 0);
  const computedVat = applyVat && numericAmount > 0 ? Number((numericAmount * 0.075).toFixed(2)) : 0;
  const computedTotal = numericAmount + computedVat;

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!form.description.trim() || numericAmount <= 0) {
      setError("Please enter a description and valid amount.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const created = await createFinanceExpenditure({
        expense_date: form.expense_date,
        category: form.category,
        description: form.description,
        vendor_name: form.vendor_name,
        payment_method: form.payment_method,
        region: form.region,
        department: form.department,
        amount: numericAmount,
        vat_amount: computedVat,
        status: "pending",
        notes: form.notes,
        created_by_id: staffId || null,
        created_by_name: staffName || "Finance Manager",
      });
      setRows((prev) => [created, ...prev]);
      setShowCreate(false);
      setApplyVat(false);
      setForm({
        expense_date: new Date().toISOString().slice(0, 10),
        category: EXPENDITURE_CATEGORIES[0],
        description: "",
        vendor_name: "",
        payment_method: EXPENDITURE_PAYMENT_METHODS[0],
        region: "",
        department: EXPENDITURE_DEPARTMENTS[0],
        amount: "",
        notes: "",
      });
      flash(`Expenditure ${created.reference_no} recorded.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save expenditure.");
    } finally {
      setSaving(false);
    }
  }

  async function handleStatus(id: string, status: ExpenditureStatus) {
    setError("");
    try {
      const updated = await updateFinanceExpenditureStatus(id, status, staffName);
      setRows((prev) => prev.map((r) => (r.id === id ? updated : r)));
      flash(`Marked as ${STATUS_STYLE[status].label}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update status.");
    }
  }

  async function handleDelete(row: FinanceExpenditure) {
    if (!window.confirm(`Delete expenditure ${row.reference_no} (${fmtN(row.total_amount)})?`)) return;
    setError("");
    try {
      await deleteFinanceExpenditure(row.id);
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      flash(`Deleted ${row.reference_no}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete expenditure.");
    }
  }

  function exportCsv() {
    const header = ["Reference", "Date", "Category", "Description", "Vendor", "Department", "Region", "Payment Method", "Amount", "VAT (7.5%)", "Total", "Status"];
    const csvRows = filtered.map((r) => [
      r.reference_no,
      r.expense_date,
      r.category,
      r.description,
      r.vendor_name || "",
      r.department || "",
      r.region || "",
      r.payment_method,
      String(r.amount),
      String(r.vat_amount),
      String(r.total_amount),
      r.status,
    ]);
    const csv = [header, ...csvRows]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `expenditures-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {notice && (
        <div role="status" style={{ display: "flex", alignItems: "center", gap: 8, background: "#ecfdf5", border: "1px solid #a7f3d0", color: "#065f46", padding: "10px 14px", borderRadius: 10, fontSize: 13, fontWeight: 600 }}>
          <CheckCircle2 size={16} />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div role="alert" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", padding: "10px 14px", borderRadius: 10, fontSize: 13, fontWeight: 600 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><AlertTriangle size={16} />{error}</span>
          <button type="button" onClick={() => setError("")} style={{ border: 0, background: "transparent", color: "#b91c1c", cursor: "pointer" }}><X size={15} /></button>
        </div>
      )}

      {/* KPI Strip */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
        {[
          { label: "Total Expenditure", val: fmtN(kpis.total), sub: "Excludes rejected items", accent: "#064e3b" },
          { label: "Pending Approval", val: fmtN(kpis.pending), sub: `${kpis.pendingCount} awaiting review`, accent: "#ca8a04" },
          { label: "Approved (Unpaid)", val: fmtN(kpis.approved), sub: "Ready for disbursement", accent: "#0284c7" },
          { label: "Paid Out", val: fmtN(kpis.paid), sub: "Settled expenses", accent: "#059669" },
          { label: "Input VAT (7.5%)", val: fmtN(kpis.vat), sub: "Recoverable tax total", accent: "#7c3aed" },
        ].map((k) => (
          <div key={k.label} style={{ ...cardStyle, borderTop: `3px solid ${k.accent}` }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.04em" }}>{k.label}</div>
            <div style={{ fontSize: 21, fontWeight: 800, color: "#0f172a", marginTop: 6 }}>{k.val}</div>
            <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 3 }}>{k.sub}</div>
          </div>
        ))}
      </div>

      {/* View Mode Switcher */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button
          type="button"
          onClick={() => setViewMode("register")}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "8px 15px",
            borderRadius: 9,
            border: viewMode === "register" ? "1.5px solid #047857" : "1px solid #e2e8f0",
            background: viewMode === "register" ? "#ecfdf5" : "#ffffff",
            color: viewMode === "register" ? "#065f46" : "#334155",
            fontSize: 13,
            fontWeight: viewMode === "register" ? 700 : 600,
            cursor: "pointer",
          }}
        >
          <List size={15} />
          <span>Expenditure Register</span>
        </button>
        <button
          type="button"
          onClick={() => setViewMode("report")}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "8px 15px",
            borderRadius: 9,
            border: viewMode === "report" ? "1.5px solid #047857" : "1px solid #e2e8f0",
            background: viewMode === "report" ? "#ecfdf5" : "#ffffff",
            color: viewMode === "report" ? "#065f46" : "#334155",
            fontSize: 13,
            fontWeight: viewMode === "report" ? 700 : 600,
            cursor: "pointer",
          }}
        >
          <BarChart3 size={15} />
          <span>Expenditure Report</span>
        </button>
      </div>

      {/* ── REPORT VIEW ── */}
      {viewMode === "report" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <section style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 14 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: "#0f172a" }}>Expenditure Summary Report</h2>
                <p style={{ margin: "2px 0 0", fontSize: 12.5, color: "#64748b" }}>Category, department, payment method, and monthly trend breakdown (excludes rejected entries).</p>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" onClick={exportReportCsv} disabled={!reportData.count} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 13px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontSize: 12.5, fontWeight: 600, cursor: reportData.count ? "pointer" : "not-allowed", opacity: reportData.count ? 1 : 0.5 }}>
                  <Download size={14} /> Export CSV
                </button>
                <button type="button" onClick={() => void handleDownloadReportPdf()} disabled={!reportData.count} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 13px", borderRadius: 8, border: "1px solid #a7f3d0", background: "#ecfdf5", color: "#065f46", fontSize: 12.5, fontWeight: 700, cursor: reportData.count ? "pointer" : "not-allowed", opacity: reportData.count ? 1 : 0.5 }}>
                  <FileDown size={14} /> Download PDF
                </button>
                <button type="button" onClick={() => setShowEmailReport(true)} disabled={!reportData.count} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 13px", borderRadius: 8, border: 0, background: "linear-gradient(135deg, #064e3b 0%, #0284c7 100%)", color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: reportData.count ? "pointer" : "not-allowed", opacity: reportData.count ? 1 : 0.5 }}>
                  <Mail size={14} /> Email PDF
                </button>
                <button type="button" onClick={() => window.print()} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 13px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#334155", fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>
                  <Printer size={14} /> Print
                </button>
              </div>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "end" }}>
              <label style={{ ...labelStyle, width: 165 }}>From Date<input type="date" value={reportFrom} onChange={(e) => setReportFrom(e.target.value)} style={inputStyle} /></label>
              <label style={{ ...labelStyle, width: 165 }}>To Date<input type="date" value={reportTo} onChange={(e) => setReportTo(e.target.value)} style={inputStyle} /></label>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button type="button" onClick={() => { const d = new Date(); setReportFrom(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`); setReportTo(d.toISOString().slice(0, 10)); }} style={{ padding: "8px 11px", borderRadius: 7, border: "1px solid #cbd5e1", background: "#f8fafc", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>This Month</button>
                <button type="button" onClick={() => { const d = new Date(); const p = new Date(d.getTime() - 29 * 86400000); setReportFrom(p.toISOString().slice(0, 10)); setReportTo(d.toISOString().slice(0, 10)); }} style={{ padding: "8px 11px", borderRadius: 7, border: "1px solid #cbd5e1", background: "#f8fafc", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>Last 30 Days</button>
                <button type="button" onClick={() => { setReportFrom(""); setReportTo(""); }} style={{ padding: "8px 11px", borderRadius: 7, border: "1px solid #cbd5e1", background: "#f8fafc", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>All Time</button>
              </div>
            </div>
          </section>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
            {[
              { label: "Gross Spend", val: fmtN(reportData.gross), sub: `${reportData.count} entries` },
              { label: "Net Amount", val: fmtN(reportData.net), sub: "Excl. VAT" },
              { label: "Input VAT (7.5%)", val: fmtN(reportData.vat), sub: "Tax component" },
              { label: "Avg / Expense", val: fmtN(reportData.avg), sub: "Per entry" },
              { label: "Paid Ratio", val: `${reportData.paidPct}%`, sub: `${fmtN(reportData.paid)} settled` },
            ].map((k) => (
              <div key={k.label} style={cardStyle}>
                <div style={{ fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>{k.label}</div>
                <div style={{ fontSize: 21, fontWeight: 800, color: "#0f172a", marginTop: 6 }}>{k.val}</div>
                <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 3 }}>{k.sub}</div>
              </div>
            ))}
          </div>

          <section style={cardStyle}>
            <h3 style={{ margin: "0 0 12px", fontSize: 15, fontWeight: 700, color: "#0f172a" }}>Spend by Category</h3>
            {reportData.categories.length === 0 ? (
              <div style={{ padding: 24, textAlign: "center", color: "#94a3b8", fontSize: 13 }}>No expenditure entries in selected period.</div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b", fontSize: 11, textTransform: "uppercase", background: "#f8fafc" }}>
                      <th style={{ padding: "9px 8px" }}>Category</th>
                      <th style={{ padding: "9px 8px", textAlign: "right" }}>Entries</th>
                      <th style={{ padding: "9px 8px", textAlign: "right" }}>Net</th>
                      <th style={{ padding: "9px 8px", textAlign: "right" }}>VAT</th>
                      <th style={{ padding: "9px 8px", textAlign: "right" }}>Total</th>
                      <th style={{ padding: "9px 8px", width: 180 }}>Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportData.categories.map((c) => (
                      <tr key={c.category} style={{ borderBottom: "1px solid #f1f5f9" }}>
                        <td style={{ padding: "9px 8px", fontWeight: 600 }}>{c.category}</td>
                        <td style={{ padding: "9px 8px", textAlign: "right" }}>{c.count}</td>
                        <td style={{ padding: "9px 8px", textAlign: "right" }}>{fmtN(c.net)}</td>
                        <td style={{ padding: "9px 8px", textAlign: "right" }}>{fmtN(c.vat)}</td>
                        <td style={{ padding: "9px 8px", textAlign: "right", fontWeight: 800, color: "#064e3b" }}>{fmtN(c.total)}</td>
                        <td style={{ padding: "9px 8px" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <div style={{ flex: 1, height: 7, background: "#f1f5f9", borderRadius: 999, overflow: "hidden" }}>
                              <div style={{ height: "100%", width: `${Math.max(3, Math.round(c.share))}%`, background: "#047857", borderRadius: 999 }} />
                            </div>
                            <span style={{ fontSize: 11.5, fontWeight: 700, color: "#334155", minWidth: 38, textAlign: "right" }}>{c.share.toFixed(1)}%</span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 16 }}>
            <section style={cardStyle}>
              <h3 style={{ margin: "0 0 12px", fontSize: 14.5, fontWeight: 700, color: "#0f172a" }}>Spend by Department</h3>
              {reportData.departments.length === 0 ? (
                <div style={{ color: "#94a3b8", fontSize: 13 }}>No data.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
                  {reportData.departments.map((d) => (
                    <div key={d.department} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, borderBottom: "1px solid #f1f5f9", paddingBottom: 6 }}>
                      <span><strong>{d.department}</strong> <span style={{ color: "#64748b", fontSize: 11.5 }}>({d.count})</span></span>
                      <span style={{ fontWeight: 700, color: "#064e3b" }}>{fmtN(d.total)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section style={cardStyle}>
              <h3 style={{ margin: "0 0 12px", fontSize: 14.5, fontWeight: 700, color: "#0f172a" }}>Spend by Payment Method</h3>
              {reportData.methods.length === 0 ? (
                <div style={{ color: "#94a3b8", fontSize: 13 }}>No data.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
                  {reportData.methods.map((m) => (
                    <div key={m.method} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, borderBottom: "1px solid #f1f5f9", paddingBottom: 6 }}>
                      <span><strong>{m.method}</strong> <span style={{ color: "#64748b", fontSize: 11.5 }}>({m.count})</span></span>
                      <span style={{ fontWeight: 700, color: "#0284c7" }}>{fmtN(m.total)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {reportData.monthly.length > 0 && (
            <section style={cardStyle}>
              <h3 style={{ margin: "0 0 12px", fontSize: 14.5, fontWeight: 700, color: "#0f172a" }}>Monthly Spend Trend</h3>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {(() => {
                  const max = Math.max(1, ...reportData.monthly.map((m) => m.total));
                  return reportData.monthly.map((m) => (
                    <div key={m.month}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 4 }}>
                        <span style={{ fontWeight: 600, color: "#334155" }}>{m.month}</span>
                        <span style={{ fontWeight: 700, color: "#064e3b" }}>{fmtN(m.total)}</span>
                      </div>
                      <div style={{ height: 9, background: "#f1f5f9", borderRadius: 999, overflow: "hidden" }}>
                        <div style={{ height: "100%", width: `${Math.max(4, Math.round((m.total / max) * 100))}%`, background: "linear-gradient(90deg, #064e3b 0%, #10b981 100%)", borderRadius: 999 }} />
                      </div>
                    </div>
                  ));
                })()}
              </div>
            </section>
          )}
        </div>
      ) : (
        <>
      {/* Category Spend Breakdown */}
      {categoryBreakdown.length > 0 && (
        <div style={cardStyle}>
          <h3 style={{ margin: "0 0 12px", fontSize: 14.5, fontWeight: 700, color: "#0f172a" }}>Top Expenditure Categories</h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {(() => {
              const max = Math.max(1, ...categoryBreakdown.map((c) => c.amount));
              return categoryBreakdown.map((c) => (
                <div key={c.category}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 4 }}>
                    <span style={{ fontWeight: 600, color: "#334155" }}>{c.category}</span>
                    <span style={{ fontWeight: 700, color: "#064e3b" }}>{fmtN(c.amount)}</span>
                  </div>
                  <div style={{ height: 8, background: "#f1f5f9", borderRadius: 999, overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${Math.max(4, Math.round((c.amount / max) * 100))}%`, background: "linear-gradient(90deg, #064e3b 0%, #0284c7 100%)", borderRadius: 999 }} />
                  </div>
                </div>
              ));
            })()}
          </div>
        </div>
      )}

      {/* Main Ledger Card */}
      <section style={cardStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ width: 38, height: 38, borderRadius: 10, background: "#ecfdf5", color: "#047857", display: "grid", placeItems: "center" }}>
              <Wallet size={19} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: "#0f172a" }}>Expenditure Register</h2>
              <p style={{ margin: "2px 0 0", fontSize: 12.5, color: "#64748b" }}>Log, approve, and track operating &amp; capital expenses in real time.</p>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" onClick={exportCsv} disabled={!filtered.length} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 13px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontSize: 12.5, fontWeight: 600, cursor: filtered.length ? "pointer" : "not-allowed", opacity: filtered.length ? 1 : 0.5 }}>
              <Download size={14} /> Export CSV
            </button>
            <button type="button" onClick={() => setShowCreate(true)} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 15px", borderRadius: 8, border: 0, background: "linear-gradient(135deg, #064e3b 0%, #047857 100%)", color: "#fff", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
              <Plus size={15} /> Record Expenditure
            </button>
          </div>
        </div>

        {/* Filters */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: 8, marginBottom: 14 }}>
          <div style={{ position: "relative" }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
            <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search ref, vendor, desc..." style={{ ...inputStyle, paddingLeft: 30 }} />
          </div>
          <select value={catFilter} onChange={(e) => { setCatFilter(e.target.value); setPage(1); }} style={inputStyle}>
            <option value="ALL">All Categories</option>
            {EXPENDITURE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value as any); setPage(1); }} style={inputStyle}>
            <option value="ALL">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="paid">Paid</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>

        {/* Table */}
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b", fontSize: 11, textTransform: "uppercase", background: "#f8fafc" }}>
                <th style={{ padding: "10px 8px" }}>Ref / Date</th>
                <th style={{ padding: "10px 8px" }}>Description &amp; Vendor</th>
                <th style={{ padding: "10px 8px" }}>Category</th>
                <th style={{ padding: "10px 8px" }}>Dept / Method</th>
                <th style={{ padding: "10px 8px", textAlign: "right" }}>Amount / VAT</th>
                <th style={{ padding: "10px 8px", textAlign: "right" }}>Total</th>
                <th style={{ padding: "10px 8px" }}>Status</th>
                <th style={{ padding: "10px 8px", textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8} style={{ padding: 28, textAlign: "center", color: "#94a3b8" }}>Loading expenditures...</td></tr>
              ) : paginated.length === 0 ? (
                <tr><td colSpan={8} style={{ padding: 32, textAlign: "center", color: "#94a3b8" }}>No expenditure entries found. Click <strong>Record Expenditure</strong> to add your first expense.</td></tr>
              ) : (
                paginated.map((r) => {
                  const st = STATUS_STYLE[r.status];
                  return (
                    <tr key={r.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ padding: "10px 8px" }}>
                        <div style={{ fontWeight: 700, color: "#0f172a" }}>{r.reference_no}</div>
                        <div style={{ fontSize: 11, color: "#64748b" }}>{r.expense_date}</div>
                      </td>
                      <td style={{ padding: "10px 8px" }}>
                        <div style={{ fontWeight: 600, color: "#0f172a" }}>{r.description}</div>
                        <div style={{ fontSize: 11, color: "#64748b" }}>{r.vendor_name || "—"}</div>
                      </td>
                      <td style={{ padding: "10px 8px" }}>
                        <span style={{ background: "#f1f5f9", color: "#334155", padding: "3px 8px", borderRadius: 999, fontSize: 11, fontWeight: 600 }}>{r.category}</span>
                      </td>
                      <td style={{ padding: "10px 8px" }}>
                        <div>{r.department || "—"}</div>
                        <div style={{ fontSize: 11, color: "#64748b" }}>{r.payment_method}</div>
                      </td>
                      <td style={{ padding: "10px 8px", textAlign: "right" }}>
                        <div>{fmtN(r.amount)}</div>
                        {r.vat_amount > 0 && <div style={{ fontSize: 11, color: "#7c3aed" }}>VAT: {fmtN(r.vat_amount)}</div>}
                      </td>
                      <td style={{ padding: "10px 8px", textAlign: "right", fontWeight: 800, color: "#0f172a" }}>{fmtN(r.total_amount)}</td>
                      <td style={{ padding: "10px 8px" }}>
                        <span style={{ background: st.bg, color: st.color, padding: "3px 9px", borderRadius: 999, fontSize: 11, fontWeight: 700 }}>{st.label}</span>
                      </td>
                      <td style={{ padding: "10px 8px", textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: 5 }}>
                          {r.status === "pending" && (
                            <>
                              <button type="button" onClick={() => void handleStatus(r.id, "approved")} title="Approve" style={{ border: "1px solid #bae6fd", background: "#f0f9ff", color: "#0369a1", borderRadius: 6, padding: "4px 7px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>
                                <Check size={12} /> Approve
                              </button>
                              <button type="button" onClick={() => void handleStatus(r.id, "rejected")} title="Reject" style={{ border: "1px solid #fecaca", background: "#fef2f2", color: "#b91c1c", borderRadius: 6, padding: "4px 6px", fontSize: 11, cursor: "pointer" }}>
                                <X size={12} />
                              </button>
                            </>
                          )}
                          {r.status === "approved" && (
                            <button type="button" onClick={() => void handleStatus(r.id, "paid")} style={{ border: "1px solid #bbf7d0", background: "#f0fdf4", color: "#166534", borderRadius: 6, padding: "4px 8px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>
                              Mark Paid
                            </button>
                          )}
                          <button type="button" onClick={() => void handleDelete(r)} title="Delete" style={{ border: "1px solid #e2e8f0", background: "#fff", color: "#64748b", borderRadius: 6, padding: "4px 6px", cursor: "pointer" }}>
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {filtered.length > 0 && (
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 14, paddingTop: 12, borderTop: "1px solid #f1f5f9", fontSize: 12.5, color: "#64748b" }}>
            <span>Page <strong>{safePage}</strong> of <strong>{totalPages}</strong> ({filtered.length} records)</span>
            <div style={{ display: "flex", gap: 6 }}>
              <button type="button" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "5px 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", cursor: safePage <= 1 ? "not-allowed" : "pointer", opacity: safePage <= 1 ? 0.5 : 1 }}>
                <ChevronLeft size={14} /> Prev
              </button>
              <button type="button" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "5px 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", cursor: safePage >= totalPages ? "not-allowed" : "pointer", opacity: safePage >= totalPages ? 0.5 : 1 }}>
                Next <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </section>
        </>
      )}

      {/* Email Expenditure Report PDF Modal */}
      {showEmailReport && (
        <div onClick={() => setShowEmailReport(false)} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 16 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: "#fff", borderRadius: 14, width: "100%", maxWidth: 460, boxShadow: "0 20px 50px rgba(15,23,42,0.25)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "14px 18px", background: "linear-gradient(135deg, #064e3b 0%, #0284c7 100%)", color: "#fff", borderRadius: "14px 14px 0 0" }}>
              <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 700 }}>Email Expenditure Report (PDF)</h3>
              <button type="button" onClick={() => setShowEmailReport(false)} style={{ border: 0, background: "transparent", color: "#fff", cursor: "pointer" }}><X size={18} /></button>
            </div>
            <form onSubmit={handleEmailReportSubmit} style={{ padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 12px", fontSize: 12.5, color: "#334155" }}>
                Period: <strong>{reportFrom || "Start"}</strong> to <strong>{reportTo || "Present"}</strong><br />
                Gross Spend: <strong>{fmtN(reportData.gross)}</strong> ({reportData.count} entries) — PDF will be attached automatically.
              </div>
              <label style={labelStyle}>Recipient Email *<input type="email" value={emailReportForm.to} onChange={(e) => setEmailReportForm({ ...emailReportForm, to: e.target.value })} required placeholder="director@company.com" style={inputStyle} /></label>
              <label style={labelStyle}>CC Email (Optional)<input type="email" value={emailReportForm.cc} onChange={(e) => setEmailReportForm({ ...emailReportForm, cc: e.target.value })} placeholder="accounts@company.com" style={inputStyle} /></label>
              <label style={labelStyle}>Message (Optional)<textarea value={emailReportForm.message} onChange={(e) => setEmailReportForm({ ...emailReportForm, message: e.target.value })} rows={2} placeholder="Add a short note to accompany the PDF report..." style={inputStyle} /></label>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
                <button type="button" onClick={() => setShowEmailReport(false)} style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Cancel</button>
                <button type="submit" disabled={sendingReportEmail} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 16px", borderRadius: 8, border: 0, background: "#047857", color: "#fff", fontWeight: 700, fontSize: 13, cursor: sendingReportEmail ? "not-allowed" : "pointer" }}>
                  <Mail size={14} /> {sendingReportEmail ? "Sending PDF..." : "Send Report PDF"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Modal */}
      {showCreate && (
        <div onClick={() => setShowCreate(false)} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 16 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: "#fff", borderRadius: 14, width: "100%", maxWidth: 540, maxHeight: "90vh", overflowY: "auto", boxShadow: "0 20px 50px rgba(15,23,42,0.25)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "14px 18px", background: "linear-gradient(135deg, #064e3b 0%, #0284c7 100%)", color: "#fff", borderRadius: "14px 14px 0 0" }}>
              <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 700 }}>Record New Expenditure</h3>
              <button type="button" onClick={() => setShowCreate(false)} style={{ border: 0, background: "transparent", color: "#fff", cursor: "pointer" }}><X size={18} /></button>
            </div>
            <form onSubmit={handleCreate} style={{ padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <label style={labelStyle}>Expense Date *<input type="date" value={form.expense_date} onChange={(e) => setForm({ ...form, expense_date: e.target.value })} required style={inputStyle} /></label>
                <label style={labelStyle}>Category *<select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} style={inputStyle}>{EXPENDITURE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
              </div>
              <label style={labelStyle}>Description *<input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required placeholder="e.g. Diesel purchase for Lagos delivery van" style={inputStyle} /></label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <label style={labelStyle}>Vendor / Payee<input value={form.vendor_name} onChange={(e) => setForm({ ...form, vendor_name: e.target.value })} placeholder="e.g. TotalEnergies" style={inputStyle} /></label>
                <label style={labelStyle}>Payment Method<select value={form.payment_method} onChange={(e) => setForm({ ...form, payment_method: e.target.value })} style={inputStyle}>{EXPENDITURE_PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}</select></label>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <label style={labelStyle}>Department<select value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} style={inputStyle}>{EXPENDITURE_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}</select></label>
                <label style={labelStyle}>Region (Optional)<input value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })} placeholder="e.g. Lagos Mainland" style={inputStyle} /></label>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, alignItems: "end" }}>
                <label style={labelStyle}>Amount (₦) *<input type="number" min={1} step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required placeholder="0.00" style={inputStyle} /></label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 600, color: "#065f46", paddingBottom: 8, cursor: "pointer" }}>
                  <input type="checkbox" checked={applyVat} onChange={(e) => setApplyVat(e.target.checked)} />
                  <span>Add 7.5% VAT ({fmtN(computedVat)})</span>
                </label>
              </div>
              <div style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 8, padding: "10px 12px", display: "flex", justifyContent: "space-between", fontSize: 13, fontWeight: 700, color: "#065f46" }}>
                <span>Total Payable</span>
                <span>{fmtN(computedTotal)}</span>
              </div>
              <label style={labelStyle}>Notes (Optional)<textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} style={inputStyle} /></label>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
                <button type="button" onClick={() => setShowCreate(false)} style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Cancel</button>
                <button type="submit" disabled={saving} style={{ padding: "8px 16px", borderRadius: 8, border: 0, background: "#047857", color: "#fff", fontWeight: 700, fontSize: 13, cursor: saving ? "not-allowed" : "pointer" }}>
                  {saving ? "Saving..." : "Save Expenditure"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
