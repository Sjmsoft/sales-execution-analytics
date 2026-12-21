import { supabase } from "../lib/supabase";
import type { DrinkType, Outlet } from "./referenceService";
import type { Sale } from "./salesService";

export type WarehouseType = "main" | "regional";

export interface Warehouse {
  id: string;
  code: string;
  name: string;
  warehouseType: WarehouseType;
  regionName: string | null;
  city: string | null;
  state: string | null;
  address: string | null;
  managerName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  storageCapacityCases: number | null;
  operatingHours: string | null;
  defaultLeadTimeDays: number;
  notes: string | null;
  isActive: boolean;
  createdAt?: string;
}

export interface InventoryStockRecord {
  id: string;
  warehouseId: string;
  productId: string;
  productName: string;
  bottlesPerCase: number;
  onHandBottles: number;
  reservedBottles: number;
  damagedBottles: number;
  reorderPointBottles: number;
  safetyStockBottles: number;
  maxStockBottles: number;
  leadTimeDays: number;
  avgUnitCost: number;
  updatedAt: string;
}

export type StockMovementType =
  | "receipt"
  | "transfer_out"
  | "transfer_in"
  | "mt_direct_order"
  | "regional_dispatch"
  | "return"
  | "adjustment"
  | "damage_writeoff"
  | "stocktake_variance";

export type StockMovementStatus = "pending" | "in_transit" | "completed" | "cancelled";

export interface StockMovement {
  id: string;
  referenceNo: string;
  movementType: StockMovementType;
  status: StockMovementStatus;
  sourceWarehouseId: string | null;
  destinationWarehouseId: string | null;
  outletId: string | null;
  outletName: string | null;
  productId: string;
  productName: string;
  quantityBottles: number;
  bottlesPerCase: number;
  unitCost: number;
  batchNumber: string | null;
  expiryDate: string | null;
  reason: string | null;
  createdById: string | null;
  createdByName: string | null;
  emailSentTo?: string | null;
  emailSentAt?: string | null;
  createdAt: string;
}

export type StockHealthStatus =
  | "out_of_stock"
  | "critical"
  | "low"
  | "healthy"
  | "overstock";

export interface ComputedStockMetrics {
  availableBottles: number; // ATP = onHand - reserved - damaged
  inTransitBottles: number;
  stockValueWac: number; // available * avgUnitCost
  retailPotentialValue: number; // available * retailBottlePrice
  avgDailyDemand: number; // derived from 30-day movement/sales velocity
  daysOfCover: number | null; // DOH = available / avgDailyDemand
  suggestedReorderPoint: number; // (avgDailyDemand * leadTimeDays) + safetyStock
  suggestedReorderQty: number; // max(0, maxStock - (onHand + inTransit))
  status: StockHealthStatus;
}

export interface InventorySnapshot {
  warehouses: Warehouse[];
  stock: InventoryStockRecord[];
  movements: StockMovement[];
}

export const DEFAULT_WAREHOUSES: Warehouse[] = [
  {
    id: "c0000000-0000-4000-8000-000000000001",
    code: "MAIN",
    name: "Main Company Warehouse",
    warehouseType: "main",
    regionName: "National",
    city: "Lagos",
    state: "Lagos",
    address: "Head Office Central Depot, Lagos",
    managerName: null,
    contactPhone: null,
    contactEmail: null,
    storageCapacityCases: null,
    operatingHours: "Mon–Sat, 8:00 AM – 6:00 PM",
    defaultLeadTimeDays: 5,
    notes: null,
    isActive: true,
  },
  {
    id: "c0000000-0000-4000-8000-000000000002",
    code: "PH",
    name: "Port Harcourt Warehouse",
    warehouseType: "regional",
    regionName: "Portharcourt - South",
    city: "Port Harcourt",
    state: "Rivers",
    address: "Port Harcourt Regional Hub, Rivers",
    managerName: null,
    contactPhone: null,
    contactEmail: null,
    storageCapacityCases: null,
    operatingHours: "Mon–Sat, 8:00 AM – 6:00 PM",
    defaultLeadTimeDays: 5,
    notes: null,
    isActive: true,
  },
  {
    id: "c0000000-0000-4000-8000-000000000003",
    code: "ABJ",
    name: "Abuja Warehouse",
    warehouseType: "regional",
    regionName: "Abuja - North",
    city: "Abuja",
    state: "FCT",
    address: "Abuja Regional Hub, FCT",
    managerName: null,
    contactPhone: null,
    contactEmail: null,
    storageCapacityCases: null,
    operatingHours: "Mon–Sat, 8:00 AM – 6:00 PM",
    defaultLeadTimeDays: 5,
    notes: null,
    isActive: true,
  },
  {
    id: "c0000000-0000-4000-8000-000000000004",
    code: "LM",
    name: "Lagos Mainland Warehouse",
    warehouseType: "regional",
    regionName: "Lagos mainland",
    city: "Ikeja",
    state: "Lagos",
    address: "Lagos Mainland Regional Hub, Ikeja",
    managerName: null,
    contactPhone: null,
    contactEmail: null,
    storageCapacityCases: null,
    operatingHours: "Mon–Sat, 8:00 AM – 6:00 PM",
    defaultLeadTimeDays: 3,
    notes: null,
    isActive: true,
  },
];

const STORAGE_KEY_INVENTORY = "penedge_inventory_cache_v1";

function readCache(): InventorySnapshot {
  try {
    if (typeof localStorage === "undefined") {
      return { warehouses: DEFAULT_WAREHOUSES, stock: [], movements: [] };
    }
    const raw = localStorage.getItem(STORAGE_KEY_INVENTORY);
    if (!raw) return { warehouses: DEFAULT_WAREHOUSES, stock: [], movements: [] };
    const parsed = JSON.parse(raw);
    return {
      warehouses: Array.isArray(parsed?.warehouses) && parsed.warehouses.length > 0
        ? parsed.warehouses
        : DEFAULT_WAREHOUSES,
      stock: Array.isArray(parsed?.stock) ? parsed.stock : [],
      movements: Array.isArray(parsed?.movements) ? parsed.movements : [],
    };
  } catch {
    return { warehouses: DEFAULT_WAREHOUSES, stock: [], movements: [] };
  }
}

function writeCache(snapshot: InventorySnapshot) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(STORAGE_KEY_INVENTORY, JSON.stringify(snapshot));
  } catch {
    // ignore storage errors
  }
}

export function generateReference(prefix: "GRN" | "TRF" | "MTO" | "DSP" | "ADJ" | "DMG" | "STK"): string {
  const now = new Date();
  const stamp = `${now.getFullYear().toString().slice(-2)}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${stamp}-${rand}`;
}

export function formatCasesAndBottles(totalBottles: number, bottlesPerCase = 12): string {
  const bpc = Math.max(1, Number(bottlesPerCase) || 12);
  const abs = Math.abs(Math.round(totalBottles || 0));
  const cases = Math.floor(abs / bpc);
  const loose = abs % bpc;
  const sign = totalBottles < 0 ? "-" : "";
  if (cases === 0) return `${sign}${loose} btl`;
  if (loose === 0) return `${sign}${cases} cs`;
  return `${sign}${cases} cs, ${loose} btl`;
}

export function toBaseBottles(qty: number, unit: "bottles" | "cases", bottlesPerCase = 12): number {
  const bpc = Math.max(1, Number(bottlesPerCase) || 12);
  return Math.round((Number(qty) || 0) * (unit === "cases" ? bpc : 1));
}

export function isModernTradeOutlet(outlet: Outlet | null | undefined): boolean {
  if (!outlet) return false;
  const t = String(outlet.outlet_type ?? "").trim().toLowerCase();
  return (
    t === "4" ||
    t === "mt" ||
    t.includes("modern trade") ||
    t === "b0000000-0000-4000-8000-000000000004"
  );
}

/**
 * Determines the recommended fulfillment warehouse for an outlet:
 * - Modern Trade (MT) outlets -> Main Company Warehouse (direct ordering)
 * - Standard outlets -> Matching Regional Warehouse (fallback to Main Warehouse)
 */
export function resolveFulfillmentWarehouse(
  outlet: Outlet | null | undefined,
  warehouses: Warehouse[]
): Warehouse | null {
  if (warehouses.length === 0) return null;
  const activeWarehouses = warehouses.filter((w) => w.isActive);
  const pool = activeWarehouses.length > 0 ? activeWarehouses : warehouses;
  const main = pool.find((w) => w.warehouseType === "main") || pool[0];
  if (!outlet) return main;
  if (isModernTradeOutlet(outlet)) return main;

  const targetRegion = `${outlet.region || ""} ${outlet.region_id || ""} ${outlet.state || ""}`
    .trim()
    .toLowerCase();
  if (targetRegion) {
    const matched = pool.find((w) => {
      if (w.warehouseType !== "regional" || !w.regionName) return false;
      const r = w.regionName.trim().toLowerCase();
      return targetRegion.includes(r) || r.includes(targetRegion) ||
        (r.includes("portharcourt") && (targetRegion.includes("port harcourt") || targetRegion.includes("rivers"))) ||
        (r.includes("abuja") && (targetRegion.includes("fct") || targetRegion.includes("abuja"))) ||
        (r.includes("mainland") && targetRegion.includes("mainland"));
    });
    if (matched) return matched;
  }
  return main;
}

/**
 * Computes modern inventory metrics for a stock row using 30-day dispatch/sales velocity.
 */
export function computeStockMetrics(params: {
  record: InventoryStockRecord;
  inTransitBottles: number;
  thirtyDayOutflowBottles: number;
  drink?: DrinkType;
}): ComputedStockMetrics {
  const { record, inTransitBottles, thirtyDayOutflowBottles, drink } = params;
  const onHand = Math.max(0, record.onHandBottles || 0);
  const reserved = Math.max(0, record.reservedBottles || 0);
  const damaged = Math.max(0, record.damagedBottles || 0);
  const availableBottles = Math.max(0, onHand - reserved - damaged);

  const retailBottlePrice =
    Number(drink?.price_per_bottle || 0) ||
    (drink?.price_per_case && drink?.bottles_per_case
      ? Number(drink.price_per_case) / Number(drink.bottles_per_case)
      : 0);

  const avgDailyDemand = Math.max(0, thirtyDayOutflowBottles / 30);
  const leadTimeDays = Math.max(1, record.leadTimeDays || 5);
  const safetyStock = Math.max(0, record.safetyStockBottles || 0);

  const suggestedReorderPoint =
    avgDailyDemand > 0
      ? Math.round(avgDailyDemand * leadTimeDays + safetyStock)
      : Math.max(0, record.reorderPointBottles || 120);

  const targetMax = Math.max(suggestedReorderPoint + safetyStock, record.maxStockBottles || 600);
  const effectivePosition = onHand + Math.max(0, inTransitBottles);
  const suggestedReorderQty =
    effectivePosition < suggestedReorderPoint
      ? Math.max(0, targetMax - effectivePosition)
      : 0;

  const daysOfCover =
    avgDailyDemand > 0 ? Math.round((availableBottles / avgDailyDemand) * 10) / 10 : null;

  let status: StockHealthStatus = "healthy";
  if (availableBottles <= 0) {
    status = "out_of_stock";
  } else if (
    availableBottles <= safetyStock ||
    (daysOfCover !== null && daysOfCover < 7)
  ) {
    status = "critical";
  } else if (
    availableBottles <= suggestedReorderPoint ||
    (daysOfCover !== null && daysOfCover < 14)
  ) {
    status = "low";
  } else if (
    availableBottles > targetMax * 1.2 ||
    (daysOfCover !== null && daysOfCover > 60)
  ) {
    status = "overstock";
  }

  return {
    availableBottles,
    inTransitBottles,
    stockValueWac: availableBottles * Number(record.avgUnitCost || 0),
    retailPotentialValue: availableBottles * retailBottlePrice,
    avgDailyDemand,
    daysOfCover,
    suggestedReorderPoint,
    suggestedReorderQty,
    status,
  };
}

/**
 * Computes global executive KPIs across all warehouses and movements.
 */
export function computeInventorySummaryKPIs(params: {
  stock: InventoryStockRecord[];
  movements: StockMovement[];
  warehouses: Warehouse[];
  sales?: Sale[];
}) {
  const { stock, movements, warehouses } = params;
  const now = Date.now();
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

  const mainIds = new Set(warehouses.filter((w) => w.warehouseType === "main").map((w) => w.id));

  let mainBottles = 0;
  let regionalBottles = 0;
  let mainCases = 0;
  let regionalCases = 0;
  let totalValueWac = 0;
  let damagedBottles = 0;
  let outOfStockCount = 0;

  for (const s of stock) {
    const bpc = Math.max(1, Number(s.bottlesPerCase) || 12);
    const avail = Math.max(0, s.onHandBottles - s.reservedBottles - s.damagedBottles);
    if (mainIds.has(s.warehouseId)) {
      mainBottles += avail;
      mainCases += avail / bpc;
    } else {
      regionalBottles += avail;
      regionalCases += avail / bpc;
    }
    totalValueWac += avail * Number(s.avgUnitCost || 0);
    damagedBottles += Math.max(0, s.damagedBottles || 0);
    if (avail <= 0) outOfStockCount += 1;
  }

  let inTransitBottles = 0;
  let inTransitCases = 0;
  let totalReceived30d = 0;
  let totalOutflow30d = 0;
  let totalShrinkage30d = 0;
  let expiringSoonCount = 0;

  for (const m of movements) {
    if (m.status === "in_transit") {
      const qty = Math.abs(m.quantityBottles || 0);
      const bpc = Math.max(1, Number(m.bottlesPerCase) || 12);
      inTransitBottles += qty;
      inTransitCases += qty / bpc;
    }
    const ts = new Date(m.createdAt).getTime();
    if (now - ts <= thirtyDaysMs) {
      if (m.movementType === "receipt") totalReceived30d += Math.abs(m.quantityBottles || 0);
      if (m.movementType === "mt_direct_order" || m.movementType === "regional_dispatch") {
        totalOutflow30d += Math.abs(m.quantityBottles || 0);
      }
      if (m.movementType === "damage_writeoff") {
        totalShrinkage30d += Math.abs(m.quantityBottles || 0);
      } else if (m.movementType === "stocktake_variance" && m.quantityBottles < 0) {
        totalShrinkage30d += Math.abs(m.quantityBottles);
      }
    }
    if (m.expiryDate && m.movementType === "receipt") {
      const daysToExpiry = (new Date(m.expiryDate).getTime() - now) / (24 * 60 * 60 * 1000);
      if (daysToExpiry >= -7 && daysToExpiry <= 60) expiringSoonCount += 1;
    }
  }

  const sellThroughPct =
    totalReceived30d > 0 ? Math.min(100, Math.round((totalOutflow30d / totalReceived30d) * 1000) / 10) : 0;
  const shrinkagePct =
    totalReceived30d > 0 ? Math.round((totalShrinkage30d / totalReceived30d) * 1000) / 10 : 0;
  const avgDailyOutflow = totalOutflow30d / 30;
  const avgDaysOfCover =
    avgDailyOutflow > 0 ? Math.round(((mainBottles + regionalBottles) / avgDailyOutflow) * 10) / 10 : null;
  const turnoverRatio =
    mainBottles + regionalBottles > 0 && totalOutflow30d > 0
      ? Math.round((totalOutflow30d / (mainBottles + regionalBottles)) * 100) / 100
      : 0;

  return {
    mainBottles,
    regionalBottles,
    mainCases: Math.round(mainCases * 100) / 100,
    regionalCases: Math.round(regionalCases * 100) / 100,
    totalBottles: mainBottles + regionalBottles,
    totalCases: Math.round((mainCases + regionalCases) * 100) / 100,
    inTransitBottles,
    inTransitCases: Math.round(inTransitCases * 100) / 100,
    damagedBottles,
    totalValueWac,
    outOfStockCount,
    expiringSoonCount,
    sellThroughPct,
    shrinkagePct,
    avgDaysOfCover,
    turnoverRatio,
    totalReceived30d,
    totalOutflow30d,
  };
}

// ── Mappers ─────────────────────────────────────────────────────────────────

function mapWarehouse(r: any): Warehouse {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    warehouseType: r.warehouse_type === "main" ? "main" : "regional",
    regionName: r.region_name ?? null,
    city: r.city ?? null,
    state: r.state ?? null,
    address: r.address ?? null,
    managerName: r.manager_name ?? null,
    contactPhone: r.contact_phone ?? null,
    contactEmail: r.contact_email ?? null,
    storageCapacityCases:
      r.storage_capacity_cases !== null && r.storage_capacity_cases !== undefined
        ? Number(r.storage_capacity_cases)
        : null,
    operatingHours: r.operating_hours ?? null,
    defaultLeadTimeDays: Number(r.default_lead_time_days) || 5,
    notes: r.notes ?? null,
    isActive: r.is_active !== false,
    createdAt: r.created_at,
  };
}

function mapStock(r: any): InventoryStockRecord {
  return {
    id: r.id,
    warehouseId: r.warehouse_id,
    productId: r.product_id,
    productName: r.product_name,
    bottlesPerCase: Number(r.bottles_per_case) || 12,
    onHandBottles: Number(r.on_hand_bottles) || 0,
    reservedBottles: Number(r.reserved_bottles) || 0,
    damagedBottles: Number(r.damaged_bottles) || 0,
    reorderPointBottles: Number(r.reorder_point_bottles) || 120,
    safetyStockBottles: Number(r.safety_stock_bottles) || 60,
    maxStockBottles: Number(r.max_stock_bottles) || 600,
    leadTimeDays: Number(r.lead_time_days) || 5,
    avgUnitCost: Number(r.avg_unit_cost) || 0,
    updatedAt: r.updated_at || new Date().toISOString(),
  };
}

function mapMovement(r: any): StockMovement {
  return {
    id: r.id,
    referenceNo: r.reference_no,
    movementType: r.movement_type,
    status: r.status || "completed",
    sourceWarehouseId: r.source_warehouse_id ?? null,
    destinationWarehouseId: r.destination_warehouse_id ?? null,
    outletId: r.outlet_id ?? null,
    outletName: r.outlet_name ?? null,
    productId: r.product_id,
    productName: r.product_name,
    quantityBottles: Number(r.quantity_bottles) || 0,
    bottlesPerCase: Number(r.bottles_per_case) || 12,
    unitCost: Number(r.unit_cost) || 0,
    batchNumber: r.batch_number ?? null,
    expiryDate: r.expiry_date ?? null,
    reason: r.reason ?? null,
    createdById: r.created_by_id ?? null,
    createdByName: r.created_by_name ?? null,
    emailSentTo: r.email_sent_to ?? null,
    emailSentAt: r.email_sent_at ?? null,
    createdAt: r.created_at || new Date().toISOString(),
  };
}

// ── Data Operations ─────────────────────────────────────────────────────────

export async function loadInventorySnapshot(): Promise<InventorySnapshot> {
  const cached = readCache();
  try {
    const [whRes, stRes, mvRes] = await Promise.all([
      (supabase.from("warehouses") as any).select("*").order("warehouse_type").order("name"),
      (supabase.from("inventory_stock") as any).select("*").order("product_name"),
      (supabase.from("stock_movements") as any).select("*").order("created_at", { ascending: false }).limit(2000),
    ]);

    if (!whRes.error && !stRes.error && !mvRes.error) {
      const snap: InventorySnapshot = {
        warehouses: (whRes.data || []).length > 0 ? whRes.data.map(mapWarehouse) : DEFAULT_WAREHOUSES,
        stock: (stRes.data || []).map(mapStock),
        movements: (mvRes.data || []).map(mapMovement),
      };
      writeCache(snap);
      return snap;
    }
  } catch {
    // offline or error — return cache
  }
  return cached;
}

export interface WarehouseInput {
  code: string;
  name: string;
  warehouseType: WarehouseType;
  regionName?: string;
  city?: string;
  state?: string;
  address?: string;
  managerName?: string;
  contactPhone?: string;
  contactEmail?: string;
  storageCapacityCases?: number | null;
  operatingHours?: string;
  defaultLeadTimeDays?: number;
  notes?: string;
  isActive?: boolean;
}

export async function createWarehouse(params: WarehouseInput): Promise<Warehouse> {
  const payload = {
    code: params.code.trim().toUpperCase(),
    name: params.name.trim(),
    warehouse_type: params.warehouseType,
    region_name: params.regionName?.trim() || null,
    city: params.city?.trim() || null,
    state: params.state?.trim() || null,
    address: params.address?.trim() || null,
    manager_name: params.managerName?.trim() || null,
    contact_phone: params.contactPhone?.trim() || null,
    contact_email: params.contactEmail?.trim() || null,
    storage_capacity_cases:
      params.storageCapacityCases && params.storageCapacityCases > 0
        ? Math.round(params.storageCapacityCases)
        : null,
    operating_hours: params.operatingHours?.trim() || null,
    default_lead_time_days: Math.max(1, Number(params.defaultLeadTimeDays) || 5),
    notes: params.notes?.trim() || null,
    is_active: params.isActive !== false,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await (supabase.from("warehouses") as any)
    .insert(payload)
    .select()
    .single();
  if (error) throw new Error(error.message || "Failed to create warehouse.");
  return mapWarehouse(data);
}

export async function updateWarehouse(
  warehouseId: string,
  params: Partial<WarehouseInput>
): Promise<Warehouse> {
  const payload: Record<string, any> = { updated_at: new Date().toISOString() };
  if (params.code !== undefined) payload.code = params.code.trim().toUpperCase();
  if (params.name !== undefined) payload.name = params.name.trim();
  if (params.warehouseType !== undefined) payload.warehouse_type = params.warehouseType;
  if (params.regionName !== undefined) payload.region_name = params.regionName.trim() || null;
  if (params.city !== undefined) payload.city = params.city.trim() || null;
  if (params.state !== undefined) payload.state = params.state.trim() || null;
  if (params.address !== undefined) payload.address = params.address.trim() || null;
  if (params.managerName !== undefined) payload.manager_name = params.managerName.trim() || null;
  if (params.contactPhone !== undefined) payload.contact_phone = params.contactPhone.trim() || null;
  if (params.contactEmail !== undefined) payload.contact_email = params.contactEmail.trim() || null;
  if (params.storageCapacityCases !== undefined) {
    payload.storage_capacity_cases =
      params.storageCapacityCases && params.storageCapacityCases > 0
        ? Math.round(params.storageCapacityCases)
        : null;
  }
  if (params.operatingHours !== undefined) payload.operating_hours = params.operatingHours.trim() || null;
  if (params.defaultLeadTimeDays !== undefined) {
    payload.default_lead_time_days = Math.max(1, Number(params.defaultLeadTimeDays) || 5);
  }
  if (params.notes !== undefined) payload.notes = params.notes.trim() || null;
  if (params.isActive !== undefined) payload.is_active = Boolean(params.isActive);

  const { data, error } = await (supabase.from("warehouses") as any)
    .update(payload)
    .eq("id", warehouseId)
    .select()
    .single();
  if (error) throw new Error(error.message || "Failed to update warehouse.");
  return mapWarehouse(data);
}

export async function toggleWarehouseActive(
  warehouseId: string,
  isActive: boolean
): Promise<Warehouse> {
  return updateWarehouse(warehouseId, { isActive });
}

export async function updateReorderLevels(params: {
  warehouseId: string;
  productId: string;
  productName: string;
  bottlesPerCase: number;
  reorderPointBottles: number;
  safetyStockBottles: number;
  maxStockBottles: number;
  leadTimeDays: number;
}): Promise<InventoryStockRecord> {
  return upsertStockRow(
    params.warehouseId,
    params.productId,
    params.productName,
    params.bottlesPerCase,
    () => ({
      reorderPointBottles: Math.max(0, Math.round(params.reorderPointBottles)),
      safetyStockBottles: Math.max(0, Math.round(params.safetyStockBottles)),
      maxStockBottles: Math.max(0, Math.round(params.maxStockBottles)),
      leadTimeDays: Math.max(1, Math.round(params.leadTimeDays)),
    })
  );
}

async function upsertStockRow(
  warehouseId: string,
  productId: string,
  productName: string,
  bottlesPerCase: number,
  updater: (existing: InventoryStockRecord | null) => Partial<InventoryStockRecord>
): Promise<InventoryStockRecord> {
  const { data: existingRow } = await (supabase.from("inventory_stock") as any)
    .select("*")
    .eq("warehouse_id", warehouseId)
    .eq("product_id", productId)
    .maybeSingle();

  const existing = existingRow ? mapStock(existingRow) : null;
  const patch = updater(existing);
  const now = new Date().toISOString();

  const payload = {
    warehouse_id: warehouseId,
    product_id: productId,
    product_name: productName,
    bottles_per_case: Math.max(1, bottlesPerCase || existing?.bottlesPerCase || 12),
    on_hand_bottles: Math.max(0, patch.onHandBottles ?? existing?.onHandBottles ?? 0),
    reserved_bottles: Math.max(0, patch.reservedBottles ?? existing?.reservedBottles ?? 0),
    damaged_bottles: Math.max(0, patch.damagedBottles ?? existing?.damagedBottles ?? 0),
    reorder_point_bottles: Math.max(0, patch.reorderPointBottles ?? existing?.reorderPointBottles ?? 120),
    safety_stock_bottles: Math.max(0, patch.safetyStockBottles ?? existing?.safetyStockBottles ?? 60),
    max_stock_bottles: Math.max(0, patch.maxStockBottles ?? existing?.maxStockBottles ?? 600),
    lead_time_days: Math.max(1, patch.leadTimeDays ?? existing?.leadTimeDays ?? 5),
    avg_unit_cost: Math.max(0, Number((patch.avgUnitCost ?? existing?.avgUnitCost ?? 0).toFixed(2))),
    updated_at: now,
  };

  const { data, error } = await (supabase.from("inventory_stock") as any)
    .upsert(payload, { onConflict: "warehouse_id,product_id" })
    .select()
    .single();
  if (error) throw new Error(error.message || "Failed to update stock balance.");
  return mapStock(data);
}

/**
 * 1. Receive stock (GRN) into the Main Company Warehouse (or selected warehouse).
 *    Uses atomic Postgres RPC `inv_receive_grn` to update WAC + insert ledger entry together.
 */
export async function receiveStockGRN(params: {
  warehouseId: string;
  product: { id: string; name: string; bottlesPerCase: number };
  quantityBottles: number;
  unitCost: number;
  batchNumber?: string;
  expiryDate?: string;
  reason?: string;
  actor: { id?: string | null; name: string };
}): Promise<void> {
  if (params.quantityBottles <= 0) throw new Error("Quantity must be greater than zero.");

  const { error } = await (supabase.rpc as any)("inv_receive_grn", {
    p_warehouse_id: params.warehouseId,
    p_product_id: params.product.id,
    p_product_name: params.product.name,
    p_bpc: Math.max(1, params.product.bottlesPerCase || 12),
    p_qty_bottles: Math.round(params.quantityBottles),
    p_unit_cost: Number(params.unitCost || 0),
    p_reference_no: generateReference("GRN"),
    p_batch_number: params.batchNumber?.trim() || null,
    p_expiry_date: params.expiryDate || null,
    p_reason: params.reason?.trim() || null,
    p_actor_id: params.actor.id || null,
    p_actor_name: params.actor.name,
  });
  if (error) throw new Error(error.message || "Failed to receive stock.");
}

/**
 * 2. Dispatch a Stock Transfer from Main Warehouse -> Regional Warehouse (atomic RPC).
 */
export async function dispatchWarehouseTransfer(params: {
  sourceWarehouseId: string;
  destinationWarehouseId: string;
  product: { id: string; name: string; bottlesPerCase: number };
  quantityBottles: number;
  currentUnitCost: number;
  reason?: string;
  actor: { id?: string | null; name: string };
}): Promise<void> {
  if (params.sourceWarehouseId === params.destinationWarehouseId) {
    throw new Error("Source and destination warehouses must be different.");
  }
  if (params.quantityBottles <= 0) throw new Error("Quantity must be greater than zero.");

  const { error } = await (supabase.rpc as any)("inv_dispatch_transfer", {
    p_source_warehouse_id: params.sourceWarehouseId,
    p_dest_warehouse_id: params.destinationWarehouseId,
    p_product_id: params.product.id,
    p_product_name: params.product.name,
    p_bpc: Math.max(1, params.product.bottlesPerCase || 12),
    p_qty_bottles: Math.round(params.quantityBottles),
    p_reference_no: generateReference("TRF"),
    p_reason: params.reason?.trim() || null,
    p_actor_id: params.actor.id || null,
    p_actor_name: params.actor.name,
  });
  if (error) throw new Error(error.message || "Failed to dispatch transfer.");
}

/**
 * 3. Confirm receipt of an in-transit warehouse transfer (atomic RPC).
 *    Prevents double-confirmation and auto-logs any transit shortage variance.
 */
export async function confirmTransferReceipt(params: {
  movement: StockMovement;
  receivedBottles: number;
  damagedBottles?: number;
  note?: string;
  actor: { id?: string | null; name: string };
}): Promise<{ shortageBottles: number }> {
  const { data, error } = await (supabase.rpc as any)("inv_confirm_transfer_receipt", {
    p_movement_id: params.movement.id,
    p_received_bottles: Math.max(0, Math.round(params.receivedBottles)),
    p_damaged_bottles: Math.max(0, Math.round(params.damagedBottles || 0)),
    p_note: params.note?.trim() || null,
    p_actor_id: params.actor.id || null,
    p_actor_name: params.actor.name,
  });
  if (error) throw new Error(error.message || "Failed to confirm transfer receipt.");
  return { shortageBottles: Number(data?.shortage_bottles || 0) };
}

/**
 * 4. Fulfill an outlet order (atomic RPC):
 *    - Modern Trade (MT) -> 'mt_direct_order' from Main Warehouse
 *    - Standard outlet -> 'regional_dispatch' from Regional Warehouse
 */
export async function dispatchOutletOrder(params: {
  sourceWarehouseId: string;
  outlet: Outlet;
  product: { id: string; name: string; bottlesPerCase: number };
  quantityBottles: number;
  isDirectMT: boolean;
  currentUnitCost: number;
  reason?: string;
  actor: { id?: string | null; name: string };
}): Promise<void> {
  if (params.quantityBottles <= 0) throw new Error("Quantity must be greater than zero.");

  const { error } = await (supabase.rpc as any)("inv_dispatch_outlet_order", {
    p_source_warehouse_id: params.sourceWarehouseId,
    p_outlet_id: params.outlet.id,
    p_outlet_name: params.outlet.name,
    p_is_direct_mt: params.isDirectMT,
    p_product_id: params.product.id,
    p_product_name: params.product.name,
    p_bpc: Math.max(1, params.product.bottlesPerCase || 12),
    p_qty_bottles: Math.round(params.quantityBottles),
    p_reference_no: generateReference(params.isDirectMT ? "MTO" : "DSP"),
    p_reason: params.reason?.trim() || null,
    p_actor_id: params.actor.id || null,
    p_actor_name: params.actor.name,
  });
  if (error) throw new Error(error.message || "Failed to log outlet dispatch.");
}

/**
 * 5. Stocktake adjustment, manual correction, damage write-off, or dispose_damaged (atomic RPC).
 */
export async function recordStockAdjustment(params: {
  warehouseId: string;
  product: { id: string; name: string; bottlesPerCase: number };
  mode: "stocktake" | "damage" | "adjustment" | "dispose_damaged";
  quantityBottles: number;
  currentUnitCost: number;
  reason: string;
  actor: { id?: string | null; name: string };
}): Promise<{ varianceBottles: number }> {
  if (!params.reason.trim()) throw new Error("A reason is required for stock adjustments.");
  const refPrefix =
    params.mode === "stocktake"
      ? "STK"
      : params.mode === "damage" || params.mode === "dispose_damaged"
      ? "DMG"
      : "ADJ";

  const { data, error } = await (supabase.rpc as any)("inv_record_adjustment", {
    p_warehouse_id: params.warehouseId,
    p_product_id: params.product.id,
    p_product_name: params.product.name,
    p_bpc: Math.max(1, params.product.bottlesPerCase || 12),
    p_mode: params.mode,
    p_qty_bottles: Math.round(params.quantityBottles),
    p_reference_no: generateReference(refPrefix),
    p_reason: params.reason.trim(),
    p_actor_id: params.actor.id || null,
    p_actor_name: params.actor.name,
  });
  if (error) throw new Error(error.message || "Failed to record stock adjustment.");
  return { varianceBottles: Number(data?.variance_bottles || 0) };
}
