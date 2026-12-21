import { supabase } from "../lib/supabase";
import { formatWhatsAppPhone } from "./userManagementService";

export const EXTERNAL_WHATSAPP_CATEGORIES = [
  "Partner",
  "Supplier",
  "Distributor",
  "Outlet Owner",
  "Agency / Media",
  "Logistics",
  "Regulatory",
  "General",
] as const;

export type ExternalWhatsAppCategory =
  | (typeof EXTERNAL_WHATSAPP_CATEGORIES)[number]
  | string;

export interface ExternalWhatsAppContact {
  id: string;
  name: string;
  phone: string;
  category: ExternalWhatsAppCategory;
  notes?: string | null;
  addedById?: string | null;
  addedByName?: string | null;
  addedByRole?: string | null;
  createdAt: string;
  updatedAt: string;
}

const STORAGE_KEY_CONTACTS = "penedge_external_whatsapp_contacts_v1";

function readLocalContacts(): ExternalWhatsAppContact[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(STORAGE_KEY_CONTACTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalContacts(items: ExternalWhatsAppContact[]) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(STORAGE_KEY_CONTACTS, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

function generateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function mapDbRow(row: any): ExternalWhatsAppContact {
  return {
    id: row.id,
    name: row.name || "Contact",
    phone: row.phone || "",
    category: row.category || "General",
    notes: row.notes ?? null,
    addedById: row.added_by_id ?? null,
    addedByName: row.added_by_name ?? null,
    addedByRole: row.added_by_role ?? null,
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || row.created_at || new Date().toISOString(),
  };
}

/**
 * Returns a clean `https://wa.me/<digits>` URL for an external phone number.
 */
export function buildExternalWhatsAppUrl(phone: string, text?: string): string {
  const digits = formatWhatsAppPhone(phone);
  if (!digits) return "";
  if (text && text.trim()) {
    return `https://wa.me/${digits}?text=${encodeURIComponent(text.trim())}`;
  }
  return `https://wa.me/${digits}`;
}

export function openExternalWhatsAppChat(phone: string, text?: string): boolean {
  const url = buildExternalWhatsAppUrl(phone, text);
  if (!url) return false;
  window.open(url, "_blank", "noopener,noreferrer");
  return true;
}

export async function loadExternalWhatsAppContacts(): Promise<ExternalWhatsAppContact[]> {
  const local = readLocalContacts();
  try {
    const { data, error } = await (supabase.from("external_whatsapp_contacts") as any)
      .select("id, name, phone, category, notes, added_by_id, added_by_name, added_by_role, created_at, updated_at")
      .order("created_at", { ascending: false });

    if (!error && Array.isArray(data)) {
      const mapped = data.map(mapDbRow);
      writeLocalContacts(mapped);
      return mapped;
    }
  } catch {
    // offline or migration not applied yet
  }
  return local;
}

export async function saveExternalWhatsAppContact(params: {
  id?: string;
  name: string;
  phone: string;
  category: string;
  notes?: string;
  addedById?: string | null;
  addedByName?: string | null;
  addedByRole?: string | null;
}): Promise<{
  contact: ExternalWhatsAppContact;
  savedRemotely: boolean;
  warning?: string;
}> {
  const cleanName = params.name.trim();
  const cleanPhone = params.phone.trim();
  const digits = formatWhatsAppPhone(cleanPhone);

  if (!cleanName) {
    throw new Error("Please enter a contact or organization name.");
  }
  if (!digits || digits.length < 7) {
    throw new Error("Please enter a valid WhatsApp phone number.");
  }

  const now = new Date().toISOString();
  const isEdit = Boolean(params.id);
  const id = params.id || generateId();

  const contact: ExternalWhatsAppContact = {
    id,
    name: cleanName,
    phone: cleanPhone,
    category: (params.category || "General").trim(),
    notes: params.notes?.trim() || null,
    addedById: params.addedById ?? null,
    addedByName: params.addedByName ?? null,
    addedByRole: params.addedByRole ?? null,
    createdAt: now,
    updatedAt: now,
  };

  // Update local cache
  const existing = readLocalContacts();
  const next = isEdit
    ? existing.map((c) => (c.id === id ? { ...c, ...contact, createdAt: c.createdAt } : c))
    : [contact, ...existing];
  writeLocalContacts(next);

  try {
    const payload = {
      id: contact.id,
      name: contact.name,
      phone: contact.phone,
      category: contact.category,
      notes: contact.notes,
      added_by_id: contact.addedById,
      added_by_name: contact.addedByName,
      added_by_role: contact.addedByRole,
      updated_at: now,
    };

    const { data, error } = isEdit
      ? await (supabase.from("external_whatsapp_contacts") as any)
          .update({
            name: payload.name,
            phone: payload.phone,
            category: payload.category,
            notes: payload.notes,
            updated_at: now,
          })
          .eq("id", id)
          .select()
          .maybeSingle()
      : await (supabase.from("external_whatsapp_contacts") as any)
          .insert({ ...payload, created_at: now })
          .select()
          .maybeSingle();

    if (error) {
      return {
        contact,
        savedRemotely: false,
        warning: `Saved locally. Could not sync to Supabase: ${error.message}`,
      };
    }

    return {
      contact: data ? mapDbRow(data) : contact,
      savedRemotely: true,
    };
  } catch (err: any) {
    return {
      contact,
      savedRemotely: false,
      warning: err?.message
        ? `Saved locally (offline): ${err.message}`
        : "Saved locally (offline mode).",
    };
  }
}

export async function deleteExternalWhatsAppContact(id: string): Promise<{
  deletedRemotely: boolean;
  warning?: string;
}> {
  const existing = readLocalContacts();
  writeLocalContacts(existing.filter((c) => c.id !== id));

  try {
    const { error } = await (supabase.from("external_whatsapp_contacts") as any)
      .delete()
      .eq("id", id);

    if (error) {
      return {
        deletedRemotely: false,
        warning: `Removed locally. Could not delete in Supabase: ${error.message}`,
      };
    }
    return { deletedRemotely: true };
  } catch {
    return { deletedRemotely: false };
  }
}
