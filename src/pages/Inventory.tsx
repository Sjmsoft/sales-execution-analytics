import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  BookOpen,
  Boxes,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Download,
  History,
  LayoutDashboard,
  Loader2,
  Mail,
  PackageCheck,
  PackagePlus,
  Pencil,
  Phone,
  Plus,
  Power,
  Printer,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Store,
  TrendingUp,
  Truck,
  User,
  Warehouse as WarehouseIcon,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { getDrinkTypes, getOutlets, type DrinkType, type Outlet } from "../services/referenceService";
import { getSales, type Sale } from "../services/salesService";
import {
  computeInventorySummaryKPIs,
  computeStockMetrics,
  confirmTransferReceipt,
  createWarehouse,
  dispatchOutletOrder,
  dispatchWarehouseTransfer,
  formatCasesAndBottles,
  isModernTradeOutlet,
  loadInventorySnapshot,
  receiveStockGRN,
  recordStockAdjustment,
  resolveFulfillmentWarehouse,
  toBaseBottles,
  toggleWarehouseActive,
  updateReorderLevels,
  updateWarehouse,
  type InventoryStockRecord,
  type StockHealthStatus,
  type StockMovement,
  type Warehouse,
  type WarehouseType,
} from "../services/inventoryService";
import { Skeleton } from "../components/ui/Skeleton";
import { SearchableSelect } from "../components/ui/SearchableSelect";
import { FinancialSummaryTab } from "./inventory/FinancialSummaryTab";
import { InventoryUserGuideTab } from "./inventory/InventoryUserGuideTab";
import {
  getSentDispatchEmailMap,
  sendDispatchedOrderEmail,
  type SentDispatchEmailRecord,
} from "../services/orderDispatchEmailService";
import { printWaybillNote } from "../utils/waybillPrint";

type InventoryTab =
  | "overview"
  | "warehouses"
  | "stock"
  | "receive"
  | "transfers"
  | "orders"
  | "adjustments"
  | "financial"
  | "ledger"
  | "guide";

function formatNaira(v: number): string {
  return `₦${Number(v || 0).toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;
}

function formatQty(bottles: number, bpc: number, mode: "cases" | "bottles"): string {
  if (mode === "bottles") return `${Math.round(bottles).toLocaleString("en-NG")} btl`;
  return formatCasesAndBottles(bottles, bpc);
}

function formatCaseTotal(cases: number): string {
  const rounded = Math.round(cases * 100) / 100;
  return `${rounded.toLocaleString("en-NG", { maximumFractionDigits: 2 })} cs`;
}

function formatTotalStockDisplay(
  bottles: number,
  cases: number,
  mode: "cases" | "bottles"
): string {
  if (mode === "bottles") return `${Math.round(bottles).toLocaleString("en-NG")} btl`;
  return formatCaseTotal(cases);
}

const STATUS_BADGE: Record<
  StockHealthStatus,
  { label: string; bg: string; color: string }
> = {
  out_of_stock: { label: "Out of Stock", bg: "#fee2e2", color: "#991b1b" },
  critical: { label: "Critical", bg: "#ffedd5", color: "#9a3412" },
  low: { label: "Low Stock", bg: "#fef9c3", color: "#854d0e" },
  healthy: { label: "Healthy", bg: "#dcfce7", color: "#166534" },
  overstock: { label: "Overstock", bg: "#e0f2fe", color: "#075985" },
};

const MOVEMENT_LABEL: Record<StockMovement["movementType"], string> = {
  receipt: "Goods Receipt (GRN)",
  transfer_out: "Transfer Out",
  transfer_in: "Transfer Received",
  mt_direct_order: "MT Direct Order",
  regional_dispatch: "Regional Dispatch",
  return: "Return",
  adjustment: "Manual Adjustment",
  damage_writeoff: "Damage Write-off",
  stocktake_variance: "Stocktake Variance",
};

interface WarehouseFormState {
  code: string;
  name: string;
  warehouseType: WarehouseType;
  regionName: string;
  city: string;
  state: string;
  address: string;
  managerName: string;
  contactPhone: string;
  contactEmail: string;
  storageCapacityCases: string;
  operatingHours: string;
  defaultLeadTimeDays: string;
  notes: string;
  isActive: boolean;
}

const EMPTY_WH_FORM: WarehouseFormState = {
  code: "",
  name: "",
  warehouseType: "regional",
  regionName: "",
  city: "",
  state: "",
  address: "",
  managerName: "",
  contactPhone: "",
  contactEmail: "",
  storageCapacityCases: "",
  operatingHours: "Mon–Sat, 8:00 AM – 6:00 PM",
  defaultLeadTimeDays: "5",
  notes: "",
  isActive: true,
};

export default function Inventory() {
  const { staff } = useAuth();
  const actor = useMemo(
    () => ({ id: staff?.id || null, name: staff?.name || "Administrator" }),
    [staff?.id, staff?.name]
  );

  const [tab, setTab] = useState<InventoryTab>("overview");
  const unitMode: "cases" | "bottles" = "cases";
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [stock, setStock] = useState<InventoryStockRecord[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [drinks, setDrinks] = useState<DrinkType[]>([]);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);

  // Filters
  const [whSearch, setWhSearch] = useState("");
  const [whStatusFilter, setWhStatusFilter] = useState<"ALL" | "active" | "inactive">("ALL");
  const [stockWhFilter, setStockWhFilter] = useState("ALL");
  const [stockSearch, setStockSearch] = useState("");
  const [stockStatusFilter, setStockStatusFilter] = useState<"ALL" | StockHealthStatus>("ALL");
  const [ledgerSearch, setLedgerSearch] = useState("");
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState("ALL");
  const [ledgerDateFrom, setLedgerDateFrom] = useState("");
  const [ledgerDateTo, setLedgerDateTo] = useState("");
  const [ledgerPage, setLedgerPage] = useState(1);
  const LEDGER_PAGE_SIZE = 20;

  // Toast
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);
  const notify = useCallback((type: "success" | "error" | "info", text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast((prev) => (prev?.text === text ? null : prev)), 4500);
  }, []);

  // Add / Edit Warehouse modal
  const [whModalOpen, setWhModalOpen] = useState(false);
  const [editingWhId, setEditingWhId] = useState<string | null>(null);
  const [whForm, setWhForm] = useState<WarehouseFormState>(EMPTY_WH_FORM);
  const [savingWh, setSavingWh] = useState(false);

  // Deactivate safety modal
  const [toggleConfirmWh, setToggleConfirmWh] = useState<{ wh: Warehouse; nextActive: boolean; availBottles: number; inTransit: number } | null>(null);
  const [togglingWh, setTogglingWh] = useState(false);

  // Reorder Level modal
  const [reorderTarget, setReorderTarget] = useState<{
    record: InventoryStockRecord;
    warehouseName: string;
    inTransitBottles: number;
    suggestedReorderPoint: number;
  } | null>(null);
  const [ropInput, setRopInput] = useState("");
  const [safetyInput, setSafetyInput] = useState("");
  const [maxInput, setMaxInput] = useState("");
  const [leadInput, setLeadInput] = useState("");
  const [savingReorder, setSavingReorder] = useState(false);

  // Confirm Transfer Receipt modal
  const [receiptTarget, setReceiptTarget] = useState<StockMovement | null>(null);
  const [receiptGoodQty, setReceiptGoodQty] = useState("");
  const [receiptDamagedQty, setReceiptDamagedQty] = useState("0");
  const [receiptNote, setReceiptNote] = useState("");

  // Receive (GRN) form
  const [grnWhId, setGrnWhId] = useState("");
  const [grnProductId, setGrnProductId] = useState("");
  const [grnQty, setGrnQty] = useState("");
  const [grnUnit, setGrnUnit] = useState<"cases" | "bottles">("cases");
  const [grnUnitCost, setGrnUnitCost] = useState("");
  const [grnBatch, setGrnBatch] = useState("");
  const [grnExpiry, setGrnExpiry] = useState("");
  const [grnReason, setGrnReason] = useState("");
  const [grnListSearch, setGrnListSearch] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Transfer form
  const [trfSourceId, setTrfSourceId] = useState("");
  const [trfDestId, setTrfDestId] = useState("");
  const [trfProductId, setTrfProductId] = useState("");
  const [trfQty, setTrfQty] = useState("");
  const [trfUnit, setTrfUnit] = useState<"cases" | "bottles">("cases");
  const [trfReason, setTrfReason] = useState("");
  const [trfListSearch, setTrfListSearch] = useState("");
  const [trfListStatusFilter, setTrfListStatusFilter] = useState<"ALL" | "in_transit" | "completed">("ALL");

  // Outlet Order form
  const [ordOutletId, setOrdOutletId] = useState("");
  const [ordSourceWhId, setOrdSourceWhId] = useState("");
  const [ordProductId, setOrdProductId] = useState("");
  const [ordQty, setOrdQty] = useState("");
  const [ordUnit, setOrdUnit] = useState<"cases" | "bottles">("cases");
  const [ordReason, setOrdReason] = useState("");
  const [ordSendEmail, setOrdSendEmail] = useState(false);
  const [ordEmailTo, setOrdEmailTo] = useState("");
  const [ordEmailCc, setOrdEmailCc] = useState("");
  const [ordListSearch, setOrdListSearch] = useState("");
  const [ordListTypeFilter, setOrdListTypeFilter] = useState<"ALL" | "mt_direct_order" | "regional_dispatch">("ALL");

  // Email Dispatched Order modal
  const [emailTarget, setEmailTarget] = useState<StockMovement | null>(null);
  const [emailModalTo, setEmailModalTo] = useState("");
  const [emailModalCc, setEmailModalCc] = useState("");
  const [emailModalNote, setEmailModalNote] = useState("");
  const [sendingEmail, setSendingEmail] = useState(false);
  const [sentEmailMap, setSentEmailMap] = useState<Record<string, SentDispatchEmailRecord>>(
    () => getSentDispatchEmailMap()
  );

  // Adjustment / Stocktake form
  const [adjWhId, setAdjWhId] = useState("");
  const [adjProductId, setAdjProductId] = useState("");
  const [adjMode, setAdjMode] = useState<"stocktake" | "damage" | "adjustment" | "dispose_damaged">("stocktake");
  const [adjQty, setAdjQty] = useState("");
  const [adjUnit, setAdjUnit] = useState<"cases" | "bottles">("bottles");
  const [adjReason, setAdjReason] = useState("");
  const [adjListSearch, setAdjListSearch] = useState("");
  const [adjListTypeFilter, setAdjListTypeFilter] = useState<"ALL" | "stocktake_variance" | "damage_writeoff" | "adjustment">("ALL");

  const loadAll = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const [snap, drinkList, outletList, salesList] = await Promise.all([
        loadInventorySnapshot(),
        getDrinkTypes().catch(() => [] as DrinkType[]),
        getOutlets().catch(() => [] as Outlet[]),
        getSales().catch(() => [] as Sale[]),
      ]);
      setWarehouses(snap.warehouses);
      setStock(snap.stock);
      setMovements(snap.movements);
      setDrinks(drinkList);
      setOutlets(outletList);
      setSales(salesList);

      const activeList = snap.warehouses.filter((w) => w.isActive);
      const mainWh = activeList.find((w) => w.warehouseType === "main") || activeList[0] || snap.warehouses[0];
      const firstRegional = activeList.find((w) => w.warehouseType === "regional");
      if (mainWh) {
        setGrnWhId((p) => (p && activeList.some((w) => w.id === p) ? p : mainWh.id));
        setTrfSourceId((p) => (p && activeList.some((w) => w.id === p) ? p : mainWh.id));
        setAdjWhId((p) => p || mainWh.id);
      }
      if (firstRegional) {
        setTrfDestId((p) => (p && activeList.some((w) => w.id === p) ? p : firstRegional.id));
      }
      if (drinkList[0]) {
        const id = drinkList[0].id;
        setGrnProductId((p) => p || id);
        setTrfProductId((p) => p || id);
        setOrdProductId((p) => p || id);
        setAdjProductId((p) => p || id);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  const activeWarehouses = useMemo(() => warehouses.filter((w) => w.isActive), [warehouses]);
  const whMap = useMemo(() => new Map(warehouses.map((w) => [w.id, w])), [warehouses]);
  const drinkMap = useMemo(() => new Map(drinks.map((d) => [d.id, d])), [drinks]);

  const findStockRecord = useCallback(
    (whId: string, prodId: string) =>
      stock.find((s) => s.warehouseId === whId && s.productId === prodId) || null,
    [stock]
  );

  // 30-day outflow & in-transit maps keyed by `${whId}:${productId}`
  const { outflowByKey, inTransitByDestKey, inTransitByWh } = useMemo(() => {
    const outflow = new Map<string, number>();
    const transit = new Map<string, number>();
    const transitWh = new Map<string, number>();
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;

    for (const m of movements) {
      if (m.status === "in_transit" && m.destinationWarehouseId) {
        const k = `${m.destinationWarehouseId}:${m.productId}`;
        const qty = Math.abs(m.quantityBottles || 0);
        transit.set(k, (transit.get(k) || 0) + qty);
        transitWh.set(m.destinationWarehouseId, (transitWh.get(m.destinationWarehouseId) || 0) + qty);
      }
      const ts = new Date(m.createdAt).getTime();
      if (ts >= cutoff && m.sourceWarehouseId) {
        if (
          m.movementType === "mt_direct_order" ||
          m.movementType === "regional_dispatch" ||
          m.movementType === "transfer_out"
        ) {
          const k = `${m.sourceWarehouseId}:${m.productId}`;
          outflow.set(k, (outflow.get(k) || 0) + Math.abs(m.quantityBottles || 0));
        }
      }
    }
    return { outflowByKey: outflow, inTransitByDestKey: transit, inTransitByWh: transitWh };
  }, [movements]);

  const enrichedStock = useMemo(() => {
    return stock.map((rec) => {
      const key = `${rec.warehouseId}:${rec.productId}`;
      const metrics = computeStockMetrics({
        record: rec,
        inTransitBottles: inTransitByDestKey.get(key) || 0,
        thirtyDayOutflowBottles: outflowByKey.get(key) || 0,
        drink: drinkMap.get(rec.productId),
      });
      return {
        record: rec,
        warehouse: whMap.get(rec.warehouseId) || null,
        metrics,
      };
    });
  }, [stock, outflowByKey, inTransitByDestKey, drinkMap, whMap]);

  const filteredWarehouses = useMemo(() => {
    const q = whSearch.trim().toLowerCase();
    return warehouses.filter((w) => {
      if (whStatusFilter === "active" && !w.isActive) return false;
      if (whStatusFilter === "inactive" && w.isActive) return false;
      if (!q) return true;
      return (
        w.name.toLowerCase().includes(q) ||
        w.code.toLowerCase().includes(q) ||
        (w.regionName || "").toLowerCase().includes(q) ||
        (w.state || "").toLowerCase().includes(q) ||
        (w.city || "").toLowerCase().includes(q) ||
        (w.managerName || "").toLowerCase().includes(q) ||
        (w.contactPhone || "").toLowerCase().includes(q) ||
        (w.contactEmail || "").toLowerCase().includes(q)
      );
    });
  }, [warehouses, whSearch, whStatusFilter]);

  const filteredStock = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return enrichedStock.filter(({ record, warehouse, metrics }) => {
      if (stockWhFilter !== "ALL" && record.warehouseId !== stockWhFilter) return false;
      if (stockStatusFilter !== "ALL" && metrics.status !== stockStatusFilter) return false;
      if (!q) return true;
      return (
        record.productName.toLowerCase().includes(q) ||
        (warehouse?.name || "").toLowerCase().includes(q) ||
        (warehouse?.code || "").toLowerCase().includes(q)
      );
    });
  }, [enrichedStock, stockWhFilter, stockStatusFilter, stockSearch]);

  const kpis = useMemo(
    () => computeInventorySummaryKPIs({ stock, movements, warehouses }),
    [stock, movements, warehouses]
  );

  const inTransitTransfers = useMemo(
    () => movements.filter((m) => m.status === "in_transit" && m.movementType === "transfer_out"),
    [movements]
  );

  // Goods Receipts (GRN) Summary & History
  const grnHistorySummary = useMemo(() => {
    const allGrns = movements.filter((m) => m.movementType === "receipt");
    const totalBottles = allGrns.reduce((acc, m) => acc + Math.max(0, m.quantityBottles || 0), 0);
    const totalCost = allGrns.reduce(
      (acc, m) => acc + Math.max(0, m.quantityBottles || 0) * Number(m.unitCost || 0),
      0
    );
    const batchCount = allGrns.filter((m) => Boolean(m.batchNumber || m.expiryDate)).length;
    const q = grnListSearch.trim().toLowerCase();
    const filtered = allGrns.filter((m) => {
      if (!q) return true;
      const dst = whMap.get(m.destinationWarehouseId || "");
      return (
        m.referenceNo.toLowerCase().includes(q) ||
        m.productName.toLowerCase().includes(q) ||
        (dst?.name || "").toLowerCase().includes(q) ||
        (dst?.code || "").toLowerCase().includes(q) ||
        (m.batchNumber || "").toLowerCase().includes(q) ||
        (m.reason || "").toLowerCase().includes(q)
      );
    });
    return { totalCount: allGrns.length, totalBottles, totalCost, batchCount, filtered };
  }, [movements, grnListSearch, whMap]);

  function exportGrnCsv() {
    const header = ["Reference", "Date", "Warehouse", "Product", "Qty (Bottles)", "Unit Cost (NGN)", "Total Cost (NGN)", "Batch", "Expiry Date", "Supplier / Note", "By"];
    const rows = grnHistorySummary.filtered.map((m) => {
      const qty = Math.max(0, m.quantityBottles || 0);
      return [
        m.referenceNo,
        new Date(m.createdAt).toISOString(),
        whMap.get(m.destinationWarehouseId || "")?.name || "",
        m.productName,
        String(qty),
        String(m.unitCost || 0),
        String(Math.round(qty * Number(m.unitCost || 0))),
        m.batchNumber || "",
        m.expiryDate || "",
        m.reason || "",
        m.createdByName || "",
      ];
    });
    const csv = [header, ...rows].map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `grn-receipt-history-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Stocktake, Damage & Adjustment History Summary
  const adjustmentsHistorySummary = useMemo(() => {
    const allAdj = movements.filter(
      (m) =>
        m.movementType === "stocktake_variance" ||
        m.movementType === "damage_writeoff" ||
        m.movementType === "adjustment"
    );
    const stocktakeCount = allAdj.filter((m) => m.movementType === "stocktake_variance").length;
    const damageCount = allAdj.filter((m) => m.movementType === "damage_writeoff").length;
    const netVarianceBottles = allAdj.reduce((acc, m) => acc + Number(m.quantityBottles || 0), 0);
    const netVarianceValue = allAdj.reduce(
      (acc, m) => acc + Number(m.quantityBottles || 0) * Number(m.unitCost || 0),
      0
    );

    const q = adjListSearch.trim().toLowerCase();
    const filtered = allAdj.filter((m) => {
      if (adjListTypeFilter !== "ALL" && m.movementType !== adjListTypeFilter) return false;
      if (!q) return true;
      const wh = whMap.get(m.sourceWarehouseId || "");
      return (
        m.referenceNo.toLowerCase().includes(q) ||
        m.productName.toLowerCase().includes(q) ||
        (wh?.name || "").toLowerCase().includes(q) ||
        (wh?.code || "").toLowerCase().includes(q) ||
        (m.reason || "").toLowerCase().includes(q)
      );
    });
    return {
      totalCount: allAdj.length,
      stocktakeCount,
      damageCount,
      netVarianceBottles,
      netVarianceValue,
      filtered,
    };
  }, [movements, adjListSearch, adjListTypeFilter, whMap]);

  function exportAdjustmentsCsv() {
    const header = ["Reference", "Date", "Warehouse", "Type", "Product", "Variance (Bottles)", "Unit Cost (NGN)", "Value Impact (NGN)", "Reason", "By"];
    const rows = adjustmentsHistorySummary.filtered.map((m) => [
      m.referenceNo,
      new Date(m.createdAt).toISOString(),
      whMap.get(m.sourceWarehouseId || "")?.name || "",
      MOVEMENT_LABEL[m.movementType] || m.movementType,
      m.productName,
      String(m.quantityBottles || 0),
      String(m.unitCost || 0),
      String(Math.round(Number(m.quantityBottles || 0) * Number(m.unitCost || 0))),
      m.reason || "",
      m.createdByName || "",
    ]);
    const csv = [header, ...rows].map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `stocktake-adjustments-history-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Warehouse Transfers Summary (all transfer_out dispatches with In Transit / Completed status)
  const transfersSummary = useMemo(() => {
    const allTransfers = movements.filter((m) => m.movementType === "transfer_out");
    const inTransit = allTransfers.filter((m) => m.status === "in_transit");
    const completed = allTransfers.filter((m) => m.status === "completed");

    const sumBottles = (list: StockMovement[]) =>
      list.reduce((acc, m) => acc + Math.abs(m.quantityBottles || 0), 0);
    const sumValue = (list: StockMovement[]) =>
      list.reduce((acc, m) => acc + Math.abs(m.quantityBottles || 0) * Number(m.unitCost || 0), 0);

    const q = trfListSearch.trim().toLowerCase();
    const filtered = allTransfers.filter((m) => {
      if (trfListStatusFilter !== "ALL" && m.status !== trfListStatusFilter) return false;
      if (!q) return true;
      const src = whMap.get(m.sourceWarehouseId || "");
      const dst = whMap.get(m.destinationWarehouseId || "");
      return (
        m.referenceNo.toLowerCase().includes(q) ||
        m.productName.toLowerCase().includes(q) ||
        (src?.name || "").toLowerCase().includes(q) ||
        (src?.code || "").toLowerCase().includes(q) ||
        (dst?.name || "").toLowerCase().includes(q) ||
        (dst?.code || "").toLowerCase().includes(q) ||
        (m.reason || "").toLowerCase().includes(q)
      );
    });

    return {
      totalCount: allTransfers.length,
      totalBottles: sumBottles(allTransfers),
      totalValue: sumValue(allTransfers),
      inTransitCount: inTransit.length,
      inTransitBottles: sumBottles(inTransit),
      completedCount: completed.length,
      completedBottles: sumBottles(completed),
      filtered,
    };
  }, [movements, trfListSearch, trfListStatusFilter, whMap]);

  function exportTransfersCsv() {
    const header = ["Reference", "Date", "Status", "Source Warehouse", "Destination Warehouse", "Product", "Qty (Bottles)", "Unit Cost (NGN)", "Value (NGN)", "Waybill / Note", "By"];
    const rows = transfersSummary.filtered.map((m) => {
      const qty = Math.abs(m.quantityBottles || 0);
      return [
        m.referenceNo,
        new Date(m.createdAt).toISOString(),
        m.status === "in_transit" ? "In Transit" : "Completed",
        whMap.get(m.sourceWarehouseId || "")?.name || "",
        whMap.get(m.destinationWarehouseId || "")?.name || "",
        m.productName,
        String(qty),
        String(m.unitCost || 0),
        String(Math.round(qty * Number(m.unitCost || 0))),
        m.reason || "",
        m.createdByName || "",
      ];
    });
    const csv = [header, ...rows].map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `warehouse-transfers-summary-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Outlet Orders Summary (Modern Trade Direct + Regional Dispatches)
  const outletOrdersSummary = useMemo(() => {
    const allOrders = movements.filter(
      (m) => m.movementType === "mt_direct_order" || m.movementType === "regional_dispatch"
    );
    const mtOrders = allOrders.filter((m) => m.movementType === "mt_direct_order");
    const regOrders = allOrders.filter((m) => m.movementType === "regional_dispatch");

    const sumBottles = (list: StockMovement[]) =>
      list.reduce((acc, m) => acc + Math.abs(m.quantityBottles || 0), 0);
    const sumValue = (list: StockMovement[]) =>
      list.reduce((acc, m) => acc + Math.abs(m.quantityBottles || 0) * Number(m.unitCost || 0), 0);

    const q = ordListSearch.trim().toLowerCase();
    const filtered = allOrders.filter((m) => {
      if (ordListTypeFilter !== "ALL" && m.movementType !== ordListTypeFilter) return false;
      if (!q) return true;
      const whName = (whMap.get(m.sourceWarehouseId || "")?.name || "").toLowerCase();
      const whCode = (whMap.get(m.sourceWarehouseId || "")?.code || "").toLowerCase();
      return (
        m.referenceNo.toLowerCase().includes(q) ||
        (m.outletName || "").toLowerCase().includes(q) ||
        m.productName.toLowerCase().includes(q) ||
        whName.includes(q) ||
        whCode.includes(q) ||
        (m.reason || "").toLowerCase().includes(q)
      );
    });

    return {
      totalCount: allOrders.length,
      totalBottles: sumBottles(allOrders),
      totalValue: sumValue(allOrders),
      mtCount: mtOrders.length,
      mtBottles: sumBottles(mtOrders),
      mtValue: sumValue(mtOrders),
      regCount: regOrders.length,
      regBottles: sumBottles(regOrders),
      regValue: sumValue(regOrders),
      filtered,
    };
  }, [movements, ordListSearch, ordListTypeFilter, whMap]);

  function exportOutletOrdersCsv() {
    const header = ["Reference", "Date", "Channel", "Source Warehouse", "Outlet", "Product", "Qty (Bottles)", "Unit Cost (NGN)", "Value (NGN)", "Note", "By"];
    const rows = outletOrdersSummary.filtered.map((m) => {
      const qty = Math.abs(m.quantityBottles || 0);
      return [
        m.referenceNo,
        new Date(m.createdAt).toISOString(),
        m.movementType === "mt_direct_order" ? "Modern Trade Direct" : "Regional Dispatch",
        whMap.get(m.sourceWarehouseId || "")?.name || "",
        m.outletName || "",
        m.productName,
        String(qty),
        String(m.unitCost || 0),
        String(Math.round(qty * Number(m.unitCost || 0))),
        m.reason || "",
        m.createdByName || "",
      ];
    });
    const csv = [header, ...rows].map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `outlet-orders-summary-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const selectedOrderOutlet = useMemo(
    () => outlets.find((o) => o.id === ordOutletId) || null,
    [outlets, ordOutletId]
  );

  const isSelectedOutletMT = isModernTradeOutlet(selectedOrderOutlet);

  // Auto-route fulfillment warehouse & prefill recipient email whenever selected outlet changes
  useEffect(() => {
    if (!selectedOrderOutlet || warehouses.length === 0) return;
    const recommended = resolveFulfillmentWarehouse(selectedOrderOutlet, warehouses);
    if (recommended) setOrdSourceWhId(recommended.id);
    setOrdEmailTo(selectedOrderOutlet.contact_person_email || "");
  }, [selectedOrderOutlet, warehouses]);

  // Outlet dropdown options for SearchableSelect
  const outletOptions = useMemo(
    () =>
      outlets
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((o) => ({
          value: o.id,
          label: isModernTradeOutlet(o) ? `${o.name} [Modern Trade]` : o.name,
          sublabel: `${o.region || o.state || "Region"}${o.address ? ` • ${o.address}` : ""}`,
          keywords: `${o.name} ${o.region || ""} ${o.state || ""} ${isModernTradeOutlet(o) ? "modern trade mt" : ""}`,
        })),
    [outlets]
  );

  // Live ATP previews
  const trfSourceStock = findStockRecord(trfSourceId, trfProductId);
  const trfSourceAvail = Math.max(
    0,
    (trfSourceStock?.onHandBottles || 0) -
      (trfSourceStock?.reservedBottles || 0) -
      (trfSourceStock?.damagedBottles || 0)
  );
  const trfProduct = drinkMap.get(trfProductId);
  const trfRequestedBottles = trfProduct
    ? toBaseBottles(Number(trfQty || 0), trfUnit, trfProduct.bottles_per_case)
    : 0;
  const trfInsufficient = trfRequestedBottles > 0 && trfRequestedBottles > trfSourceAvail;

  const ordSourceStock = findStockRecord(ordSourceWhId, ordProductId);
  const ordSourceAvail = Math.max(
    0,
    (ordSourceStock?.onHandBottles || 0) -
      (ordSourceStock?.reservedBottles || 0) -
      (ordSourceStock?.damagedBottles || 0)
  );
  const ordProduct = drinkMap.get(ordProductId);
  const ordRequestedBottles = ordProduct
    ? toBaseBottles(Number(ordQty || 0), ordUnit, ordProduct.bottles_per_case)
    : 0;
  const ordInsufficient = ordRequestedBottles > 0 && ordRequestedBottles > ordSourceAvail;

  // Close any open modal on Escape key
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (emailTarget) setEmailTarget(null);
      else if (receiptTarget) setReceiptTarget(null);
      else if (reorderTarget) setReorderTarget(null);
      else if (toggleConfirmWh) setToggleConfirmWh(null);
      else if (whModalOpen) setWhModalOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [emailTarget, receiptTarget, reorderTarget, toggleConfirmWh, whModalOpen]);

  // Live variance preview for Stocktake & Adjustments
  const adjProduct = drinkMap.get(adjProductId);
  const adjCurrentStock = findStockRecord(adjWhId, adjProductId);
  const adjCurrentOnHand = adjCurrentStock?.onHandBottles || 0;
  const adjCurrentDamaged = adjCurrentStock?.damagedBottles || 0;
  const adjQtyBottles = adjProduct
    ? toBaseBottles(Number(adjQty || 0), adjUnit, adjProduct.bottles_per_case)
    : Math.round(Number(adjQty || 0));
  const adjPreviewVariance =
    adjQty === ""
      ? null
      : adjMode === "stocktake"
      ? Math.max(0, adjQtyBottles) - adjCurrentOnHand
      : adjMode === "damage" || adjMode === "dispose_damaged"
      ? -Math.max(0, adjQtyBottles)
      : adjQtyBottles;

  // Ledger filtering + pagination
  const filteredLedger = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    const fromTs = ledgerDateFrom ? new Date(`${ledgerDateFrom}T00:00:00`).getTime() : null;
    const toTs = ledgerDateTo ? new Date(`${ledgerDateTo}T23:59:59`).getTime() : null;

    return movements.filter((m) => {
      if (ledgerTypeFilter !== "ALL" && m.movementType !== ledgerTypeFilter) return false;
      const ts = new Date(m.createdAt).getTime();
      if (fromTs !== null && ts < fromTs) return false;
      if (toTs !== null && ts > toTs) return false;
      if (!q) return true;
      return (
        m.referenceNo.toLowerCase().includes(q) ||
        m.productName.toLowerCase().includes(q) ||
        (m.outletName || "").toLowerCase().includes(q) ||
        (m.batchNumber || "").toLowerCase().includes(q) ||
        (m.reason || "").toLowerCase().includes(q)
      );
    });
  }, [movements, ledgerSearch, ledgerTypeFilter, ledgerDateFrom, ledgerDateTo]);

  useEffect(() => {
    setLedgerPage(1);
  }, [ledgerSearch, ledgerTypeFilter, ledgerDateFrom, ledgerDateTo]);

  const totalLedgerPages = Math.max(1, Math.ceil(filteredLedger.length / LEDGER_PAGE_SIZE));
  const safeLedgerPage = Math.min(ledgerPage, totalLedgerPages);
  const paginatedLedger = useMemo(
    () =>
      filteredLedger.slice(
        (safeLedgerPage - 1) * LEDGER_PAGE_SIZE,
        safeLedgerPage * LEDGER_PAGE_SIZE
      ),
    [filteredLedger, safeLedgerPage]
  );

  const lowStockAlerts = useMemo(
    () =>
      enrichedStock.filter(
        (x) =>
          x.metrics.status === "out_of_stock" ||
          x.metrics.status === "critical" ||
          x.metrics.status === "low"
      ),
    [enrichedStock]
  );

  const expiringBatches = useMemo(() => {
    const now = Date.now();
    return movements
      .filter((m) => {
        if (!m.expiryDate || m.movementType !== "receipt") return false;
        const days = (new Date(m.expiryDate).getTime() - now) / (24 * 60 * 60 * 1000);
        return days >= -30 && days <= 90;
      })
      .sort((a, b) => new Date(a.expiryDate!).getTime() - new Date(b.expiryDate!).getTime());
  }, [movements]);

  // ── Warehouse Modal Helpers ──────────────────────────────────────────────
  function openCreateWarehouse() {
    setEditingWhId(null);
    setWhForm(EMPTY_WH_FORM);
    setWhModalOpen(true);
  }

  function openEditWarehouse(w: Warehouse) {
    setEditingWhId(w.id);
    setWhForm({
      code: w.code,
      name: w.name,
      warehouseType: w.warehouseType,
      regionName: w.regionName || "",
      city: w.city || "",
      state: w.state || "",
      address: w.address || "",
      managerName: w.managerName || "",
      contactPhone: w.contactPhone || "",
      contactEmail: w.contactEmail || "",
      storageCapacityCases: w.storageCapacityCases ? String(w.storageCapacityCases) : "",
      operatingHours: w.operatingHours || "",
      defaultLeadTimeDays: String(w.defaultLeadTimeDays || 5),
      notes: w.notes || "",
      isActive: w.isActive,
    });
    setWhModalOpen(true);
  }

  async function handleSaveWarehouse(e: React.FormEvent) {
    e.preventDefault();
    if (!whForm.code.trim() || !whForm.name.trim()) {
      return notify("error", "Warehouse code and name are required.");
    }
    setSavingWh(true);
    try {
      const payload = {
        code: whForm.code,
        name: whForm.name,
        warehouseType: whForm.warehouseType,
        regionName: whForm.regionName,
        city: whForm.city,
        state: whForm.state,
        address: whForm.address,
        managerName: whForm.managerName,
        contactPhone: whForm.contactPhone,
        contactEmail: whForm.contactEmail,
        storageCapacityCases: whForm.storageCapacityCases
          ? Number(whForm.storageCapacityCases)
          : null,
        operatingHours: whForm.operatingHours,
        defaultLeadTimeDays: Number(whForm.defaultLeadTimeDays) || 5,
        notes: whForm.notes,
        isActive: whForm.isActive,
      };
      if (editingWhId) {
        await updateWarehouse(editingWhId, payload);
        notify("success", `Updated warehouse "${whForm.name.trim()}".`);
      } else {
        await createWarehouse(payload);
        notify("success", `Created warehouse "${whForm.name.trim()}".`);
      }
      setWhModalOpen(false);
      await loadAll(true);
    } catch (err: any) {
      notify("error", err?.message || "Failed to save warehouse.");
    } finally {
      setSavingWh(false);
    }
  }

  function requestToggleWarehouse(w: Warehouse) {
    const nextActive = !w.isActive;
    const availBottles = enrichedStock
      .filter((x) => x.record.warehouseId === w.id)
      .reduce((s, x) => s + x.metrics.availableBottles, 0);
    const inTransit = inTransitByWh.get(w.id) || 0;
    setToggleConfirmWh({ wh: w, nextActive, availBottles, inTransit });
  }

  async function confirmToggleWarehouse() {
    if (!toggleConfirmWh) return;
    setTogglingWh(true);
    try {
      await toggleWarehouseActive(toggleConfirmWh.wh.id, toggleConfirmWh.nextActive);
      notify(
        "info",
        `${toggleConfirmWh.wh.name} is now ${toggleConfirmWh.nextActive ? "Active" : "Inactive"}.`
      );
      setToggleConfirmWh(null);
      await loadAll(true);
    } catch (err: any) {
      notify("error", err?.message || "Failed to update warehouse status.");
    } finally {
      setTogglingWh(false);
    }
  }

  // ── Reorder Level Modal Helpers ──────────────────────────────────────────
  function openReorderModal(item: {
    record: InventoryStockRecord;
    warehouse: Warehouse | null;
    metrics: { inTransitBottles: number; suggestedReorderPoint: number };
  }) {
    setReorderTarget({
      record: item.record,
      warehouseName: item.warehouse?.name || "Warehouse",
      inTransitBottles: item.metrics.inTransitBottles,
      suggestedReorderPoint: item.metrics.suggestedReorderPoint,
    });
    setRopInput(String(item.record.reorderPointBottles));
    setSafetyInput(String(item.record.safetyStockBottles));
    setMaxInput(String(item.record.maxStockBottles));
    setLeadInput(String(item.record.leadTimeDays));
  }

  async function handleSaveReorder(e: React.FormEvent) {
    e.preventDefault();
    if (!reorderTarget) return;
    setSavingReorder(true);
    try {
      await updateReorderLevels({
        warehouseId: reorderTarget.record.warehouseId,
        productId: reorderTarget.record.productId,
        productName: reorderTarget.record.productName,
        bottlesPerCase: reorderTarget.record.bottlesPerCase,
        reorderPointBottles: Number(ropInput || 0),
        safetyStockBottles: Number(safetyInput || 0),
        maxStockBottles: Number(maxInput || 0),
        leadTimeDays: Number(leadInput || 5),
      });
      notify("success", `Updated reorder levels for ${reorderTarget.record.productName}.`);
      setReorderTarget(null);
      await loadAll(true);
    } catch (err: any) {
      notify("error", err?.message || "Failed to update reorder levels.");
    } finally {
      setSavingReorder(false);
    }
  }

  // ── Stock Movement Handlers ──────────────────────────────────────────────
  async function handleReceiveGRN(e: React.FormEvent) {
    e.preventDefault();
    const prod = drinkMap.get(grnProductId);
    if (!prod || !grnWhId) return notify("error", "Select a warehouse and product.");
    const qtyBottles = toBaseBottles(Number(grnQty), grnUnit, prod.bottles_per_case);
    if (qtyBottles <= 0) return notify("error", "Enter a valid quantity.");

    setSubmitting(true);
    try {
      const rawCost = Number(grnUnitCost || 0);
      const unitCostPerBottle =
        grnUnit === "cases" && rawCost > 0
          ? rawCost / Math.max(1, prod.bottles_per_case)
          : rawCost;
      await receiveStockGRN({
        warehouseId: grnWhId,
        product: { id: prod.id, name: prod.name, bottlesPerCase: prod.bottles_per_case },
        quantityBottles: qtyBottles,
        unitCost: unitCostPerBottle,
        batchNumber: grnBatch,
        expiryDate: grnExpiry || undefined,
        reason: grnReason,
        actor,
      });
      notify("success", `Received ${formatCasesAndBottles(qtyBottles, prod.bottles_per_case)} of ${prod.name}.`);
      setGrnQty("");
      setGrnBatch("");
      setGrnExpiry("");
      setGrnReason("");
      await loadAll(true);
    } catch (err: any) {
      notify("error", err?.message || "Failed to receive stock.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTransferDispatch(e: React.FormEvent) {
    e.preventDefault();
    const prod = drinkMap.get(trfProductId);
    if (!prod || !trfSourceId || !trfDestId) return notify("error", "Select source, destination, and product.");
    if (trfInsufficient) return notify("error", "Requested quantity exceeds available stock.");

    setSubmitting(true);
    try {
      await dispatchWarehouseTransfer({
        sourceWarehouseId: trfSourceId,
        destinationWarehouseId: trfDestId,
        product: { id: prod.id, name: prod.name, bottlesPerCase: prod.bottles_per_case },
        quantityBottles: trfRequestedBottles,
        currentUnitCost: trfSourceStock?.avgUnitCost || 0,
        reason: trfReason,
        actor,
      });
      notify("success", `Transfer dispatched (${formatCasesAndBottles(trfRequestedBottles, prod.bottles_per_case)}) — now In Transit.`);
      setTrfQty("");
      setTrfReason("");
      await loadAll(true);
    } catch (err: any) {
      notify("error", err?.message || "Transfer dispatch failed.");
    } finally {
      setSubmitting(false);
    }
  }

  function openConfirmReceiptModal(m: StockMovement) {
    setReceiptTarget(m);
    setReceiptGoodQty(String(Math.abs(m.quantityBottles)));
    setReceiptDamagedQty("0");
    setReceiptNote("");
  }

  async function submitConfirmReceipt(e: React.FormEvent) {
    e.preventDefault();
    if (!receiptTarget) return;
    setSubmitting(true);
    try {
      const { shortageBottles } = await confirmTransferReceipt({
        movement: receiptTarget,
        receivedBottles: Math.max(0, Number(receiptGoodQty || 0)),
        damagedBottles: Math.max(0, Number(receiptDamagedQty || 0)),
        note: receiptNote,
        actor,
      });
      notify(
        "success",
        shortageBottles > 0
          ? `Confirmed ${receiptTarget.referenceNo} (${shortageBottles} btl transit shortage auto-logged).`
          : `Confirmed receipt of ${receiptTarget.referenceNo}.`
      );
      setReceiptTarget(null);
      await loadAll(true);
    } catch (err: any) {
      notify("error", err?.message || "Failed to confirm receipt.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOutletDispatch(e: React.FormEvent) {
    e.preventDefault();
    const prod = drinkMap.get(ordProductId);
    if (!prod || !selectedOrderOutlet || !ordSourceWhId) {
      return notify("error", "Select outlet, fulfillment warehouse, and product.");
    }
    if (ordInsufficient) return notify("error", "Requested quantity exceeds available stock.");

    setSubmitting(true);
    try {
      await dispatchOutletOrder({
        sourceWarehouseId: ordSourceWhId,
        outlet: selectedOrderOutlet,
        product: { id: prod.id, name: prod.name, bottlesPerCase: prod.bottles_per_case },
        quantityBottles: ordRequestedBottles,
        isDirectMT: isSelectedOutletMT,
        currentUnitCost: ordSourceStock?.avgUnitCost || 0,
        reason: ordReason,
        actor,
      });

      // Optionally email dispatch notice immediately after dispatch
      if (ordSendEmail && ordEmailTo.trim()) {
        const latestSnap = await loadInventorySnapshot();
        const latestMv = latestSnap.movements.find(
          (m) =>
            (m.movementType === "mt_direct_order" || m.movementType === "regional_dispatch") &&
            m.outletId === selectedOrderOutlet.id &&
            m.productId === prod.id
        );
        if (latestMv) {
          const mailRes = await sendDispatchedOrderEmail({
            movement: latestMv,
            warehouse: whMap.get(ordSourceWhId) || null,
            outlet: selectedOrderOutlet,
            to: ordEmailTo,
            cc: ordEmailCc,
            senderName: staff?.name || "Warehouse Operations",
            senderEmail: staff?.email || undefined,
          });
          setSentEmailMap(getSentDispatchEmailMap());
          notify(
            mailRes.success ? "success" : "info",
            mailRes.success
              ? `Order dispatched & emailed to ${ordEmailTo.trim()}.`
              : `Order dispatched, but email failed: ${mailRes.message}`
          );
        } else {
          notify(
            "success",
            isSelectedOutletMT
              ? `Direct MT order dispatched to ${selectedOrderOutlet.name}.`
              : `Dispatched to ${selectedOrderOutlet.name}.`
          );
        }
      } else {
        notify(
          "success",
          isSelectedOutletMT
            ? `Direct MT order dispatched to ${selectedOrderOutlet.name}.`
            : `Dispatched to ${selectedOrderOutlet.name}.`
        );
      }

      setOrdQty("");
      setOrdReason("");
      await loadAll(true);
    } catch (err: any) {
      notify("error", err?.message || "Outlet dispatch failed.");
    } finally {
      setSubmitting(false);
    }
  }

  function openEmailOrderModal(m: StockMovement) {
    const matchedOutlet = outlets.find(
      (o) => (m.outletId && o.id === m.outletId) || (m.outletName && o.name === m.outletName)
    );
    const prev = sentEmailMap[m.id] || sentEmailMap[m.referenceNo];
    setEmailTarget(m);
    setEmailModalTo(m.emailSentTo || prev?.to || matchedOutlet?.contact_person_email || "");
    setEmailModalCc("");
    setEmailModalNote("");
  }

  async function handleSendOrderEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!emailTarget) return;
    setSendingEmail(true);
    try {
      const matchedOutlet = outlets.find(
        (o) =>
          (emailTarget.outletId && o.id === emailTarget.outletId) ||
          (emailTarget.outletName && o.name === emailTarget.outletName)
      );
      const res = await sendDispatchedOrderEmail({
        movement: emailTarget,
        warehouse: whMap.get(emailTarget.sourceWarehouseId || "") || null,
        outlet: matchedOutlet || null,
        to: emailModalTo,
        cc: emailModalCc,
        customNote: emailModalNote,
        senderName: staff?.name || "Warehouse Operations",
        senderEmail: staff?.email || undefined,
      });
      if (res.success) {
        setSentEmailMap(getSentDispatchEmailMap());
        notify("success", res.message);
        setEmailTarget(null);
        await loadAll(true);
      } else {
        notify("error", res.message);
      }
    } finally {
      setSendingEmail(false);
    }
  }

  async function handleAdjustment(e: React.FormEvent) {
    e.preventDefault();
    const prod = drinkMap.get(adjProductId);
    if (!prod || !adjWhId) return notify("error", "Select warehouse and product.");

    setSubmitting(true);
    try {
      const { varianceBottles } = await recordStockAdjustment({
        warehouseId: adjWhId,
        product: { id: prod.id, name: prod.name, bottlesPerCase: prod.bottles_per_case },
        mode: adjMode,
        quantityBottles: adjQtyBottles,
        currentUnitCost: adjCurrentStock?.avgUnitCost || 0,
        reason: adjReason,
        actor,
      });
      notify(
        "success",
        `Adjustment saved (variance: ${varianceBottles >= 0 ? "+" : ""}${varianceBottles} btl).`
      );
      setAdjQty("");
      setAdjReason("");
      await loadAll(true);
    } catch (err: any) {
      notify("error", err?.message || "Failed to record adjustment.");
    } finally {
      setSubmitting(false);
    }
  }

  function exportWarehousesCsv() {
    const header = ["Code", "Name", "Type", "Region", "City", "State", "Address", "Manager", "Phone", "Email", "Capacity (Cases)", "Hours", "Lead Time (Days)", "Status"];
    const rows = filteredWarehouses.map((w) => [
      w.code, w.name, w.warehouseType, w.regionName || "", w.city || "", w.state || "",
      w.address || "", w.managerName || "", w.contactPhone || "", w.contactEmail || "",
      w.storageCapacityCases ? String(w.storageCapacityCases) : "",
      w.operatingHours || "", String(w.defaultLeadTimeDays || 5), w.isActive ? "Active" : "Inactive",
    ]);
    const csv = [header, ...rows].map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `warehouses-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportStockLevelsCsv() {
    const header = ["Warehouse Code", "Warehouse", "Product", "On-Hand (Btl)", "Reserved (Btl)", "Damaged (Btl)", "Available ATP (Btl)", "In Transit (Btl)", "ROP (Btl)", "Max Stock (Btl)", "Days of Cover", "WAC Value (NGN)", "Status"];
    const rows = filteredStock.map(({ record, warehouse, metrics }) => [
      warehouse?.code || "", warehouse?.name || "", record.productName,
      String(record.onHandBottles), String(record.reservedBottles), String(record.damagedBottles),
      String(metrics.availableBottles), String(metrics.inTransitBottles),
      String(record.reorderPointBottles), String(record.maxStockBottles),
      metrics.daysOfCover !== null ? String(metrics.daysOfCover) : "",
      String(Math.round(metrics.stockValueWac)), STATUS_BADGE[metrics.status].label,
    ]);
    const csv = [header, ...rows].map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `stock-levels-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportLedgerCsv() {
    const header = [
      "Reference", "Date", "Type", "Status", "Source Warehouse", "Destination Warehouse",
      "Outlet", "Product", "Qty (Bottles)", "Unit Cost", "Batch", "Expiry", "Reason", "By",
    ];
    const rows = filteredLedger.map((m) => [
      m.referenceNo,
      new Date(m.createdAt).toISOString(),
      MOVEMENT_LABEL[m.movementType] || m.movementType,
      m.status,
      m.sourceWarehouseId ? whMap.get(m.sourceWarehouseId)?.name || "" : "",
      m.destinationWarehouseId ? whMap.get(m.destinationWarehouseId)?.name || "" : "",
      m.outletName || "",
      m.productName,
      String(m.quantityBottles),
      String(m.unitCost),
      m.batchNumber || "",
      m.expiryDate || "",
      (m.reason || "").replace(/"/g, '""'),
      m.createdByName || "",
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => `"${cell}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `inventory-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 18, paddingBottom: 32 }}>
        <Skeleton width="100%" height={110} borderRadius={16} />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {Array.from({ length: 7 }).map((_, i) => (
            <Skeleton key={i} width={115} height={36} borderRadius={9} />
          ))}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14 }}>
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} width="100%" height={106} borderRadius={14} />
          ))}
        </div>
        <Skeleton width="100%" height={280} borderRadius={14} />
      </div>
    );
  }

  const tabs: { id: InventoryTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: "overview", label: "Overview", icon: <LayoutDashboard size={14} /> },
    { id: "warehouses", label: "Warehouses", icon: <WarehouseIcon size={14} />, badge: warehouses.length },
    { id: "stock", label: "Stock", icon: <Boxes size={14} />, badge: lowStockAlerts.length || undefined },
    { id: "receive", label: "GRN", icon: <PackagePlus size={14} /> },
    { id: "transfers", label: "Transfers", icon: <ArrowLeftRight size={14} />, badge: inTransitTransfers.length || undefined },
    { id: "orders", label: "Orders", icon: <Store size={14} /> },
    { id: "adjustments", label: "Adjust", icon: <ClipboardCheck size={14} /> },
    { id: "financial", label: "Finance", icon: <TrendingUp size={14} /> },
    { id: "ledger", label: "Ledger", icon: <History size={14} /> },
    { id: "guide", label: "Guide", icon: <BookOpen size={14} /> },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, paddingBottom: 36 }}>
      {/* Toast */}
      {toast && (
        <div
          role="status"
          style={{
            position: "fixed",
            bottom: 24,
            right: 24,
            zIndex: 1100,
            maxWidth: 400,
            padding: "12px 16px",
            borderRadius: 12,
            background: toast.type === "success" ? "#065f46" : toast.type === "error" ? "#991b1b" : "#1e293b",
            color: "#ffffff",
            fontSize: 13,
            fontWeight: 500,
            boxShadow: "0 12px 28px rgba(15,23,42,0.25)",
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} style={{ background: "none", border: "none", color: "#fff", cursor: "pointer" }}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* Header */}
      <div
        style={{
          background: "linear-gradient(135deg, #0f172a 0%, #065f46 65%, #047857 100%)",
          borderRadius: 16,
          padding: "20px 24px",
          color: "#ffffff",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 14,
          boxShadow: "0 10px 24px rgba(6, 95, 70, 0.2)",
        }}
      >
        <div>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "rgba(255,255,255,0.16)", padding: "3px 10px", borderRadius: 999, fontSize: 10.5, fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase", marginBottom: 6 }}>
            <WarehouseIcon size={12} />
            <span>Admin &amp; NSM Access Only</span>
          </div>
          <h1 style={{ margin: 0, fontSize: "clamp(20px, 3vw, 25px)", fontWeight: 800, letterSpacing: "-0.02em" }}>
            Warehouse &amp; Inventory Control
          </h1>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: "rgba(255,255,255,0.85)" }}>
            Main Warehouse → Regional Hubs (PH, Abuja, Lagos Mainland) &amp; Modern Trade Direct Fulfillment
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => void loadAll(true)}
            disabled={refreshing}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              padding: 8,
              borderRadius: 9,
              border: "1px solid rgba(255,255,255,0.3)",
              background: "rgba(255,255,255,0.12)",
              color: "#fff",
              cursor: "pointer",
            }}
            title="Refresh inventory"
          >
            <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2 }}>
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                padding: "8px 11px",
                borderRadius: 9,
                border: active ? "1px solid #059669" : "1px solid #e2e8f0",
                background: active ? "#ecfdf5" : "#ffffff",
                color: active ? "#065f46" : "#475569",
                fontSize: 12.5,
                fontWeight: active ? 700 : 600,
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              {t.icon}
              <span>{t.label}</span>
              {t.badge ? (
                <span style={{ background: t.id === "warehouses" ? "#0f172a" : "#dc2626", color: "#fff", fontSize: 10, fontWeight: 800, padding: "1px 6px", borderRadius: 999 }}>
                  {t.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* ── TAB 1: OVERVIEW ── */}
      {tab === "overview" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14 }}>
            <KpiCard
              label="Total Inventory Value (WAC)"
              value={formatNaira(kpis.totalValueWac)}
              sub={
                unitMode === "cases"
                  ? `${formatCaseTotal(kpis.totalCases)} (${kpis.totalBottles.toLocaleString()} btl)`
                  : `${kpis.totalBottles.toLocaleString()} bottles (${formatCaseTotal(kpis.totalCases)})`
              }
            />
            <KpiCard
              label="Main Warehouse Stock"
              value={formatTotalStockDisplay(kpis.mainBottles, kpis.mainCases, unitMode)}
              sub={
                unitMode === "cases"
                  ? `${kpis.mainBottles.toLocaleString()} btl • Central & MT hub`
                  : `${formatCaseTotal(kpis.mainCases)} • Central & MT hub`
              }
            />
            <KpiCard
              label="Regional Warehouses Stock"
              value={formatTotalStockDisplay(kpis.regionalBottles, kpis.regionalCases, unitMode)}
              sub={
                unitMode === "cases"
                  ? `${kpis.regionalBottles.toLocaleString()} btl • ${activeWarehouses.filter((w) => w.warehouseType === "regional").length} regional hubs`
                  : `${formatCaseTotal(kpis.regionalCases)} • ${activeWarehouses.filter((w) => w.warehouseType === "regional").length} regional hubs`
              }
            />
            <KpiCard
              label="Stock In Transit"
              value={formatTotalStockDisplay(kpis.inTransitBottles, kpis.inTransitCases, unitMode)}
              sub={`${inTransitTransfers.length} pending confirmation`}
            />
            <KpiCard label="Avg Days of Cover (DOH)" value={kpis.avgDaysOfCover !== null ? `${kpis.avgDaysOfCover} days` : "—"} sub={`Turnover: ${kpis.turnoverRatio}x (30d)`} />
            <KpiCard label="Sell-Through Rate (30d)" value={`${kpis.sellThroughPct}%`} sub={`Shrinkage / Damage: ${kpis.shrinkagePct}%`} />
          </div>

          {/* Warehouse comparison cards */}
          <section style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <h2 style={sectionTitleStyle}>Warehouse Network Summary</h2>
              <button type="button" onClick={() => setTab("warehouses")} style={{ background: "none", border: "none", color: "#059669", fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
                Manage Warehouses →
              </button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: 12, marginTop: 12 }}>
              {warehouses.map((w) => {
                const whRows = enrichedStock.filter((x) => x.record.warehouseId === w.id);
                const avail = whRows.reduce((s, x) => s + x.metrics.availableBottles, 0);
                const availCases = whRows.reduce((s, x) => s + x.metrics.availableBottles / Math.max(1, x.record.bottlesPerCase), 0);
                const val = whRows.reduce((s, x) => s + x.metrics.stockValueWac, 0);
                const lowCount = whRows.filter((x) => x.metrics.status !== "healthy" && x.metrics.status !== "overstock").length;
                const utilization = w.storageCapacityCases && w.storageCapacityCases > 0
                  ? Math.min(100, Math.round((availCases / w.storageCapacityCases) * 100))
                  : null;
                return (
                  <div
                    key={w.id}
                    style={{
                      border: "1px solid #e2e8f0",
                      borderRadius: 12,
                      padding: 14,
                      opacity: w.isActive ? 1 : 0.65,
                      background: !w.isActive ? "#f1f5f9" : w.warehouseType === "main" ? "#f0fdf4" : "#f8fafc",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 10.5, fontWeight: 800, color: w.warehouseType === "main" ? "#065f46" : "#475569", background: w.warehouseType === "main" ? "#bbf7d0" : "#e2e8f0", padding: "2px 8px", borderRadius: 999 }}>
                        {w.code} • {w.warehouseType === "main" ? "MAIN" : "REGIONAL"}
                      </span>
                      <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 999, background: w.isActive ? "#dcfce7" : "#fee2e2", color: w.isActive ? "#166534" : "#991b1b" }}>
                        {w.isActive ? "Active" : "Inactive"}
                      </span>
                    </div>
                    <div style={{ fontSize: 14.5, fontWeight: 800, color: "#0f172a", marginTop: 8 }}>{w.name}</div>
                    <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{w.regionName || w.state || w.address || "—"}</div>
                    {w.managerName || w.contactPhone ? (
                      <div style={{ fontSize: 11.5, color: "#475569", marginTop: 6 }}>
                        {w.managerName ? `${w.managerName}` : ""}{w.managerName && w.contactPhone ? " • " : ""}{w.contactPhone || ""}
                      </div>
                    ) : null}
                    {utilization !== null && (
                      <div style={{ marginTop: 8 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, color: "#64748b", marginBottom: 3 }}>
                          <span>Capacity</span>
                          <strong>{utilization}% of {w.storageCapacityCases?.toLocaleString()} cs</strong>
                        </div>
                        <div style={{ height: 6, background: "#e2e8f0", borderRadius: 999, overflow: "hidden" }}>
                          <div style={{ width: `${utilization}%`, height: "100%", background: utilization > 90 ? "#dc2626" : utilization > 70 ? "#d97706" : "#059669" }} />
                        </div>
                      </div>
                    )}
                    <div style={{ display: "flex", justifyContent: "space-between", marginTop: 10, fontSize: 12.5 }}>
                      <span style={{ color: "#475569" }}>
                        <strong>{formatTotalStockDisplay(avail, availCases, unitMode)}</strong>
                        {unitMode === "cases" && avail > 0 && (
                          <span style={{ color: "#94a3b8", fontSize: 11, marginLeft: 4 }}>({avail.toLocaleString()} btl)</span>
                        )}
                      </span>
                      <span style={{ fontWeight: 700, color: "#065f46" }}>{formatNaira(val)}</span>
                    </div>
                    {lowCount > 0 && (
                      <div style={{ fontSize: 11, fontWeight: 700, color: "#b91c1c", marginTop: 4 }}>
                        {lowCount} reorder alert{lowCount === 1 ? "" : "s"}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Alerts Row */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16 }}>
            <section style={cardStyle}>
              <h2 style={{ ...sectionTitleStyle, display: "flex", alignItems: "center", gap: 8 }}>
                <AlertTriangle size={16} style={{ color: "#d97706" }} />
                Low Stock &amp; Reorder Alerts ({lowStockAlerts.length})
              </h2>
              {lowStockAlerts.length === 0 ? (
                <p style={{ fontSize: 13, color: "#64748b", marginTop: 10 }}>All stocked SKUs are healthy.</p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                  {lowStockAlerts.slice(0, 8).map((item) => {
                    const { record, warehouse, metrics } = item;
                    const b = STATUS_BADGE[metrics.status];
                    return (
                      <div key={record.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "8px 10px", borderRadius: 9, background: "#f8fafc", border: "1px solid #f1f5f9" }}>
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a" }}>{record.productName}</div>
                          <div style={{ fontSize: 11.5, color: "#64748b" }}>
                            {warehouse?.code || "WH"} • Avail: {formatQty(metrics.availableBottles, record.bottlesPerCase, unitMode)} • Reorder: {formatQty(metrics.suggestedReorderQty, record.bottlesPerCase, unitMode)}
                          </div>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: b.bg, color: b.color }}>{b.label}</span>
                          <button type="button" onClick={() => openReorderModal(item)} style={iconBtnStyle} title="Edit reorder level">
                            <SlidersHorizontal size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section style={cardStyle}>
              <h2 style={{ ...sectionTitleStyle, display: "flex", alignItems: "center", gap: 8 }}>
                <Truck size={16} style={{ color: "#0284c7" }} />
                FEFO Expiry Watchlist ({expiringBatches.length})
              </h2>
              {expiringBatches.length === 0 ? (
                <p style={{ fontSize: 13, color: "#64748b", marginTop: 10 }}>No batches expiring within 90 days.</p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                  {expiringBatches.slice(0, 6).map((m) => {
                    const isExpired = new Date(`${m.expiryDate}T23:59:59`).getTime() < Date.now();
                    return (
                      <div
                        key={m.id}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "8px 10px",
                          borderRadius: 9,
                          background: isExpired ? "#fef2f2" : "#f8fafc",
                          border: `1px solid ${isExpired ? "#fecaca" : "#f1f5f9"}`,
                          fontSize: 12.5,
                        }}
                      >
                        <div>
                          <strong style={{ color: "#0f172a" }}>{m.productName}</strong>
                          <div style={{ fontSize: 11, color: "#64748b" }}>
                            Batch: {m.batchNumber || "—"} • {formatQty(m.quantityBottles, m.bottlesPerCase, unitMode)}
                          </div>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <span style={{ fontWeight: 700, color: isExpired ? "#b91c1c" : "#b45309" }}>
                            {m.expiryDate}
                          </span>
                          {isExpired && (
                            <div style={{ fontSize: 10, fontWeight: 800, color: "#b91c1c", textTransform: "uppercase" }}>
                              Expired
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* ── TAB 2: WAREHOUSES DIRECTORY ── */}
      {tab === "warehouses" && (
        <section style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
            <div>
              <h2 style={sectionTitleStyle}>Warehouse List &amp; Contact Directory</h2>
              <p style={{ ...sectionSubStyle, marginBottom: 0 }}>Update warehouse contacts, capacity, lead time, or toggle Active / Inactive status.</p>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" onClick={exportWarehousesCsv} style={secondaryBtnStyle}>
                <Download size={14} />
                <span>Export CSV</span>
              </button>
              <button type="button" onClick={openCreateWarehouse} style={primaryBtnStyle}>
                <Plus size={14} />
                <span>Add Warehouse</span>
              </button>
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
            <div style={{ position: "relative", flex: "1 1 220px", maxWidth: 340 }}>
              <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
              <input value={whSearch} onChange={(e) => setWhSearch(e.target.value)} placeholder="Search code, name, region, manager, phone..." style={{ ...inputStyle, paddingLeft: 32 }} />
            </div>
            <select value={whStatusFilter} onChange={(e) => setWhStatusFilter(e.target.value as any)} style={{ ...inputStyle, width: "auto" }}>
              <option value="ALL">All Statuses ({warehouses.length})</option>
              <option value="active">Active ({activeWarehouses.length})</option>
              <option value="inactive">Inactive ({warehouses.length - activeWarehouses.length})</option>
            </select>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>
                  <th style={thStyle}>Warehouse</th>
                  <th style={thStyle}>Location / Region</th>
                  <th style={thStyle}>Contact Person</th>
                  <th style={thStyle}>Phone / Email</th>
                  <th style={thStyle}>Hours / Lead</th>
                  <th style={thStyle}>Stock / Capacity</th>
                  <th style={thStyle}>Status</th>
                  <th style={{ ...thStyle, textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredWarehouses.map((w) => {
                  const whRows = enrichedStock.filter((x) => x.record.warehouseId === w.id);
                  const avail = whRows.reduce((s, x) => s + x.metrics.availableBottles, 0);
                  const availCases = whRows.reduce((s, x) => s + x.metrics.availableBottles / Math.max(1, x.record.bottlesPerCase), 0);
                  return (
                    <tr key={w.id} style={{ borderBottom: "1px solid #f1f5f9", opacity: w.isActive ? 1 : 0.65 }}>
                      <td style={tdStyle}>
                        <div style={{ fontWeight: 700, color: "#0f172a" }}>{w.name}</div>
                        <div style={{ fontSize: 11, color: "#64748b" }}>{w.code} • {w.warehouseType === "main" ? "Main Hub" : "Regional Hub"}</div>
                      </td>
                      <td style={tdStyle}>
                        <div style={{ color: "#334155", fontWeight: 600 }}>{w.regionName || "—"}</div>
                        <div style={{ fontSize: 11, color: "#64748b" }}>{[w.city, w.state].filter(Boolean).join(", ") || w.address || "—"}</div>
                      </td>
                      <td style={tdStyle}>
                        {w.managerName ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><User size={12} color="#64748b" />{w.managerName}</span>
                        ) : <span style={{ color: "#94a3b8" }}>Not set</span>}
                      </td>
                      <td style={tdStyle}>
                        <div style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 11.5 }}>
                          {w.contactPhone ? (
                            <a href={`tel:${w.contactPhone}`} style={{ color: "#0f172a", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 4 }}>
                              <Phone size={11} color="#059669" />{w.contactPhone}
                            </a>
                          ) : <span style={{ color: "#94a3b8" }}>No phone</span>}
                          {w.contactEmail ? (
                            <a href={`mailto:${w.contactEmail}`} style={{ color: "#475569", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 4 }}>
                              <Mail size={11} color="#0284c7" />{w.contactEmail}
                            </a>
                          ) : <span style={{ color: "#94a3b8" }}>No email</span>}
                        </div>
                      </td>
                      <td style={tdStyle}>
                        <div style={{ fontSize: 11.5, color: "#334155", display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <Clock size={11} color="#64748b" />{w.operatingHours || "—"}
                        </div>
                        <div style={{ fontSize: 11, color: "#64748b" }}>Lead time: {w.defaultLeadTimeDays}d</div>
                      </td>
                      <td style={tdStyle}>
                        <div style={{ fontWeight: 700, color: "#0f172a" }}>
                          {formatTotalStockDisplay(avail, availCases, unitMode)}
                        </div>
                        <div style={{ fontSize: 11, color: "#64748b" }}>
                          {w.storageCapacityCases ? `Cap: ${w.storageCapacityCases.toLocaleString()} cs` : "No cap set"}
                        </div>
                      </td>
                      <td style={tdStyle}>
                        <span style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 8px", borderRadius: 999, background: w.isActive ? "#dcfce7" : "#fee2e2", color: w.isActive ? "#166534" : "#991b1b" }}>
                          {w.isActive ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td style={{ ...tdStyle, textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: 6 }}>
                          <button type="button" onClick={() => openEditWarehouse(w)} style={secondaryBtnStyle} title="Edit warehouse">
                            <Pencil size={13} />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => requestToggleWarehouse(w)}
                            style={{
                              ...secondaryBtnStyle,
                              color: w.isActive ? "#b91c1c" : "#065f46",
                              borderColor: w.isActive ? "#fecaca" : "#a7f3d0",
                            }}
                            title={w.isActive ? "Deactivate warehouse" : "Activate warehouse"}
                          >
                            <Power size={13} />
                            <span>{w.isActive ? "Deactivate" : "Activate"}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredWarehouses.length === 0 && (
                  <tr>
                    <td colSpan={8} style={{ padding: 24, textAlign: "center", color: "#94a3b8" }}>No warehouses match your filter.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ── TAB 3: STOCK LEVELS ── */}
      {tab === "stock" && (
        <section style={cardStyle}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
            <div style={{ position: "relative", flex: "1 1 220px", maxWidth: 320 }}>
              <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
              <input value={stockSearch} onChange={(e) => setStockSearch(e.target.value)} placeholder="Search product or warehouse..." style={{ ...inputStyle, paddingLeft: 32 }} />
            </div>
            <select value={stockWhFilter} onChange={(e) => setStockWhFilter(e.target.value)} style={{ ...inputStyle, width: "auto" }}>
              <option value="ALL">All Warehouses</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>{w.name} ({w.code}){w.isActive ? "" : " [Inactive]"}</option>
              ))}
            </select>
            <select value={stockStatusFilter} onChange={(e) => setStockStatusFilter(e.target.value as any)} style={{ ...inputStyle, width: "auto" }}>
              <option value="ALL">All Statuses</option>
              <option value="out_of_stock">Out of Stock</option>
              <option value="critical">Critical</option>
              <option value="low">Low Stock</option>
              <option value="healthy">Healthy</option>
              <option value="overstock">Overstock</option>
            </select>
            <button type="button" onClick={exportStockLevelsCsv} style={secondaryBtnStyle}>
              <Download size={14} />
              <span>Export CSV</span>
            </button>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>
                  <th style={thStyle}>Warehouse</th>
                  <th style={thStyle}>Product (SKU)</th>
                  <th style={thStyle}>On-Hand</th>
                  <th style={thStyle}>Damaged</th>
                  <th style={thStyle}>Available (ATP)</th>
                  <th style={thStyle}>In Transit</th>
                  <th style={thStyle}>DOH</th>
                  <th style={thStyle}>Reorder (ROP)</th>
                  <th style={thStyle}>Max / Par</th>
                  <th style={thStyle}>Valuation (WAC)</th>
                  <th style={thStyle}>Status</th>
                  <th style={{ ...thStyle, textAlign: "right" }}>Levels</th>
                </tr>
              </thead>
              <tbody>
                {filteredStock.map((item) => {
                  const { record, warehouse, metrics } = item;
                  const b = STATUS_BADGE[metrics.status];
                  return (
                    <tr key={record.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={tdStyle}><strong>{warehouse?.code || "—"}</strong> <span style={{ color: "#64748b" }}>{warehouse?.name}</span></td>
                      <td style={{ ...tdStyle, fontWeight: 700, color: "#0f172a" }}>{record.productName}</td>
                      <td style={tdStyle}>{formatQty(record.onHandBottles, record.bottlesPerCase, unitMode)}</td>
                      <td style={{ ...tdStyle, color: record.damagedBottles > 0 ? "#dc2626" : "#64748b" }}>{formatQty(record.damagedBottles, record.bottlesPerCase, unitMode)}</td>
                      <td style={{ ...tdStyle, fontWeight: 700 }}>{formatQty(metrics.availableBottles, record.bottlesPerCase, unitMode)}</td>
                      <td style={tdStyle}>{metrics.inTransitBottles > 0 ? formatQty(metrics.inTransitBottles, record.bottlesPerCase, unitMode) : "—"}</td>
                      <td style={tdStyle}>{metrics.daysOfCover !== null ? `${metrics.daysOfCover}d` : "—"}</td>
                      <td style={tdStyle}>{formatQty(record.reorderPointBottles, record.bottlesPerCase, unitMode)}</td>
                      <td style={tdStyle}>{formatQty(record.maxStockBottles, record.bottlesPerCase, unitMode)}</td>
                      <td style={{ ...tdStyle, fontWeight: 700, color: "#065f46" }}>{formatNaira(metrics.stockValueWac)}</td>
                      <td style={tdStyle}>
                        <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: b.bg, color: b.color }}>{b.label}</span>
                      </td>
                      <td style={{ ...tdStyle, textAlign: "right" }}>
                        <button type="button" onClick={() => openReorderModal(item)} style={secondaryBtnStyle} title="Configure reorder & safety stock levels">
                          <SlidersHorizontal size={12} />
                          <span>Set</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {filteredStock.length === 0 && (
                  <tr>
                    <td colSpan={12} style={{ padding: 24, textAlign: "center", color: "#94a3b8" }}>
                      No stock records yet. Use <strong>Receive (GRN)</strong> to receive products into the Main Warehouse.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ── TAB 4: RECEIVE STOCK (GRN) ── */}
      {tab === "receive" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <section style={cardStyle}>
          <h2 style={sectionTitleStyle}>Receive Stock (GRN → Main Warehouse)</h2>
          <p style={sectionSubStyle}>Records incoming goods into an active warehouse, updates Weighted Average Cost (WAC), and logs optional batch/expiry for FEFO.</p>
          <form onSubmit={handleReceiveGRN} style={formGridStyle}>
            <Field label="Receiving Warehouse (Active)">
              <select value={grnWhId} onChange={(e) => setGrnWhId(e.target.value)} style={inputStyle}>
                {activeWarehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.name} ({w.code})</option>
                ))}
              </select>
            </Field>
            <Field label="Product (SKU)">
              <select value={grnProductId} onChange={(e) => setGrnProductId(e.target.value)} style={inputStyle}>
                {drinks.map((d) => (
                  <option key={d.id} value={d.id}>{d.name} ({d.bottles_per_case} btl/cs)</option>
                ))}
              </select>
            </Field>
            <Field label="Quantity">
              <input type="number" min="1" required value={grnQty} onChange={(e) => setGrnQty(e.target.value)} placeholder="e.g. 100" style={inputStyle} />
            </Field>
            <Field label="Unit">
              <select value={grnUnit} onChange={(e) => setGrnUnit(e.target.value as any)} style={inputStyle}>
                <option value="cases">Cases</option>
                <option value="bottles">Bottles</option>
              </select>
            </Field>
            <Field label={`Unit Cost (₦ per ${grnUnit === "cases" ? "case" : "bottle"})`}>
              <input type="number" min="0" step="0.01" value={grnUnitCost} onChange={(e) => setGrnUnitCost(e.target.value)} placeholder="0.00" style={inputStyle} />
            </Field>
            <Field label="Batch Number (Optional)">
              <input type="text" value={grnBatch} onChange={(e) => setGrnBatch(e.target.value)} placeholder="e.g. B-2026-12" style={inputStyle} />
            </Field>
            <Field label="Expiry Date (Optional)">
              <input type="date" value={grnExpiry} onChange={(e) => setGrnExpiry(e.target.value)} style={inputStyle} />
            </Field>
            <Field label="Supplier / Note">
              <input type="text" value={grnReason} onChange={(e) => setGrnReason(e.target.value)} placeholder="e.g. Factory delivery note #441" style={inputStyle} />
            </Field>
            {(() => {
              const p = drinkMap.get(grnProductId);
              const q = Number(grnQty || 0);
              if (!p) return null;
              const bpc = Math.max(1, Number(p.bottles_per_case) || 12);
              const totalBtl = toBaseBottles(q, grnUnit, bpc);
              const totalCost = q * Number(grnUnitCost || 0);
              return (
                <div
                  style={{
                    gridColumn: "1 / -1",
                    padding: "10px 12px",
                    borderRadius: 10,
                    background: bpc === 1 && grnUnit === "cases" ? "#fffbeb" : "#f0fdf4",
                    border: `1px solid ${bpc === 1 && grnUnit === "cases" ? "#fde68a" : "#bbf7d0"}`,
                    fontSize: 12.5,
                    color: bpc === 1 && grnUnit === "cases" ? "#92400e" : "#065f46",
                  }}
                >
                  <div>
                    Conversion: <strong>1 case = {bpc} bottle{bpc === 1 ? "" : "s"}</strong>
                    {q > 0 && (
                      <>
                        {" "}• Adding <strong>{totalBtl.toLocaleString()} bottles</strong>
                        {totalCost > 0 ? ` • Total Cost: ${formatNaira(totalCost)}` : ""}
                      </>
                    )}
                  </div>
                  {bpc === 1 && grnUnit === "cases" && (
                    <div style={{ marginTop: 4, fontSize: 11.5 }}>
                      ⚠️ <strong>{p.name}</strong> is configured with <strong>1 bottle per case</strong> in{" "}
                      <strong>Settings → Drinks &amp; Products</strong>. Update it there if a case contains multiple bottles (e.g. 6 or 12).
                    </div>
                  )}
                </div>
              );
            })()}
            <div style={{ gridColumn: "1 / -1" }}>
              <button type="submit" disabled={submitting} style={primaryBtnStyle}>
                {submitting ? <Loader2 size={15} className="animate-spin" /> : <PackageCheck size={15} />}
                <span>Receive Into Warehouse</span>
              </button>
            </div>
          </form>
        </section>

        {/* GRN Summary KPIs */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14 }}>
          <KpiCard
            label="Total GRN Receipts"
            value={grnHistorySummary.totalCount.toLocaleString()}
            sub={`${grnHistorySummary.batchCount} with batch / expiry info`}
          />
          <KpiCard
            label="Total Qty Received"
            value={`${grnHistorySummary.totalBottles.toLocaleString()} btl`}
            sub="Cumulative stock received"
          />
          <KpiCard
            label="Total Purchase Cost"
            value={formatNaira(grnHistorySummary.totalCost)}
            sub="Sum of GRN unit costs"
          />
        </div>

        {/* GRN History List */}
        <section style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
            <div>
              <h2 style={sectionTitleStyle}>Goods Receipt (GRN) History</h2>
              <p style={{ ...sectionSubStyle, marginBottom: 0 }}>
                All supplier deliveries received into warehouses with batch, expiry, and cost audit trail.
              </p>
            </div>
            <button type="button" onClick={exportGrnCsv} style={secondaryBtnStyle}>
              <Download size={14} />
              <span>Export CSV</span>
            </button>
          </div>

          <div style={{ position: "relative", maxWidth: 340, marginBottom: 14 }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
            <input
              value={grnListSearch}
              onChange={(e) => setGrnListSearch(e.target.value)}
              placeholder="Search ref, product, warehouse, batch, note..."
              style={{ ...inputStyle, paddingLeft: 32 }}
            />
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>
                  <th style={thStyle}>Reference</th>
                  <th style={thStyle}>Date</th>
                  <th style={thStyle}>Warehouse</th>
                  <th style={thStyle}>Product</th>
                  <th style={thStyle}>Quantity</th>
                  <th style={thStyle}>Unit Cost</th>
                  <th style={thStyle}>Total Cost</th>
                  <th style={thStyle}>Batch / Expiry</th>
                  <th style={thStyle}>Supplier / Note</th>
                  <th style={thStyle}>By</th>
                </tr>
              </thead>
              <tbody>
                {grnHistorySummary.filtered.map((m) => {
                  const qty = Math.max(0, m.quantityBottles || 0);
                  const dst = whMap.get(m.destinationWarehouseId || "");
                  return (
                    <tr key={m.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ ...tdStyle, fontWeight: 700, color: "#0f172a" }}>{m.referenceNo}</td>
                      <td style={tdStyle}>{new Date(m.createdAt).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}</td>
                      <td style={tdStyle}><strong>{dst?.code || "WH"}</strong> <span style={{ color: "#64748b" }}>{dst?.name}</span></td>
                      <td style={{ ...tdStyle, fontWeight: 600 }}>{m.productName}</td>
                      <td style={{ ...tdStyle, fontWeight: 700, color: "#065f46" }}>+{formatQty(qty, m.bottlesPerCase, unitMode)}</td>
                      <td style={tdStyle}>{formatNaira(m.unitCost)}/btl</td>
                      <td style={{ ...tdStyle, fontWeight: 700 }}>{formatNaira(qty * Number(m.unitCost || 0))}</td>
                      <td style={tdStyle}>
                        <div>{m.batchNumber || "—"}</div>
                        {m.expiryDate && <div style={{ fontSize: 11, color: "#b45309" }}>Exp: {m.expiryDate}</div>}
                      </td>
                      <td style={{ ...tdStyle, maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis" }}>{m.reason || "—"}</td>
                      <td style={tdStyle}>{m.createdByName || "—"}</td>
                    </tr>
                  );
                })}
                {grnHistorySummary.filtered.length === 0 && (
                  <tr>
                    <td colSpan={10} style={{ padding: 24, textAlign: "center", color: "#94a3b8" }}>
                      No GRN receipts recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        </div>
      )}

      {/* ── TAB 5: TRANSFERS ── */}
      {tab === "transfers" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16 }}>
          <section style={cardStyle}>
            <h2 style={sectionTitleStyle}>Dispatch Stock Transfer</h2>
            <p style={sectionSubStyle}>Move stock between active warehouses (e.g. Main → Port Harcourt, Abuja, Lagos Mainland).</p>
            <form onSubmit={handleTransferDispatch} style={formGridStyle}>
              <Field label="Source Warehouse (Active)">
                <select value={trfSourceId} onChange={(e) => setTrfSourceId(e.target.value)} style={inputStyle}>
                  {activeWarehouses.map((w) => (
                    <option key={w.id} value={w.id}>{w.name} ({w.code})</option>
                  ))}
                </select>
              </Field>
              <Field label="Destination Warehouse (Active)">
                <select value={trfDestId} onChange={(e) => setTrfDestId(e.target.value)} style={inputStyle}>
                  {activeWarehouses.map((w) => (
                    <option key={w.id} value={w.id}>{w.name} ({w.code})</option>
                  ))}
                </select>
              </Field>
              <Field label="Product (SKU)">
                <select value={trfProductId} onChange={(e) => setTrfProductId(e.target.value)} style={inputStyle}>
                  {drinks.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Quantity">
                <div style={{ display: "flex", gap: 6 }}>
                  <input type="number" min="1" required value={trfQty} onChange={(e) => setTrfQty(e.target.value)} placeholder="Qty" style={inputStyle} />
                  <select value={trfUnit} onChange={(e) => setTrfUnit(e.target.value as any)} style={{ ...inputStyle, width: 100 }}>
                    <option value="cases">Cases</option>
                    <option value="bottles">Bottles</option>
                  </select>
                </div>
                {trfProduct && (
                  <div style={{ marginTop: 4, fontSize: 11.5, fontWeight: 600, color: trfInsufficient ? "#b91c1c" : "#065f46" }}>
                    Available (ATP): {formatQty(trfSourceAvail, trfProduct.bottles_per_case, unitMode)}
                    {trfInsufficient ? " — Insufficient stock!" : ""}
                  </div>
                )}
              </Field>
              {/* Source & Destination Current Stock Snapshot */}
              {trfProduct && (() => {
                const bpc = Math.max(1, Number(trfProduct.bottles_per_case) || 12);
                const srcWh = whMap.get(trfSourceId);
                const dstWh = whMap.get(trfDestId);
                const dstRec = findStockRecord(trfDestId, trfProduct.id);
                const dstAvail = Math.max(
                  0,
                  (dstRec?.onHandBottles || 0) -
                    (dstRec?.reservedBottles || 0) -
                    (dstRec?.damagedBottles || 0)
                );
                const afterTransfer = trfSourceAvail - trfRequestedBottles;
                return (
                  <div
                    style={{
                      gridColumn: "1 / -1",
                      padding: "12px 14px",
                      borderRadius: 11,
                      background: trfInsufficient ? "#fef2f2" : "#f0fdf4",
                      border: `1px solid ${trfInsufficient ? "#fecaca" : "#bbf7d0"}`,
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                      gap: 10,
                      fontSize: 12,
                    }}
                  >
                    <div>
                      <div style={{ color: "#64748b", fontWeight: 600 }}>
                        {srcWh?.code || "Source"} Current Stock
                      </div>
                      <div style={{ fontSize: 16, fontWeight: 800, color: "#0f172a", marginTop: 2 }}>
                        {formatCasesAndBottles(trfSourceStock?.onHandBottles || 0, bpc)}
                      </div>
                      <div style={{ fontSize: 11, color: "#64748b" }}>
                        {(trfSourceStock?.onHandBottles || 0).toLocaleString()} btl on-hand •{" "}
                        {trfSourceAvail.toLocaleString()} btl avail
                      </div>
                    </div>

                    <div>
                      <div style={{ color: "#64748b", fontWeight: 600 }}>
                        {dstWh?.code || "Dest."} Current Stock
                      </div>
                      <div style={{ fontSize: 16, fontWeight: 800, color: "#0f172a", marginTop: 2 }}>
                        {formatCasesAndBottles(dstAvail, bpc)}
                      </div>
                      <div style={{ fontSize: 11, color: "#64748b" }}>
                        {dstAvail.toLocaleString()} btl available
                      </div>
                    </div>

                    {trfRequestedBottles > 0 && (
                      <div>
                        <div style={{ color: "#64748b", fontWeight: 600 }}>
                          {srcWh?.code || "Source"} After Transfer
                        </div>
                        <div
                          style={{
                            fontSize: 16,
                            fontWeight: 800,
                            color: trfInsufficient ? "#b91c1c" : "#065f46",
                            marginTop: 2,
                          }}
                        >
                          {formatCasesAndBottles(afterTransfer, bpc)}
                        </div>
                        <div style={{ fontSize: 11, color: trfInsufficient ? "#b91c1c" : "#64748b" }}>
                          {trfInsufficient
                            ? "Exceeds available stock!"
                            : `${afterTransfer.toLocaleString()} btl remaining`}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              <div style={{ gridColumn: "1 / -1" }}>
                <Field label="Waybill / Transfer Note">
                  <input type="text" value={trfReason} onChange={(e) => setTrfReason(e.target.value)} placeholder="e.g. Truck #LG-445, weekly replenishment" style={inputStyle} />
                </Field>
              </div>
              <div style={{ gridColumn: "1 / -1" }}>
                <button type="submit" disabled={submitting || trfInsufficient} style={{ ...primaryBtnStyle, opacity: submitting || trfInsufficient ? 0.6 : 1 }}>
                  <Truck size={15} />
                  <span>Dispatch Transfer</span>
                </button>
              </div>
            </form>
          </section>

          <section style={cardStyle}>
            <h2 style={sectionTitleStyle}>In-Transit Shipments ({inTransitTransfers.length})</h2>
            <p style={sectionSubStyle}>Confirm receipt and log any damaged-in-transit bottles upon arrival.</p>
            {inTransitTransfers.length === 0 ? (
              <p style={{ fontSize: 13, color: "#64748b", marginTop: 12 }}>No shipments currently in transit.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12 }}>
                {inTransitTransfers.map((m) => (
                  <div key={m.id} style={{ border: "1px solid #bae6fd", background: "#f0f9ff", borderRadius: 10, padding: 12, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a" }}>{m.referenceNo} • {m.productName}</div>
                      <div style={{ fontSize: 11.5, color: "#475569" }}>
                        {whMap.get(m.sourceWarehouseId || "")?.code || "SRC"} → {whMap.get(m.destinationWarehouseId || "")?.code || "DEST"} • {formatQty(Math.abs(m.quantityBottles), m.bottlesPerCase, unitMode)}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <button
                        type="button"
                        onClick={() =>
                          printWaybillNote({
                            movement: m,
                            sourceWarehouse: whMap.get(m.sourceWarehouseId || "") || null,
                            destinationWarehouse: whMap.get(m.destinationWarehouseId || "") || null,
                          })
                        }
                        style={{ ...secondaryBtnStyle, padding: "6px 9px" }}
                        title="Print Waybill"
                      >
                        <Printer size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => openConfirmReceiptModal(m)}
                        style={{ ...primaryBtnStyle, padding: "7px 12px", fontSize: 12 }}
                      >
                        <CheckCircle2 size={14} />
                        <span>Confirm Received</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Transfers Summary KPIs */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14 }}>
          <KpiCard
            label="Total Transfers"
            value={transfersSummary.totalCount.toLocaleString()}
            sub={`${transfersSummary.totalBottles.toLocaleString()} btl • ${formatNaira(transfersSummary.totalValue)}`}
          />
          <KpiCard
            label="In Transit"
            value={transfersSummary.inTransitCount.toLocaleString()}
            sub={`${transfersSummary.inTransitBottles.toLocaleString()} btl awaiting confirmation`}
          />
          <KpiCard
            label="Completed / Received"
            value={transfersSummary.completedCount.toLocaleString()}
            sub={`${transfersSummary.completedBottles.toLocaleString()} btl delivered to hubs`}
          />
        </div>

        {/* Warehouse Transfers Summary List */}
        <section style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
            <div>
              <h2 style={sectionTitleStyle}>Warehouse Transfers Summary List</h2>
              <p style={{ ...sectionSubStyle, marginBottom: 0 }}>
                History of all inter-warehouse stock dispatches, transit status, and waybill notes.
              </p>
            </div>
            <button type="button" onClick={exportTransfersCsv} style={secondaryBtnStyle}>
              <Download size={14} />
              <span>Export CSV</span>
            </button>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
            <div style={{ position: "relative", flex: "1 1 220px", maxWidth: 320 }}>
              <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
              <input
                value={trfListSearch}
                onChange={(e) => setTrfListSearch(e.target.value)}
                placeholder="Search ref, product, warehouse, waybill..."
                style={{ ...inputStyle, paddingLeft: 32 }}
              />
            </div>
            <select
              value={trfListStatusFilter}
              onChange={(e) => setTrfListStatusFilter(e.target.value as any)}
              style={{ ...inputStyle, width: "auto" }}
            >
              <option value="ALL">All Statuses ({transfersSummary.totalCount})</option>
              <option value="in_transit">In Transit ({transfersSummary.inTransitCount})</option>
              <option value="completed">Completed ({transfersSummary.completedCount})</option>
            </select>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>
                  <th style={thStyle}>Reference</th>
                  <th style={thStyle}>Date</th>
                  <th style={thStyle}>Route</th>
                  <th style={thStyle}>Product</th>
                  <th style={thStyle}>Quantity</th>
                  <th style={thStyle}>Value (WAC)</th>
                  <th style={thStyle}>Status</th>
                  <th style={thStyle}>Note / Waybill</th>
                  <th style={thStyle}>By</th>
                  <th style={{ ...thStyle, textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {transfersSummary.filtered.map((m) => {
                  const qty = Math.abs(m.quantityBottles || 0);
                  const isInTransit = m.status === "in_transit";
                  const src = whMap.get(m.sourceWarehouseId || "");
                  const dst = whMap.get(m.destinationWarehouseId || "");
                  return (
                    <tr key={m.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ ...tdStyle, fontWeight: 700, color: "#0f172a" }}>{m.referenceNo}</td>
                      <td style={tdStyle}>{new Date(m.createdAt).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}</td>
                      <td style={tdStyle}>
                        <strong>{src?.code || "SRC"}</strong> → <strong>{dst?.code || "DEST"}</strong>
                        <div style={{ fontSize: 11, color: "#64748b" }}>{dst?.name || "—"}</div>
                      </td>
                      <td style={{ ...tdStyle, fontWeight: 600 }}>{m.productName}</td>
                      <td style={{ ...tdStyle, fontWeight: 700 }}>{formatQty(qty, m.bottlesPerCase, unitMode)}</td>
                      <td style={{ ...tdStyle, fontWeight: 600, color: "#065f46" }}>{formatNaira(qty * Number(m.unitCost || 0))}</td>
                      <td style={tdStyle}>
                        <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: isInTransit ? "#e0f2fe" : "#dcfce7", color: isInTransit ? "#0369a1" : "#166534" }}>
                          {isInTransit ? "In Transit" : "Completed"}
                        </span>
                      </td>
                      <td style={{ ...tdStyle, maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis" }}>{m.reason || "—"}</td>
                      <td style={tdStyle}>{m.createdByName || "—"}</td>
                      <td style={{ ...tdStyle, textAlign: "right" }}>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <button
                            type="button"
                            onClick={() =>
                              printWaybillNote({
                                movement: m,
                                sourceWarehouse: src || null,
                                destinationWarehouse: dst || null,
                              })
                            }
                            style={{ ...secondaryBtnStyle, padding: "5px 8px" }}
                            title="Print Waybill"
                          >
                            <Printer size={12} />
                          </button>
                          {isInTransit ? (
                            <button
                              type="button"
                              onClick={() => openConfirmReceiptModal(m)}
                              style={{ ...primaryBtnStyle, padding: "5px 10px", fontSize: 11.5 }}
                            >
                              <CheckCircle2 size={12} />
                              <span>Confirm</span>
                            </button>
                          ) : (
                            <span style={{ fontSize: 11.5, color: "#94a3b8" }}>Received</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {transfersSummary.filtered.length === 0 && (
                  <tr>
                    <td colSpan={10} style={{ padding: 24, textAlign: "center", color: "#94a3b8" }}>
                      No warehouse transfers recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        </div>
      )}

      {/* ── TAB 6: OUTLET ORDERS ── */}
      {tab === "orders" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <section style={cardStyle}>
            <h2 style={sectionTitleStyle}>Outlet Orders &amp; Fulfillment</h2>
            <p style={sectionSubStyle}>
              <strong>Modern Trade (MT)</strong> outlets automatically route to the <strong>Main Company Warehouse</strong>. Standard outlets route to their matching active <strong>Regional Warehouse</strong>.
            </p>
            <form onSubmit={handleOutletDispatch} style={formGridStyle}>
              <div style={{ gridColumn: "1 / -1" }}>
                <Field label="Target Outlet (Searchable)">
                  <SearchableSelect
                    value={ordOutletId}
                    onChange={setOrdOutletId}
                    options={outletOptions}
                    placeholder="Search outlet name, region, or Modern Trade..."
                    searchPlaceholder="Type to filter outlets..."
                    allOptionValue=""
                    icon={<Store size={15} />}
                    ariaLabel="Target outlet"
                  />
                </Field>
                {selectedOrderOutlet && (
                  <div style={{ marginTop: 6, fontSize: 12, fontWeight: 700, color: isSelectedOutletMT ? "#7c3aed" : "#065f46" }}>
                    {isSelectedOutletMT
                      ? "Modern Trade outlet — routed directly to Main Company Warehouse."
                      : "Standard outlet — routed to matching Regional Warehouse."}
                  </div>
                )}
              </div>
              <Field label="Fulfillment Warehouse (Active)">
                <select value={ordSourceWhId} onChange={(e) => setOrdSourceWhId(e.target.value)} style={inputStyle}>
                  {activeWarehouses.map((w) => (
                    <option key={w.id} value={w.id}>{w.name} ({w.code})</option>
                  ))}
                </select>
              </Field>
              <Field label="Product (SKU)">
                <select value={ordProductId} onChange={(e) => setOrdProductId(e.target.value)} style={inputStyle}>
                  {drinks.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Quantity">
                <input type="number" min="1" required value={ordQty} onChange={(e) => setOrdQty(e.target.value)} placeholder="Qty" style={inputStyle} />
                {ordProduct && (
                  <div style={{ marginTop: 4, fontSize: 11.5, fontWeight: 600, color: ordInsufficient ? "#b91c1c" : "#065f46" }}>
                    Available (ATP): {formatQty(ordSourceAvail, ordProduct.bottles_per_case, unitMode)}
                    {ordInsufficient ? " — Insufficient stock!" : ""}
                  </div>
                )}
              </Field>
              <Field label="Unit">
                <select value={ordUnit} onChange={(e) => setOrdUnit(e.target.value as any)} style={inputStyle}>
                  <option value="cases">Cases</option>
                  <option value="bottles">Bottles</option>
                </select>
              </Field>
              <div style={{ gridColumn: "1 / -1" }}>
                <Field label="Order Reference / Note">
                  <input type="text" value={ordReason} onChange={(e) => setOrdReason(e.target.value)} placeholder="e.g. PO-8821" style={inputStyle} />
                </Field>
              </div>
              <div style={{ gridColumn: "1 / -1", padding: "10px 12px", borderRadius: 10, background: "#f8fafc", border: "1px solid #e2e8f0" }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 700, color: "#0f172a", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={ordSendEmail}
                    onChange={(e) => setOrdSendEmail(e.target.checked)}
                  />
                  <Mail size={14} color="#059669" />
                  <span>Also email dispatch notice immediately</span>
                </label>
                {ordSendEmail && (
                  <div style={{ ...formGridStyle, marginTop: 10 }}>
                    <Field label="Recipient Email *">
                      <input
                        type="email"
                        required={ordSendEmail}
                        value={ordEmailTo}
                        onChange={(e) => setOrdEmailTo(e.target.value)}
                        placeholder="outlet@example.com"
                        style={inputStyle}
                      />
                    </Field>
                    <Field label="CC Email (Optional)">
                      <input
                        type="email"
                        value={ordEmailCc}
                        onChange={(e) => setOrdEmailCc(e.target.value)}
                        placeholder="manager@company.com"
                        style={inputStyle}
                      />
                    </Field>
                  </div>
                )}
              </div>
              <div style={{ gridColumn: "1 / -1" }}>
                <button type="submit" disabled={submitting || ordInsufficient} style={{ ...primaryBtnStyle, opacity: submitting || ordInsufficient ? 0.6 : 1 }}>
                  <PackageCheck size={15} />
                  <span>{isSelectedOutletMT ? "Dispatch Direct MT Order" : "Dispatch Regional Order"}</span>
                </button>
              </div>
            </form>
          </section>

          {/* Outlet Orders Summary KPIs */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14 }}>
            <KpiCard
              label="Total Outlet Orders"
              value={outletOrdersSummary.totalCount.toLocaleString()}
              sub={`${outletOrdersSummary.totalBottles.toLocaleString()} btl • ${formatNaira(outletOrdersSummary.totalValue)}`}
            />
            <KpiCard
              label="Modern Trade Direct"
              value={outletOrdersSummary.mtCount.toLocaleString()}
              sub={`${outletOrdersSummary.mtBottles.toLocaleString()} btl • ${formatNaira(outletOrdersSummary.mtValue)}`}
            />
            <KpiCard
              label="Regional Dispatches"
              value={outletOrdersSummary.regCount.toLocaleString()}
              sub={`${outletOrdersSummary.regBottles.toLocaleString()} btl • ${formatNaira(outletOrdersSummary.regValue)}`}
            />
          </div>

          {/* Outlet Orders Summary List */}
          <section style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
              <div>
                <h2 style={sectionTitleStyle}>Outlet Orders Summary List</h2>
                <p style={{ ...sectionSubStyle, marginBottom: 0 }}>
                  All dispatched Modern Trade direct orders and regional warehouse outlet deliveries.
                </p>
              </div>
              <button type="button" onClick={exportOutletOrdersCsv} style={secondaryBtnStyle}>
                <Download size={14} />
                <span>Export CSV</span>
              </button>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
              <div style={{ position: "relative", flex: "1 1 220px", maxWidth: 320 }}>
                <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
                <input
                  value={ordListSearch}
                  onChange={(e) => setOrdListSearch(e.target.value)}
                  placeholder="Search outlet, product, ref, warehouse..."
                  style={{ ...inputStyle, paddingLeft: 32 }}
                />
              </div>
              <select
                value={ordListTypeFilter}
                onChange={(e) => setOrdListTypeFilter(e.target.value as any)}
                style={{ ...inputStyle, width: "auto" }}
              >
                <option value="ALL">All Channels ({outletOrdersSummary.totalCount})</option>
                <option value="mt_direct_order">Modern Trade Direct ({outletOrdersSummary.mtCount})</option>
                <option value="regional_dispatch">Regional Dispatch ({outletOrdersSummary.regCount})</option>
              </select>
            </div>

            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>
                    <th style={thStyle}>Reference</th>
                    <th style={thStyle}>Date</th>
                    <th style={thStyle}>Channel</th>
                    <th style={thStyle}>Route (WH → Outlet)</th>
                    <th style={thStyle}>Product</th>
                    <th style={thStyle}>Quantity</th>
                    <th style={thStyle}>Value (WAC)</th>
                    <th style={thStyle}>By</th>
                    <th style={{ ...thStyle, textAlign: "right" }}>Email</th>
                  </tr>
                </thead>
                <tbody>
                  {outletOrdersSummary.filtered.map((m) => {
                    const isMt = m.movementType === "mt_direct_order";
                    const qty = Math.abs(m.quantityBottles || 0);
                    const sentTo = m.emailSentTo || (sentEmailMap[m.id] || sentEmailMap[m.referenceNo])?.to;
                    const sentInfo = sentTo ? { to: sentTo } : null;
                    return (
                      <tr key={m.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                        <td style={{ ...tdStyle, fontWeight: 700, color: "#0f172a" }}>{m.referenceNo}</td>
                        <td style={tdStyle}>{new Date(m.createdAt).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}</td>
                        <td style={tdStyle}>
                          <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: isMt ? "#ede9fe" : "#dcfce7", color: isMt ? "#6d28d9" : "#166534" }}>
                            {isMt ? "MT Direct" : "Regional"}
                          </span>
                        </td>
                        <td style={tdStyle}>
                          <strong>{whMap.get(m.sourceWarehouseId || "")?.code || "WH"}</strong> → {m.outletName || "—"}
                        </td>
                        <td style={tdStyle}>{m.productName}</td>
                        <td style={{ ...tdStyle, fontWeight: 700 }}>{formatQty(qty, m.bottlesPerCase, unitMode)}</td>
                        <td style={{ ...tdStyle, fontWeight: 600, color: "#065f46" }}>{formatNaira(qty * Number(m.unitCost || 0))}</td>
                        <td style={tdStyle}>{m.createdByName || "—"}</td>
                        <td style={{ ...tdStyle, textAlign: "right" }}>
                          <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                            <button
                              type="button"
                              onClick={() => {
                                const matchedOutlet = outlets.find(
                                  (o) =>
                                    (m.outletId && o.id === m.outletId) ||
                                    (m.outletName && o.name === m.outletName)
                                );
                                printWaybillNote({
                                  movement: m,
                                  sourceWarehouse: whMap.get(m.sourceWarehouseId || "") || null,
                                  outlet: matchedOutlet || null,
                                });
                              }}
                              style={{ ...secondaryBtnStyle, padding: "5px 8px" }}
                              title="Print Dispatch Note / Waybill"
                            >
                              <Printer size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEmailOrderModal(m)}
                              style={{
                                ...secondaryBtnStyle,
                                color: sentInfo ? "#065f46" : "#0369a1",
                                borderColor: sentInfo ? "#a7f3d0" : "#bae6fd",
                                background: sentInfo ? "#f0fdf4" : "#f0f9ff",
                              }}
                              title={sentInfo ? `Sent to ${sentInfo.to}` : "Email dispatch notice"}
                            >
                              <Mail size={12} />
                              <span>{sentInfo ? "Resend" : "Email"}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {outletOrdersSummary.filtered.length === 0 && (
                    <tr>
                      <td colSpan={9} style={{ padding: 24, textAlign: "center", color: "#94a3b8" }}>
                        No outlet orders dispatched yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* ── TAB 7: STOCKTAKE & ADJUSTMENTS ── */}
      {tab === "adjustments" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <section style={cardStyle}>
          <h2 style={sectionTitleStyle}>Stocktake, Damage &amp; Manual Adjustments</h2>
          <p style={sectionSubStyle}>Reconcile physical counts, write off damaged/expired bottles, or apply audited adjustments.</p>
          <form onSubmit={handleAdjustment} style={formGridStyle}>
            <Field label="Warehouse">
              <select value={adjWhId} onChange={(e) => setAdjWhId(e.target.value)} style={inputStyle}>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.name} ({w.code})</option>
                ))}
              </select>
            </Field>
            <Field label="Product (SKU)">
              <select value={adjProductId} onChange={(e) => setAdjProductId(e.target.value)} style={inputStyle}>
                {drinks.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Adjustment Type">
              <select value={adjMode} onChange={(e) => setAdjMode(e.target.value as any)} style={inputStyle}>
                <option value="stocktake">Physical Stocktake Count</option>
                <option value="damage">Mark Damaged / Breakage</option>
                <option value="dispose_damaged">Dispose Damaged Stock</option>
                <option value="adjustment">Manual Delta (+/-)</option>
              </select>
            </Field>
            <Field label={adjMode === "stocktake" ? "Counted Quantity" : adjMode === "damage" ? "Damaged Quantity" : adjMode === "dispose_damaged" ? "Disposed Quantity" : "Delta (+/-)"}>
              <div style={{ display: "flex", gap: 6 }}>
                <input type="number" required value={adjQty} onChange={(e) => setAdjQty(e.target.value)} placeholder="e.g. 10" style={inputStyle} />
                <select value={adjUnit} onChange={(e) => setAdjUnit(e.target.value as any)} style={{ ...inputStyle, width: 100 }}>
                  <option value="bottles">Bottles</option>
                  <option value="cases">Cases</option>
                </select>
              </div>
            </Field>

            {/* Live Variance Preview */}
            <div style={{ gridColumn: "1 / -1", padding: "10px 12px", borderRadius: 10, background: "#f8fafc", border: "1px solid #e2e8f0", fontSize: 12.5, display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center" }}>
              <span>System On-Hand: <strong>{adjCurrentOnHand.toLocaleString()} btl</strong></span>
              <span>Damaged: <strong style={{ color: adjCurrentDamaged > 0 ? "#dc2626" : "#64748b" }}>{adjCurrentDamaged.toLocaleString()} btl</strong></span>
              {adjPreviewVariance !== null && (
                <>
                  <span>
                    Variance:{" "}
                    <strong style={{ color: adjPreviewVariance === 0 ? "#065f46" : adjPreviewVariance < 0 ? "#b91c1c" : "#0369a1" }}>
                      {adjPreviewVariance >= 0 ? "+" : ""}{adjPreviewVariance.toLocaleString()} btl
                    </strong>
                  </span>
                  <span>
                    Value Impact:{" "}
                    <strong>{formatNaira(adjPreviewVariance * Number(adjCurrentStock?.avgUnitCost || 0))}</strong>
                  </span>
                </>
              )}
            </div>

            <div style={{ gridColumn: "1 / -1" }}>
              <Field label="Mandatory Reason">
                <input type="text" required value={adjReason} onChange={(e) => setAdjReason(e.target.value)} placeholder="e.g. Monthly cycle count / broken pallet during offloading" style={inputStyle} />
              </Field>
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <button type="submit" disabled={submitting} style={primaryBtnStyle}>
                <ClipboardCheck size={15} />
                <span>Record Audited Adjustment</span>
              </button>
            </div>
          </form>
        </section>

        {/* Adjustment History KPIs */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14 }}>
          <KpiCard
            label="Total Adjustments"
            value={adjustmentsHistorySummary.totalCount.toLocaleString()}
            sub={`${adjustmentsHistorySummary.stocktakeCount} stocktakes • ${adjustmentsHistorySummary.damageCount} damage entries`}
          />
          <KpiCard
            label="Net Variance (Bottles)"
            value={`${adjustmentsHistorySummary.netVarianceBottles >= 0 ? "+" : ""}${adjustmentsHistorySummary.netVarianceBottles.toLocaleString()} btl`}
            sub="Combined count & damage delta"
          />
          <KpiCard
            label="Net Value Impact"
            value={`${adjustmentsHistorySummary.netVarianceValue >= 0 ? "+" : ""}${formatNaira(adjustmentsHistorySummary.netVarianceValue)}`}
            sub="Valued at unit WAC"
          />
        </div>

        {/* Adjustment History List */}
        <section style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
            <div>
              <h2 style={sectionTitleStyle}>Stocktake, Damage &amp; Adjustment History</h2>
              <p style={{ ...sectionSubStyle, marginBottom: 0 }}>
                Complete audit trail of physical counts, transit shortages, breakage write-offs, and disposals.
              </p>
            </div>
            <button type="button" onClick={exportAdjustmentsCsv} style={secondaryBtnStyle}>
              <Download size={14} />
              <span>Export CSV</span>
            </button>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
            <div style={{ position: "relative", flex: "1 1 220px", maxWidth: 320 }}>
              <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
              <input
                value={adjListSearch}
                onChange={(e) => setAdjListSearch(e.target.value)}
                placeholder="Search ref, product, warehouse, reason..."
                style={{ ...inputStyle, paddingLeft: 32 }}
              />
            </div>
            <select
              value={adjListTypeFilter}
              onChange={(e) => setAdjListTypeFilter(e.target.value as any)}
              style={{ ...inputStyle, width: "auto" }}
            >
              <option value="ALL">All Types ({adjustmentsHistorySummary.totalCount})</option>
              <option value="stocktake_variance">Stocktake / Shortage ({adjustmentsHistorySummary.stocktakeCount})</option>
              <option value="damage_writeoff">Damage / Disposal ({adjustmentsHistorySummary.damageCount})</option>
              <option value="adjustment">Manual Adjustment</option>
            </select>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>
                  <th style={thStyle}>Reference</th>
                  <th style={thStyle}>Date</th>
                  <th style={thStyle}>Warehouse</th>
                  <th style={thStyle}>Type</th>
                  <th style={thStyle}>Product</th>
                  <th style={thStyle}>Variance</th>
                  <th style={thStyle}>Value Impact</th>
                  <th style={thStyle}>Reason</th>
                  <th style={thStyle}>By</th>
                </tr>
              </thead>
              <tbody>
                {adjustmentsHistorySummary.filtered.map((m) => {
                  const wh = whMap.get(m.sourceWarehouseId || "");
                  const isDmg = m.movementType === "damage_writeoff";
                  const isStk = m.movementType === "stocktake_variance";
                  const val = Number(m.quantityBottles || 0) * Number(m.unitCost || 0);
                  return (
                    <tr key={m.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ ...tdStyle, fontWeight: 700, color: "#0f172a" }}>{m.referenceNo}</td>
                      <td style={tdStyle}>{new Date(m.createdAt).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}</td>
                      <td style={tdStyle}><strong>{wh?.code || "WH"}</strong></td>
                      <td style={tdStyle}>
                        <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: isDmg ? "#fee2e2" : isStk ? "#fef9c3" : "#e0f2fe", color: isDmg ? "#991b1b" : isStk ? "#854d0e" : "#075985" }}>
                          {MOVEMENT_LABEL[m.movementType]}
                        </span>
                      </td>
                      <td style={{ ...tdStyle, fontWeight: 600 }}>{m.productName}</td>
                      <td style={{ ...tdStyle, fontWeight: 700, color: m.quantityBottles >= 0 ? "#065f46" : "#b91c1c" }}>
                        {m.quantityBottles >= 0 ? "+" : ""}{formatQty(m.quantityBottles, m.bottlesPerCase, unitMode)}
                      </td>
                      <td style={{ ...tdStyle, fontWeight: 600, color: val >= 0 ? "#065f46" : "#b91c1c" }}>
                        {val >= 0 ? "+" : ""}{formatNaira(val)}
                      </td>
                      <td style={{ ...tdStyle, maxWidth: 230, overflow: "hidden", textOverflow: "ellipsis" }}>{m.reason || "—"}</td>
                      <td style={tdStyle}>{m.createdByName || "—"}</td>
                    </tr>
                  );
                })}
                {adjustmentsHistorySummary.filtered.length === 0 && (
                  <tr>
                    <td colSpan={9} style={{ padding: 24, textAlign: "center", color: "#94a3b8" }}>
                      No stocktake, damage, or adjustment entries yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        </div>
      )}

      {/* ── TAB 8: FINANCIAL SUMMARY (COGS / Gross Profit & Cash Recovery) ── */}
      {tab === "financial" && (
        <FinancialSummaryTab
          warehouses={warehouses}
          stock={stock}
          movements={movements}
          sales={sales}
          drinks={drinks}
          unitMode={unitMode}
        />
      )}

      {/* ── TAB 9: MOVEMENTS LEDGER ── */}
      {tab === "ledger" && (
        <section style={cardStyle}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 10, marginBottom: 14 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, flex: 1 }}>
              <input value={ledgerSearch} onChange={(e) => setLedgerSearch(e.target.value)} placeholder="Search ref, product, outlet, batch..." style={{ ...inputStyle, maxWidth: 240 }} />
              <select value={ledgerTypeFilter} onChange={(e) => setLedgerTypeFilter(e.target.value)} style={{ ...inputStyle, width: "auto" }}>
                <option value="ALL">All Movements</option>
                {Object.entries(MOVEMENT_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
              <input type="date" value={ledgerDateFrom} onChange={(e) => setLedgerDateFrom(e.target.value)} style={{ ...inputStyle, width: "auto" }} aria-label="From date" />
              <input type="date" value={ledgerDateTo} onChange={(e) => setLedgerDateTo(e.target.value)} style={{ ...inputStyle, width: "auto" }} aria-label="To date" />
            </div>
            <button type="button" onClick={exportLedgerCsv} style={secondaryBtnStyle}>
              <Download size={14} />
              <span>Export CSV</span>
            </button>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b", fontSize: 11, textTransform: "uppercase" }}>
                  <th style={thStyle}>Reference</th>
                  <th style={thStyle}>Date</th>
                  <th style={thStyle}>Type</th>
                  <th style={thStyle}>Route / Outlet</th>
                  <th style={thStyle}>Product</th>
                  <th style={thStyle}>Quantity</th>
                  <th style={thStyle}>Status</th>
                  <th style={thStyle}>By</th>
                </tr>
              </thead>
              <tbody>
                {paginatedLedger.map((m) => (
                  <tr key={m.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                    <td style={{ ...tdStyle, fontWeight: 700, color: "#0f172a" }}>{m.referenceNo}</td>
                    <td style={tdStyle}>{new Date(m.createdAt).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}</td>
                    <td style={tdStyle}>{MOVEMENT_LABEL[m.movementType]}</td>
                    <td style={tdStyle}>
                      {m.outletName
                        ? `${whMap.get(m.sourceWarehouseId || "")?.code || "WH"} → ${m.outletName}`
                        : `${whMap.get(m.sourceWarehouseId || "")?.code || "SUP"} → ${whMap.get(m.destinationWarehouseId || "")?.code || "—"}`}
                    </td>
                    <td style={tdStyle}>{m.productName}</td>
                    <td style={{ ...tdStyle, fontWeight: 700, color: m.quantityBottles >= 0 ? "#065f46" : "#b91c1c" }}>
                      {m.quantityBottles >= 0 ? "+" : ""}
                      {formatQty(m.quantityBottles, m.bottlesPerCase, unitMode)}
                    </td>
                    <td style={tdStyle}>{m.status}</td>
                    <td style={tdStyle}>{m.createdByName || "—"}</td>
                  </tr>
                ))}
                {paginatedLedger.length === 0 && (
                  <tr>
                    <td colSpan={8} style={{ padding: 24, textAlign: "center", color: "#94a3b8" }}>No stock movements match your filters.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {filteredLedger.length > LEDGER_PAGE_SIZE && (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12, paddingTop: 10, borderTop: "1px solid #f1f5f9", fontSize: 12.5, color: "#64748b", flexWrap: "wrap", gap: 8 }}>
              <span>
                Page <strong style={{ color: "#0f172a" }}>{safeLedgerPage}</strong> of <strong style={{ color: "#0f172a" }}>{totalLedgerPages}</strong> ({filteredLedger.length} entries)
              </span>
              <div style={{ display: "flex", gap: 6 }}>
                <button type="button" disabled={safeLedgerPage <= 1} onClick={() => setLedgerPage((p) => Math.max(1, p - 1))} style={secondaryBtnStyle}>
                  <ChevronLeft size={14} /> Prev
                </button>
                <button type="button" disabled={safeLedgerPage >= totalLedgerPages} onClick={() => setLedgerPage((p) => Math.min(totalLedgerPages, p + 1))} style={secondaryBtnStyle}>
                  Next <ChevronRight size={14} />
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ── TAB 10: USER GUIDE ── */}
      {tab === "guide" && (
        <InventoryUserGuideTab onNavigateTab={(nextTab) => setTab(nextTab)} />
      )}

      {/* ── MODAL: Add / Edit Warehouse ── */}
      {whModalOpen && (
        <div onClick={() => setWhModalOpen(false)} style={backdropStyle}>
          <form onSubmit={handleSaveWarehouse} onClick={(e) => e.stopPropagation()} style={{ ...modalStyle, maxWidth: 620 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: 16.5, fontWeight: 800 }}>
                {editingWhId ? "Update Warehouse Information" : "Add Regional Warehouse"}
              </h3>
              <button type="button" onClick={() => setWhModalOpen(false)} style={{ background: "none", border: "none", cursor: "pointer" }}><X size={18} /></button>
            </div>
            <div style={formGridStyle}>
              <Field label="Code *"><input required value={whForm.code} onChange={(e) => setWhForm((f) => ({ ...f, code: e.target.value }))} placeholder="e.g. ENU" style={inputStyle} /></Field>
              <Field label="Warehouse Name *"><input required value={whForm.name} onChange={(e) => setWhForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Enugu Warehouse" style={inputStyle} /></Field>
              <Field label="Type">
                <select value={whForm.warehouseType} onChange={(e) => setWhForm((f) => ({ ...f, warehouseType: e.target.value as WarehouseType }))} style={inputStyle}>
                  <option value="regional">Regional Warehouse</option>
                  <option value="main">Main Company Warehouse</option>
                </select>
              </Field>
              <Field label="Region Name"><input value={whForm.regionName} onChange={(e) => setWhForm((f) => ({ ...f, regionName: e.target.value }))} placeholder="e.g. Enugu- East" style={inputStyle} /></Field>
              <Field label="City"><input value={whForm.city} onChange={(e) => setWhForm((f) => ({ ...f, city: e.target.value }))} placeholder="e.g. Port Harcourt" style={inputStyle} /></Field>
              <Field label="State"><input value={whForm.state} onChange={(e) => setWhForm((f) => ({ ...f, state: e.target.value }))} placeholder="e.g. Rivers" style={inputStyle} /></Field>
              <div style={{ gridColumn: "1 / -1" }}>
                <Field label="Street Address"><input value={whForm.address} onChange={(e) => setWhForm((f) => ({ ...f, address: e.target.value }))} placeholder="Full warehouse address" style={inputStyle} /></Field>
              </div>
              <Field label="Contact Person / Manager"><input value={whForm.managerName} onChange={(e) => setWhForm((f) => ({ ...f, managerName: e.target.value }))} placeholder="e.g. Chidi Okoro" style={inputStyle} /></Field>
              <Field label="Phone / WhatsApp Number"><input type="tel" value={whForm.contactPhone} onChange={(e) => setWhForm((f) => ({ ...f, contactPhone: e.target.value }))} placeholder="e.g. +234 803 000 0000" style={inputStyle} /></Field>
              <Field label="Email Address"><input type="email" value={whForm.contactEmail} onChange={(e) => setWhForm((f) => ({ ...f, contactEmail: e.target.value }))} placeholder="warehouse@company.com" style={inputStyle} /></Field>
              <Field label="Storage Capacity (cases)"><input type="number" min="0" value={whForm.storageCapacityCases} onChange={(e) => setWhForm((f) => ({ ...f, storageCapacityCases: e.target.value }))} placeholder="e.g. 5000" style={inputStyle} /></Field>
              <Field label="Operating Hours"><input value={whForm.operatingHours} onChange={(e) => setWhForm((f) => ({ ...f, operatingHours: e.target.value }))} placeholder="Mon–Sat, 8:00 AM – 6:00 PM" style={inputStyle} /></Field>
              <Field label="Default Lead Time (days)"><input type="number" min="1" value={whForm.defaultLeadTimeDays} onChange={(e) => setWhForm((f) => ({ ...f, defaultLeadTimeDays: e.target.value }))} style={inputStyle} /></Field>
              <div style={{ gridColumn: "1 / -1" }}>
                <Field label="Notes / Gate Instructions"><input value={whForm.notes} onChange={(e) => setWhForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Loading bay info, security contact..." style={inputStyle} /></Field>
              </div>
              <div style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", gap: 8 }}>
                <input id="wh-active-chk" type="checkbox" checked={whForm.isActive} onChange={(e) => setWhForm((f) => ({ ...f, isActive: e.target.checked }))} />
                <label htmlFor="wh-active-chk" style={{ fontSize: 13, fontWeight: 600, color: "#0f172a" }}>Warehouse is Active (available for receipts, transfers &amp; dispatches)</label>
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
              <button type="button" onClick={() => setWhModalOpen(false)} style={secondaryBtnStyle}>Cancel</button>
              <button type="submit" disabled={savingWh} style={primaryBtnStyle}>
                {savingWh && <Loader2 size={14} className="animate-spin" />}
                <span>{editingWhId ? "Save Changes" : "Create Warehouse"}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── MODAL: Activate / Deactivate Confirmation ── */}
      {toggleConfirmWh && (
        <div onClick={() => setToggleConfirmWh(null)} style={backdropStyle}>
          <div onClick={(e) => e.stopPropagation()} style={{ ...modalStyle, maxWidth: 440 }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
              {toggleConfirmWh.nextActive ? "Activate Warehouse?" : "Deactivate Warehouse?"}
            </h3>
            <p style={{ margin: 0, fontSize: 13, color: "#475569", lineHeight: 1.5 }}>
              {toggleConfirmWh.nextActive
                ? `${toggleConfirmWh.wh.name} will be available again for new GRN receipts, transfers, and outlet dispatches.`
                : `${toggleConfirmWh.wh.name} will be hidden from new order/transfer dropdowns (history stays intact).`}
            </p>
            {!toggleConfirmWh.nextActive && (toggleConfirmWh.availBottles > 0 || toggleConfirmWh.inTransit > 0) && (
              <div style={{ padding: "10px 12px", borderRadius: 9, background: "#fffbeb", border: "1px solid #fde68a", color: "#92400e", fontSize: 12.5 }}>
                <strong>Heads up:</strong> This warehouse currently has{" "}
                <strong>{toggleConfirmWh.availBottles.toLocaleString()} btl</strong> in stock
                {toggleConfirmWh.inTransit > 0 ? ` and ${toggleConfirmWh.inTransit.toLocaleString()} btl in transit` : ""}.
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" onClick={() => setToggleConfirmWh(null)} style={secondaryBtnStyle}>Cancel</button>
              <button
                type="button"
                disabled={togglingWh}
                onClick={() => void confirmToggleWarehouse()}
                style={{ ...primaryBtnStyle, background: toggleConfirmWh.nextActive ? "#059669" : "#b91c1c" }}
              >
                {togglingWh && <Loader2 size={14} className="animate-spin" />}
                <span>{toggleConfirmWh.nextActive ? "Activate" : "Deactivate"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Configure Reorder Levels ── */}
      {reorderTarget && (
        <div onClick={() => setReorderTarget(null)} style={backdropStyle}>
          <form onSubmit={handleSaveReorder} onClick={(e) => e.stopPropagation()} style={{ ...modalStyle, maxWidth: 460 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Restock &amp; Reorder Levels</h3>
                <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
                  {reorderTarget.record.productName} • {reorderTarget.warehouseName}
                </div>
              </div>
              <button type="button" onClick={() => setReorderTarget(null)} style={{ background: "none", border: "none", cursor: "pointer" }}><X size={18} /></button>
            </div>

            <div style={formGridStyle}>
              <Field label="Reorder Point (bottles)"><input type="number" min="0" required value={ropInput} onChange={(e) => setRopInput(e.target.value)} style={inputStyle} /></Field>
              <Field label="Safety Stock (bottles)"><input type="number" min="0" required value={safetyInput} onChange={(e) => setSafetyInput(e.target.value)} style={inputStyle} /></Field>
              <Field label="Max / Par Level (bottles)"><input type="number" min="0" required value={maxInput} onChange={(e) => setMaxInput(e.target.value)} style={inputStyle} /></Field>
              <Field label="Lead Time (days)"><input type="number" min="1" required value={leadInput} onChange={(e) => setLeadInput(e.target.value)} style={inputStyle} /></Field>
            </div>

            <div style={{ fontSize: 12, color: "#475569", padding: "8px 10px", borderRadius: 8, background: "#f8fafc", border: "1px solid #e2e8f0" }}>
              On-Hand: <strong>{reorderTarget.record.onHandBottles} btl</strong> • In-Transit: <strong>{reorderTarget.inTransitBottles} btl</strong> • Demand-based Suggested ROP: <strong>{reorderTarget.suggestedReorderPoint} btl</strong>
              <button
                type="button"
                onClick={() => setRopInput(String(reorderTarget.suggestedReorderPoint))}
                style={{ marginLeft: 8, background: "none", border: "none", color: "#059669", fontWeight: 700, cursor: "pointer", fontSize: 12 }}
              >
                Apply Suggested
              </button>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" onClick={() => setReorderTarget(null)} style={secondaryBtnStyle}>Cancel</button>
              <button type="submit" disabled={savingReorder} style={primaryBtnStyle}>
                {savingReorder && <Loader2 size={14} className="animate-spin" />}
                <span>Save Levels</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── MODAL: Email Dispatched Order ── */}
      {emailTarget && (
        <div onClick={() => setEmailTarget(null)} style={backdropStyle}>
          <form onSubmit={handleSendOrderEmail} onClick={(e) => e.stopPropagation()} style={{ ...modalStyle, maxWidth: 480 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Mail size={18} color="#059669" />
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Email Order Dispatch Notice</h3>
              </div>
              <button type="button" onClick={() => setEmailTarget(null)} style={{ background: "none", border: "none", cursor: "pointer" }}><X size={18} /></button>
            </div>

            <div style={{ padding: "10px 12px", borderRadius: 10, background: "#f8fafc", border: "1px solid #e2e8f0", fontSize: 12.5, color: "#334155" }}>
              <div><strong>{emailTarget.referenceNo}</strong> • {emailTarget.outletName || "Outlet"}</div>
              <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 2 }}>
                {emailTarget.productName} — {formatQty(Math.abs(emailTarget.quantityBottles || 0), emailTarget.bottlesPerCase, unitMode)} from {whMap.get(emailTarget.sourceWarehouseId || "")?.name || "Warehouse"}
              </div>
            </div>

            <Field label="Recipient Email *">
              <input
                type="email"
                required
                value={emailModalTo}
                onChange={(e) => setEmailModalTo(e.target.value)}
                placeholder="outlet@example.com"
                style={inputStyle}
              />
            </Field>
            <Field label="CC Email (Optional)">
              <input
                type="email"
                value={emailModalCc}
                onChange={(e) => setEmailModalCc(e.target.value)}
                placeholder="manager@company.com"
                style={inputStyle}
              />
            </Field>
            <Field label="Additional Note (Optional)">
              <textarea
                rows={3}
                value={emailModalNote}
                onChange={(e) => setEmailModalNote(e.target.value)}
                placeholder="e.g. Driver ETA 3:00 PM, please prepare receiving bay..."
                style={{ ...inputStyle, resize: "vertical" }}
              />
            </Field>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" onClick={() => setEmailTarget(null)} style={secondaryBtnStyle}>Cancel</button>
              <button type="submit" disabled={sendingEmail} style={primaryBtnStyle}>
                {sendingEmail ? <Loader2 size={14} className="animate-spin" /> : <Mail size={14} />}
                <span>Send Dispatch Email</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── MODAL: Confirm Transfer Receipt (with Discrepancy/Damage) ── */}
      {receiptTarget && (
        <div onClick={() => setReceiptTarget(null)} style={backdropStyle}>
          <form onSubmit={submitConfirmReceipt} onClick={(e) => e.stopPropagation()} style={{ ...modalStyle, maxWidth: 440 }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Confirm Transfer Receipt</h3>
            <div style={{ fontSize: 12.5, color: "#475569" }}>
              <strong>{receiptTarget.referenceNo}</strong> • {receiptTarget.productName} ({Math.abs(receiptTarget.quantityBottles)} btl dispatched)
            </div>
            <div style={formGridStyle}>
              <Field label="Good Bottles Received">
                <input type="number" min="0" required value={receiptGoodQty} onChange={(e) => setReceiptGoodQty(e.target.value)} style={inputStyle} />
              </Field>
              <Field label="Damaged in Transit">
                <input type="number" min="0" value={receiptDamagedQty} onChange={(e) => setReceiptDamagedQty(e.target.value)} style={inputStyle} />
              </Field>
              <div style={{ gridColumn: "1 / -1" }}>
                <Field label="Receipt / Discrepancy Note (Optional)">
                  <input type="text" value={receiptNote} onChange={(e) => setReceiptNote(e.target.value)} placeholder="e.g. All intact, or note shortage/breakage" style={inputStyle} />
                </Field>
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" onClick={() => setReceiptTarget(null)} style={secondaryBtnStyle}>Cancel</button>
              <button type="submit" disabled={submitting} style={primaryBtnStyle}>
                {submitting && <Loader2 size={14} className="animate-spin" />}
                <span>Confirm Receipt</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function KpiCard({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div style={cardStyle}>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.03em" }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 800, color: "#0f172a", marginTop: 6, letterSpacing: "-0.02em" }}>{value}</div>
      <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>{sub}</div>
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

const formGridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
  gap: 12,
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

const primaryBtnStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 6,
  padding: "9px 16px",
  borderRadius: 9,
  border: "none",
  background: "#059669",
  color: "#ffffff",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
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

const iconBtnStyle: React.CSSProperties = {
  padding: 5,
  borderRadius: 7,
  border: "1px solid #e2e8f0",
  background: "#ffffff",
  color: "#475569",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
};

const backdropStyle: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(15,23,42,0.5)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 16,
  zIndex: 1000,
};

const modalStyle: React.CSSProperties = {
  width: "100%",
  maxHeight: "90vh",
  overflowY: "auto",
  background: "#ffffff",
  borderRadius: 16,
  padding: 22,
  display: "flex",
  flexDirection: "column",
  gap: 14,
  boxShadow: "0 20px 50px rgba(15,23,42,0.25)",
};

const thStyle: React.CSSProperties = { padding: "8px 10px", whiteSpace: "nowrap" };
const tdStyle: React.CSSProperties = { padding: "10px", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };
