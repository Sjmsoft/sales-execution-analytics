import { supabase } from "../lib/supabase";

export type PosmLocationType =
  | "central_store"
  | "regional_hub"
  | "promo_van"
  | "tmm_store"
  | "store"
  | "other";

export type PosmMovementType =
  | "receipt"
  | "transfer"
  | "dispatch"
  | "return"
  | "adjustment";

export type PosmMovementStatus =
  | "dispatched"
  | "in_transit"
  | "delivered"
  | "returned"
  | "completed";

export type PosmToType = "location" | "outlet" | "region" | "staff" | "other";

export interface PosmStorageLocation {
  id: string;
  code: string;
  name: string;
  location_type: PosmLocationType;
  region_name: string | null;
  address: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PosmItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  unit_cost: number;
  reorder_level: number;
  description: string | null;
  is_active: boolean;
  created_by_id: string | null;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface PosmStock {
  id: string;
  item_id: string;
  location_id: string;
  quantity_on_hand: number;
  updated_at: string;
}

export interface PosmMovement {
  id: string;
  reference_no: string;
  movement_type: PosmMovementType;
  status: PosmMovementStatus;
  item_id: string;
  quantity: number;
  unit_cost: number;
  total_value: number;
  from_location_id: string | null;
  to_type: PosmToType | null;
  to_location_id: string | null;
  to_outlet_id: string | null;
  to_region: string | null;
  to_staff_id: string | null;
  to_label: string | null;
  dispatch_method: string | null;
  waybill_or_tracking_no: string | null;
  recipient_name: string | null;
  recipient_phone: string | null;
  promotion_name: string | null;
  notes: string | null;
  created_by_id: string | null;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
}

export const POSM_CATEGORIES = [
  "Display",
  "Signage",
  "Cooler / Iceware",
  "Apparel",
  "Glassware",
  "Print / Branding",
  "Digital / Media",
  "Other",
];

export const POSM_UNITS = ["pcs", "sets", "packs", "cartons", "boxes", "rolls"];

export const POSM_DISPATCH_METHODS = [
  "Company Van",
  "Courier (DHL / GIG / FedEx)",
  "Hand-Delivered (TMM / BA)",
  "Third-Party Truck",
  "Self-Pickup",
  "Other",
];

export const POSM_LOCATION_TYPE_LABELS: Record<PosmLocationType, string> = {
  central_store: "Central Store",
  regional_hub: "Regional Hub",
  tmm_store: "TMM Store",
  promo_van: "Promo Van",
  store: "Store",
  other: "Other",
};

export async function fetchPosmData(): Promise<{
  locations: PosmStorageLocation[];
  items: PosmItem[];
  stock: PosmStock[];
  movements: PosmMovement[];
}> {
  const [locRes, itemRes, stockRes, movRes] = await Promise.all([
    (supabase.from("posm_storage_locations") as any)
      .select("*")
      .order("name", { ascending: true }),
    (supabase.from("posm_items") as any)
      .select("*")
      .order("name", { ascending: true }),
    (supabase.from("posm_stock") as any).select("*"),
    (supabase.from("posm_movements") as any)
      .select("*")
      .order("created_at", { ascending: false })
      .limit(1000),
  ]);

  if (locRes.error) throw new Error(locRes.error.message);
  if (itemRes.error) throw new Error(itemRes.error.message);
  if (stockRes.error) throw new Error(stockRes.error.message);
  if (movRes.error) throw new Error(movRes.error.message);

  return {
    locations: (locRes.data ?? []) as PosmStorageLocation[],
    items: ((itemRes.data ?? []) as any[]).map((r) => ({
      ...r,
      unit_cost: Number(r.unit_cost ?? 0),
      reorder_level: Number(r.reorder_level ?? 0),
    })),
    stock: ((stockRes.data ?? []) as any[]).map((r) => ({
      ...r,
      quantity_on_hand: Number(r.quantity_on_hand ?? 0),
    })),
    movements: ((movRes.data ?? []) as any[]).map((r) => ({
      ...r,
      quantity: Number(r.quantity ?? 0),
      unit_cost: Number(r.unit_cost ?? 0),
      total_value: Number(r.total_value ?? 0),
    })),
  };
}

export async function createPosmStorageLocation(input: {
  code: string;
  name: string;
  location_type: PosmLocationType;
  region_name?: string;
  address?: string;
  contact_name?: string;
  contact_phone?: string;
  notes?: string;
}): Promise<PosmStorageLocation> {
  const { data, error } = await (supabase.from("posm_storage_locations") as any)
    .insert({
      code: input.code.trim().toUpperCase(),
      name: input.name.trim(),
      location_type: input.location_type,
      region_name: input.region_name?.trim() || null,
      address: input.address?.trim() || null,
      contact_name: input.contact_name?.trim() || null,
      contact_phone: input.contact_phone?.trim() || null,
      notes: input.notes?.trim() || null,
      is_active: true,
    })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data as PosmStorageLocation;
}

export async function updatePosmStorageLocation(
  id: string,
  input: Partial<{
    code: string;
    name: string;
    location_type: PosmLocationType;
    region_name: string | null;
    address: string | null;
    contact_name: string | null;
    contact_phone: string | null;
    notes: string | null;
    is_active: boolean;
  }>
): Promise<PosmStorageLocation> {
  const { data, error } = await (supabase.from("posm_storage_locations") as any)
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data as PosmStorageLocation;
}

export async function createPosmItem(input: {
  sku: string;
  name: string;
  category: string;
  unit: string;
  unit_cost: number;
  reorder_level: number;
  description?: string;
  actor_id?: string | null;
  actor_name?: string | null;
}): Promise<PosmItem> {
  const { data, error } = await (supabase.from("posm_items") as any)
    .insert({
      sku: input.sku.trim().toUpperCase(),
      name: input.name.trim(),
      category: input.category,
      unit: input.unit,
      unit_cost: Math.max(0, Number(input.unit_cost || 0)),
      reorder_level: Math.max(0, Math.round(Number(input.reorder_level || 0))),
      description: input.description?.trim() || null,
      is_active: true,
      created_by_id: input.actor_id || null,
      created_by_name: input.actor_name || null,
    })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return {
    ...data,
    unit_cost: Number(data.unit_cost ?? 0),
    reorder_level: Number(data.reorder_level ?? 0),
  } as PosmItem;
}

export async function updatePosmItem(
  id: string,
  input: Partial<{
    name: string;
    category: string;
    unit: string;
    unit_cost: number;
    reorder_level: number;
    description: string | null;
    is_active: boolean;
  }>
): Promise<PosmItem> {
  const { data, error } = await (supabase.from("posm_items") as any)
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return {
    ...data,
    unit_cost: Number(data.unit_cost ?? 0),
    reorder_level: Number(data.reorder_level ?? 0),
  } as PosmItem;
}

export async function receivePosmStock(input: {
  item_id: string;
  location_id: string;
  quantity: number;
  unit_cost?: number;
  reference_no?: string;
  promotion_name?: string;
  notes?: string;
  actor_id?: string | null;
  actor_name?: string | null;
}) {
  const { data, error } = await (supabase.rpc as any)("posm_receive_stock", {
    p_item_id: input.item_id,
    p_location_id: input.location_id,
    p_quantity: Math.round(input.quantity),
    p_unit_cost: input.unit_cost !== undefined ? input.unit_cost : null,
    p_reference_no: input.reference_no || null,
    p_promotion_name: input.promotion_name || null,
    p_notes: input.notes || null,
    p_actor_id: input.actor_id || null,
    p_actor_name: input.actor_name || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function dispatchPosmMaterial(input: {
  item_id: string;
  from_location_id: string;
  quantity: number;
  to_type: PosmToType;
  to_label: string;
  to_outlet_id?: string | null;
  to_region?: string | null;
  to_staff_id?: string | null;
  dispatch_method?: string;
  waybill_no?: string;
  recipient_name?: string;
  recipient_phone?: string;
  promotion_name?: string;
  status?: PosmMovementStatus;
  notes?: string;
  actor_id?: string | null;
  actor_name?: string | null;
}) {
  const { data, error } = await (supabase.rpc as any)("posm_dispatch_material", {
    p_item_id: input.item_id,
    p_from_location_id: input.from_location_id,
    p_quantity: Math.round(input.quantity),
    p_to_type: input.to_type,
    p_to_label: input.to_label,
    p_to_outlet_id: input.to_outlet_id || null,
    p_to_region: input.to_region || null,
    p_to_staff_id: input.to_staff_id || null,
    p_dispatch_method: input.dispatch_method || null,
    p_waybill_no: input.waybill_no || null,
    p_recipient_name: input.recipient_name || null,
    p_recipient_phone: input.recipient_phone || null,
    p_promotion_name: input.promotion_name || null,
    p_status: input.status || "dispatched",
    p_notes: input.notes || null,
    p_actor_id: input.actor_id || null,
    p_actor_name: input.actor_name || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function transferPosmStock(input: {
  item_id: string;
  from_location_id: string;
  to_location_id: string;
  quantity: number;
  dispatch_method?: string;
  waybill_no?: string;
  promotion_name?: string;
  notes?: string;
  actor_id?: string | null;
  actor_name?: string | null;
}) {
  const { data, error } = await (supabase.rpc as any)("posm_transfer_stock", {
    p_item_id: input.item_id,
    p_from_location_id: input.from_location_id,
    p_to_location_id: input.to_location_id,
    p_quantity: Math.round(input.quantity),
    p_dispatch_method: input.dispatch_method || null,
    p_waybill_no: input.waybill_no || null,
    p_promotion_name: input.promotion_name || null,
    p_notes: input.notes || null,
    p_actor_id: input.actor_id || null,
    p_actor_name: input.actor_name || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function updatePosmMovementStatus(
  movementId: string,
  status: PosmMovementStatus
): Promise<void> {
  const { error } = await (supabase.from("posm_movements") as any)
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", movementId);
  if (error) throw new Error(error.message);
}

export function formatPosmCurrency(amount: number): string {
  return `₦${Math.round(Number(amount || 0)).toLocaleString("en-NG")}`;
}
