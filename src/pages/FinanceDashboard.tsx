import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  Boxes,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileDown,
  Landmark,
  Plus,
  RefreshCw,
  Search,
  Upload,
  X,
} from "lucide-react";
import { downloadFinanceTablePdf } from "../utils/financeTablePdf";
import { useAuth } from "../context/AuthContext";
import { getSales, type Sale } from "../services/salesService";
import { getDrinkTypes, getOutlets, type DrinkType, type Outlet } from "../services/referenceService";
import {
  formatCasesAndBottles,
  loadInventorySnapshot,
  toBaseBottles,
  type InventoryStockRecord,
  type StockMovement,
  type Warehouse,
} from "../services/inventoryService";
import {
  NIGERIA_VAT_RATE,
  applyCreditNoteToInvoice,
  computeArAging,
  computeFinancialStatements,
  createBankAccount,
  createCreditNote,
  createPurchaseOrder,
  loadFinanceSnapshot,
  receivePurchaseOrderIntoWarehouse,
  recordBankTransaction,
  toggleTransactionReconciled,
  updateBankStatementBalance,
  updateCreditNoteStatus,
  updatePurchaseOrderStatus,
  type BankAccount,
  type BankTransaction,
  type BankTxnType,
  type CreditNote,
  type CreditNoteStatus,
  type PurchaseOrder,
  type PurchaseOrderStatus,
} from "../services/financeService";
import { Skeleton } from "../components/ui/Skeleton";
import { FinanceUserGuideTab } from "./finance/FinanceUserGuideTab";
import { FinanceExpenditureTab } from "./finance/FinanceExpenditureTab";
import { PenEdgeInvoiceModal } from "./sales/PenEdgeInvoiceModal";
import {
  fetchFinanceExpenditures,
  type FinanceExpenditure,
} from "../services/financeExpenditureService";

type FinTab =
  | "overview"
  | "invoicing"
  | "credit_notes"
  | "purchase_orders"
  | "inventory"
  | "banking"
  | "expenditure"
  | "reports"
  | "guide";

type ReportType = "pnl" | "balance_sheet" | "cash_flow";

function fmtN(v: number): string {
  return `₦${Number(v || 0).toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;
}

function downloadCsv(filename: string, header: string[], rows: string[][]) {
  const csv = [header, ...rows]
    .map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const VALID_FIN_TABS: FinTab[] = [
  "overview",
  "invoicing",
  "credit_notes",
  "purchase_orders",
  "inventory",
  "banking",
  "expenditure",
  "reports",
  "guide",
];

export default function FinanceDashboard() {
  const { staff } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const actor = useMemo(
    () => ({ id: staff?.id || null, name: staff?.name || "Finance Manager" }),
    [staff?.id, staff?.name]
  );

  const tabParam = searchParams.get("tab") as FinTab | null;
  const tab: FinTab = tabParam && VALID_FIN_TABS.includes(tabParam) ? tabParam : "overview";
  const setTab = useCallback(
    (next: FinTab) => {
      if (next === "overview") {
        setSearchParams({}, { replace: true });
      } else {
        setSearchParams({ tab: next }, { replace: true });
      }
    },
    [setSearchParams]
  );
  const [reportType, setReportType] = useState<ReportType>("pnl");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [sales, setSales] = useState<Sale[]>([]);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [drinks, setDrinks] = useState<DrinkType[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [stock, setStock] = useState<InventoryStockRecord[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [creditNotes, setCreditNotes] = useState<CreditNote[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [bankTransactions, setBankTransactions] = useState<BankTransaction[]>([]);
  const [expenditures, setExpenditures] = useState<FinanceExpenditure[]>([]);
  const [invAgingBucket, setInvAgingBucket] = useState<"ALL" | "0-30" | "31-60" | "61-90" | "90+">("ALL");

  // Filters
  const [showInvoices, setShowInvoices] = useState(false);
  const [invSearch, setInvSearch] = useState("");
  const [invStatus, setInvStatus] = useState<"ALL" | "paid" | "partial" | "unpaid">("ALL");
  const [invRep, setInvRep] = useState<string>("ALL");
  const [invFrom, setInvFrom] = useState<string>("");
  const [invTo, setInvTo] = useState<string>("");
  const [selectedInvoice, setSelectedInvoice] = useState<Sale | null>(null);
  const [cnFrom, setCnFrom] = useState<string>("");
  const [cnTo, setCnTo] = useState<string>("");
  const [poFrom, setPoFrom] = useState<string>("");
  const [poTo, setPoTo] = useState<string>("");
  const [uploadBankId, setUploadBankId] = useState<string>("");
  const [uploadedFileName, setUploadedFileName] = useState<string>("");
  const [uploadNotice, setUploadNotice] = useState<string>("");
  const [uploadedRows, setUploadedRows] = useState<
    { txnDate: string; description: string; amount: number; txnType: BankTxnType; referenceNo: string; category: string }[]
  >([]);
  const [importingTxns, setImportingTxns] = useState(false);
  const [invPage, setInvPage] = useState(1);
  const [invPageSize, setInvPageSize] = useState(15);
  const [cnPage, setCnPage] = useState(1);
  const [poPage, setPoPage] = useState(1);
  const [finInvPage, setFinInvPage] = useState(1);
  const [bankPage, setBankPage] = useState(1);
  const FIN_TABLE_PAGE_SIZE = 15;
  const [repFrom, setRepFrom] = useState("");
  const [repTo, setRepTo] = useState("");
  const [selectedBankId, setSelectedBankId] = useState<string>("ALL");

  // Credit Note form
  const [cnOutletId, setCnOutletId] = useState("");
  const [cnRef, setCnRef] = useState("");
  const [cnAmount, setCnAmount] = useState("");
  const [cnApplyVat, setCnApplyVat] = useState(false);
  const [cnReason, setCnReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // PO form
  const [poSupplier, setPoSupplier] = useState("");
  const [poWhId, setPoWhId] = useState("");
  const [poProductId, setPoProductId] = useState("");
  const [poQty, setPoQty] = useState("");
  const [poUnit, setPoUnit] = useState<"cases" | "bottles">("cases");
  const [poUnitCost, setPoUnitCost] = useState("");
  const [poApplyVat, setPoApplyVat] = useState(false);
  const [poExpectedDate, setPoExpectedDate] = useState("");
  const [poNotes, setPoNotes] = useState("");

  // Statement Closing Balance editor
  const [stmtBalanceInput, setStmtBalanceInput] = useState("");
  const [stmtDateInput, setStmtDateInput] = useState("");

  // Bank Account form
  const [baBankName, setBaBankName] = useState("");
  const [baAccName, setBaAccName] = useState("");
  const [baAccNum, setBaAccNum] = useState("");
  const [baOpenBal, setBaOpenBal] = useState("");

  // Bank Transaction form
  const [btAccId, setBtAccId] = useState("");
  const [btDate, setBtDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [btType, setBtType] = useState<BankTxnType>("credit");
  const [btCategory, setBtCategory] = useState("Sales Receipt");
  const [btRef, setBtRef] = useState("");
  const [btDesc, setBtDesc] = useState("");
  const [btAmount, setBtAmount] = useState("");

  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);
  const notify = useCallback((type: "success" | "error" | "info", text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast((p) => (p?.text === text ? null : p)), 4500);
  }, []);

  const loadAll = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const [salesRes, outletsRes, drinksRes, invRes, finRes, expRes] = await Promise.all([
        getSales().catch(() => [] as Sale[]),
        getOutlets().catch(() => [] as Outlet[]),
        getDrinkTypes().catch(() => [] as DrinkType[]),
        loadInventorySnapshot(),
        loadFinanceSnapshot().catch((err) => {
          notify("error", err?.message || "Failed to load finance tables.");
          return { creditNotes: [], purchaseOrders: [], bankAccounts: [], bankTransactions: [] };
        }),
        fetchFinanceExpenditures().catch(() => [] as FinanceExpenditure[]),
      ]);
      setSales(salesRes);
      setOutlets(outletsRes);
      setDrinks(drinksRes);
      setWarehouses(invRes.warehouses);
      setStock(invRes.stock);
      setMovements(invRes.movements);
      setCreditNotes(finRes.creditNotes);
      setPurchaseOrders(finRes.purchaseOrders);
      setBankAccounts(finRes.bankAccounts);
      setBankTransactions(finRes.bankTransactions);
      setExpenditures(expRes);

      if (invRes.warehouses[0]) setPoWhId((p) => p || invRes.warehouses[0].id);
      if (drinksRes[0]) setPoProductId((p) => p || drinksRes[0].id);
      if (finRes.bankAccounts[0]) setBtAccId((p) => p || finRes.bankAccounts[0].id);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  const drinkMap = useMemo(() => new Map(drinks.map((d) => [d.id, d])), [drinks]);
  const whMap = useMemo(() => new Map(warehouses.map((w) => [w.id, w])), [warehouses]);
  const bankMap = useMemo(() => new Map(bankAccounts.map((b) => [b.id, b])), [bankAccounts]);

  const statements = useMemo(
    () =>
      computeFinancialStatements({
        sales,
        creditNotes,
        purchaseOrders,
        stock,
        movements,
        bankAccounts,
        bankTransactions,
        expenditures,
        drinks,
        dateFrom: repFrom || undefined,
        dateTo: repTo || undefined,
      }),
    [sales, creditNotes, purchaseOrders, stock, movements, bankAccounts, bankTransactions, expenditures, drinks, repFrom, repTo]
  );

  const salesRepOptions = useMemo(() => {
    const set = new Set<string>();
    sales.forEach((s) => {
      const name = (s.staff || "").trim();
      if (name) set.add(name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [sales]);

  const filteredInvoices = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    return sales.filter((s) => {
      const status = s.payment_status;
      if (invStatus === "paid" && status !== 2) return false;
      if (invStatus === "partial" && status !== 1) return false;
      if (invStatus === "unpaid" && status !== 0 && status !== null) return false;
      if (invRep !== "ALL" && (s.staff || "").trim() !== invRep) return false;
      const dStr = (s.sale_date || s.created_at || "").slice(0, 10);
      if (invFrom && dStr < invFrom) return false;
      if (invTo && dStr > invTo) return false;
      if (invAgingBucket !== "ALL") {
        const tot = Number(s.total_amount || 0);
        const pd = Number(s.amount_paid || 0);
        const bal = Math.max(0, Number(s.balance ?? tot - pd));
        if (bal <= 0) return false;
        const ageDays = Math.floor((Date.now() - new Date(`${dStr}T12:00:00`).getTime()) / 86400000);
        if (invAgingBucket === "0-30" && ageDays > 30) return false;
        if (invAgingBucket === "31-60" && (ageDays < 31 || ageDays > 60)) return false;
        if (invAgingBucket === "61-90" && (ageDays < 61 || ageDays > 90)) return false;
        if (invAgingBucket === "90+" && ageDays <= 90) return false;
      }
      if (!q) return true;
      return (
        (s.reference || "").toLowerCase().includes(q) ||
        (s.outlet || "").toLowerCase().includes(q) ||
        (s.drink_type || "").toLowerCase().includes(q) ||
        (s.staff || "").toLowerCase().includes(q)
      );
    });
  }, [sales, invSearch, invStatus, invRep, invFrom, invTo, invAgingBucket]);

  const invoiceTotals = useMemo(() => {
    return filteredInvoices.reduce(
      (acc, s) => {
        const tot = Number(s.total_amount || 0);
        const pd = Number(s.amount_paid || 0);
        const bal = Math.max(0, Number(s.balance ?? tot - pd));
        acc.total += tot;
        acc.paid += pd;
        acc.balance += bal;
        return acc;
      },
      { total: 0, paid: 0, balance: 0 }
    );
  }, [filteredInvoices]);

  useEffect(() => {
    setInvPage(1);
  }, [invSearch, invStatus, invRep, invFrom, invTo, invPageSize]);

  const totalInvPages = Math.max(1, Math.ceil(filteredInvoices.length / invPageSize));
  const safeInvPage = Math.min(invPage, totalInvPages);
  const invStartIdx = (safeInvPage - 1) * invPageSize;
  const paginatedInvoices = useMemo(
    () => filteredInvoices.slice(invStartIdx, invStartIdx + invPageSize),
    [filteredInvoices, invStartIdx, invPageSize]
  );

  const visibleInvPages = useMemo(() => {
    const pages: (number | "ellipsis")[] = [];
    if (totalInvPages <= 7) {
      for (let i = 1; i <= totalInvPages; i++) pages.push(i);
      return pages;
    }
    pages.push(1);
    if (safeInvPage > 3) pages.push("ellipsis");
    const start = Math.max(2, safeInvPage - 1);
    const end = Math.min(totalInvPages - 1, safeInvPage + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (safeInvPage < totalInvPages - 2) pages.push("ellipsis");
    pages.push(totalInvPages);
    return pages;
  }, [totalInvPages, safeInvPage]);

  const filteredBankTxns = useMemo(() => {
    if (selectedBankId === "ALL") return bankTransactions;
    return bankTransactions.filter((t) => t.bankAccountId === selectedBankId);
  }, [bankTransactions, selectedBankId]);

  const reconciledBalance = useMemo(() => {
    const open = bankAccounts
      .filter((a) => selectedBankId === "ALL" || a.id === selectedBankId)
      .reduce((s, a) => s + a.openingBalance, 0);
    const recNet = filteredBankTxns
      .filter((t) => t.reconciled)
      .reduce((s, t) => s + (t.txnType === "credit" ? t.amount : -t.amount), 0);
    return open + recNet;
  }, [bankAccounts, filteredBankTxns, selectedBankId]);

  useEffect(() => {
    setBankPage(1);
  }, [selectedBankId]);

  const filteredCreditNotes = useMemo(() => {
    return creditNotes.filter((c) => {
      const dStr = (c.createdAt || "").slice(0, 10);
      if (cnFrom && dStr < cnFrom) return false;
      if (cnTo && dStr > cnTo) return false;
      return true;
    });
  }, [creditNotes, cnFrom, cnTo]);

  const cnTotalValue = useMemo(
    () => filteredCreditNotes.reduce((sum, c) => sum + Number(c.amount || 0), 0),
    [filteredCreditNotes]
  );

  const filteredPOs = useMemo(() => {
    return purchaseOrders.filter((p) => {
      const dStr = (p.expectedDate || p.createdAt || "").slice(0, 10);
      if (poFrom && dStr < poFrom) return false;
      if (poTo && dStr > poTo) return false;
      return true;
    });
  }, [purchaseOrders, poFrom, poTo]);

  const poTotalValue = useMemo(
    () => filteredPOs.reduce((sum, p) => sum + Number(p.totalAmount || 0), 0),
    [filteredPOs]
  );

  useEffect(() => {
    setCnPage(1);
  }, [cnFrom, cnTo]);

  useEffect(() => {
    setPoPage(1);
  }, [poFrom, poTo]);

  const paginatedCreditNotes = useMemo(
    () => filteredCreditNotes.slice((Math.min(cnPage, Math.max(1, Math.ceil(filteredCreditNotes.length / FIN_TABLE_PAGE_SIZE))) - 1) * FIN_TABLE_PAGE_SIZE, Math.min(cnPage, Math.max(1, Math.ceil(filteredCreditNotes.length / FIN_TABLE_PAGE_SIZE))) * FIN_TABLE_PAGE_SIZE),
    [filteredCreditNotes, cnPage]
  );

  const paginatedPOs = useMemo(
    () => filteredPOs.slice((Math.min(poPage, Math.max(1, Math.ceil(filteredPOs.length / FIN_TABLE_PAGE_SIZE))) - 1) * FIN_TABLE_PAGE_SIZE, Math.min(poPage, Math.max(1, Math.ceil(filteredPOs.length / FIN_TABLE_PAGE_SIZE))) * FIN_TABLE_PAGE_SIZE),
    [filteredPOs, poPage]
  );

  const paginatedStock = useMemo(
    () => stock.slice((Math.min(finInvPage, Math.max(1, Math.ceil(stock.length / FIN_TABLE_PAGE_SIZE))) - 1) * FIN_TABLE_PAGE_SIZE, Math.min(finInvPage, Math.max(1, Math.ceil(stock.length / FIN_TABLE_PAGE_SIZE))) * FIN_TABLE_PAGE_SIZE),
    [stock, finInvPage]
  );

  const paginatedBankTxns = useMemo(
    () => filteredBankTxns.slice((Math.min(bankPage, Math.max(1, Math.ceil(filteredBankTxns.length / FIN_TABLE_PAGE_SIZE))) - 1) * FIN_TABLE_PAGE_SIZE, Math.min(bankPage, Math.max(1, Math.ceil(filteredBankTxns.length / FIN_TABLE_PAGE_SIZE))) * FIN_TABLE_PAGE_SIZE),
    [filteredBankTxns, bankPage]
  );

  const arAging = useMemo(() => computeArAging(sales), [sales]);

  const selectedBankAccount = useMemo(
    () => (selectedBankId !== "ALL" ? bankAccounts.find((a) => a.id === selectedBankId) || null : null),
    [bankAccounts, selectedBankId]
  );

  useEffect(() => {
    if (selectedBankAccount) {
      setStmtBalanceInput(
        selectedBankAccount.statementBalance !== null ? String(selectedBankAccount.statementBalance) : ""
      );
      setStmtDateInput(selectedBankAccount.statementDate || "");
    } else {
      setStmtBalanceInput("");
      setStmtDateInput("");
    }
  }, [selectedBankAccount]);

  function handleStatementFileSelect(file: File | null) {
    if (!file) return;
    setUploadedFileName(file.name);
    setUploadedRows([]);
    setUploadNotice("");
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result || "");
        const lines = text
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        if (lines.length < 2) {
          setUploadNotice("CSV file appears empty. Expected header + transaction rows.");
          return;
        }
        const splitCsvLine = (line: string) =>
          (line.match(/(".*?"|[^",]+)(?=\s*,|\s*$)/g) || line.split(",")).map((c) =>
            c.replace(/^"|"$/g, "").trim()
          );
        const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
        const findIdx = (terms: string[]) => headers.findIndex((h) => terms.some((t) => h.includes(t)));
        const dateIdx = findIdx(["date"]);
        const descIdx = findIdx(["desc", "narration", "memo", "detail"]);
        const amountIdx = findIdx(["amount", "value"]);
        const debitIdx = findIdx(["debit", "withdrawal", "outflow"]);
        const creditIdx = findIdx(["credit", "deposit", "inflow"]);
        const typeIdx = findIdx(["type"]);
        const refIdx = findIdx(["ref", "cheque", "nip"]);
        const catIdx = findIdx(["category", "cat"]);

        const parsed: typeof uploadedRows = [];
        for (let i = 1; i < lines.length; i++) {
          const cols = splitCsvLine(lines[i]);
          if (cols.length < 2) continue;
          const cleanNum = (s?: string) => Math.abs(Number(String(s || "0").replace(/[^0-9.-]/g, "")) || 0);
          let amount = 0;
          let txnType: BankTxnType = "credit";
          if (debitIdx >= 0 && cleanNum(cols[debitIdx]) > 0) {
            amount = cleanNum(cols[debitIdx]);
            txnType = "debit";
          } else if (creditIdx >= 0 && cleanNum(cols[creditIdx]) > 0) {
            amount = cleanNum(cols[creditIdx]);
            txnType = "credit";
          } else if (amountIdx >= 0) {
            const rawStr = String(cols[amountIdx] || "");
            amount = cleanNum(rawStr);
            const tVal = typeIdx >= 0 ? (cols[typeIdx] || "").toLowerCase() : "";
            txnType = rawStr.includes("-") || tVal.includes("debit") || tVal.includes("out") ? "debit" : "credit";
          }
          if (amount <= 0) continue;
          const rawDate = (dateIdx >= 0 ? cols[dateIdx] : "").trim();
          const parseBankDate = (d: string): string => {
            if (/^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
            const dmy = d.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
            if (dmy) {
              const [, dd, mm, yyyy] = dmy;
              return `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
            }
            const dMonY = d.match(/^(\d{1,2})[\s-]([A-Za-z]{3,})[\s-](\d{4})$/);
            if (dMonY) {
              const parsedDate = new Date(`${dMonY[1]} ${dMonY[2]} ${dMonY[3]}`);
              if (!Number.isNaN(parsedDate.getTime())) return parsedDate.toISOString().slice(0, 10);
            }
            const fallback = new Date(d);
            if (!Number.isNaN(fallback.getTime())) return fallback.toISOString().slice(0, 10);
            return new Date().toISOString().slice(0, 10);
          };
          const isoDate = parseBankDate(rawDate);
          parsed.push({
            txnDate: isoDate,
            description: (descIdx >= 0 ? cols[descIdx] : cols[1]) || "Imported transaction",
            amount,
            txnType,
            referenceNo: refIdx >= 0 ? cols[refIdx] || "" : "",
            category: catIdx >= 0 ? cols[catIdx] || "Imported" : "Imported",
          });
        }

        // Duplicate detection against existing transactions for the target bank account
        const targetId = uploadBankId || selectedBankAccount?.id || bankAccounts[0]?.id;
        const existingKeys = new Set(
          bankTransactions
            .filter((t) => !targetId || t.bankAccountId === targetId)
            .map((t) => `${t.txnDate}|${t.txnType}|${Number(t.amount).toFixed(2)}|${(t.referenceNo || t.description || "").trim().toLowerCase()}`)
        );
        const uniqueRows: typeof parsed = [];
        let skippedDupes = 0;
        for (const r of parsed) {
          const key = `${r.txnDate}|${r.txnType}|${Number(r.amount).toFixed(2)}|${(r.referenceNo || r.description || "").trim().toLowerCase()}`;
          if (existingKeys.has(key)) {
            skippedDupes += 1;
          } else {
            existingKeys.add(key);
            uniqueRows.push(r);
          }
        }
        setUploadedRows(uniqueRows);
        setUploadNotice(
          uniqueRows.length > 0
            ? `Parsed ${uniqueRows.length} new transaction(s) from ${file.name}${skippedDupes > 0 ? ` (skipped ${skippedDupes} duplicate${skippedDupes === 1 ? "" : "s"})` : ""}. Review and click Import to save.`
            : skippedDupes > 0
            ? `All ${skippedDupes} transaction(s) in ${file.name} already exist — no duplicates imported.`
            : `No valid numeric transactions found in ${file.name}. Expected columns: Date, Description, Amount (or Debit/Credit).`
        );
      };
      reader.readAsText(file);
    } else if (lower.endsWith(".xlsx") || lower.endsWith(".xls") || lower.endsWith(".pdf")) {
      setUploadNotice(
        `Attached "${file.name}". For automatic bulk row import, save/export your bank statement as CSV (Columns: Date, Description, Debit/Credit or Amount, Reference) and upload it here.`
      );
    } else {
      setUploadNotice("Unsupported file format. Please upload a CSV, Excel (.xlsx/.xls), or PDF file.");
    }
  }

  async function handleImportUploadedTxns() {
    const targetBankId = uploadBankId || selectedBankAccount?.id || bankAccounts[0]?.id;
    if (!targetBankId) {
      notify("error", "Please add or select a bank account first.");
      return;
    }
    if (uploadedRows.length === 0) return;
    setImportingTxns(true);
    let ok = 0;
    try {
      for (const row of uploadedRows) {
        await recordBankTransaction({
          bankAccountId: targetBankId,
          txnDate: row.txnDate,
          txnType: row.txnType,
          category: row.category,
          description: row.description,
          referenceNo: row.referenceNo || undefined,
          amount: row.amount,
        });
        ok += 1;
      }
      setUploadedRows([]);
      setUploadedFileName("");
      setUploadNotice(`Successfully imported ${ok} bank transaction(s).`);
      await loadAll(true);
    } catch (err: unknown) {
      notify("error", err instanceof Error ? err.message : `Imported ${ok} row(s) before an error occurred.`);
    } finally {
      setImportingTxns(false);
    }
  }

  const bookBalance = useMemo(() => {
    return bankAccounts
      .filter((a) => selectedBankId === "ALL" || a.id === selectedBankId)
      .reduce((s, a) => s + a.currentBalance, 0);
  }, [bankAccounts, selectedBankId]);

  // Handlers
  async function handleCreateCN(e: React.FormEvent) {
    e.preventDefault();
    const outlet = outlets.find((o) => o.id === cnOutletId);
    if (!outlet) return notify("error", "Please select an outlet.");
    setSubmitting(true);
    try {
      await createCreditNote({
        outletId: outlet.id,
        outletName: outlet.name,
        saleReference: cnRef,
        amount: Number(cnAmount),
        applyVat: cnApplyVat,
        reason: cnReason,
        actor,
      });
      notify("success", "Credit note created.");
      setCnOutletId(""); setCnRef(""); setCnAmount(""); setCnApplyVat(false); setCnReason("");
      await loadAll(true);
    } catch (err: any) {
      notify("error", err?.message || "Failed to create credit note.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCNStatus(cn: CreditNote, status: CreditNoteStatus) {
    try {
      if (status === "applied") {
        const res = await applyCreditNoteToInvoice(cn);
        notify("success", res.message);
      } else if (status === "void") {
        const reason = window.prompt("Enter reason for voiding this credit note:");
        if (reason === null) return;
        await updateCreditNoteStatus(cn.id, "void", reason.trim() || "Voided by Finance");
        notify("info", `${cn.creditNoteNo} voided.`);
      } else {
        await updateCreditNoteStatus(cn.id, status);
        notify("success", `Credit note marked as ${status}.`);
      }
      await loadAll(true);
    } catch (err: any) {
      notify("error", err?.message || "Failed to update credit note.");
    }
  }

  async function handleCreatePO(e: React.FormEvent) {
    e.preventDefault();
    const prod = drinkMap.get(poProductId);
    if (!prod) return notify("error", "Select a product.");
    const qtyBottles = toBaseBottles(Number(poQty), poUnit, prod.bottles_per_case);
    const rawCost = Number(poUnitCost || 0);
    const unitCostBtl = poUnit === "cases" && rawCost > 0 ? rawCost / Math.max(1, prod.bottles_per_case) : rawCost;
    setSubmitting(true);
    try {
      await createPurchaseOrder({
        supplierName: poSupplier,
        warehouseId: poWhId || null,
        productId: prod.id,
        productName: prod.name,
        quantityBottles: qtyBottles,
        bottlesPerCase: prod.bottles_per_case,
        unitCost: unitCostBtl,
        applyVat: poApplyVat,
        expectedDate: poExpectedDate || undefined,
        notes: poNotes,
        actor,
      });
      notify("success", "Purchase Order created.");
      setPoSupplier(""); setPoQty(""); setPoUnitCost(""); setPoApplyVat(false); setPoExpectedDate(""); setPoNotes("");
      await loadAll(true);
    } catch (err: any) {
      notify("error", err?.message || "Failed to create purchase order.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReceivePO(po: PurchaseOrder) {
    setSubmitting(true);
    try {
      const { grnReference } = await receivePurchaseOrderIntoWarehouse({ po, actor });
      notify("success", `PO ${po.poNumber} received into warehouse (${grnReference}).`);
      await loadAll(true);
    } catch (err: any) {
      notify("error", err?.message || "Failed to receive PO into warehouse.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveStatementBalance(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedBankAccount) return;
    try {
      await updateBankStatementBalance({
        bankAccountId: selectedBankAccount.id,
        statementBalance: stmtBalanceInput !== "" ? Number(stmtBalanceInput) : null,
        statementDate: stmtDateInput || null,
      });
      notify("success", `Saved statement balance for ${selectedBankAccount.bankName}.`);
      await loadAll(true);
    } catch (err: any) {
      notify("error", err?.message || "Failed to save statement balance.");
    }
  }

  async function handlePOStatus(id: string, status: PurchaseOrderStatus) {
    try {
      await updatePurchaseOrderStatus(id, status);
      notify("success", `Purchase order marked as ${status}.`);
      await loadAll(true);
    } catch (err: any) {
      notify("error", err?.message || "Failed to update PO.");
    }
  }

  async function handleCreateBank(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await createBankAccount({
        bankName: baBankName,
        accountName: baAccName,
        accountNumber: baAccNum,
        openingBalance: Number(baOpenBal || 0),
      });
      notify("success", "Bank account added.");
      setBaBankName(""); setBaAccName(""); setBaAccNum(""); setBaOpenBal("");
      await loadAll(true);
    } catch (err: any) {
      notify("error", err?.message || "Failed to add bank account.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateTxn(e: React.FormEvent) {
    e.preventDefault();
    if (!btAccId) return notify("error", "Add/select a bank account first.");
    setSubmitting(true);
    try {
      await recordBankTransaction({
        bankAccountId: btAccId,
        txnDate: btDate,
        txnType: btType,
        category: btCategory,
        referenceNo: btRef,
        description: btDesc,
        amount: Number(btAmount),
      });
      notify("success", "Bank transaction recorded.");
      setBtRef(""); setBtDesc(""); setBtAmount("");
      await loadAll(true);
    } catch (err: any) {
      notify("error", err?.message || "Failed to record transaction.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleReconcile(t: BankTransaction) {
    try {
      await toggleTransactionReconciled({ id: t.id, reconciled: !t.reconciled, actorName: actor.name });
      await loadAll(true);
    } catch (err: any) {
      notify("error", err?.message || "Failed to update reconciliation.");
    }
  }

  function exportReportCsv() {
    if (reportType === "pnl") {
      downloadCsv("profit-and-loss.csv", ["Line Item", "Amount (NGN)"], [
        ["Gross Sales Revenue", String(Math.round(statements.grossRevenue))],
        ["Less: Credit Notes", String(-Math.round(statements.creditNotesTotal))],
        ["Net Revenue", String(Math.round(statements.netRevenue))],
        ["Less: Cost of Goods Sold (COGS)", String(-Math.round(statements.cogs))],
        ["Gross Profit", String(Math.round(statements.grossProfit))],
        ["Gross Margin (%)", String(statements.grossMarginPct)],
        ["Less: Inventory Damage Write-offs", String(-Math.round(statements.damageWriteOffs))],
        ["Less: Operating Expenses (Bank Debits)", String(-Math.round(statements.operatingExpenses))],
        ["Net Profit / (Loss)", String(Math.round(statements.netProfit))],
        ["Net Margin (%)", String(statements.netMarginPct)],
      ]);
    } else if (reportType === "balance_sheet") {
      downloadCsv("balance-sheet.csv", ["Category", "Line Item", "Amount (NGN)"], [
        ["Assets", "Cash & Bank Balances", String(Math.round(statements.cashAndBankBalance))],
        ["Assets", "Inventory Valuation (WAC)", String(Math.round(statements.inventoryValuationWac))],
        ["Assets", "Accounts Receivable", String(Math.round(statements.accountsReceivable))],
        ["Assets", "Total Assets", String(Math.round(statements.totalAssets))],
        ["Liabilities", "Open Purchase Orders", String(Math.round(statements.openPurchaseOrdersLiability))],
        ["Liabilities", "Unapplied Credit Notes", String(Math.round(statements.unappliedCreditNotesLiability))],
        ["Liabilities", "Total Liabilities", String(Math.round(statements.totalLiabilities))],
        ["Equity", "Net Assets / Equity", String(Math.round(statements.equityNetAssets))],
      ]);
    } else {
      downloadCsv("cash-flow-statement.csv", ["Section", "Line Item", "Amount (NGN)"], [
        ["Opening", "Opening Cash Balance", String(Math.round(statements.openingCash))],
        ["Operating", "Cash Collected from Sales", String(Math.round(statements.cashCollectedSales))],
        ["Operating", "Other Bank Credit Inflows", String(Math.round(statements.cashCreditInflows))],
        ["Operating", "Operating Cash Outflows (Bank Debits)", String(-Math.round(statements.cashPaidOperating))],
        ["Operating", "Net Operating Cash Flow", String(Math.round(statements.netOperatingCashFlow))],
        ["Investing", "Inventory Purchases (GRN)", String(-Math.round(statements.cashPaidInventoryPurchases))],
        ["Net", "Net Change in Cash", String(Math.round(statements.netCashChange))],
        ["Closing", "Ending Cash Balance", String(Math.round(statements.endingCash))],
      ]);
    }
  }

  if (loading) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <Skeleton width="100%" height={110} borderRadius={16} />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14 }}>
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} width="100%" height={100} borderRadius={14} />)}
        </div>
        <Skeleton width="100%" height={280} borderRadius={14} />
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, paddingBottom: 36 }}>
      {toast && (
        <div
          role="status"
          style={{
            position: "fixed", bottom: 24, right: 24, zIndex: 1100, maxWidth: 380, padding: "12px 16px",
            borderRadius: 12, color: "#fff", fontSize: 13, fontWeight: 500, display: "flex", gap: 10, alignItems: "center",
            background: toast.type === "success" ? "#065f46" : toast.type === "error" ? "#991b1b" : "#1e293b",
            boxShadow: "0 12px 28px rgba(15,23,42,0.25)",
          }}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} style={{ background: "none", border: "none", color: "#fff", cursor: "pointer" }}><X size={14} /></button>
        </div>
      )}

      {/* Header */}
      <div style={{ background: "linear-gradient(135deg, #0c4a6e 0%, #0369a1 60%, #065f46 100%)", borderRadius: 16, padding: "20px 24px", color: "#fff", display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 14 }}>
        <div>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "rgba(255,255,255,0.16)", padding: "3px 10px", borderRadius: 999, fontSize: 10.5, fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase", marginBottom: 6 }}>
            <Landmark size={12} />
            <span>Finance &amp; Accounts Manager (FIN)</span>
          </div>
          <h1 style={{ margin: 0, fontSize: "clamp(20px, 3vw, 25px)", fontWeight: 800, letterSpacing: "-0.02em" }}>
            Finance &amp; Accounts Hub
          </h1>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: "rgba(255,255,255,0.88)" }}>
            Invoicing, Credit Notes, Purchase Orders, Inventory Tracking, Bank Reconciliation &amp; Financial Statements.
          </p>
        </div>
        <button type="button" onClick={() => void loadAll(true)} disabled={refreshing} style={{ padding: 9, borderRadius: 9, border: "1px solid rgba(255,255,255,0.3)", background: "rgba(255,255,255,0.14)", color: "#fff", cursor: "pointer" }} title="Refresh">
          <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
        </button>
      </div>

      {/* ── OVERVIEW ── */}
      {tab === "overview" && (() => {
        const collectionRate =
          statements.grossRevenue > 0
            ? Math.min(100, Math.round((statements.cashCollectedSales / statements.grossRevenue) * 1000) / 10)
            : 0;
        const maxPnl = Math.max(
          1,
          statements.netRevenue,
          statements.cogs,
          Math.abs(statements.grossProfit),
          statements.operatingExpenses + statements.damageWriteOffs,
          Math.abs(statements.netProfit)
        );
        const assetTotal = Math.max(1, statements.totalAssets);
        const agingTotal = Math.max(1, arAging.totalReceivables);
        const pnlBars = [
          { label: "Net Revenue", val: statements.netRevenue, color: "#0284c7" },
          { label: "COGS", val: statements.cogs, color: "#64748b" },
          { label: "Gross Profit", val: statements.grossProfit, color: "#059669" },
          { label: "OpEx & Damages", val: statements.operatingExpenses + statements.damageWriteOffs, color: "#d97706" },
          { label: "Net Profit / (Loss)", val: statements.netProfit, color: statements.netProfit >= 0 ? "#065f46" : "#b91c1c" },
        ];
        const agingSegments = [
          { label: "0–30d", val: arAging.bucket0to30, color: "#059669" },
          { label: "31–60d", val: arAging.bucket31to60, color: "#eab308" },
          { label: "61–90d", val: arAging.bucket61to90, color: "#f97316" },
          { label: "90+d", val: arAging.bucketOver90, color: "#dc2626" },
        ];
        const assetSegments = [
          { label: "Cash & Bank", val: statements.cashAndBankBalance, color: "#0284c7" },
          { label: "Inventory (WAC)", val: statements.inventoryValuationWac, color: "#059669" },
          { label: "Receivables (AR)", val: statements.accountsReceivable, color: "#7c3aed" },
        ];

        return (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {/* KPI Row (8 Executive Finance KPIs) */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14 }}>
              <KpiCard label="Net Revenue" value={fmtN(statements.netRevenue)} sub={`Gross: ${fmtN(statements.grossRevenue)}`} />
              <KpiCard label="Gross Profit" value={fmtN(statements.grossProfit)} sub={`Gross Margin: ${statements.grossMarginPct}%`} />
              <KpiCard label="Net Profit / (Loss)" value={`${statements.netProfit >= 0 ? "+" : ""}${fmtN(statements.netProfit)}`} sub={`Net Margin: ${statements.netMarginPct}%`} />
              <KpiCard label="Collection Rate" value={`${collectionRate}%`} sub={`Collected: ${fmtN(statements.cashCollectedSales)}`} />
              <KpiCard label="Cash & Bank Balances" value={fmtN(statements.cashAndBankBalance)} sub={`${bankAccounts.length} active account(s)`} />
              <KpiCard label="Accounts Receivable" value={fmtN(statements.accountsReceivable)} sub={`${arAging.overdueCount} overdue (>30d)`} />
              <KpiCard label="Inventory Value (WAC)" value={fmtN(statements.inventoryValuationWac)} sub={`${warehouses.length} warehouses`} />
              <KpiCard label="Open POs & Credit Notes" value={fmtN(statements.totalLiabilities)} sub={`${purchaseOrders.filter((p) => p.status === "draft" || p.status === "ordered").length} open POs • ${creditNotes.filter((c) => c.status !== "void").length} CNs`} />
            </div>

            {/* Simple Visual Charts Grid */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14 }}>
              {/* Chart 1: P&L Breakdown */}
              <section style={cardStyle}>
                <h3 style={{ margin: "0 0 4px", fontSize: 14.5, fontWeight: 800, color: "#0f172a" }}>Revenue, Costs &amp; Profit</h3>
                <p style={{ margin: "0 0 14px", fontSize: 12, color: "#64748b" }}>Live P&amp;L comparison across revenue and outflows</p>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {pnlBars.map((b) => {
                    const pct = Math.min(100, Math.round((Math.abs(b.val) / maxPnl) * 100));
                    return (
                      <div key={b.label}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                          <span style={{ color: "#334155", fontWeight: 600 }}>{b.label}</span>
                          <span style={{ color: "#0f172a", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                            {b.val < 0 ? "-" : ""}{fmtN(Math.abs(b.val))}
                          </span>
                        </div>
                        <div style={{ height: 9, background: "#f1f5f9", borderRadius: 999, overflow: "hidden" }}>
                          <div style={{ width: `${pct}%`, height: "100%", background: b.color, borderRadius: 999, transition: "width 0.3s ease" }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Chart 2: AR Aging Stacked Bar */}
              <section style={cardStyle}>
                <h3 style={{ margin: "0 0 4px", fontSize: 14.5, fontWeight: 800, color: "#0f172a" }}>AR Aging Distribution</h3>
                <p style={{ margin: "0 0 14px", fontSize: 12, color: "#64748b" }}>Receivables grouped by days outstanding</p>
                {arAging.totalReceivables <= 0 ? (
                  <div style={{ padding: "28px 12px", textAlign: "center", fontSize: 12.5, color: "#059669", fontWeight: 600, background: "#f0fdf4", borderRadius: 10 }}>
                    All invoices are fully settled (₦0 overdue).
                  </div>
                ) : (
                  <>
                    <div style={{ display: "flex", height: 18, borderRadius: 999, overflow: "hidden", background: "#f1f5f9", marginBottom: 14 }}>
                      {agingSegments.map((seg) => {
                        const pct = (seg.val / agingTotal) * 100;
                        if (pct <= 0) return null;
                        return <div key={seg.label} style={{ width: `${pct}%`, background: seg.color }} title={`${seg.label}: ${fmtN(seg.val)}`} />;
                      })}
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      {agingSegments.map((seg) => (
                        <div key={seg.label} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12.5 }}>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 7, color: "#334155", fontWeight: 600 }}>
                            <span style={{ width: 9, height: 9, borderRadius: 3, background: seg.color }} />
                            {seg.label}
                          </span>
                          <span style={{ fontWeight: 700, color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>
                            {fmtN(seg.val)} <span style={{ color: "#94a3b8", fontWeight: 500 }}>({Math.round((seg.val / agingTotal) * 100)}%)</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </section>

              {/* Chart 3: Asset Mix Stacked Bar */}
              <section style={cardStyle}>
                <h3 style={{ margin: "0 0 4px", fontSize: 14.5, fontWeight: 800, color: "#0f172a" }}>Asset Composition</h3>
                <p style={{ margin: "0 0 14px", fontSize: 12, color: "#64748b" }}>Total Assets: <strong style={{ color: "#0f172a" }}>{fmtN(statements.totalAssets)}</strong></p>
                {statements.totalAssets <= 0 ? (
                  <div style={{ padding: "28px 12px", textAlign: "center", fontSize: 12.5, color: "#64748b", background: "#f8fafc", borderRadius: 10 }}>
                    No asset balances recorded yet.
                  </div>
                ) : (
                  <>
                    <div style={{ display: "flex", height: 18, borderRadius: 999, overflow: "hidden", background: "#f1f5f9", marginBottom: 14 }}>
                      {assetSegments.map((seg) => {
                        const pct = (Math.max(0, seg.val) / assetTotal) * 100;
                        if (pct <= 0) return null;
                        return <div key={seg.label} style={{ width: `${pct}%`, background: seg.color }} title={`${seg.label}: ${fmtN(seg.val)}`} />;
                      })}
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      {assetSegments.map((seg) => (
                        <div key={seg.label} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12.5 }}>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 7, color: "#334155", fontWeight: 600 }}>
                            <span style={{ width: 9, height: 9, borderRadius: 3, background: seg.color }} />
                            {seg.label}
                          </span>
                          <span style={{ fontWeight: 700, color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>
                            {fmtN(seg.val)} <span style={{ color: "#94a3b8", fontWeight: 500 }}>({Math.round((Math.max(0, seg.val) / assetTotal) * 100)}%)</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </section>
            </div>

            {/* Quick Navigation Cards */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
              {[
                { title: "Invoicing", desc: "Track paid, partial, and unpaid outlet invoices.", action: () => setTab("invoicing") },
                { title: "Credit Note Processing", desc: "Issue, approve, apply, or void outlet credit notes.", action: () => setTab("credit_notes") },
                { title: "Purchase Orders", desc: "Create supplier POs and receive into GRN.", action: () => setTab("purchase_orders") },
                { title: "Bank Reconciliation", desc: "Match bank statements against book balances.", action: () => setTab("banking") },
                { title: "Financial Statements", desc: "Generate P&L, Balance Sheet, and Cash Flow.", action: () => setTab("reports") },
              ].map((c) => (
                <div key={c.title} style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: 8 }}>
                  <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800, color: "#0f172a" }}>{c.title}</h3>
                  <p style={{ margin: 0, fontSize: 12, color: "#64748b", flex: 1 }}>{c.desc}</p>
                  <button type="button" onClick={c.action} style={{ alignSelf: "flex-start", background: "none", border: "none", padding: 0, color: "#0284c7", fontSize: 12, fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}>
                    Open <ArrowRight size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* ── INVOICING ── */}
      {tab === "invoicing" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Clickable AR Aging Schedule */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: 12 }}>
            {(
              [
                { key: "0-30", label: "Current (0–30d)", val: fmtN(arAging.bucket0to30), sub: "Within payment terms" },
                { key: "31-60", label: "31–60 Days", val: fmtN(arAging.bucket31to60), sub: "Follow up recommended" },
                { key: "61-90", label: "61–90 Days", val: fmtN(arAging.bucket61to90), sub: "Escalation needed" },
                { key: "90+", label: "90+ Days Overdue", val: fmtN(arAging.bucketOver90), sub: `${arAging.overdueCount} overdue invoice(s)` },
              ] as const
            ).map((b) => {
              const active = invAgingBucket === b.key;
              return (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => {
                    const next = active ? "ALL" : b.key;
                    setInvAgingBucket(next);
                    setInvPage(1);
                    setShowInvoices(true);
                  }}
                  style={{
                    textAlign: "left",
                    border: active ? "2px solid #0284c7" : "1px solid transparent",
                    borderRadius: 14,
                    padding: 0,
                    background: "transparent",
                    cursor: "pointer",
                  }}
                  title="Click to filter invoices in this aging bucket"
                >
                  <KpiCard label={b.label} value={b.val} sub={active ? "Active filter • click to clear" : b.sub} />
                </button>
              );
            })}
          </div>

          <section style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
            <div>
              <h2 style={sectionTitle}>Sales Invoices &amp; Receivables</h2>
              <p style={sectionSub}>View all outlet invoices and AR aging status across all regions.</p>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {showInvoices && (
                <button
                  type="button"
                  onClick={() => {
                    setInvSearch("");
                    setInvStatus("ALL");
                    setInvRep("ALL");
                    setInvFrom("");
                    setInvTo("");
                    setInvAgingBucket("ALL");
                    setInvPage(1);
                    setShowInvoices(false);
                  }}
                  style={secondaryBtn}
                >
                  Clear View
                </button>
              )}
              <button
                type="button"
                disabled={!showInvoices || filteredInvoices.length === 0}
                onClick={() =>
                  downloadFinanceTablePdf({
                    title: "Sales Invoices & Receivables",
                    subtitle: `Status: ${invStatus} | Sales Rep: ${invRep} | Range: ${invFrom || "Start"} to ${invTo || "Present"}`,
                    fileName: `ar-invoices-${new Date().toISOString().slice(0, 10)}.pdf`,
                    headers: ["Reference", "Date", "Outlet", "Sales Rep / TM", "Product", "Total", "Paid", "Balance", "Status"],
                    rows: filteredInvoices.map((s) => [
                      s.reference || s.id.slice(0, 8),
                      (s.sale_date || s.created_at || "").slice(0, 10),
                      s.outlet || "",
                      s.staff || "Unassigned",
                      s.drink_type || "",
                      fmtN(Number(s.total_amount || 0)),
                      fmtN(Number(s.amount_paid || 0)),
                      fmtN(Math.max(0, Number(s.balance ?? Number(s.total_amount || 0) - Number(s.amount_paid || 0)))),
                      s.payment_status === 2 ? "Paid" : s.payment_status === 1 ? "Partial" : "Unpaid",
                    ]),
                    totalsText: `Count: ${filteredInvoices.length} invoices  |  Total Value: ${fmtN(invoiceTotals.total)}  |  Paid: ${fmtN(invoiceTotals.paid)}  |  Balance Due: ${fmtN(invoiceTotals.balance)}`,
                  })
                }
                style={{
                  ...secondaryBtn,
                  borderColor: "#a7f3d0",
                  color: "#065f46",
                  background: "#ecfdf5",
                  opacity: !showInvoices || filteredInvoices.length === 0 ? 0.5 : 1,
                  cursor: !showInvoices || filteredInvoices.length === 0 ? "not-allowed" : "pointer",
                }}
              >
                <FileDown size={13} /> Export PDF
              </button>
              <button
                type="button"
                disabled={!showInvoices || filteredInvoices.length === 0}
                onClick={() =>
                  downloadCsv(
                    "ar-invoices.csv",
                    ["Reference", "Date", "Outlet", "Sales Rep / TM", "Product", "Total", "Paid", "Balance", "Status"],
                    filteredInvoices.map((s) => [
                      s.reference || s.id.slice(0, 8),
                      (s.sale_date || s.created_at || "").slice(0, 10),
                      s.outlet || "",
                      s.staff || "",
                      s.drink_type || "",
                      String(s.total_amount || 0),
                      String(s.amount_paid || 0),
                      String(s.balance || 0),
                      s.payment_status === 2 ? "Paid" : s.payment_status === 1 ? "Partial" : "Unpaid",
                    ])
                  )
                }
                style={{
                  ...secondaryBtn,
                  opacity: !showInvoices || filteredInvoices.length === 0 ? 0.5 : 1,
                  cursor: !showInvoices || filteredInvoices.length === 0 ? "not-allowed" : "pointer",
                }}
              >
                <Download size={13} /> Export CSV
              </button>
            </div>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12, alignItems: "center" }}>
            <div style={{ position: "relative", flex: "1 1 200px", maxWidth: 260 }}>
              <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
              <input
                value={invSearch}
                onChange={(e) => {
                  setInvSearch(e.target.value);
                  setInvPage(1);
                  if (e.target.value.trim()) setShowInvoices(true);
                }}
                placeholder="Search ref, outlet, product, rep..."
                style={{ ...inputStyle, paddingLeft: 32 }}
              />
            </div>
            <select
              value={invStatus}
              onChange={(e) => {
                setInvStatus(e.target.value as any);
                setInvPage(1);
                setShowInvoices(true);
              }}
              style={{ ...inputStyle, width: "auto" }}
            >
              <option value="ALL">All Statuses</option>
              <option value="paid">Paid</option>
              <option value="partial">Partially Paid</option>
              <option value="unpaid">Unpaid / Credit</option>
            </select>
            <SearchableRepSelect
              value={invRep}
              options={salesRepOptions}
              onChange={(val) => {
                setInvRep(val);
                setInvPage(1);
                setShowInvoices(true);
              }}
            />
            <input
              type="date"
              value={invFrom}
              onChange={(e) => {
                setInvFrom(e.target.value);
                setInvPage(1);
                setShowInvoices(true);
              }}
              aria-label="Invoice from date"
              style={{ ...inputStyle, width: "auto" }}
            />
            <input
              type="date"
              value={invTo}
              onChange={(e) => {
                setInvTo(e.target.value);
                setInvPage(1);
                setShowInvoices(true);
              }}
              aria-label="Invoice to date"
              style={{ ...inputStyle, width: "auto" }}
            />
          </div>
          {showInvoices && (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                gap: 8,
                marginBottom: 12,
                padding: "10px 12px",
                background: "#f0fdf4",
                border: "1px solid #bbf7d0",
                borderRadius: 10,
                fontSize: 12.5,
              }}
            >
              <div><span style={{ color: "#64748b", fontWeight: 600 }}>Filtered Count:</span> <strong style={{ color: "#0f172a" }}>{filteredInvoices.length}</strong></div>
              <div><span style={{ color: "#64748b", fontWeight: 600 }}>Total Value:</span> <strong style={{ color: "#065f46" }}>{fmtN(invoiceTotals.total)}</strong></div>
              <div><span style={{ color: "#64748b", fontWeight: 600 }}>Total Paid:</span> <strong style={{ color: "#047857" }}>{fmtN(invoiceTotals.paid)}</strong></div>
              <div><span style={{ color: "#64748b", fontWeight: 600 }}>Balance Due:</span> <strong style={{ color: invoiceTotals.balance > 0 ? "#b91c1c" : "#64748b" }}>{fmtN(invoiceTotals.balance)}</strong></div>
            </div>
          )}
          {!showInvoices ? (
            <div
              style={{
                border: "1px dashed #cbd5e1",
                borderRadius: 12,
                padding: "40px 20px",
                textAlign: "center",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 10,
                background: "#f8fafc",
              }}
            >
              <Search size={24} color="#0284c7" />
              <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: "#0f172a" }}>
                Select which invoices to view
              </h3>
              <p style={{ margin: 0, fontSize: 13, color: "#64748b", maxWidth: 420 }}>
                Search by reference, outlet, product, or rep above — or pick a status below to load invoices.
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center", marginTop: 6 }}>
                <button
                  type="button"
                  onClick={() => {
                    setInvStatus("ALL");
                    setInvPage(1);
                    setShowInvoices(true);
                  }}
                  style={{ padding: "8px 15px", borderRadius: 8, border: 0, background: "#0284c7", color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}
                >
                  All Invoices
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInvStatus("unpaid");
                    setInvPage(1);
                    setShowInvoices(true);
                  }}
                  style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #fecaca", background: "#fef2f2", color: "#991b1b", fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}
                >
                  Unpaid / Credit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInvStatus("partial");
                    setInvPage(1);
                    setShowInvoices(true);
                  }}
                  style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #fde68a", background: "#fefce8", color: "#854d0e", fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}
                >
                  Partially Paid
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInvStatus("paid");
                    setInvPage(1);
                    setShowInvoices(true);
                  }}
                  style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #bbf7d0", background: "#f0fdf4", color: "#166534", fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}
                >
                  Paid
                </button>
              </div>
            </div>
          ) : (
            <>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>
                  <th style={thStyle}>Reference</th>
                  <th style={thStyle}>Date</th>
                  <th style={thStyle}>Outlet</th>
                  <th style={thStyle}>Sales Person / TM</th>
                  <th style={thStyle}>Product</th>
                  <th style={thStyle}>Total</th>
                  <th style={thStyle}>Paid</th>
                  <th style={thStyle}>Balance</th>
                  <th style={thStyle}>Status</th>
                  <th style={{ ...thStyle, textAlign: "right" }}>View</th>
                </tr>
              </thead>
              <tbody>
                {paginatedInvoices.map((s) => {
                  const lbl = s.payment_status === 2 ? "Paid" : s.payment_status === 1 ? "Partial" : "Unpaid";
                  const bg = s.payment_status === 2 ? "#dcfce7" : s.payment_status === 1 ? "#fef9c3" : "#fee2e2";
                  const fg = s.payment_status === 2 ? "#166534" : s.payment_status === 1 ? "#854d0e" : "#991b1b";
                  return (
                    <tr
                      key={s.id}
                      onClick={() => setSelectedInvoice(s)}
                      style={{ borderBottom: "1px solid #f1f5f9", cursor: "pointer" }}
                      title="Click to view full invoice details & sales person"
                    >
                      <td style={{ ...tdStyle, fontWeight: 700, color: "#0284c7" }}>{s.reference || s.id.slice(0, 8)}</td>
                      <td style={tdStyle}>{(s.sale_date || s.created_at || "").slice(0, 10)}</td>
                      <td style={tdStyle}>{s.outlet || "—"}</td>
                      <td style={{ ...tdStyle, fontWeight: 600 }}>{s.staff || "—"}</td>
                      <td style={tdStyle}>{s.drink_type || "—"}</td>
                      <td style={tdStyle}>{fmtN(Number(s.total_amount || 0))}</td>
                      <td style={{ ...tdStyle, color: "#065f46" }}>{fmtN(Number(s.amount_paid || 0))}</td>
                      <td style={{ ...tdStyle, color: Number(s.balance || 0) > 0 ? "#b91c1c" : "#64748b", fontWeight: 600 }}>{fmtN(Number(s.balance || 0))}</td>
                      <td style={tdStyle}><span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: bg, color: fg }}>{lbl}</span></td>
                      <td style={{ ...tdStyle, textAlign: "right" }}>
                        <button type="button" onClick={(e) => { e.stopPropagation(); setSelectedInvoice(s); }} style={{ ...secondaryBtn, padding: "4px 8px", fontSize: 11.5 }}>
                          <Eye size={12} /> Open
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {filteredInvoices.length === 0 && (
                  <tr><td colSpan={10} style={{ padding: 24, textAlign: "center", color: "#94a3b8" }}>No invoices match your filter.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          {filteredInvoices.length > 0 && (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                paddingTop: 14,
                marginTop: 6,
                borderTop: "1px solid #f1f5f9",
                fontSize: 12.5,
                color: "#64748b",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span>
                  Showing <strong style={{ color: "#0f172a" }}>{invStartIdx + 1}</strong>–
                  <strong style={{ color: "#0f172a" }}>
                    {Math.min(invStartIdx + invPageSize, filteredInvoices.length)}
                  </strong>{" "}
                  of <strong style={{ color: "#0f172a" }}>{filteredInvoices.length}</strong> invoices
                </span>
                <select
                  value={invPageSize}
                  onChange={(e) => setInvPageSize(Number(e.target.value))}
                  aria-label="Invoices per page"
                  style={{ ...inputStyle, width: "auto", padding: "4px 8px", fontSize: 12 }}
                >
                  <option value={15}>15 / page</option>
                  <option value={30}>30 / page</option>
                  <option value={60}>60 / page</option>
                </select>
              </div>

              {totalInvPages > 1 && (
                <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    disabled={safeInvPage <= 1}
                    onClick={() => setInvPage((p) => Math.max(1, p - 1))}
                    style={{ ...secondaryBtn, opacity: safeInvPage <= 1 ? 0.5 : 1, cursor: safeInvPage <= 1 ? "not-allowed" : "pointer" }}
                  >
                    <ChevronLeft size={14} /> Prev
                  </button>

                  {visibleInvPages.map((item, idx) =>
                    item === "ellipsis" ? (
                      <span key={`el-${idx}`} style={{ padding: "0 4px", color: "#94a3b8" }}>…</span>
                    ) : (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setInvPage(item)}
                        style={{
                          minWidth: 30,
                          height: 30,
                          padding: "0 8px",
                          borderRadius: 7,
                          border: item === safeInvPage ? "none" : "1px solid #e2e8f0",
                          background: item === safeInvPage ? "#0284c7" : "#ffffff",
                          color: item === safeInvPage ? "#ffffff" : "#334155",
                          fontSize: 12,
                          fontWeight: item === safeInvPage ? 700 : 600,
                          cursor: "pointer",
                        }}
                      >
                        {item}
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    disabled={safeInvPage >= totalInvPages}
                    onClick={() => setInvPage((p) => Math.min(totalInvPages, p + 1))}
                    style={{ ...secondaryBtn, opacity: safeInvPage >= totalInvPages ? 0.5 : 1, cursor: safeInvPage >= totalInvPages ? "not-allowed" : "pointer" }}
                  >
                    Next <ChevronRight size={14} />
                  </button>
                </div>
              )}
            </div>
          )}
            </>
          )}
        </section>
        </div>
      )}

      {/* ── CREDIT NOTES ── */}
      {tab === "credit_notes" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <section style={cardStyle}>
            <h2 style={sectionTitle}>Issue Credit Note</h2>
            <p style={sectionSub}>Process returns, pricing adjustments, or rebates for outlets.</p>
            <form onSubmit={handleCreateCN} style={formGrid}>
              <Field label="Outlet *">
                <SearchableOutletSelect
                  value={cnOutletId}
                  outlets={outlets}
                  onChange={setCnOutletId}
                />
              </Field>
              <Field label="Sale / Invoice Ref (Optional)">
                <input value={cnRef} onChange={(e) => setCnRef(e.target.value)} placeholder="e.g. SALE-12345" style={inputStyle} />
              </Field>
              <Field label="Credit Amount (₦) *">
                <input type="number" min="1" step="0.01" required value={cnAmount} onChange={(e) => setCnAmount(e.target.value)} placeholder="0.00" style={inputStyle} />
              </Field>
              <Field label="Reason *">
                <input required value={cnReason} onChange={(e) => setCnReason(e.target.value)} placeholder="e.g. Returned damaged case / price rebate" style={inputStyle} />
              </Field>
              <div style={{ gridColumn: "1 / -1", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16, fontSize: 12.5 }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 600, cursor: "pointer" }}>
                  <input type="checkbox" checked={cnApplyVat} onChange={(e) => setCnApplyVat(e.target.checked)} />
                  Include 7.5% VAT (Nigeria)
                </label>
                {Number(cnAmount) > 0 && (
                  <span style={{ color: "#475569" }}>
                    Subtotal: <strong>{fmtN(Number(cnAmount))}</strong>
                    {cnApplyVat && <> + VAT (7.5%): <strong>{fmtN(Number(cnAmount) * NIGERIA_VAT_RATE)}</strong></>}
                    {" "}• Total: <strong>{fmtN(Number(cnAmount) * (cnApplyVat ? 1 + NIGERIA_VAT_RATE : 1))}</strong>
                  </span>
                )}
              </div>
              <div style={{ gridColumn: "1 / -1" }}>
                <button type="submit" disabled={submitting} style={primaryBtn}><Plus size={14} /> Create Credit Note</button>
              </div>
            </form>
          </section>

          <section style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
              <div>
                <h2 style={sectionTitle}>Credit Notes List ({filteredCreditNotes.length})</h2>
                <div style={{ fontSize: 12, color: "#065f46", fontWeight: 700 }}>Total Value: {fmtN(cnTotalValue)}</div>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <input type="date" value={cnFrom} onChange={(e) => setCnFrom(e.target.value)} aria-label="Credit notes from date" style={{ ...inputStyle, width: "auto" }} />
                <input type="date" value={cnTo} onChange={(e) => setCnTo(e.target.value)} aria-label="Credit notes to date" style={{ ...inputStyle, width: "auto" }} />
                <button
                  type="button"
                  onClick={() =>
                    downloadFinanceTablePdf({
                      title: "Credit Notes Register",
                      subtitle: `Period: ${cnFrom || "Start"} to ${cnTo || "Present"}`,
                      fileName: `credit-notes-${new Date().toISOString().slice(0, 10)}.pdf`,
                      headers: ["CN #", "Date", "Outlet", "Sale Ref", "Amount", "Reason", "Status"],
                      rows: filteredCreditNotes.map((c) => [c.creditNoteNo, (c.createdAt || "").slice(0, 10), c.outletName, c.saleReference || "—", fmtN(c.amount), c.reason, c.status]),
                      totalsText: `Count: ${filteredCreditNotes.length}  |  Total Value: ${fmtN(cnTotalValue)}`,
                    })
                  }
                  style={{ ...secondaryBtn, borderColor: "#a7f3d0", color: "#065f46", background: "#ecfdf5" }}
                >
                  <FileDown size={13} /> Export PDF
                </button>
                <button type="button" onClick={() => downloadCsv("credit-notes.csv", ["CN#", "Outlet", "Sale Ref", "Amount", "Reason", "Status", "By", "Date"], filteredCreditNotes.map((c) => [c.creditNoteNo, c.outletName, c.saleReference || "", String(c.amount), c.reason, c.status, c.issuedByName || "", c.createdAt]))} style={secondaryBtn}><Download size={13} /> Export CSV</button>
              </div>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>
                    <th style={thStyle}>CN #</th><th style={thStyle}>Outlet</th><th style={thStyle}>Sale Ref</th><th style={thStyle}>Amount</th><th style={thStyle}>Reason</th><th style={thStyle}>Status</th><th style={{ ...thStyle, textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedCreditNotes.map((c) => (
                    <tr key={c.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ ...tdStyle, fontWeight: 700 }}>{c.creditNoteNo}</td>
                      <td style={tdStyle}>{c.outletName}</td>
                      <td style={tdStyle}>{c.saleReference || "—"}</td>
                      <td style={{ ...tdStyle, fontWeight: 700 }}>
                        {fmtN(c.amount)}
                        {c.vatAmount > 0 && <div style={{ fontSize: 10.5, color: "#64748b", fontWeight: 500 }}>Incl. {fmtN(c.vatAmount)} VAT</div>}
                      </td>
                      <td style={tdStyle}>{c.reason}{c.voidReason ? ` (Void: ${c.voidReason})` : ""}</td>
                      <td style={{ ...tdStyle, textTransform: "capitalize", fontWeight: 700 }}>{c.status}</td>
                      <td style={{ ...tdStyle, textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: 5 }}>
                          {c.status === "draft" && <button type="button" onClick={() => void handleCNStatus(c, "approved")} style={secondaryBtn}>Approve</button>}
                          {c.status === "approved" && <button type="button" onClick={() => void handleCNStatus(c, "applied")} style={{ ...primaryBtn, padding: "5px 9px", fontSize: 11.5 }}>Apply to Invoice</button>}
                          {(c.status === "draft" || c.status === "approved") && <button type="button" onClick={() => void handleCNStatus(c, "void")} style={{ ...secondaryBtn, color: "#b91c1c" }}>Void</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredCreditNotes.length === 0 && <tr><td colSpan={7} style={{ padding: 24, textAlign: "center", color: "#94a3b8" }}>No credit notes match your date range.</td></tr>}
                </tbody>
              </table>
            </div>
            <SimplePager
              total={filteredCreditNotes.length}
              page={cnPage}
              pageSize={FIN_TABLE_PAGE_SIZE}
              label="credit notes"
              onPageChange={setCnPage}
            />
          </section>
        </div>
      )}

      {/* ── PURCHASE ORDERS ── */}
      {tab === "purchase_orders" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <section style={cardStyle}>
            <h2 style={sectionTitle}>Create Purchase Order (PO)</h2>
            <p style={sectionSub}>Issue supplier orders linked to your target warehouse and SKU.</p>
            <form onSubmit={handleCreatePO} style={formGrid}>
              <Field label="Supplier Name *"><input required value={poSupplier} onChange={(e) => setPoSupplier(e.target.value)} placeholder="e.g. PenEdge Distillery" style={inputStyle} /></Field>
              <Field label="Target Warehouse">
                <select value={poWhId} onChange={(e) => setPoWhId(e.target.value)} style={inputStyle}>
                  {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.code})</option>)}
                </select>
              </Field>
              <Field label="Product (SKU)">
                <select value={poProductId} onChange={(e) => setPoProductId(e.target.value)} style={inputStyle}>
                  {drinks.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.bottles_per_case} btl/cs)</option>)}
                </select>
              </Field>
              <Field label="Quantity *">
                <div style={{ display: "flex", gap: 6 }}>
                  <input type="number" min="1" required value={poQty} onChange={(e) => setPoQty(e.target.value)} placeholder="Qty" style={inputStyle} />
                  <select value={poUnit} onChange={(e) => setPoUnit(e.target.value as any)} style={{ ...inputStyle, width: 100 }}><option value="cases">Cases</option><option value="bottles">Bottles</option></select>
                </div>
              </Field>
              <Field label={`Unit Cost (₦ per ${poUnit === "cases" ? "case" : "bottle"}) *`}><input type="number" min="0" step="0.01" required value={poUnitCost} onChange={(e) => setPoUnitCost(e.target.value)} style={inputStyle} /></Field>
              <Field label="Expected Date"><input type="date" value={poExpectedDate} onChange={(e) => setPoExpectedDate(e.target.value)} style={inputStyle} /></Field>
              <div style={{ gridColumn: "1 / -1", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16, fontSize: 12.5 }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 600, cursor: "pointer" }}>
                  <input type="checkbox" checked={poApplyVat} onChange={(e) => setPoApplyVat(e.target.checked)} />
                  Include 7.5% VAT (Nigeria)
                </label>
                {Number(poQty) > 0 && Number(poUnitCost) > 0 && (() => {
                  const sub = Number(poQty) * Number(poUnitCost);
                  const vat = poApplyVat ? sub * NIGERIA_VAT_RATE : 0;
                  return (
                    <span style={{ color: "#475569" }}>
                      Subtotal: <strong>{fmtN(sub)}</strong>
                      {poApplyVat && <> + VAT (7.5%): <strong>{fmtN(vat)}</strong></>}
                      {" "}• Total: <strong>{fmtN(sub + vat)}</strong>
                    </span>
                  );
                })()}
              </div>
              <div style={{ gridColumn: "1 / -1" }}><Field label="Notes"><input value={poNotes} onChange={(e) => setPoNotes(e.target.value)} placeholder="Delivery terms / payment reference" style={inputStyle} /></Field></div>
              <div style={{ gridColumn: "1 / -1" }}><button type="submit" disabled={submitting} style={primaryBtn}><Plus size={14} /> Create Purchase Order</button></div>
            </form>
          </section>

          <section style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
              <div>
                <h2 style={sectionTitle}>Purchase Orders ({filteredPOs.length})</h2>
                <div style={{ fontSize: 12, color: "#065f46", fontWeight: 700 }}>Total Value: {fmtN(poTotalValue)}</div>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <input type="date" value={poFrom} onChange={(e) => setPoFrom(e.target.value)} aria-label="PO from date" style={{ ...inputStyle, width: "auto" }} />
                <input type="date" value={poTo} onChange={(e) => setPoTo(e.target.value)} aria-label="PO to date" style={{ ...inputStyle, width: "auto" }} />
                <button
                  type="button"
                  onClick={() =>
                    downloadFinanceTablePdf({
                      title: "Purchase Orders Register",
                      subtitle: `Period: ${poFrom || "Start"} to ${poTo || "Present"}`,
                      fileName: `purchase-orders-${new Date().toISOString().slice(0, 10)}.pdf`,
                      headers: ["PO #", "Supplier", "Warehouse", "Product", "Qty", "Total", "Expected", "Status"],
                      rows: filteredPOs.map((p) => [p.poNumber, p.supplierName, whMap.get(p.warehouseId || "")?.code || "—", p.productName, formatCasesAndBottles(p.quantityBottles, p.bottlesPerCase), fmtN(p.totalAmount), p.expectedDate || "—", p.status]),
                      totalsText: `Count: ${filteredPOs.length}  |  Total Value: ${fmtN(poTotalValue)}`,
                    })
                  }
                  style={{ ...secondaryBtn, borderColor: "#a7f3d0", color: "#065f46", background: "#ecfdf5" }}
                >
                  <FileDown size={13} /> Export PDF
                </button>
                <button type="button" onClick={() => downloadCsv("purchase-orders.csv", ["PO#", "Supplier", "Warehouse", "Product", "Qty (Btl)", "Total (NGN)", "Expected", "Status"], filteredPOs.map((p) => [p.poNumber, p.supplierName, whMap.get(p.warehouseId || "")?.name || "", p.productName, String(p.quantityBottles), String(p.totalAmount), p.expectedDate || "", p.status]))} style={secondaryBtn}><Download size={13} /> Export CSV</button>
              </div>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>
                    <th style={thStyle}>PO #</th><th style={thStyle}>Supplier</th><th style={thStyle}>Warehouse</th><th style={thStyle}>Product</th><th style={thStyle}>Qty</th><th style={thStyle}>Total</th><th style={thStyle}>Status</th><th style={{ ...thStyle, textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedPOs.map((p) => (
                    <tr key={p.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ ...tdStyle, fontWeight: 700 }}>{p.poNumber}</td>
                      <td style={tdStyle}>{p.supplierName}</td>
                      <td style={tdStyle}>{whMap.get(p.warehouseId || "")?.code || "—"}</td>
                      <td style={tdStyle}>{p.productName}</td>
                      <td style={tdStyle}>{formatCasesAndBottles(p.quantityBottles, p.bottlesPerCase)}</td>
                      <td style={{ ...tdStyle, fontWeight: 700 }}>
                        {fmtN(p.totalAmount)}
                        {p.vatAmount > 0 && <div style={{ fontSize: 10.5, color: "#64748b", fontWeight: 500 }}>Incl. {fmtN(p.vatAmount)} VAT</div>}
                      </td>
                      <td style={{ ...tdStyle, textTransform: "capitalize", fontWeight: 700 }}>
                        {p.status}
                        {p.grnReference && <div style={{ fontSize: 10.5, color: "#065f46" }}>{p.grnReference}</div>}
                      </td>
                      <td style={{ ...tdStyle, textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: 5 }}>
                          {p.status === "draft" && <button type="button" onClick={() => void handlePOStatus(p.id, "ordered")} style={secondaryBtn}>Mark Ordered</button>}
                          {p.status === "ordered" && <button type="button" disabled={submitting} onClick={() => void handleReceivePO(p)} style={{ ...primaryBtn, padding: "5px 9px", fontSize: 11.5 }}>Receive → GRN</button>}
                          {(p.status === "draft" || p.status === "ordered") && <button type="button" onClick={() => void handlePOStatus(p.id, "cancelled")} style={{ ...secondaryBtn, color: "#b91c1c" }}>Cancel</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredPOs.length === 0 && <tr><td colSpan={8} style={{ padding: 24, textAlign: "center", color: "#94a3b8" }}>No purchase orders match your date range.</td></tr>}
                </tbody>
              </table>
            </div>
            <SimplePager
              total={filteredPOs.length}
              page={poPage}
              pageSize={FIN_TABLE_PAGE_SIZE}
              label="purchase orders"
              onPageChange={setPoPage}
            />
          </section>
        </div>
      )}

      {/* ── INVENTORY SNAPSHOT ── */}
      {tab === "inventory" && (
        <section style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
            <div>
              <h2 style={sectionTitle}>Inventory Records &amp; Valuation (WAC)</h2>
              <p style={sectionSub}>Live balances across all company warehouses. Total WAC Value: <strong>{fmtN(statements.inventoryValuationWac)}</strong></p>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() =>
                  downloadFinanceTablePdf({
                    title: "Inventory Valuation (WAC)",
                    subtitle: `Total WAC Valuation: ${fmtN(statements.inventoryValuationWac)}`,
                    fileName: `inventory-valuation-${new Date().toISOString().slice(0, 10)}.pdf`,
                    headers: ["Warehouse", "Product", "On-Hand", "Damaged", "Avg Cost", "Valuation"],
                    rows: stock.map((s) => {
                      const avail = Math.max(0, s.onHandBottles - s.reservedBottles - s.damagedBottles);
                      return [whMap.get(s.warehouseId)?.code || "WH", s.productName, formatCasesAndBottles(s.onHandBottles, s.bottlesPerCase), formatCasesAndBottles(s.damagedBottles, s.bottlesPerCase), `${fmtN(s.avgUnitCost)}/btl`, fmtN(avail * s.avgUnitCost)];
                    }),
                    totalsText: `Records: ${stock.length}  |  Total Inventory Valuation (WAC): ${fmtN(statements.inventoryValuationWac)}`,
                  })
                }
                style={{ ...secondaryBtn, borderColor: "#a7f3d0", color: "#065f46", background: "#ecfdf5" }}
              >
                <FileDown size={14} /> Export PDF
              </button>
              <Link to="/inventory" style={{ ...primaryBtn, textDecoration: "none" }}>
                <Boxes size={14} /> Open Full Inventory Control
              </Link>
            </div>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>
                  <th style={thStyle}>Warehouse</th><th style={thStyle}>Product</th><th style={thStyle}>On-Hand</th><th style={thStyle}>Damaged</th><th style={thStyle}>Avg Unit Cost</th><th style={thStyle}>Valuation (WAC)</th>
                </tr>
              </thead>
              <tbody>
                {paginatedStock.map((s) => {
                  const avail = Math.max(0, s.onHandBottles - s.reservedBottles - s.damagedBottles);
                  return (
                    <tr key={s.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={tdStyle}><strong>{whMap.get(s.warehouseId)?.code || "WH"}</strong> {whMap.get(s.warehouseId)?.name}</td>
                      <td style={{ ...tdStyle, fontWeight: 700 }}>{s.productName}</td>
                      <td style={tdStyle}>{formatCasesAndBottles(s.onHandBottles, s.bottlesPerCase)}</td>
                      <td style={{ ...tdStyle, color: s.damagedBottles > 0 ? "#b91c1c" : "#64748b" }}>{formatCasesAndBottles(s.damagedBottles, s.bottlesPerCase)}</td>
                      <td style={tdStyle}>{fmtN(s.avgUnitCost)}/btl</td>
                      <td style={{ ...tdStyle, fontWeight: 700, color: "#065f46" }}>{fmtN(avail * s.avgUnitCost)}</td>
                    </tr>
                  );
                })}
                {stock.length === 0 && <tr><td colSpan={6} style={{ padding: 24, textAlign: "center", color: "#94a3b8" }}>No stock records yet.</td></tr>}
              </tbody>
            </table>
          </div>
          <SimplePager
            total={stock.length}
            page={finInvPage}
            pageSize={FIN_TABLE_PAGE_SIZE}
            label="stock records"
            onPageChange={setFinInvPage}
          />
        </section>
      )}

      {/* ── BANK ACCOUNTS & RECONCILIATION ── */}
      {tab === "banking" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14 }}>
            <KpiCard label="Book Balance" value={fmtN(bookBalance)} sub="Opening + all recorded txns" />
            <KpiCard label="Reconciled Balance" value={fmtN(reconciledBalance)} sub="Matched against bank statement" />
            <KpiCard label="Unreconciled Diff." value={fmtN(bookBalance - reconciledBalance)} sub={`${filteredBankTxns.filter((t) => !t.reconciled).length} unreconciled item(s)`} />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(330px, 1fr))", gap: 16 }}>
            <section style={cardStyle}>
              <h2 style={sectionTitle}>Add Bank Account</h2>
              <form onSubmit={handleCreateBank} style={formGrid}>
                <Field label="Bank Name *"><input required value={baBankName} onChange={(e) => setBaBankName(e.target.value)} placeholder="e.g. GTBank / Zenith" style={inputStyle} /></Field>
                <Field label="Account Name *"><input required value={baAccName} onChange={(e) => setBaAccName(e.target.value)} placeholder="PenEdge Limited" style={inputStyle} /></Field>
                <Field label="Account Number *"><input required value={baAccNum} onChange={(e) => setBaAccNum(e.target.value)} placeholder="0123456789" style={inputStyle} /></Field>
                <Field label="Opening Balance (₦)"><input type="number" step="0.01" value={baOpenBal} onChange={(e) => setBaOpenBal(e.target.value)} placeholder="0.00" style={inputStyle} /></Field>
                <div style={{ gridColumn: "1 / -1" }}><button type="submit" disabled={submitting} style={primaryBtn}><Plus size={14} /> Add Account</button></div>
              </form>
            </section>

            <section style={cardStyle}>
              <h2 style={sectionTitle}>Record Bank Transaction</h2>
              <form onSubmit={handleCreateTxn} style={formGrid}>
                <Field label="Bank Account *">
                  <select required value={btAccId} onChange={(e) => setBtAccId(e.target.value)} style={inputStyle}>
                    <option value="">— Select —</option>
                    {bankAccounts.map((a) => <option key={a.id} value={a.id}>{a.bankName} ({a.accountNumber})</option>)}
                  </select>
                </Field>
                <Field label="Date *"><input type="date" required value={btDate} onChange={(e) => setBtDate(e.target.value)} style={inputStyle} /></Field>
                <Field label="Type"><select value={btType} onChange={(e) => setBtType(e.target.value as BankTxnType)} style={inputStyle}><option value="credit">Credit (Inflow)</option><option value="debit">Debit (Outflow)</option></select></Field>
                <Field label="Category"><input value={btCategory} onChange={(e) => setBtCategory(e.target.value)} placeholder="Sales Receipt / Rent / Utilities" style={inputStyle} /></Field>
                <Field label="Amount (₦) *"><input type="number" min="0.01" step="0.01" required value={btAmount} onChange={(e) => setBtAmount(e.target.value)} style={inputStyle} /></Field>
                <Field label="Reference"><input value={btRef} onChange={(e) => setBtRef(e.target.value)} placeholder="NIP / Cheque #" style={inputStyle} /></Field>
                <div style={{ gridColumn: "1 / -1" }}><Field label="Description *"><input required value={btDesc} onChange={(e) => setBtDesc(e.target.value)} placeholder="e.g. Payment from MegaMart" style={inputStyle} /></Field></div>
                <div style={{ gridColumn: "1 / -1" }}><button type="submit" disabled={submitting} style={primaryBtn}><Plus size={14} /> Log Transaction</button></div>
              </form>
            </section>
          </div>

          {/* ── Upload Bank Statement & Bulk Bank Transactions (CSV, Excel, PDF) ── */}
          <section style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
              <div>
                <h2 style={sectionTitle}>Upload Bank Statement / Bulk Transactions</h2>
                <p style={sectionSub}>Upload bank statements or transaction lists in <strong>CSV, Excel (.xlsx / .xls), or PDF</strong> format for fast reconciliation.</p>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <select
                  value={uploadBankId || selectedBankAccount?.id || bankAccounts[0]?.id || ""}
                  onChange={(e) => setUploadBankId(e.target.value)}
                  style={{ ...inputStyle, width: "auto" }}
                  aria-label="Target bank account for upload"
                >
                  {bankAccounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.bankName} ({a.accountNumber})</option>
                  ))}
                </select>
                <label style={{ ...secondaryBtn, cursor: "pointer", borderColor: "#a7f3d0", color: "#065f46", background: "#ecfdf5" }}>
                  <Upload size={14} /> Choose Statement / CSV
                  <input
                    type="file"
                    accept=".csv,.txt,.xlsx,.xls,.pdf"
                    style={{ display: "none" }}
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      handleStatementFileSelect(f);
                      e.currentTarget.value = "";
                    }}
                  />
                </label>
              </div>
            </div>

            {uploadNotice && (
              <div style={{ padding: "10px 12px", borderRadius: 8, background: "#f0f9ff", border: "1px solid #bae6fd", color: "#0c4a6e", fontSize: 12.5, fontWeight: 600, marginBottom: uploadedRows.length > 0 ? 12 : 0 }}>
                {uploadedFileName ? `File: ${uploadedFileName} — ` : ""}{uploadNotice}
              </div>
            )}

            {uploadedRows.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ maxHeight: 200, overflowY: "auto", border: "1px solid #e2e8f0", borderRadius: 8 }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                    <thead>
                      <tr style={{ background: "#f8fafc", textAlign: "left", color: "#64748b", borderBottom: "1px solid #e2e8f0" }}>
                        <th style={{ padding: "6px 8px" }}>Date</th>
                        <th style={{ padding: "6px 8px" }}>Description</th>
                        <th style={{ padding: "6px 8px" }}>Type</th>
                        <th style={{ padding: "6px 8px" }}>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {uploadedRows.slice(0, 15).map((r, i) => (
                        <tr key={i} style={{ borderBottom: "1px solid #f1f5f9" }}>
                          <td style={{ padding: "6px 8px" }}>{r.txnDate}</td>
                          <td style={{ padding: "6px 8px" }}>{r.description}</td>
                          <td style={{ padding: "6px 8px", textTransform: "capitalize" }}>{r.txnType}</td>
                          <td style={{ padding: "6px 8px", fontWeight: 700, color: r.txnType === "credit" ? "#065f46" : "#b91c1c" }}>{r.txnType === "credit" ? "+" : "-"}{fmtN(r.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                  <button type="button" onClick={() => { setUploadedRows([]); setUploadedFileName(""); setUploadNotice(""); }} style={secondaryBtn}>Cancel</button>
                  <button type="button" disabled={importingTxns} onClick={() => void handleImportUploadedTxns()} style={primaryBtn}>
                    <Upload size={14} /> {importingTxns ? "Importing..." : `Import ${uploadedRows.length} Transaction(s)`}
                  </button>
                </div>
              </div>
            )}
          </section>

          <section style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
              <h2 style={sectionTitle}>Bank Statement Reconciliation</h2>
              <select value={selectedBankId} onChange={(e) => setSelectedBankId(e.target.value)} style={{ ...inputStyle, width: "auto" }}>
                <option value="ALL">All Accounts ({bankAccounts.length})</option>
                {bankAccounts.map((a) => <option key={a.id} value={a.id}>{a.bankName} — {fmtN(a.currentBalance)}</option>)}
              </select>
            </div>

            {selectedBankAccount && (
              <form
                onSubmit={handleSaveStatementBalance}
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "flex-end",
                  gap: 10,
                  marginBottom: 14,
                  padding: "12px 14px",
                  borderRadius: 10,
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                }}
              >
                <Field label="Statement Date">
                  <input type="date" value={stmtDateInput} onChange={(e) => setStmtDateInput(e.target.value)} style={{ ...inputStyle, width: "auto" }} />
                </Field>
                <Field label="Statement Closing Balance (₦)">
                  <input type="number" step="0.01" value={stmtBalanceInput} onChange={(e) => setStmtBalanceInput(e.target.value)} placeholder="From bank PDF" style={{ ...inputStyle, width: 190 }} />
                </Field>
                <button type="submit" style={secondaryBtn}>Save Statement Balance</button>
                {selectedBankAccount.statementBalance !== null && (
                  <div style={{ fontSize: 12.5, marginLeft: "auto", color: Math.abs(selectedBankAccount.statementBalance - reconciledBalance) < 0.01 ? "#065f46" : "#b91c1c", fontWeight: 700 }}>
                    {Math.abs(selectedBankAccount.statementBalance - reconciledBalance) < 0.01
                      ? "Statement Reconciled (₦0 variance)"
                      : `Variance vs Statement: ${fmtN(selectedBankAccount.statementBalance - reconciledBalance)}`}
                  </div>
                )}
              </form>
            )}
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>
                    <th style={thStyle}>Date</th><th style={thStyle}>Account</th><th style={thStyle}>Category</th><th style={thStyle}>Description</th><th style={thStyle}>Amount</th><th style={thStyle}>Status</th><th style={{ ...thStyle, textAlign: "right" }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedBankTxns.map((t) => (
                    <tr key={t.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={tdStyle}>{t.txnDate}</td>
                      <td style={tdStyle}>{bankMap.get(t.bankAccountId)?.bankName || "—"}</td>
                      <td style={tdStyle}>{t.category}</td>
                      <td style={tdStyle}>{t.description} {t.referenceNo ? `(${t.referenceNo})` : ""}</td>
                      <td style={{ ...tdStyle, fontWeight: 700, color: t.txnType === "credit" ? "#065f46" : "#b91c1c" }}>
                        {t.txnType === "credit" ? "+" : "-"}{fmtN(t.amount)}
                      </td>
                      <td style={tdStyle}>
                        <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: t.reconciled ? "#dcfce7" : "#fef9c3", color: t.reconciled ? "#166534" : "#854d0e" }}>
                          {t.reconciled ? "Reconciled" : "Unreconciled"}
                        </span>
                      </td>
                      <td style={{ ...tdStyle, textAlign: "right" }}>
                        <button type="button" onClick={() => void handleToggleReconcile(t)} style={secondaryBtn}>
                          <CheckCircle2 size={12} /> {t.reconciled ? "Unmatch" : "Reconcile"}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredBankTxns.length === 0 && <tr><td colSpan={7} style={{ padding: 24, textAlign: "center", color: "#94a3b8" }}>No bank transactions recorded yet.</td></tr>}
                </tbody>
              </table>
            </div>
            <SimplePager
              total={filteredBankTxns.length}
              page={bankPage}
              pageSize={FIN_TABLE_PAGE_SIZE}
              label="transactions"
              onPageChange={setBankPage}
            />
          </section>
        </div>
      )}

      {/* ── FINANCIAL REPORTS (P&L, BALANCE SHEET, CASH FLOW) ── */}
      {tab === "reports" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ ...cardStyle, display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {([
                { id: "pnl", label: "Profit & Loss" },
                { id: "balance_sheet", label: "Balance Sheet" },
                { id: "cash_flow", label: "Cash Flow Statement" },
              ] as const).map((r) => (
                <button key={r.id} type="button" onClick={() => setReportType(r.id)} style={{ ...secondaryBtn, background: reportType === r.id ? "#0284c7" : "#fff", color: reportType === r.id ? "#fff" : "#334155", borderColor: reportType === r.id ? "#0284c7" : "#cbd5e1" }}>
                  {r.label}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              <input type="date" value={repFrom} onChange={(e) => setRepFrom(e.target.value)} style={{ ...inputStyle, width: "auto" }} aria-label="From date" />
              <input type="date" value={repTo} onChange={(e) => setRepTo(e.target.value)} style={{ ...inputStyle, width: "auto" }} aria-label="To date" />
              <button
                type="button"
                onClick={() => {
                  const title =
                    reportType === "pnl"
                      ? "Profit & Loss Statement"
                      : reportType === "balance_sheet"
                      ? "Balance Sheet"
                      : "Cash Flow Statement";
                  const rows =
                    reportType === "pnl"
                      ? [
                          ["Gross Sales Revenue", fmtN(statements.grossRevenue)],
                          ["Less: Credit Notes", `-${fmtN(statements.creditNotesTotal)}`],
                          ["Net Revenue", fmtN(statements.netRevenue)],
                          ["Less: COGS", `-${fmtN(statements.cogs)}`],
                          [`Gross Profit (${statements.grossMarginPct}%)`, fmtN(statements.grossProfit)],
                          ["Less: Damage Write-offs", `-${fmtN(statements.damageWriteOffs)}`],
                          ["Less: Operating Expenses", `-${fmtN(statements.operatingExpenses)}`],
                          [`Net Profit / (Loss) (${statements.netMarginPct}%)`, fmtN(statements.netProfit)],
                        ]
                      : reportType === "balance_sheet"
                      ? [
                          ["Cash & Bank Balances", fmtN(statements.cashAndBankBalance)],
                          ["Inventory Valuation (WAC)", fmtN(statements.inventoryValuationWac)],
                          ["Accounts Receivable", fmtN(statements.accountsReceivable)],
                          ["Total Assets", fmtN(statements.totalAssets)],
                          ["Open Purchase Orders", fmtN(statements.openPurchaseOrdersLiability)],
                          ["Unapplied Credit Notes", fmtN(statements.unappliedCreditNotesLiability)],
                          ["Total Liabilities", fmtN(statements.totalLiabilities)],
                          ["Net Equity / Assets", fmtN(statements.equityNetAssets)],
                        ]
                      : [
                          ["Opening Cash Balance", fmtN(statements.openingCash)],
                          ["Cash Collected from Sales", `+${fmtN(statements.cashCollectedSales)}`],
                          ["Other Bank Credit Inflows", `+${fmtN(statements.cashCreditInflows)}`],
                          ["Operating Cash Outflows", `-${fmtN(statements.cashPaidOperating)}`],
                          ["Net Operating Cash Flow", fmtN(statements.netOperatingCashFlow)],
                          ["Inventory Purchases (GRN)", `-${fmtN(statements.cashPaidInventoryPurchases)}`],
                          ["Ending Cash Balance", fmtN(statements.endingCash)],
                        ];
                  downloadFinanceTablePdf({
                    title,
                    subtitle: `Period: ${repFrom || "Start"} to ${repTo || "Present"}`,
                    fileName: `${reportType}-${repFrom || "all"}-to-${repTo || "latest"}.pdf`,
                    headers: ["Line Item", "Amount (NGN)"],
                    rows,
                  });
                }}
                style={{ ...secondaryBtn, borderColor: "#a7f3d0", color: "#065f46", background: "#ecfdf5" }}
              >
                <FileDown size={14} /> Export PDF
              </button>
              <button type="button" onClick={exportReportCsv} style={primaryBtn}><Download size={14} /> Export CSV</button>
            </div>
          </div>

          <section style={cardStyle}>
            {reportType === "pnl" && (
              <>
                <h2 style={sectionTitle}>Profit &amp; Loss Statement (Income Statement)</h2>
                <p style={sectionSub}>Live performance from sales, credit notes, inventory COGS, damages, and bank operating expenses.</p>
                <StatementRow label="Gross Sales Revenue" value={fmtN(statements.grossRevenue)} />
                <StatementRow label="Less: Credit Notes (Approved / Applied)" value={`-${fmtN(statements.creditNotesTotal)}`} muted />
                <StatementRow label="Net Revenue" value={fmtN(statements.netRevenue)} bold />
                <StatementRow label="Less: Cost of Goods Sold (COGS)" value={`-${fmtN(statements.cogs)}`} muted />
                <StatementRow label={`Gross Profit (${statements.grossMarginPct}% Margin)`} value={fmtN(statements.grossProfit)} bold highlight />
                <StatementRow label="Less: Inventory Damage Write-offs" value={`-${fmtN(statements.damageWriteOffs)}`} muted />
                <StatementRow label="Less: Operating Expenses (Bank Debits)" value={`-${fmtN(statements.operatingExpenses)}`} muted />
                <StatementRow label={`Net Profit / (Loss) (${statements.netMarginPct}% Net Margin)`} value={`${statements.netProfit >= 0 ? "+" : ""}${fmtN(statements.netProfit)}`} bold final />
              </>
            )}

            {reportType === "balance_sheet" && (
              <>
                <h2 style={sectionTitle}>Balance Sheet (Statement of Financial Position)</h2>
                <p style={sectionSub}>Snapshot of Assets, Liabilities, and Net Equity.</p>
                <StatementRow label="ASSETS — Cash & Bank Balances" value={fmtN(statements.cashAndBankBalance)} />
                <StatementRow label="ASSETS — Inventory Valuation (WAC)" value={fmtN(statements.inventoryValuationWac)} />
                <StatementRow label="ASSETS — Accounts Receivable" value={fmtN(statements.accountsReceivable)} />
                <StatementRow label="Total Assets" value={fmtN(statements.totalAssets)} bold highlight />
                <StatementRow label="LIABILITIES — Open Purchase Orders" value={fmtN(statements.openPurchaseOrdersLiability)} muted />
                <StatementRow label="LIABILITIES — Unapplied Credit Notes" value={fmtN(statements.unappliedCreditNotesLiability)} muted />
                <StatementRow label="Total Liabilities" value={fmtN(statements.totalLiabilities)} bold />
                <StatementRow label="EQUITY — Net Assets / Retained Earnings" value={fmtN(statements.equityNetAssets)} bold final />
              </>
            )}

            {reportType === "cash_flow" && (
              <>
                <h2 style={sectionTitle}>Cash Flow Statement</h2>
                <p style={sectionSub}>Tracks cash inflows and outflows across Operating and Investing activities.</p>
                <StatementRow label="Opening Cash Balance" value={fmtN(statements.openingCash)} bold />
                <StatementRow label="Operating — Cash Collected from Sales" value={`+${fmtN(statements.cashCollectedSales)}`} />
                <StatementRow label="Operating — Other Bank Credit Inflows" value={`+${fmtN(statements.cashCreditInflows)}`} />
                <StatementRow label="Operating — Operating Cash Outflows" value={`-${fmtN(statements.cashPaidOperating)}`} muted />
                <StatementRow label="Net Operating Cash Flow" value={fmtN(statements.netOperatingCashFlow)} bold highlight />
                <StatementRow label="Investing — Inventory Purchases (GRN)" value={`-${fmtN(statements.cashPaidInventoryPurchases)}`} muted />
                <StatementRow label="Net Change in Cash" value={`${statements.netCashChange >= 0 ? "+" : ""}${fmtN(statements.netCashChange)}`} bold />
                <StatementRow label="Ending Cash Balance" value={fmtN(statements.endingCash)} bold final />
              </>
            )}
          </section>
        </div>
      )}
      {/* ── EXPENDITURE ── */}
      {tab === "expenditure" && (
        <FinanceExpenditureTab
          staffId={staff?.id || null}
          staffName={staff?.name || "Finance Manager"}
        />
      )}

      {/* ── USER GUIDE ── */}
      {tab === "guide" && (
        <FinanceUserGuideTab onNavigate={(next) => setTab(next)} />
      )}

      {/* ── ORIGINAL PEN EDGE COMMERCIAL INVOICE MODAL ── */}
      {selectedInvoice && (
        <PenEdgeInvoiceModal
          sale={selectedInvoice}
          allSales={sales}
          outletsList={outlets}
          isAdmin={false}
          canEditSale={false}
          onClose={() => setSelectedInvoice(null)}
        />
      )}
    </div>
  );
}

function SearchableRepSelect({
  value,
  options,
  onChange,
}: {
  value: string;
  options: string[];
  onChange: (val: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 0);
    } else {
      setQuery("");
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.toLowerCase().includes(q));
  }, [options, query]);

  return (
    <div ref={containerRef} style={{ position: "relative", minWidth: 210 }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Filter by Sales Person / TM"
        aria-expanded={open}
        style={{
          ...inputStyle,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          cursor: "pointer",
          textAlign: "left",
          background: "#ffffff",
          width: "100%",
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: value === "ALL" ? 500 : 600, color: value === "ALL" ? "#475569" : "#0f172a" }}>
          {value === "ALL" ? "All Sales Persons / TMs" : value}
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4, flexShrink: 0, color: "#64748b" }}>
          {value !== "ALL" && (
            <span
              role="button"
              tabIndex={0}
              title="Clear sales person filter"
              onClick={(e) => {
                e.stopPropagation();
                onChange("ALL");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation();
                  onChange("ALL");
                }
              }}
              style={{ display: "inline-flex", padding: 2, borderRadius: 4, color: "#64748b" }}
            >
              <X size={13} />
            </span>
          )}
          <span style={{ fontSize: 10 }}>▾</span>
        </span>
      </button>

      {open && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 4px)",
            left: 0,
            minWidth: 250,
            maxWidth: 320,
            background: "#ffffff",
            border: "1px solid #cbd5e1",
            borderRadius: 10,
            boxShadow: "0 12px 28px rgba(15, 23, 42, 0.14)",
            zIndex: 50,
            overflow: "hidden",
          }}
        >
          <div style={{ padding: 8, borderBottom: "1px solid #f1f5f9", position: "relative" }}>
            <Search size={13} style={{ position: "absolute", left: 16, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search sales person / TM..."
              style={{ ...inputStyle, paddingLeft: 28, paddingTop: 6, paddingBottom: 6, fontSize: 12.5 }}
            />
          </div>
          <div style={{ maxHeight: 230, overflowY: "auto" }}>
            <button
              type="button"
              onClick={() => {
                onChange("ALL");
                setOpen(false);
              }}
              style={{
                width: "100%",
                textAlign: "left",
                padding: "8px 12px",
                border: 0,
                background: value === "ALL" ? "#ecfdf5" : "#ffffff",
                color: value === "ALL" ? "#065f46" : "#334155",
                fontWeight: value === "ALL" ? 700 : 500,
                fontSize: 12.5,
                cursor: "pointer",
              }}
            >
              All Sales Persons / TMs
            </button>
            {filtered.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => {
                  onChange(name);
                  setOpen(false);
                }}
                style={{
                  width: "100%",
                  textAlign: "left",
                  padding: "8px 12px",
                  border: 0,
                  background: value === name ? "#ecfdf5" : "#ffffff",
                  color: value === name ? "#065f46" : "#0f172a",
                  fontWeight: value === name ? 700 : 500,
                  fontSize: 12.5,
                  cursor: "pointer",
                }}
              >
                {name}
              </button>
            ))}
            {filtered.length === 0 && (
              <div style={{ padding: "12px", fontSize: 12, color: "#94a3b8", textAlign: "center" }}>
                No matches for "{query}"
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SearchableOutletSelect({
  value,
  outlets,
  onChange,
}: {
  value: string;
  outlets: Outlet[];
  onChange: (val: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 0);
    } else {
      setQuery("");
    }
  }, [open]);

  const sortedOutlets = useMemo(
    () => outlets.slice().sort((a, b) => a.name.localeCompare(b.name)),
    [outlets]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sortedOutlets;
    return sortedOutlets.filter((o) =>
      `${o.name} ${o.state || ""} ${o.region || ""}`.toLowerCase().includes(q)
    );
  }, [sortedOutlets, query]);

  const selectedLabel = useMemo(() => {
    if (!value) return "— Select outlet —";
    return outlets.find((o) => o.id === value)?.name || "— Select outlet —";
  }, [value, outlets]);

  return (
    <div ref={containerRef} style={{ position: "relative", width: "100%" }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Select outlet"
        aria-expanded={open}
        style={{
          ...inputStyle,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          cursor: "pointer",
          textAlign: "left",
          background: "#ffffff",
          width: "100%",
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: value ? 600 : 400, color: value ? "#0f172a" : "#64748b" }}>
          {selectedLabel}
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4, flexShrink: 0, color: "#64748b" }}>
          {value && (
            <span
              role="button"
              tabIndex={0}
              title="Clear outlet"
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation();
                  onChange("");
                }
              }}
              style={{ display: "inline-flex", padding: 2, borderRadius: 4, color: "#64748b" }}
            >
              <X size={13} />
            </span>
          )}
          <span style={{ fontSize: 10 }}>▾</span>
        </span>
      </button>

      {open && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 4px)",
            left: 0,
            minWidth: 260,
            width: "100%",
            background: "#ffffff",
            border: "1px solid #cbd5e1",
            borderRadius: 10,
            boxShadow: "0 12px 28px rgba(15, 23, 42, 0.14)",
            zIndex: 50,
            overflow: "hidden",
          }}
        >
          <div style={{ padding: 8, borderBottom: "1px solid #f1f5f9", position: "relative" }}>
            <Search size={13} style={{ position: "absolute", left: 16, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search outlet name or region..."
              style={{ ...inputStyle, paddingLeft: 28, paddingTop: 6, paddingBottom: 6, fontSize: 12.5 }}
            />
          </div>
          <div style={{ maxHeight: 230, overflowY: "auto" }}>
            {filtered.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => {
                  onChange(o.id);
                  setOpen(false);
                }}
                style={{
                  width: "100%",
                  textAlign: "left",
                  padding: "8px 12px",
                  border: 0,
                  background: value === o.id ? "#ecfdf5" : "#ffffff",
                  color: value === o.id ? "#065f46" : "#0f172a",
                  fontWeight: value === o.id ? 700 : 500,
                  fontSize: 12.5,
                  cursor: "pointer",
                }}
              >
                {o.name}
                {o.state ? <span style={{ color: "#64748b", fontWeight: 400 }}> — {o.state}</span> : null}
              </button>
            ))}
            {filtered.length === 0 && (
              <div style={{ padding: "12px", fontSize: 12, color: "#94a3b8", textAlign: "center" }}>
                No outlets match "{query}"
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SimplePager({
  total,
  page,
  pageSize,
  label,
  onPageChange,
}: {
  total: number;
  page: number;
  pageSize: number;
  label: string;
  onPageChange: (next: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(safePage * pageSize, total);
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, paddingTop: 12, marginTop: 6, borderTop: "1px solid #f1f5f9", fontSize: 12.5, color: "#64748b" }}>
      <span>
        Showing <strong style={{ color: "#0f172a" }}>{start}</strong>–<strong style={{ color: "#0f172a" }}>{end}</strong> of <strong style={{ color: "#0f172a" }}>{total}</strong> {label}
      </span>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <button type="button" disabled={safePage <= 1} onClick={() => onPageChange(Math.max(1, safePage - 1))} style={{ ...secondaryBtn, opacity: safePage <= 1 ? 0.5 : 1 }}>
          <ChevronLeft size={14} /> Prev
        </button>
        <span style={{ fontSize: 12, fontWeight: 600, color: "#334155" }}>
          Page {safePage} / {totalPages}
        </span>
        <button type="button" disabled={safePage >= totalPages} onClick={() => onPageChange(Math.min(totalPages, safePage + 1))} style={{ ...secondaryBtn, opacity: safePage >= totalPages ? 0.5 : 1 }}>
          Next <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

function StatementRow({ label, value, bold, muted, highlight, final }: { label: string; value: string; bold?: boolean; muted?: boolean; highlight?: boolean; final?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "11px 14px", borderBottom: final ? "2px solid #0f172a" : "1px solid #f1f5f9", background: final ? "#e0f2fe" : highlight ? "#f0fdf4" : "transparent", fontSize: bold ? 13.5 : 13, fontWeight: bold ? 800 : 500, color: muted ? "#64748b" : final ? "#0c4a6e" : "#0f172a", fontVariantNumeric: "tabular-nums" }}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

function KpiCard({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div style={cardStyle}>
      <div style={{ fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.03em" }}>{label}</div>
      <div style={{ fontSize: 21, fontWeight: 800, color: "#0f172a", marginTop: 6, fontVariantNumeric: "tabular-nums" }}>{value}</div>
      <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 3 }}>{sub}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#334155", marginBottom: 4 }}>{label}</label>
      {children}
    </div>
  );
}

const cardStyle: React.CSSProperties = { background: "#fff", border: "1px solid #e2e8f0", borderRadius: 14, padding: "18px 20px", boxShadow: "0 2px 10px rgba(15,23,42,0.04)" };
const sectionTitle: React.CSSProperties = { margin: 0, fontSize: 15.5, fontWeight: 800, color: "#0f172a" };
const sectionSub: React.CSSProperties = { margin: "4px 0 14px", fontSize: 12.5, color: "#64748b" };
const formGrid: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 };
const inputStyle: React.CSSProperties = { width: "100%", padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontSize: 13, color: "#0f172a", boxSizing: "border-box" };
const primaryBtn: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 9, border: "none", background: "#0284c7", color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: "pointer" };
const secondaryBtn: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 5, padding: "6px 10px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#334155", fontSize: 12, fontWeight: 600, cursor: "pointer" };
const thStyle: React.CSSProperties = { padding: "8px 10px", whiteSpace: "nowrap" };
const tdStyle: React.CSSProperties = { padding: "10px", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };
