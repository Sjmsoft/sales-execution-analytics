import { supabase } from "../lib/supabase";

export interface CompanyDetails {
  companyName: string;
  address: string;
  email: string;
  phone: string;
  website?: string;
  rcNumber?: string;
  whatsappGroupName?: string;
  whatsappGroupUrl?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_COMPANY_DETAILS: CompanyDetails = {
  companyName: "PenEdge Limited",
  address: "Block 1, Plot 8 The Rock Drive, Lekki Phase 1, Lagos, Nigeria",
  email: "Penedgeltd@gmail.com",
  phone: "234-707-1739697",
  website: "",
  rcNumber: "",
  whatsappGroupName: "PenEdge Trade Marketing Group",
  whatsappGroupUrl: "",
};

const STORAGE_KEY_COMPANY_DETAILS = "penedge_company_details_v1";

type Listener = (details: CompanyDetails) => void;
const listeners = new Set<Listener>();

function notifyListeners(details: CompanyDetails) {
  listeners.forEach((fn) => {
    try {
      fn(details);
    } catch {
      // ignore subscriber errors
    }
  });
}

export function subscribeCompanyDetails(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCachedCompanyDetails(): CompanyDetails {
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(STORAGE_KEY_COMPANY_DETAILS);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<CompanyDetails>;
        return {
          companyName: (parsed.companyName || DEFAULT_COMPANY_DETAILS.companyName).trim(),
          address: (parsed.address || DEFAULT_COMPANY_DETAILS.address).trim(),
          email: (parsed.email || DEFAULT_COMPANY_DETAILS.email).trim(),
          phone: (parsed.phone || DEFAULT_COMPANY_DETAILS.phone).trim(),
          website: (parsed.website || "").trim(),
          rcNumber: (parsed.rcNumber || "").trim(),
          whatsappGroupName: (parsed.whatsappGroupName || DEFAULT_COMPANY_DETAILS.whatsappGroupName || "").trim(),
          whatsappGroupUrl: (parsed.whatsappGroupUrl || "").trim(),
          updatedAt: parsed.updatedAt,
          updatedBy: parsed.updatedBy,
        };
      }
    }
  } catch {
    // fallback to defaults
  }
  return { ...DEFAULT_COMPANY_DETAILS };
}

function cacheCompanyDetails(details: CompanyDetails) {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY_COMPANY_DETAILS, JSON.stringify(details));
    }
  } catch {
    // ignore storage errors
  }
}

export async function loadCompanyDetails(): Promise<CompanyDetails> {
  const fallback = getCachedCompanyDetails();
  try {
    const { data, error } = await (supabase.from("company_settings") as any)
      .select("company_name, address, email, phone, website, rc_number, whatsapp_group_name, whatsapp_group_url, updated_at, updated_by")
      .eq("id", "default")
      .maybeSingle();

    if (!error && data) {
      const merged: CompanyDetails = {
        companyName: (data.company_name || DEFAULT_COMPANY_DETAILS.companyName).trim(),
        address: (data.address || DEFAULT_COMPANY_DETAILS.address).trim(),
        email: (data.email || DEFAULT_COMPANY_DETAILS.email).trim(),
        phone: (data.phone || DEFAULT_COMPANY_DETAILS.phone).trim(),
        website: (data.website || "").trim(),
        rcNumber: (data.rc_number || "").trim(),
        whatsappGroupName: (data.whatsapp_group_name || fallback.whatsappGroupName || DEFAULT_COMPANY_DETAILS.whatsappGroupName || "").trim(),
        whatsappGroupUrl: (data.whatsapp_group_url || fallback.whatsappGroupUrl || "").trim(),
        updatedAt: data.updated_at || undefined,
        updatedBy: data.updated_by || undefined,
      };
      cacheCompanyDetails(merged);
      notifyListeners(merged);
      return merged;
    }

    // Fallback query if WhatsApp columns are not yet migrated
    if (error) {
      const { data: baseData, error: baseError } = await (supabase.from("company_settings") as any)
        .select("company_name, address, email, phone, website, rc_number, updated_at, updated_by")
        .eq("id", "default")
        .maybeSingle();
      if (!baseError && baseData) {
        const merged: CompanyDetails = {
          companyName: (baseData.company_name || DEFAULT_COMPANY_DETAILS.companyName).trim(),
          address: (baseData.address || DEFAULT_COMPANY_DETAILS.address).trim(),
          email: (baseData.email || DEFAULT_COMPANY_DETAILS.email).trim(),
          phone: (baseData.phone || DEFAULT_COMPANY_DETAILS.phone).trim(),
          website: (baseData.website || "").trim(),
          rcNumber: (baseData.rc_number || "").trim(),
          whatsappGroupName: fallback.whatsappGroupName || DEFAULT_COMPANY_DETAILS.whatsappGroupName || "",
          whatsappGroupUrl: fallback.whatsappGroupUrl || "",
          updatedAt: baseData.updated_at || undefined,
          updatedBy: baseData.updated_by || undefined,
        };
        cacheCompanyDetails(merged);
        notifyListeners(merged);
        return merged;
      }
    }
  } catch {
    // offline or table not yet created — fall back cleanly
  }
  return fallback;
}

export async function saveCompanyDetails(
  input: CompanyDetails,
  updatedBy?: string
): Promise<{ savedRemotely: boolean; details: CompanyDetails; warning?: string }> {
  const clean: CompanyDetails = {
    companyName: (input.companyName || "").trim() || DEFAULT_COMPANY_DETAILS.companyName,
    address: (input.address || "").trim() || DEFAULT_COMPANY_DETAILS.address,
    email: (input.email || "").trim() || DEFAULT_COMPANY_DETAILS.email,
    phone: (input.phone || "").trim() || DEFAULT_COMPANY_DETAILS.phone,
    website: (input.website || "").trim(),
    rcNumber: (input.rcNumber || "").trim(),
    whatsappGroupName: (input.whatsappGroupName || "").trim() || DEFAULT_COMPANY_DETAILS.whatsappGroupName,
    whatsappGroupUrl: (input.whatsappGroupUrl || "").trim(),
    updatedAt: new Date().toISOString(),
    updatedBy: updatedBy || "Administrator",
  };

  cacheCompanyDetails(clean);
  notifyListeners(clean);

  try {
    const { error } = await (supabase.from("company_settings") as any).upsert(
      {
        id: "default",
        company_name: clean.companyName,
        address: clean.address,
        email: clean.email,
        phone: clean.phone,
        website: clean.website || null,
        rc_number: clean.rcNumber || null,
        whatsapp_group_name: clean.whatsappGroupName || null,
        whatsapp_group_url: clean.whatsappGroupUrl || null,
        updated_at: clean.updatedAt,
        updated_by: clean.updatedBy,
      },
      { onConflict: "id" }
    );

    if (error && /whatsapp_group/i.test(error.message || "")) {
      // Retry without WhatsApp columns if migration not yet applied
      const { error: baseErr } = await (supabase.from("company_settings") as any).upsert(
        {
          id: "default",
          company_name: clean.companyName,
          address: clean.address,
          email: clean.email,
          phone: clean.phone,
          website: clean.website || null,
          rc_number: clean.rcNumber || null,
          updated_at: clean.updatedAt,
          updated_by: clean.updatedBy,
        },
        { onConflict: "id" }
      );
      if (!baseErr) {
        return {
          savedRemotely: true,
          details: clean,
          warning: "Saved WhatsApp group locally. Run the TMM migration in Supabase to sync the WhatsApp link across all devices.",
        };
      }
    }

    if (error) {
      return {
        savedRemotely: false,
        details: clean,
        warning: `Saved locally, but Supabase sync returned: ${error.message}`,
      };
    }
    return { savedRemotely: true, details: clean };
  } catch (err: unknown) {
    return {
      savedRemotely: false,
      details: clean,
      warning:
        err instanceof Error
          ? `Saved locally, but Supabase sync failed: ${err.message}`
          : "Saved locally (offline mode).",
    };
  }
}

/**
 * Formats a comma-separated address into 2–3 balanced lines for the invoice header.
 */
export function formatCompanyAddressLines(address: string): string[] {
  const parts = (address || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length <= 2) return [address.trim()].filter(Boolean);
  if (parts.length === 3) {
    return [`${parts[0]},`, `${parts[1]},`, parts[2]];
  }
  // e.g. ["Block 1", "Plot 8 The Rock Drive", "Lekki Phase 1", "Lagos", "Nigeria"]
  const line1 = `${parts.slice(0, 2).join(", ")},`;
  const line2 = parts.length > 4 ? `${parts.slice(2, -2).join(", ")},` : `${parts[2]},`;
  const line3 = parts.slice(-2).join(", ");
  return [line1, line2, line3];
}
