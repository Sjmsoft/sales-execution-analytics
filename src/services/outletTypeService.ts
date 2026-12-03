import { supabase } from "../lib/supabase";
import { generateUuid, isValidUuid } from "./referenceService";

export type OutletTypeItem = {
  id: string;
  name: string;
  key: string;
  description?: string;
  color?: string;
  sort_order?: number;
  is_active: boolean;
  created_at?: string;
};

export const DEFAULT_OUTLET_TYPES: OutletTypeItem[] = [
  {
    id: "b0000000-0000-4000-8000-000000000001",
    name: "ON-TRADE",
    key: "on-trade",
    description: "On-premise consumption venues (Bar, Restaurant, Hotel, Club)",
    color: "#E91E63",
    sort_order: 1,
    is_active: true,
  },
  {
    id: "b0000000-0000-4000-8000-000000000002",
    name: "OFF-TRADE",
    key: "off-trade",
    description: "Off-premise retail stores (Supermarket, Liquor Store, Grocery)",
    color: "#7C3AED",
    sort_order: 2,
    is_active: true,
  },
  {
    id: "b0000000-0000-4000-8000-000000000003",
    name: "KEY ACCOUNT",
    key: "key_account",
    description: "Strategic high-volume key accounts & chain stores",
    color: "#D946EF",
    sort_order: 3,
    is_active: true,
  },
  {
    id: "b0000000-0000-4000-8000-000000000004",
    name: "Modern Trade",
    key: "mt",
    description: "Modern retail chains & hypermarkets",
    color: "#EC4899",
    sort_order: 4,
    is_active: true,
  },
];

const STORAGE_KEY_OUTLET_TYPES = "penedge_configured_outlet_types_v1";

function mapRemoteRow(t: any, idx: number): OutletTypeItem {
  return {
    id: String(t.id || generateUuid()),
    name: t.name || t.type_name || "Unnamed Type",
    key:
      t.key ||
      t.type_key ||
      (t.name ? String(t.name).toLowerCase().replace(/\s+/g, "_") : `type_${idx + 1}`),
    description: t.description || "",
    color: t.color || "#075544",
    sort_order: t.sort_order ?? idx + 1,
    is_active: t.is_active ?? true,
    created_at: t.created_at,
  };
}

/**
 * Gets all configured outlet types from Supabase (with localStorage fallback when offline).
 */
export async function getOutletTypes(): Promise<OutletTypeItem[]> {
  let cached: OutletTypeItem[] | null = null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_OUTLET_TYPES);
    if (raw) {
      cached = JSON.parse(raw);
    }
  } catch (e) {
    console.warn("localStorage outlet types read error:", e);
  }

  try {
    const { data, error } = await supabase
      .from("outlet_types")
      .select("*")
      .order("sort_order", { ascending: true });

    if (!error && data && data.length > 0) {
      const remote = data.map((t: any, idx: number) => mapRemoteRow(t, idx));
      try {
        localStorage.setItem(STORAGE_KEY_OUTLET_TYPES, JSON.stringify(remote));
      } catch {}
      return remote;
    }
  } catch (err) {
    console.warn("Supabase outlet_types fetch notice:", err);
  }

  if (cached && cached.length > 0) {
    return cached;
  }

  try {
    localStorage.setItem(STORAGE_KEY_OUTLET_TYPES, JSON.stringify(DEFAULT_OUTLET_TYPES));
  } catch {}
  return DEFAULT_OUTLET_TYPES;
}

/**
 * Saves (creates or updates) an outlet type directly to Supabase and updates local cache.
 */
export async function saveOutletType(
  item: Partial<OutletTypeItem> & { name: string; key: string }
): Promise<{ success: boolean; data?: OutletTypeItem; message?: string }> {
  const current = await getOutletTypes();

  const key = item.key.trim().toLowerCase().replace(/\s+/g, "_");
  const name = item.name.trim();
  const hasValidExistingUuid = Boolean(item.id && isValidUuid(item.id));
  const id = hasValidExistingUuid ? item.id! : generateUuid();

  // Validate duplicate key or name
  const duplicate = current.find(
    (t) =>
      t.id !== item.id &&
      t.id !== id &&
      (t.key.toLowerCase() === key || t.name.toLowerCase() === name.toLowerCase())
  );
  if (duplicate) {
    return {
      success: false,
      message: `An outlet type with key "${key}" or name "${name}" already exists.`,
    };
  }

  const nowIso = new Date().toISOString();
  const payload = {
    name,
    key,
    description: item.description?.trim() || "",
    color: item.color || "#E91E63",
    sort_order: item.sort_order ?? current.length + 1,
    is_active: item.is_active ?? true,
    updated_at: nowIso,
  };
  const insertPayload = {
    id,
    ...payload,
    created_at: item.created_at || nowIso,
  };

  // Write to Supabase first and verify no error occurred
  try {
    let savedRow: any = null;

    if (hasValidExistingUuid) {
      const { data, error } = await (supabase.from("outlet_types") as any)
        .upsert(insertPayload, { onConflict: "id" })
        .select("*")
        .single();

      if (error) {
        return {
          success: false,
          message: `Failed to save outlet type in Supabase: ${error.message}`,
        };
      }
      savedRow = data;
    } else {
      // Check if a row with this key already exists in Supabase (e.g. migrating legacy "type-01" cache)
      const { data: existingByKey } = await (supabase.from("outlet_types") as any)
        .select("id")
        .ilike("key", key)
        .maybeSingle();

      if (existingByKey?.id) {
        const { data, error } = await (supabase.from("outlet_types") as any)
          .update(payload)
          .eq("id", existingByKey.id)
          .select("*")
          .single();

        if (error) {
          return {
            success: false,
            message: `Failed to update outlet type in Supabase: ${error.message}`,
          };
        }
        savedRow = data;
      } else {
        const { data, error } = await (supabase.from("outlet_types") as any)
          .insert(insertPayload)
          .select("*")
          .single();

        if (error) {
          return {
            success: false,
            message: `Failed to create outlet type in Supabase: ${error.message}`,
          };
        }
        savedRow = data;
      }
    }

    const persisted = mapRemoteRow(savedRow || { id, ...payload }, current.length);
    const updatedList = item.id
      ? current.map((t) => (t.id === item.id || t.id === persisted.id ? persisted : t))
      : [...current.filter((t) => t.id !== persisted.id), persisted];

    try {
      localStorage.setItem(STORAGE_KEY_OUTLET_TYPES, JSON.stringify(updatedList));
    } catch (e) {
      console.warn("localStorage save error:", e);
    }

    return { success: true, data: persisted };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || "Failed to write outlet type to Supabase.",
    };
  }
}

/**
 * Deletes an outlet type from Supabase first, then removes from local cache.
 */
export async function deleteOutletType(
  id: string
): Promise<{ success: boolean; message?: string }> {
  const current = await getOutletTypes();
  const target = current.find((t) => t.id === id);

  try {
    let deleteErr: any = null;
    if (isValidUuid(id)) {
      const { error } = await supabase.from("outlet_types").delete().eq("id", id);
      deleteErr = error;
    } else if (target?.key) {
      const { error } = await supabase.from("outlet_types").delete().ilike("key", target.key);
      deleteErr = error;
    }

    if (deleteErr) {
      return {
        success: false,
        message: `Failed to delete outlet type from Supabase: ${deleteErr.message}`,
      };
    }
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || "Failed to delete outlet type from Supabase.",
    };
  }

  const updatedList = current.filter((t) => t.id !== id);
  try {
    localStorage.setItem(STORAGE_KEY_OUTLET_TYPES, JSON.stringify(updatedList));
  } catch (e) {
    console.warn("localStorage delete error:", e);
  }

  return { success: true };
}
