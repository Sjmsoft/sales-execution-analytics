import { supabase } from "../lib/supabase";
import { UNIT_TYPE_VALUES } from "../config/choices";
import type { DrinkType } from "./referenceService";
import type { Sale } from "./salesService";
import {
  generateReference,
  type InventoryStockRecord,
  type StockMovement,
} from "./inventoryService";

export const NIGERIA_VAT_RATE = 0.075; // 7.5% VAT

export type CreditNoteStatus = "draft" | "approved" | "applied" | "void";
export type PurchaseOrderStatus = "draft" | "ordered" | "received" | "cancelled";
export type BankTxnType = "credit" | "debit";

export interface CreditNote {
  id: string;
  creditNoteNo: string;
  outletId: string | null;
  outletName: string;
  saleReference: string | null;
  subtotalAmount: number;
  vatAmount: number;
  amount: number;
  reason: string;
  status: CreditNoteStatus;
  appliedAt: string | null;
  voidReason: string | null;
  issuedById: string | null;
  issuedByName: string | null;
  createdAt: string;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierName: string;
  warehouseId: string | null;
  productId: string;
  productName: string;
  quantityBottles: number;
  bottlesPerCase: number;
  unitCost: number;
  subtotalAmount: number;
  vatAmount: number;
  totalAmount: number;
  expectedDate: string | null;
  status: PurchaseOrderStatus;
  grnReference: string | null;
  receivedAt: string | null;
  notes: string | null;
  createdById: string | null;
  createdByName: string | null;
  createdAt: string;
}

export interface BankAccount {
  id: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  currency: string;
  openingBalance: number;
  currentBalance: number;
  statementBalance: number | null;
  statementDate: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface BankTransaction {
  id: string;
  bankAccountId: string;
  txnDate: string;
  txnType: BankTxnType;
  category: string;
  referenceNo: string | null;
  description: string;
  amount: number;
  reconciled: boolean;
  reconciledAt: string | null;
  reconciledBy: string | null;
  createdAt: string;
}

function genRef(prefix: "CN" | "PO"): string {
  const now = new Date();
  const stamp = `${now.getFullYear().toString().slice(-2)}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  return `${prefix}-${stamp}-${Math.floor(1000 + Math.random() * 9000)}`;
}

// ── Mappers ─────────────────────────────────────────────────────────────────

function mapCreditNote(r: any): CreditNote {
  const amt = Number(r.amount) || 0;
  return {
    id: r.id,
    creditNoteNo: r.credit_note_no,
    outletId: r.outlet_id ?? null,
    outletName: r.outlet_name || "Outlet",
    saleReference: r.sale_reference ?? null,
    subtotalAmount: Number(r.subtotal_amount ?? amt) || amt,
    vatAmount: Number(r.vat_amount) || 0,
    amount: amt,
    reason: r.reason || "",
    status: r.status || "draft",
    appliedAt: r.applied_at ?? null,
    voidReason: r.void_reason ?? null,
    issuedById: r.issued_by_id ?? null,
    issuedByName: r.issued_by_name ?? null,
    createdAt: r.created_at,
  };
}

function mapPO(r: any): PurchaseOrder {
  const total = Number(r.total_amount) || 0;
  return {
    id: r.id,
    poNumber: r.po_number,
    supplierName: r.supplier_name || "Supplier",
    warehouseId: r.warehouse_id ?? null,
    productId: r.product_id,
    productName: r.product_name,
    quantityBottles: Number(r.quantity_bottles) || 0,
    bottlesPerCase: Number(r.bottles_per_case) || 12,
    unitCost: Number(r.unit_cost) || 0,
    subtotalAmount: Number(r.subtotal_amount ?? total) || total,
    vatAmount: Number(r.vat_amount) || 0,
    totalAmount: total,
    expectedDate: r.expected_date ?? null,
    status: r.status || "draft",
    grnReference: r.grn_reference ?? null,
    receivedAt: r.received_at ?? null,
    notes: r.notes ?? null,
    createdById: r.created_by_id ?? null,
    createdByName: r.created_by_name ?? null,
    createdAt: r.created_at,
  };
}

function mapBankAccount(r: any): BankAccount {
  return {
    id: r.id,
    bankName: r.bank_name,
    accountName: r.account_name,
    accountNumber: r.account_number,
    currency: r.currency || "NGN",
    openingBalance: Number(r.opening_balance) || 0,
    currentBalance: Number(r.current_balance) || 0,
    statementBalance:
      r.statement_balance !== null && r.statement_balance !== undefined
        ? Number(r.statement_balance)
        : null,
    statementDate: r.statement_date ?? null,
    isActive: r.is_active !== false,
    createdAt: r.created_at,
  };
}

function mapBankTxn(r: any): BankTransaction {
  return {
    id: r.id,
    bankAccountId: r.bank_account_id,
    txnDate: r.txn_date,
    txnType: r.txn_type === "credit" ? "credit" : "debit",
    category: r.category || "Operating",
    referenceNo: r.reference_no ?? null,
    description: r.description || "",
    amount: Number(r.amount) || 0,
    reconciled: Boolean(r.reconciled),
    reconciledAt: r.reconciled_at ?? null,
    reconciledBy: r.reconciled_by ?? null,
    createdAt: r.created_at,
  };
}

// ── Snapshot Loader (Supabase-only) ─────────────────────────────────────────

export async function loadFinanceSnapshot(): Promise<{
  creditNotes: CreditNote[];
  purchaseOrders: PurchaseOrder[];
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
}> {
  const [cnRes, poRes, baRes, btRes] = await Promise.all([
    (supabase.from("credit_notes") as any).select("*").order("created_at", { ascending: false }),
    (supabase.from("purchase_orders") as any).select("*").order("created_at", { ascending: false }),
    (supabase.from("bank_accounts") as any).select("*").order("bank_name"),
    (supabase.from("bank_transactions") as any).select("*").order("txn_date", { ascending: false }).limit(1000),
  ]);

  if (cnRes.error) throw new Error(cnRes.error.message);
  if (poRes.error) throw new Error(poRes.error.message);
  if (baRes.error) throw new Error(baRes.error.message);
  if (btRes.error) throw new Error(btRes.error.message);

  return {
    creditNotes: (cnRes.data || []).map(mapCreditNote),
    purchaseOrders: (poRes.data || []).map(mapPO),
    bankAccounts: (baRes.data || []).map(mapBankAccount),
    bankTransactions: (btRes.data || []).map(mapBankTxn),
  };
}

// ── Credit Notes CRUD ───────────────────────────────────────────────────────

export async function createCreditNote(params: {
  outletId?: string | null;
  outletName: string;
  saleReference?: string;
  amount: number; // subtotal (excl. VAT)
  applyVat?: boolean;
  reason: string;
  actor: { id?: string | null; name: string };
}): Promise<CreditNote> {
  if (params.amount <= 0) throw new Error("Credit note amount must be greater than zero.");
  const subtotal = Number(params.amount.toFixed(2));
  const vat = params.applyVat ? Number((subtotal * NIGERIA_VAT_RATE).toFixed(2)) : 0;
  const total = Number((subtotal + vat).toFixed(2));

  const { data, error } = await (supabase.from("credit_notes") as any)
    .insert({
      credit_note_no: genRef("CN"),
      outlet_id: params.outletId || null,
      outlet_name: params.outletName.trim(),
      sale_reference: params.saleReference?.trim() || null,
      subtotal_amount: subtotal,
      vat_amount: vat,
      amount: total,
      reason: params.reason.trim(),
      status: "draft",
      issued_by_id: params.actor.id || null,
      issued_by_name: params.actor.name,
    })
    .select()
    .single();
  if (error) throw new Error(error.message || "Failed to create credit note.");
  return mapCreditNote(data);
}

export async function updateCreditNoteStatus(
  id: string,
  status: CreditNoteStatus,
  voidReason?: string
): Promise<void> {
  const patch: Record<string, any> = { status, updated_at: new Date().toISOString() };
  if (status === "applied") patch.applied_at = new Date().toISOString();
  if (status === "void" && voidReason?.trim()) patch.void_reason = voidReason.trim();
  const { error } = await (supabase.from("credit_notes") as any)
    .update(patch)
    .eq("id", id);
  if (error) throw new Error(error.message || "Failed to update credit note status.");
}

/**
 * Applies an approved Credit Note and reduces the matching sale invoice's balance(s)
 * cleanly across single-line or multi-line invoices sharing the same `reference`.
 */
export async function applyCreditNoteToInvoice(cn: CreditNote): Promise<{ invoiceUpdated: boolean; message: string }> {
  let invoiceUpdated = false;
  if (cn.saleReference?.trim()) {
    const ref = cn.saleReference.trim();
    const { data: matchedSales, error: matchErr } = await (supabase.from("sales") as any)
      .select("id, total_amount, amount_paid, balance")
      .eq("reference", ref)
      .order("id", { ascending: true });

    if (!matchErr && Array.isArray(matchedSales) && matchedSales.length > 0) {
      let remainingCredit = Math.max(0, Number(cn.amount || 0));
      let updatedCount = 0;

      for (const line of matchedSales) {
        if (remainingCredit <= 0.009) break;
        const total = Math.max(0, Number(line.total_amount || 0));
        const paid = Math.max(0, Number(line.amount_paid || 0));
        const currentBal = Math.max(0, Number(line.balance ?? total - paid));
        if (currentBal <= 0) continue;

        const deduct = Math.min(currentBal, remainingCredit);
        const nextBal = Math.max(0, Number((currentBal - deduct).toFixed(2)));
        const nextStatus = nextBal <= 0 ? 2 : nextBal < total ? 1 : 0;

        const { error: saleErr } = await (supabase.from("sales") as any)
          .update({ balance: nextBal, payment_status: nextStatus })
          .eq("id", line.id);

        if (!saleErr) {
          remainingCredit = Number((remainingCredit - deduct).toFixed(2));
          updatedCount += 1;
        }
      }

      invoiceUpdated = updatedCount > 0;
    }
  }

  await updateCreditNoteStatus(cn.id, "applied");
  return {
    invoiceUpdated,
    message: invoiceUpdated
      ? `${cn.creditNoteNo} applied and reduced balance on invoice ${cn.saleReference}.`
      : `${cn.creditNoteNo} marked as applied.`,
  };
}

// ── Purchase Orders CRUD ────────────────────────────────────────────────────

export async function createPurchaseOrder(params: {
  supplierName: string;
  warehouseId?: string | null;
  productId: string;
  productName: string;
  quantityBottles: number;
  bottlesPerCase: number;
  unitCost: number;
  applyVat?: boolean;
  expectedDate?: string;
  notes?: string;
  actor: { id?: string | null; name: string };
}): Promise<PurchaseOrder> {
  if (params.quantityBottles <= 0) throw new Error("Quantity must be greater than zero.");
  const subtotal = Number((params.quantityBottles * Number(params.unitCost || 0)).toFixed(2));
  const vat = params.applyVat ? Number((subtotal * NIGERIA_VAT_RATE).toFixed(2)) : 0;
  const totalAmount = Number((subtotal + vat).toFixed(2));

  const { data, error } = await (supabase.from("purchase_orders") as any)
    .insert({
      po_number: genRef("PO"),
      supplier_name: params.supplierName.trim(),
      warehouse_id: params.warehouseId || null,
      product_id: params.productId,
      product_name: params.productName,
      quantity_bottles: Math.round(params.quantityBottles),
      bottles_per_case: Math.max(1, params.bottlesPerCase || 12),
      unit_cost: Number(params.unitCost || 0),
      subtotal_amount: subtotal,
      vat_amount: vat,
      total_amount: totalAmount,
      expected_date: params.expectedDate || null,
      status: "draft",
      notes: params.notes?.trim() || null,
      created_by_id: params.actor.id || null,
      created_by_name: params.actor.name,
    })
    .select()
    .single();
  if (error) throw new Error(error.message || "Failed to create purchase order.");
  return mapPO(data);
}

export async function updatePurchaseOrderStatus(id: string, status: PurchaseOrderStatus): Promise<void> {
  const { error } = await (supabase.from("purchase_orders") as any)
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(error.message || "Failed to update purchase order status.");
}

/**
 * Three-way match shortcut: receives an Ordered Purchase Order directly into the target
 * warehouse using the atomic `inv_receive_grn` RPC and locks the PO as received with its GRN#.
 */
export async function receivePurchaseOrderIntoWarehouse(params: {
  po: PurchaseOrder;
  actor: { id?: string | null; name: string };
}): Promise<{ grnReference: string }> {
  const { po, actor } = params;
  if (po.status === "received" || po.grnReference) {
    throw new Error(`PO ${po.poNumber} has already been received (${po.grnReference || "received"}).`);
  }
  if (!po.warehouseId) {
    throw new Error("This PO has no target warehouse assigned.");
  }

  const grnRef = generateReference("GRN");
  const { error: grnErr } = await (supabase.rpc as any)("inv_receive_grn", {
    p_warehouse_id: po.warehouseId,
    p_product_id: po.productId,
    p_product_name: po.productName,
    p_bpc: Math.max(1, po.bottlesPerCase || 12),
    p_qty_bottles: Math.round(po.quantityBottles),
    p_unit_cost: Number(po.unitCost || 0),
    p_reference_no: grnRef,
    p_batch_number: null,
    p_expiry_date: null,
    p_reason: `PO ${po.poNumber} — ${po.supplierName}`,
    p_actor_id: actor.id || null,
    p_actor_name: actor.name,
  });
  if (grnErr) throw new Error(grnErr.message || "Failed to receive PO stock into warehouse.");

  const { error: poErr } = await (supabase.from("purchase_orders") as any)
    .update({
      status: "received",
      grn_reference: grnRef,
      received_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", po.id);
  if (poErr) throw new Error(poErr.message || "Stock received, but failed to update PO status.");

  return { grnReference: grnRef };
}

export async function updateBankStatementBalance(params: {
  bankAccountId: string;
  statementBalance: number | null;
  statementDate: string | null;
}): Promise<void> {
  const { error } = await (supabase.from("bank_accounts") as any)
    .update({
      statement_balance: params.statementBalance,
      statement_date: params.statementDate || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.bankAccountId);
  if (error) throw new Error(error.message || "Failed to save statement balance.");
}

// ── Accounts Receivable (AR) Aging Buckets ──────────────────────────────────

export interface ArAgingSummary {
  bucket0to30: number;
  bucket31to60: number;
  bucket61to90: number;
  bucketOver90: number;
  totalReceivables: number;
  overdueCount: number;
}

export function computeArAging(sales: Sale[]): ArAgingSummary {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  let bucket0to30 = 0;
  let bucket31to60 = 0;
  let bucket61to90 = 0;
  let bucketOver90 = 0;
  let overdueCount = 0;

  for (const s of sales) {
    const total = Math.max(0, Number(s.total_amount || 0));
    const paid = Math.max(0, Number(s.amount_paid || 0));
    const bal = Math.max(0, Number(s.balance ?? total - paid));
    if (bal <= 0) continue;

    const dateStr = (s.sale_date || s.created_at || "").slice(0, 10);
    const ts = dateStr ? new Date(`${dateStr}T12:00:00`).getTime() : now;
    const ageDays = Math.max(0, Math.floor((now - ts) / dayMs));

    if (ageDays <= 30) bucket0to30 += bal;
    else if (ageDays <= 60) { bucket31to60 += bal; overdueCount += 1; }
    else if (ageDays <= 90) { bucket61to90 += bal; overdueCount += 1; }
    else { bucketOver90 += bal; overdueCount += 1; }
  }

  return {
    bucket0to30,
    bucket31to60,
    bucket61to90,
    bucketOver90,
    totalReceivables: bucket0to30 + bucket31to60 + bucket61to90 + bucketOver90,
    overdueCount,
  };
}

// ── Bank Accounts & Reconciliation CRUD ─────────────────────────────────────

export async function createBankAccount(params: {
  bankName: string;
  accountName: string;
  accountNumber: string;
  openingBalance: number;
}): Promise<BankAccount> {
  const open = Number(params.openingBalance || 0);
  const { data, error } = await (supabase.from("bank_accounts") as any)
    .insert({
      bank_name: params.bankName.trim(),
      account_name: params.accountName.trim(),
      account_number: params.accountNumber.trim(),
      currency: "NGN",
      opening_balance: open,
      current_balance: open,
      is_active: true,
    })
    .select()
    .single();
  if (error) throw new Error(error.message || "Failed to create bank account.");
  return mapBankAccount(data);
}

async function recalculateBankBalance(bankAccountId: string): Promise<void> {
  const [{ data: acc }, { data: txns }] = await Promise.all([
    (supabase.from("bank_accounts") as any).select("opening_balance").eq("id", bankAccountId).single(),
    (supabase.from("bank_transactions") as any).select("txn_type, amount").eq("bank_account_id", bankAccountId),
  ]);
  const open = Number(acc?.opening_balance || 0);
  const net = (txns || []).reduce(
    (sum: number, t: any) => sum + (t.txn_type === "credit" ? Number(t.amount || 0) : -Number(t.amount || 0)),
    0
  );
  await (supabase.from("bank_accounts") as any)
    .update({ current_balance: Number((open + net).toFixed(2)), updated_at: new Date().toISOString() })
    .eq("id", bankAccountId);
}

export async function recordBankTransaction(params: {
  bankAccountId: string;
  txnDate: string;
  txnType: BankTxnType;
  category: string;
  referenceNo?: string;
  description: string;
  amount: number;
}): Promise<BankTransaction> {
  if (params.amount <= 0) throw new Error("Amount must be greater than zero.");
  const { data, error } = await (supabase.from("bank_transactions") as any)
    .insert({
      bank_account_id: params.bankAccountId,
      txn_date: params.txnDate,
      txn_type: params.txnType,
      category: params.category.trim() || "Operating",
      reference_no: params.referenceNo?.trim() || null,
      description: params.description.trim(),
      amount: Number(params.amount),
      reconciled: false,
    })
    .select()
    .single();
  if (error) throw new Error(error.message || "Failed to record bank transaction.");
  await recalculateBankBalance(params.bankAccountId);
  return mapBankTxn(data);
}

export async function toggleTransactionReconciled(params: {
  id: string;
  reconciled: boolean;
  actorName: string;
}): Promise<void> {
  const { error } = await (supabase.from("bank_transactions") as any)
    .update({
      reconciled: params.reconciled,
      reconciled_at: params.reconciled ? new Date().toISOString() : null,
      reconciled_by: params.reconciled ? params.actorName : null,
    })
    .eq("id", params.id);
  if (error) throw new Error(error.message || "Failed to update reconciliation status.");
}

// ── Financial Statements Engine (P&L, Balance Sheet, Cash Flow) ─────────────

export interface FinancialStatements {
  // Profit & Loss
  grossRevenue: number;
  creditNotesTotal: number;
  netRevenue: number;
  cogs: number;
  grossProfit: number;
  grossMarginPct: number;
  damageWriteOffs: number;
  operatingExpenses: number;
  netProfit: number;
  netMarginPct: number;
  // Balance Sheet
  cashAndBankBalance: number;
  inventoryValuationWac: number;
  accountsReceivable: number;
  totalAssets: number;
  openPurchaseOrdersLiability: number;
  unappliedCreditNotesLiability: number;
  totalLiabilities: number;
  equityNetAssets: number;
  // Cash Flow Statement
  openingCash: number;
  cashCollectedSales: number;
  cashCreditInflows: number;
  cashPaidOperating: number;
  cashPaidInventoryPurchases: number;
  netOperatingCashFlow: number;
  netInvestingCashFlow: number;
  netCashChange: number;
  endingCash: number;
}

export function computeFinancialStatements(params: {
  sales: Sale[];
  creditNotes: CreditNote[];
  purchaseOrders: PurchaseOrder[];
  stock: InventoryStockRecord[];
  movements: StockMovement[];
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  expenditures?: {
    expense_date: string;
    total_amount: number;
    status: string;
  }[];
  drinks: DrinkType[];
  dateFrom?: string;
  dateTo?: string;
}): FinancialStatements {
  const fromTs = params.dateFrom ? new Date(`${params.dateFrom}T00:00:00`).getTime() : null;
  const toTs = params.dateTo ? new Date(`${params.dateTo}T23:59:59`).getTime() : null;
  const inRange = (d?: string | null) => {
    if (!d) return true;
    const ts = new Date(d.length === 10 ? `${d}T12:00:00` : d).getTime();
    if (fromTs !== null && ts < fromTs) return false;
    if (toTs !== null && ts > toTs) return false;
    return true;
  };

  const drinkByName = new Map(params.drinks.map((d) => [d.name.trim().toLowerCase(), d]));

  // True quantity-weighted average unit cost per product across all warehouses
  const wacAgg = new Map<string, { totalValue: number; totalQty: number; fallbackCost: number }>();
  for (const s of params.stock) {
    if (s.avgUnitCost <= 0) continue;
    const key = s.productName.trim().toLowerCase();
    const qty = Math.max(0, Number(s.onHandBottles || 0));
    const entry = wacAgg.get(key) || { totalValue: 0, totalQty: 0, fallbackCost: s.avgUnitCost };
    entry.totalValue += qty * s.avgUnitCost;
    entry.totalQty += qty;
    entry.fallbackCost = s.avgUnitCost;
    wacAgg.set(key, entry);
  }
  const avgCostByName = new Map<string, number>();
  wacAgg.forEach((v, k) => {
    avgCostByName.set(k, v.totalQty > 0 ? v.totalValue / v.totalQty : v.fallbackCost);
  });

  // Sales & COGS
  let grossRevenue = 0;
  let cashCollectedSales = 0;
  let accountsReceivable = 0;
  let cogs = 0;

  for (const s of params.sales) {
    const dt = (s.sale_date || s.created_at || "").slice(0, 10);
    const total = Math.max(0, Number(s.total_amount || 0));
    const paid = Math.max(0, Number(s.amount_paid || 0));
    const bal = Math.max(0, Number(s.balance ?? total - paid));
    accountsReceivable += bal;

    if (!inRange(dt)) continue;
    grossRevenue += total;
    cashCollectedSales += paid;

    const key = (s.drink_type || "").trim().toLowerCase();
    const bpc = Math.max(1, Number(drinkByName.get(key)?.bottles_per_case || 12));
    const qtyBtl = s.unit_type === UNIT_TYPE_VALUES.cases ? Number(s.quantity || 0) * bpc : Number(s.quantity || 0);
    cogs += Math.max(0, qtyBtl) * (avgCostByName.get(key) || 0);
  }

  // Credit Notes (only approved credit notes are recognized liabilities; drafts are unapproved)
  let creditNotesTotal = 0;
  let unappliedCreditNotesLiability = 0;
  for (const cn of params.creditNotes) {
    if (cn.status === "void") continue;
    if (cn.status === "approved") {
      unappliedCreditNotesLiability += cn.amount;
    }
    if (inRange(cn.createdAt) && (cn.status === "approved" || cn.status === "applied")) {
      creditNotesTotal += cn.amount;
    }
  }

  // Inventory Valuation & Damage Write-offs / Purchases
  let inventoryValuationWac = 0;
  for (const s of params.stock) {
    const avail = Math.max(0, s.onHandBottles - s.reservedBottles - s.damagedBottles);
    inventoryValuationWac += avail * Number(s.avgUnitCost || 0);
  }

  let damageWriteOffs = 0;
  let cashPaidInventoryPurchases = 0;
  for (const m of params.movements) {
    if (!inRange(m.createdAt)) continue;
    if (m.movementType === "damage_writeoff") {
      damageWriteOffs += Math.abs(m.quantityBottles || 0) * Number(m.unitCost || 0);
    }
    if (m.movementType === "receipt") {
      cashPaidInventoryPurchases += Math.max(0, m.quantityBottles || 0) * Number(m.unitCost || 0);
    }
  }

  // Open POs (only confirmed "ordered" POs are recognized liabilities; drafts are commitments)
  let openPurchaseOrdersLiability = 0;
  for (const po of params.purchaseOrders) {
    if (po.status === "ordered") {
      openPurchaseOrdersLiability += po.totalAmount;
    }
  }

  // Bank Balances & Transactions (exclude sales receipts from bank credits to prevent double-counting)
  const openingCash = params.bankAccounts.reduce((s, a) => s + a.openingBalance, 0);
  const cashAndBankBalance = params.bankAccounts.reduce((s, a) => s + a.currentBalance, 0);

  let operatingExpenses = 0;
  let cashCreditInflows = 0;
  let cashPaidOperating = 0;
  for (const t of params.bankTransactions) {
    if (!inRange(t.txnDate)) continue;
    const catLower = (t.category || "").toLowerCase();
    if (t.txnType === "credit") {
      const isSalesReceipt =
        catLower.includes("sales") || catLower.includes("invoice") || catLower.includes("receipt");
      if (!isSalesReceipt) {
        cashCreditInflows += t.amount;
      }
    } else {
      cashPaidOperating += t.amount;
      if (!catLower.includes("capex") && !catLower.includes("inventory")) {
        operatingExpenses += t.amount;
      }
    }
  }

  // Include approved/paid records from finance_expenditures in Operating Expenses & Paid ones in Cash Flow
  if (Array.isArray(params.expenditures)) {
    for (const exp of params.expenditures) {
      if (!inRange(exp.expense_date)) continue;
      if (exp.status === "approved" || exp.status === "paid") {
        operatingExpenses += Number(exp.total_amount || 0);
      }
      if (exp.status === "paid") {
        cashPaidOperating += Number(exp.total_amount || 0);
      }
    }
  }

  const netRevenue = grossRevenue - creditNotesTotal;
  const grossProfit = netRevenue - cogs;
  const grossMarginPct = netRevenue > 0 ? Math.round((grossProfit / netRevenue) * 1000) / 10 : 0;
  const netProfit = grossProfit - damageWriteOffs - operatingExpenses;
  const netMarginPct = netRevenue > 0 ? Math.round((netProfit / netRevenue) * 1000) / 10 : 0;

  const totalAssets = cashAndBankBalance + inventoryValuationWac + accountsReceivable;
  const totalLiabilities = openPurchaseOrdersLiability + unappliedCreditNotesLiability;
  const equityNetAssets = totalAssets - totalLiabilities;

  const netOperatingCashFlow = cashCollectedSales + cashCreditInflows - cashPaidOperating;
  const netInvestingCashFlow = -cashPaidInventoryPurchases;
  const netCashChange = netOperatingCashFlow + netInvestingCashFlow;
  const endingCash = openingCash + netCashChange;

  return {
    grossRevenue,
    creditNotesTotal,
    netRevenue,
    cogs,
    grossProfit,
    grossMarginPct,
    damageWriteOffs,
    operatingExpenses,
    netProfit,
    netMarginPct,
    cashAndBankBalance,
    inventoryValuationWac,
    accountsReceivable,
    totalAssets,
    openPurchaseOrdersLiability,
    unappliedCreditNotesLiability,
    totalLiabilities,
    equityNetAssets,
    openingCash,
    cashCollectedSales,
    cashCreditInflows,
    cashPaidOperating,
    cashPaidInventoryPurchases,
    netOperatingCashFlow,
    netInvestingCashFlow,
    netCashChange,
    endingCash,
  };
}
