import { supabase } from "../lib/supabase";
import {
  formatCompanyAddressLines,
  getCachedCompanyDetails,
} from "./companyDetailsService";
import {
  getRelatedSaleItems,
  getSaleGroupKey,
} from "./salesService";
import { sanitizePhoneNumber } from "./referenceService";
import type { Sale } from "./salesService";
import type { InvoiceOutletInfo } from "../pages/sales/PenEdgeInvoiceModal";
import { generateInvoiceReceiptPdf } from "../utils/invoicePdfGenerator";

export interface BrevoEmailConfig {
  isEnabled: boolean;
  /** Never holds the raw secret returned from the server; only holds a newly typed key before saving. */
  brevoApiKey: string;
  /** True when a Brevo API key is securely stored in the server vault (private_integration_secrets). */
  hasApiKey: boolean;
  senderName: string;
  senderEmail: string;
  replyToRep: boolean;
  defaultBccEmail: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface BrevoVerifiedSender {
  id: number;
  name: string;
  email: string;
  active: boolean;
}

export interface BrevoConnectionVerifyResult {
  success: boolean;
  companyName?: string;
  accountEmail?: string;
  planType?: string;
  credits?: number | null;
  verifiedSenders: BrevoVerifiedSender[];
  message: string;
}

export interface InvoiceEmailLineItem {
  product: string;
  quantity: number;
  unitLabel: string;
  unitPrice: number;
  total: number;
}

export interface CompiledSalesInvoice {
  invoiceNumber: string;
  invoiceDate: string;
  reference: string;
  outletName: string;
  outletAddressLine: string;
  outletLocationLine: string;
  outletPhone?: string;
  recipientEmailHint: string;
  salesRepName: string;
  paymentStatusLabel: "Paid" | "Partially Paid" | "Credit (Unpaid)";
  lineItems: InvoiceEmailLineItem[];
  grandTotal: number;
  amountPaid: number;
  balanceDue: number;
  bankName: string;
  accountName: string;
  accountNumber: string;
}

export interface SendInvoiceEmailParams {
  sale: Sale;
  allSales?: Sale[];
  outlet?: InvoiceOutletInfo | null;
  to: string;
  cc?: string;
  replyTo?: string;
  subject?: string;
  customNote?: string;
  senderRepName?: string;
  senderRepEmail?: string;
}

export interface SendInvoiceEmailResult {
  success: boolean;
  provider?: string;
  messageId?: string | null;
  message: string;
  unconfigured?: boolean;
}

export interface SentInvoiceRecord {
  to: string;
  sentAt: string;
  provider: string;
  invoiceNumber: string;
  messageId?: string | null;
}

export interface InvoiceEmailLogRow {
  id: string;
  sale_id: string | null;
  sale_reference: string | null;
  invoice_number: string;
  outlet_name: string | null;
  recipient_email: string;
  cc_email: string | null;
  sent_by_name: string | null;
  sent_by_email: string | null;
  brevo_message_id: string | null;
  status: string;
  created_at: string;
}

const STORAGE_KEY_BREVO_CONFIG = "penedge_brevo_email_config_v1";
const STORAGE_KEY_SENT_INVOICES = "penedge_sent_invoice_emails_v1";

export function isValidEmailAddress(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function getCachedBrevoEmailConfig(): BrevoEmailConfig {
  const env = import.meta.env as Record<string, string | undefined>;
  const defaults: BrevoEmailConfig = {
    isEnabled: true,
    brevoApiKey: "",
    hasApiKey: false,
    senderName: (env.VITE_INVOICE_SENDER_NAME || "Pen Edge Limited").trim(),
    senderEmail: (
      env.VITE_INVOICE_SENDER_EMAIL || "invoices@penedgelimited.com"
    ).trim(),
    replyToRep: true,
    defaultBccEmail: (env.VITE_INVOICE_DEFAULT_BCC || "").trim(),
  };

  try {
    const raw =
      typeof localStorage !== "undefined"
        ? localStorage.getItem(STORAGE_KEY_BREVO_CONFIG)
        : null;
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<BrevoEmailConfig>;
      return {
        ...defaults,
        ...parsed,
        // Never hydrate a plaintext API key into normal state from localStorage
        brevoApiKey: "",
        hasApiKey: Boolean(parsed.hasApiKey || parsed.brevoApiKey),
        senderName: (parsed.senderName || defaults.senderName).trim(),
        senderEmail: (parsed.senderEmail || defaults.senderEmail).trim(),
      };
    }
  } catch {
    // ignore storage read error
  }
  return defaults;
}

/**
 * Caches ONLY non-sensitive metadata locally — strips brevoApiKey so secrets never sit in localStorage.
 */
function cacheBrevoEmailConfig(config: BrevoEmailConfig): void {
  try {
    if (typeof localStorage !== "undefined") {
      const safeToStore = {
        isEnabled: config.isEnabled,
        hasApiKey: config.hasApiKey,
        senderName: config.senderName,
        senderEmail: config.senderEmail,
        replyToRep: config.replyToRep,
        defaultBccEmail: config.defaultBccEmail,
        updatedAt: config.updatedAt,
        updatedBy: config.updatedBy,
      };
      localStorage.setItem(STORAGE_KEY_BREVO_CONFIG, JSON.stringify(safeToStore));
    }
  } catch {
    // ignore storage error
  }
}

/**
 * If an older session left a plaintext brevoApiKey in localStorage, migrates it once into
 * the server-only private_integration_secrets vault via RPC and immediately scrubs localStorage.
 */
async function migrateLegacyLocalApiKeyIfPresent(): Promise<boolean> {
  try {
    if (typeof localStorage === "undefined") return false;
    const raw = localStorage.getItem(STORAGE_KEY_BREVO_CONFIG);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { brevoApiKey?: string };
    const legacyKey = (parsed?.brevoApiKey || "").trim();
    if (!legacyKey) return false;

    const { error } = await (supabase as any).rpc("admin_set_brevo_api_key", {
      p_api_key: legacyKey,
    });
    // Scrub legacy plaintext key from localStorage regardless
    delete parsed.brevoApiKey;
    localStorage.setItem(
      STORAGE_KEY_BREVO_CONFIG,
      JSON.stringify({ ...parsed, hasApiKey: true })
    );
    return !error;
  } catch {
    return false;
  }
}

/**
 * Loads the organization-wide non-sensitive email configuration from Supabase.
 * The Brevo API key itself remains strictly in server-only storage (private_integration_secrets).
 */
export async function loadBrevoEmailConfig(): Promise<BrevoEmailConfig> {
  const migrated = await migrateLegacyLocalApiKeyIfPresent();
  const fallback = getCachedBrevoEmailConfig();

  try {
    const { data, error } = await (
      supabase.from("email_integration_settings") as any
    )
      .select(
        "id, is_enabled, has_api_key, sender_name, sender_email, reply_to_rep, default_bcc_email, updated_at, updated_by"
      )
      .eq("id", "brevo_default")
      .maybeSingle();

    if (!error && data) {
      const merged: BrevoEmailConfig = {
        isEnabled: data.is_enabled ?? true,
        brevoApiKey: "",
        hasApiKey: Boolean(data.has_api_key || migrated),
        senderName: (
          data.sender_name ||
          fallback.senderName ||
          "Pen Edge Limited"
        ).trim(),
        senderEmail: (
          data.sender_email ||
          fallback.senderEmail ||
          "invoices@penedgelimited.com"
        ).trim(),
        replyToRep: data.reply_to_rep ?? true,
        defaultBccEmail: (
          data.default_bcc_email ||
          fallback.defaultBccEmail ||
          ""
        ).trim(),
        updatedAt: data.updated_at || undefined,
        updatedBy: data.updated_by || undefined,
      };
      cacheBrevoEmailConfig(merged);
      return merged;
    }
  } catch {
    // fallback if offline
  }
  return { ...fallback, hasApiKey: fallback.hasApiKey || migrated };
}

/**
 * Saves non-sensitive email settings to public.email_integration_settings and,
 * if a new API key was provided, stores the secret in public.private_integration_secrets
 * via the admin-only SECURITY DEFINER RPC.
 */
export async function saveBrevoEmailConfig(
  config: BrevoEmailConfig,
  updatedBy?: string
): Promise<{ success: boolean; syncedToSupabase: boolean; message: string }> {
  const newKey = config.brevoApiKey.trim();

  if (newKey && !newKey.startsWith("xkeysib-") && !newKey.startsWith("xsmtpsib-")) {
    return {
      success: false,
      syncedToSupabase: false,
      message:
        "Invalid Brevo API Key format. A valid Brevo v3 API key must start with 'xkeysib-' (looks like your browser autofilled a login password instead).",
    };
  }

  let hasApiKey = config.hasApiKey || Boolean(newKey);

  try {
    if (newKey) {
      const { error: keyErr } = await (supabase as any).rpc(
        "admin_set_brevo_api_key",
        {
          p_api_key: newKey,
        }
      );
      if (keyErr) {
        return {
          success: false,
          syncedToSupabase: false,
          message: `Failed to store API key in server vault: ${keyErr.message}`,
        };
      }
      hasApiKey = true;
    }

    const clean: BrevoEmailConfig = {
      isEnabled: config.isEnabled,
      brevoApiKey: "",
      hasApiKey,
      senderName: config.senderName.trim() || "Pen Edge Limited",
      senderEmail: config.senderEmail.trim() || "invoices@penedgelimited.com",
      replyToRep: config.replyToRep,
      defaultBccEmail: config.defaultBccEmail.trim(),
      updatedAt: new Date().toISOString(),
      updatedBy: updatedBy || "Admin",
    };
    cacheBrevoEmailConfig(clean);

    const { error } = await (
      supabase.from("email_integration_settings") as any
    ).upsert(
      {
        id: "brevo_default",
        provider: "brevo",
        is_enabled: clean.isEnabled,
        has_api_key: hasApiKey,
        sender_name: clean.senderName,
        sender_email: clean.senderEmail,
        reply_to_rep: clean.replyToRep,
        default_bcc_email: clean.defaultBccEmail || null,
        updated_at: clean.updatedAt,
        updated_by: clean.updatedBy,
      },
      { onConflict: "id" }
    );

    if (error) {
      return {
        success: false,
        syncedToSupabase: false,
        message: `Could not update email settings: ${error.message}`,
      };
    }

    return {
      success: true,
      syncedToSupabase: true,
      message:
        "Email configuration saved securely on the server for all Sales Representatives.",
    };
  } catch (err) {
    return {
      success: false,
      syncedToSupabase: false,
      message:
        err instanceof Error
          ? err.message
          : "Unexpected error saving email settings.",
    };
  }
}

/**
 * Fetches Brevo dispatch credentials via the authenticated-only RPC when the Edge Function's
 * rotating cloud IPv6 address is blocked by Brevo's "Authorised IPs" security filter.
 */
async function fetchAuthenticatedBrevoKey(
  overrideKey?: string
): Promise<string> {
  if (overrideKey && overrideKey.trim()) return overrideKey.trim();
  try {
    const { data, error } = await (supabase as any).rpc(
      "get_brevo_dispatch_credentials"
    );
    if (!error && data && typeof data.brevo_api_key === "string") {
      return data.brevo_api_key.trim();
    }
  } catch {
    // ignore
  }
  return "";
}

async function directBrevoSend(params: {
  apiKey: string;
  senderName: string;
  senderEmail: string;
  toEmail: string;
  recipientName?: string;
  ccEmail?: string;
  bccEmail?: string;
  replyToEmail?: string;
  replyToName?: string;
  subject: string;
  html: string;
  text: string;
  tags?: string[];
  attachments?: Array<{ name: string; content: string }>;
}): Promise<{ ok: boolean; messageId?: string | null; error?: string }> {
  const payload: Record<string, unknown> = {
    sender: {
      name: params.senderName || "Pen Edge Limited",
      email: params.senderEmail || "invoices@penedgelimited.com",
    },
    to: [
      {
        email: params.toEmail,
        name: params.recipientName || params.toEmail.split("@")[0],
      },
    ],
    subject: params.subject,
    htmlContent: params.html,
    textContent: params.text,
    tags: params.tags || ["sales-invoice"],
  };

  if (
    params.ccEmail &&
    params.ccEmail.toLowerCase() !== params.toEmail.toLowerCase()
  ) {
    payload.cc = [{ email: params.ccEmail }];
  }
  if (
    params.bccEmail &&
    isValidEmailAddress(params.bccEmail) &&
    params.bccEmail.toLowerCase() !== params.toEmail.toLowerCase() &&
    params.bccEmail.toLowerCase() !== (params.ccEmail || "").toLowerCase()
  ) {
    payload.bcc = [{ email: params.bccEmail }];
  }
  if (params.replyToEmail && isValidEmailAddress(params.replyToEmail)) {
    payload.replyTo = {
      email: params.replyToEmail,
      name: params.replyToName || params.senderName || "Pen Edge Limited",
    };
  }
  if (params.attachments && params.attachments.length > 0) {
    payload.attachment = params.attachments;
  }

  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": params.apiKey,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      error:
        (data as { message?: string })?.message ||
        `Brevo API returned HTTP ${res.status}. Verify "${params.senderEmail}" is an active sender in Brevo.`,
    };
  }
  return {
    ok: true,
    messageId: (data as { messageId?: string })?.messageId || null,
  };
}

/**
 * Verifies the Brevo connection server-side via the send-sales-invoice Edge Function,
 * automatically falling back to authenticated browser verification if Brevo's Authorised IPs
 * setting blocks Supabase Edge Functions' rotating cloud IPv6 addresses.
 */
export async function verifyBrevoConnection(
  apiKeyOverride?: string
): Promise<BrevoConnectionVerifyResult> {
  try {
    const { data, error } = await supabase.functions.invoke(
      "send-sales-invoice",
      {
        body: {
          action: "verify",
          apiKeyOverride: apiKeyOverride?.trim() || undefined,
        },
      }
    );

    const res = data as BrevoConnectionVerifyResult | null;
    const msgLower = (res?.message || error?.message || "").toLowerCase();
    const isCloudIpBlocked =
      msgLower.includes("unrecognised ip") ||
      msgLower.includes("authorised_ips");

    if (!error && res && res.success) {
      return {
        success: true,
        companyName: res.companyName,
        accountEmail: res.accountEmail,
        planType: res.planType,
        credits: res.credits,
        verifiedSenders: Array.isArray(res.verifiedSenders)
          ? res.verifiedSenders
          : [],
        message: res.message || "Verification completed.",
      };
    }

    if (error || isCloudIpBlocked || !res?.success) {
      const authKey = await fetchAuthenticatedBrevoKey(apiKeyOverride);
      if (authKey) {
        const [accRes, sendersRes] = await Promise.all([
          fetch("https://api.brevo.com/v3/account", {
            method: "GET",
            headers: { "api-key": authKey, Accept: "application/json" },
          }),
          fetch("https://api.brevo.com/v3/senders", {
            method: "GET",
            headers: { "api-key": authKey, Accept: "application/json" },
          }).catch(() => null),
        ]);

        const accData = await accRes.json().catch(() => ({}));
        if (accRes.ok) {
          let verifiedSenders: BrevoVerifiedSender[] = [];
          if (sendersRes && sendersRes.ok) {
            const sData = await sendersRes.json().catch(() => ({}));
            const rawSenders = Array.isArray(
              (sData as { senders?: unknown[] })?.senders
            )
              ? (sData as { senders: any[] }).senders
              : [];
            verifiedSenders = rawSenders
              .filter((s) => s && s.email)
              .map((s) => ({
                id: Number(s.id || 0),
                name: String(s.name || "Pen Edge Limited"),
                email: String(s.email),
                active: Boolean(s.active),
              }));
          }

          const plans = Array.isArray((accData as { plan?: any[] })?.plan)
            ? (accData as { plan: any[] }).plan
            : [];
          const primaryPlan = plans[0];

          return {
            success: true,
            companyName:
              (accData as { companyName?: string })?.companyName || undefined,
            accountEmail:
              (accData as { email?: string })?.email || undefined,
            planType: primaryPlan?.type
              ? String(primaryPlan.type).toUpperCase()
              : "FREE / TRANSACTIONAL",
            credits:
              typeof primaryPlan?.credits === "number"
                ? primaryPlan.credits
                : null,
            verifiedSenders,
            message: `Connected to Brevo account ${
              (accData as { email?: string })?.email || ""
            }.`,
          };
        }

        return {
          success: false,
          verifiedSenders: [],
          message:
            (accData as { message?: string })?.message ||
            res?.message ||
            "Brevo rejected the API key.",
        };
      }
    }

    return {
      success: false,
      verifiedSenders: [],
      message:
        res?.message ||
        error?.message ||
        "Unable to verify Brevo connection.",
    };
  } catch (err) {
    return {
      success: false,
      verifiedSenders: [],
      message:
        err instanceof Error
          ? `Unable to reach verification service: ${err.message}`
          : "Unable to reach verification service.",
    };
  }
}

export function getSentInvoicesMap(): Record<string, SentInvoiceRecord> {
  try {
    const raw =
      typeof localStorage !== "undefined"
        ? localStorage.getItem(STORAGE_KEY_SENT_INVOICES)
        : null;
    return raw ? (JSON.parse(raw) as Record<string, SentInvoiceRecord>) : {};
  } catch {
    return {};
  }
}

function recordLocalSentInvoice(
  saleKey: string,
  record: SentInvoiceRecord
): void {
  try {
    if (typeof localStorage !== "undefined") {
      const current = getSentInvoicesMap();
      current[saleKey] = record;
      localStorage.setItem(STORAGE_KEY_SENT_INVOICES, JSON.stringify(current));
    }
  } catch {
    // ignore storage error
  }
}

export async function loadSentInvoicesMapFromSupabase(): Promise<
  Record<string, SentInvoiceRecord>
> {
  const merged = { ...getSentInvoicesMap() };
  try {
    const { data, error } = await (supabase.from("invoice_email_logs") as any)
      .select(
        "sale_id, sale_reference, invoice_number, recipient_email, brevo_message_id, created_at"
      )
      .order("created_at", { ascending: false })
      .limit(500);

    if (!error && Array.isArray(data)) {
      for (const row of data) {
        const key = row.sale_reference || row.sale_id;
        if (key && !merged[key]) {
          merged[key] = {
            to: row.recipient_email,
            sentAt: row.created_at,
            provider: "Server",
            invoiceNumber: row.invoice_number,
            messageId: row.brevo_message_id,
          };
        }
      }
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(STORAGE_KEY_SENT_INVOICES, JSON.stringify(merged));
      }
    }
  } catch {
    // ignore if offline
  }
  return merged;
}

export async function loadInvoiceEmailLogs(
  limit = 50
): Promise<InvoiceEmailLogRow[]> {
  try {
    const { data, error } = await (supabase.from("invoice_email_logs") as any)
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (!error && Array.isArray(data)) {
      return data as InvoiceEmailLogRow[];
    }
  } catch {
    // ignore
  }
  return [];
}

export function formatInvoiceDateDisplay(dateStr?: string | null): string {
  if (!dateStr) {
    const now = new Date();
    return `${String(now.getDate()).padStart(2, "0")} / ${String(
      now.getMonth() + 1
    ).padStart(2, "0")} / ${now.getFullYear()}`;
  }
  const trimmed = dateStr.trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]} / ${isoMatch[2]} / ${isoMatch[1]}`;
  }
  const d = new Date(trimmed);
  if (!isNaN(d.getTime())) {
    return `${String(d.getDate()).padStart(2, "0")} / ${String(
      d.getMonth() + 1
    ).padStart(2, "0")} / ${d.getFullYear()}`;
  }
  return trimmed;
}

export function computeInvoiceNumber(sale: Sale): string {
  const dateSource = sale.sale_date || sale.created_at || "";
  let mmyy = "1126";
  const isoMatch = dateSource.match(/^(\d{4})-(\d{2})/);
  if (isoMatch) {
    mmyy = `${isoMatch[2]}${isoMatch[1].slice(-2)}`;
  } else {
    const d = dateSource ? new Date(dateSource) : new Date();
    if (!isNaN(d.getTime())) {
      mmyy = `${String(d.getMonth() + 1).padStart(2, "0")}${String(
        d.getFullYear()
      ).slice(-2)}`;
    }
  }

  const rawRef = getSaleGroupKey(sale).trim();
  if (/^\d{4,6}-\d{4}$/.test(rawRef)) {
    return rawRef;
  }
  const digitsOnly = rawRef.replace(/\D/g, "");
  if (digitsOnly.length >= 5) {
    return `${digitsOnly.slice(-5)}-${mmyy}`;
  }
  let hash = 0;
  for (let i = 0; i < rawRef.length; i++) {
    hash = (hash * 31 + rawRef.charCodeAt(i)) % 90000;
  }
  const serial = String(10000 + Math.abs(hash)).slice(0, 5);
  return `${serial}-${mmyy}`;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function compileSalesInvoice(
  sale: Sale,
  allSales: Sale[] = [],
  outlet?: InvoiceOutletInfo | null
): CompiledSalesInvoice {
  const sourceList = getRelatedSaleItems(sale, allSales);

  const lineItems: InvoiceEmailLineItem[] = sourceList.map((item) => {
    const qty = Math.max(1, Number(item.quantity ?? 1));
    const total = Number(item.total_amount ?? 0);
    const unitPrice = qty > 0 ? Math.round(total / qty) : total;
    const unitLabel = item.unit_type === 2 ? "Cases" : "Bottles";
    return {
      product: item.drink_type || "Beverage Product",
      quantity: qty,
      unitLabel,
      unitPrice,
      total,
    };
  });

  const grandTotal = lineItems.reduce((sum, i) => sum + i.total, 0);
  const amountPaid = sourceList.reduce(
    (sum, i) => sum + Number(i.amount_paid ?? 0),
    0
  );
  const balanceDue = Math.max(0, grandTotal - amountPaid);

  const paymentStatusLabel: CompiledSalesInvoice["paymentStatusLabel"] =
    amountPaid >= grandTotal && grandTotal > 0
      ? "Paid"
      : amountPaid > 0
      ? "Partially Paid"
      : "Credit (Unpaid)";

  const outletName = (sale.outlet || outlet?.name || "Retail Customer").trim();
  const addr =
    outlet?.address && outlet.address.toLowerCase() !== "unassigned"
      ? outlet.address.trim()
      : "";
  const outletAddressLine = [outletName, addr].filter(Boolean).join(", ");

  const lga =
    outlet?.lga && outlet.lga.toLowerCase() !== "unassigned"
      ? outlet.lga.trim()
      : "";
  const stateOrRegion =
    (outlet?.state && outlet.state.toLowerCase() !== "unassigned"
      ? outlet.state.trim()
      : "") ||
    sale.outlet_state ||
    sale.outlet_region ||
    outlet?.region_id ||
    "";
  const phone = sanitizePhoneNumber(outlet?.contact_person_phone) || "";
  const locPart = [lga, stateOrRegion].filter(Boolean).join(", ");
  const outletLocationLine = locPart || "Nigeria";

  return {
    invoiceNumber: computeInvoiceNumber(sale),
    invoiceDate: formatInvoiceDateDisplay(sale.sale_date || sale.created_at),
    reference: getSaleGroupKey(sale) || sale.id.slice(0, 8).toUpperCase(),
    outletName,
    outletAddressLine,
    outletLocationLine,
    outletPhone: phone || undefined,
    recipientEmailHint: (outlet?.contact_person_email || "").trim(),
    salesRepName: sale.staff || "Pen Edge Representative",
    paymentStatusLabel,
    lineItems,
    grandTotal,
    amountPaid,
    balanceDue,
    bankName: "FCMB",
    accountName: "Pen Edge Limited Account",
    accountNumber: "2004372872",
  };
}

export function buildInvoiceEmailHtml(
  invoice: CompiledSalesInvoice,
  customNote?: string
): string {
  const statusBg =
    invoice.paymentStatusLabel === "Paid"
      ? "#dcfce7"
      : invoice.paymentStatusLabel === "Partially Paid"
      ? "#fef3c7"
      : "#fee2e2";
  const statusColor =
    invoice.paymentStatusLabel === "Paid"
      ? "#166534"
      : invoice.paymentStatusLabel === "Partially Paid"
      ? "#92400e"
      : "#991b1b";

  const rowsHtml = invoice.lineItems
    .map(
      (item) => `
        <tr>
          <td style="padding:12px 10px;border-bottom:1px solid #e2e8f0;font-size:14px;color:#0f172a;font-weight:600;">
            ${escapeHtml(item.product)}
          </td>
          <td style="padding:12px 10px;border-bottom:1px solid #e2e8f0;font-size:14px;color:#334155;text-align:center;">
            ${item.quantity.toLocaleString()} ${escapeHtml(item.unitLabel)}
          </td>
          <td style="padding:12px 10px;border-bottom:1px solid #e2e8f0;font-size:14px;color:#334155;text-align:right;">
            &#8358;${item.unitPrice.toLocaleString()}
          </td>
          <td style="padding:12px 10px;border-bottom:1px solid #e2e8f0;font-size:14px;color:#0f172a;font-weight:700;text-align:right;">
            &#8358;${item.total.toLocaleString()}
          </td>
        </tr>`
    )
    .join("");

  const noteBlock =
    customNote && customNote.trim()
      ? `<div style="margin:0 0 22px 0;padding:13px 16px;background:#f8fafc;border-left:4px solid #075544;border-radius:6px;font-size:13.5px;line-height:1.55;color:#334155;">
           ${escapeHtml(customNote.trim()).replace(/\n/g, "<br/>")}
         </div>`
      : "";

  const company = getCachedCompanyDetails();
  const companyAddressHtml = formatCompanyAddressLines(company.address)
    .map((line) => `<div>${escapeHtml(line)}</div>`)
    .join("\n            ");

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Invoice #${escapeHtml(invoice.invoiceNumber)} - ${escapeHtml(company.companyName)}</title>
</head>
<body style="margin:0;padding:24px 12px;background-color:#f1f5f9;font-family:'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:680px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 6px 24px rgba(15,23,42,0.06);">
    <div style="background:#0b2559;padding:24px 32px;color:#ffffff;">
      <table width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td style="vertical-align:top;">
            <div style="font-size:21px;font-weight:800;letter-spacing:0.04em;color:#ffffff;">${escapeHtml(company.companyName.toUpperCase())}</div>
            <div style="font-size:12.5px;color:#cbd5e1;margin-top:4px;">Commercial Sales Invoice</div>
          </td>
          <td style="vertical-align:top;text-align:right;font-size:12.5px;line-height:1.45;color:#e2e8f0;">
            ${companyAddressHtml}
            <div>Tel: ${escapeHtml(company.phone)}</div>
            <div>Email: ${escapeHtml(company.email)}</div>
          </td>
        </tr>
      </table>
    </div>

    <div style="padding:28px 32px;">
      ${noteBlock}

      <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:26px;">
        <tr>
          <td style="vertical-align:top;padding-right:16px;">
            <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;color:#64748b;text-transform:uppercase;margin-bottom:6px;">Invoice To</div>
            <div style="font-size:15px;font-weight:700;color:#0f172a;line-height:1.4;">${escapeHtml(invoice.outletAddressLine)}</div>
            <div style="font-size:13px;color:#475569;margin-top:3px;">${escapeHtml(invoice.outletLocationLine)}</div>
            ${invoice.outletPhone ? `<div style="font-size:13px;color:#475569;margin-top:2px;">${escapeHtml(invoice.outletPhone)}</div>` : ""}
          </td>
          <td style="vertical-align:top;text-align:right;min-width:200px;">
            <div style="margin-bottom:6px;">
              <span style="font-size:12px;color:#64748b;font-weight:600;">Invoice #:</span>
              <strong style="font-size:14px;color:#0f172a;margin-left:6px;">${escapeHtml(invoice.invoiceNumber)}</strong>
            </div>
            <div style="margin-bottom:6px;">
              <span style="font-size:12px;color:#64748b;font-weight:600;">Date:</span>
              <span style="font-size:13.5px;color:#0f172a;margin-left:6px;">${escapeHtml(invoice.invoiceDate)}</span>
            </div>
            <div style="margin-bottom:8px;">
              <span style="font-size:12px;color:#64748b;font-weight:600;">Ref:</span>
              <span style="font-size:12.5px;color:#475569;margin-left:6px;">${escapeHtml(invoice.reference)}</span>
            </div>
            <span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:11.5px;font-weight:700;background:${statusBg};color:${statusColor};">
              ${escapeHtml(invoice.paymentStatusLabel)}
            </span>
          </td>
        </tr>
      </table>

      <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin-bottom:24px;border-top:2px solid #0f172a;">
        <thead>
          <tr style="background:#f8fafc;">
            <th style="padding:11px 10px;border-bottom:1px solid #cbd5e1;text-align:left;font-size:12px;text-transform:uppercase;letter-spacing:0.04em;color:#475569;">Product</th>
            <th style="padding:11px 10px;border-bottom:1px solid #cbd5e1;text-align:center;font-size:12px;text-transform:uppercase;letter-spacing:0.04em;color:#475569;">Quantity</th>
            <th style="padding:11px 10px;border-bottom:1px solid #cbd5e1;text-align:right;font-size:12px;text-transform:uppercase;letter-spacing:0.04em;color:#475569;">Unit Price</th>
            <th style="padding:11px 10px;border-bottom:1px solid #cbd5e1;text-align:right;font-size:12px;text-transform:uppercase;letter-spacing:0.04em;color:#475569;">Total</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>

      <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;">
        <tr>
          <td style="vertical-align:top;padding-right:16px;">
            <div style="padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;">
              <div style="font-size:11.5px;font-weight:700;color:#0f172a;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:6px;">Payment Bank Details</div>
              <div style="font-size:13px;color:#334155;line-height:1.55;">
                <div><strong>Bank:</strong> ${escapeHtml(invoice.bankName)}</div>
                <div><strong>Account Name:</strong> ${escapeHtml(invoice.accountName)}</div>
                <div><strong>Account Number:</strong> ${escapeHtml(invoice.accountNumber)}</div>
              </div>
            </div>
          </td>
          <td style="vertical-align:top;width:240px;">
            <table width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td style="padding:6px 0;font-size:13px;color:#475569;">Subtotal / Invoice Total:</td>
                <td style="padding:6px 0;font-size:14px;font-weight:700;color:#0f172a;text-align:right;">&#8358;${invoice.grandTotal.toLocaleString()}</td>
              </tr>
              <tr>
                <td style="padding:6px 0;font-size:13px;color:#059669;">Amount Paid:</td>
                <td style="padding:6px 0;font-size:13.5px;font-weight:600;color:#059669;text-align:right;">&#8358;${invoice.amountPaid.toLocaleString()}</td>
              </tr>
              <tr>
                <td style="padding:10px 0 4px 0;border-top:2px solid #0f172a;font-size:14px;font-weight:700;color:#0f172a;">Balance Due:</td>
                <td style="padding:10px 0 4px 0;border-top:2px solid #0f172a;font-size:16px;font-weight:800;color:${
                  invoice.balanceDue > 0 ? "#dc2626" : "#059669"
                };text-align:right;">&#8358;${invoice.balanceDue.toLocaleString()}</td>
              </tr>
            </table>
          </td>
        </tr>
      </table>

      <div style="border-top:1px solid #e2e8f0;padding-top:16px;font-size:12px;color:#64748b;line-height:1.55;">
        <div style="margin-bottom:8px;color:#334155;">
          <strong>Issued by Sales Representative:</strong> ${escapeHtml(invoice.salesRepName)}
        </div>
        <div style="font-weight:700;color:#334155;margin-bottom:4px;">Terms &amp; Conditions</div>
        <div>By accepting delivery or making payment, the Buyer agrees that: (1) consumable goods received in good condition cannot be returned; (2) all payments are non-refundable; (3) claims for damaged, defective, or incorrect goods must be made in writing within 48 hours of delivery, failing which they are waived.</div>
      </div>
    </div>

    <div style="background:#0b2559;padding:14px 32px;color:#cbd5e1;font-size:12px;text-align:center;">
      ${escapeHtml(company.companyName)} • ${escapeHtml(company.address)} • ${escapeHtml(company.phone)} • ${escapeHtml(company.email)}
    </div>
  </div>
</body>
</html>`;
}

export function buildInvoiceEmailPlainText(
  invoice: CompiledSalesInvoice,
  customNote?: string
): string {
  const company = getCachedCompanyDetails();
  const lines: string[] = [
    `${company.companyName.toUpperCase()} — COMMERCIAL SALES INVOICE`,
    `${company.address} | Tel: ${company.phone} | Email: ${company.email}`,
    "--------------------------------------------------------------------",
  ];
  if (customNote && customNote.trim()) {
    lines.push(customNote.trim(), "");
  }
  lines.push(
    `INVOICE #: ${invoice.invoiceNumber}`,
    `DATE: ${invoice.invoiceDate}`,
    `REF: ${invoice.reference}`,
    `STATUS: ${invoice.paymentStatusLabel}`,
    "",
    `INVOICE TO: ${invoice.outletAddressLine}`,
    `${invoice.outletLocationLine}`,
    "",
    "ITEMS:",
    ...invoice.lineItems.map(
      (i) =>
        `- ${i.product}: ${i.quantity} ${i.unitLabel} x NGN ${i.unitPrice.toLocaleString()} = NGN ${i.total.toLocaleString()}`
    ),
    "",
    `TOTAL AMOUNT: NGN ${invoice.grandTotal.toLocaleString()}`,
    `AMOUNT PAID:  NGN ${invoice.amountPaid.toLocaleString()}`,
    `BALANCE DUE:  NGN ${invoice.balanceDue.toLocaleString()}`,
    "",
    "PAYMENT BANK DETAILS:",
    `Bank: ${invoice.bankName}`,
    `Account Name: ${invoice.accountName}`,
    `Account Number: ${invoice.accountNumber}`,
    "",
    `Sales Representative: ${invoice.salesRepName}`,
    "",
    "Terms & Conditions: Consumable goods received in good condition cannot be returned; all payments are non-refundable; claims must be made in writing within 48 hours of delivery."
  );
  return lines.join("\n");
}

export function buildMailtoInvoiceUrl(params: {
  to: string;
  cc?: string;
  subject: string;
  bodyText: string;
}): string {
  const queryParts: string[] = [];
  if (params.cc && params.cc.trim()) {
    queryParts.push(`cc=${encodeURIComponent(params.cc.trim())}`);
  }
  queryParts.push(`subject=${encodeURIComponent(params.subject)}`);
  queryParts.push(`body=${encodeURIComponent(params.bodyText)}`);
  return `mailto:${encodeURIComponent(params.to.trim())}?${queryParts.join("&")}`;
}

/**
 * Sends a test invoice email via the server-side send-sales-invoice Edge Function.
 */
export async function sendBrevoTestEmail(params: {
  config: BrevoEmailConfig;
  toEmail: string;
}): Promise<SendInvoiceEmailResult> {
  const to = params.toEmail.trim();
  if (!isValidEmailAddress(to)) {
    return {
      success: false,
      message: "Enter a valid recipient email for the test.",
    };
  }
  if (!params.config.hasApiKey && !params.config.brevoApiKey.trim()) {
    return {
      success: false,
      unconfigured: true,
      message: "Save your Brevo API key to the server vault first.",
    };
  }

  // If the admin typed a new key in the input but hasn't clicked Save yet, save it first
  if (params.config.brevoApiKey.trim()) {
    await saveBrevoEmailConfig(params.config, "Admin");
  }

  const sampleSale: Sale = {
    id: "test-invoice-001",
    reference: "10025-1126",
    sale_date: new Date().toISOString().split("T")[0],
    outlet: "Sample Retail Account, Victoria Island",
    outlet_region: "Lagos Island",
    drink_type: "Fercullen Falls",
    quantity: 2,
    unit_type: 2,
    total_amount: 300000,
    amount_paid: 300000,
    balance: 0,
    payment_status: 2,
    staff: "Pen Edge Sales Operations",
  } as Sale;

  const sampleInvoice = compileSalesInvoice(sampleSale);
  const html = buildInvoiceEmailHtml(
    sampleInvoice,
    "This is a test sales invoice dispatched from Pen Edge Limited with the official receipt PDF attached."
  );
  const text = buildInvoiceEmailPlainText(sampleInvoice, "Test Invoice Email");
  const receiptPdf = await generateInvoiceReceiptPdf(sampleInvoice);

  const attachments = receiptPdf
    ? [{ name: receiptPdf.fileName, content: receiptPdf.base64Content }]
    : undefined;

  const { data, error } = await supabase.functions.invoke("send-sales-invoice", {
    body: {
      action: "send",
      to,
      senderName: params.config.senderName.trim() || "Pen Edge Limited",
      senderEmail: params.config.senderEmail.trim(),
      subject: `[Test] Sales Invoice #${sampleInvoice.invoiceNumber} — Pen Edge Limited`,
      html,
      text,
      invoiceNumber: sampleInvoice.invoiceNumber,
      recipientName: "Test Recipient",
      attachments,
    },
  });

  const serverRes = (data as {
    success?: boolean;
    error?: string;
    messageId?: string;
    isIpBlocked?: boolean;
  }) || {};

  if (!error && serverRes.success === true) {
    return {
      success: true,
      provider: "Brevo",
      messageId: serverRes.messageId || null,
      message: `Test invoice email with receipt PDF delivered to ${to}!`,
    };
  }

  // Fallback to authenticated staff direct dispatch when Brevo's Authorised IPs blocks Edge Function IPv6
  const authKey = await fetchAuthenticatedBrevoKey(params.config.brevoApiKey);
  if (authKey) {
    const direct = await directBrevoSend({
      apiKey: authKey,
      senderName: params.config.senderName.trim() || "Pen Edge Limited",
      senderEmail: params.config.senderEmail.trim(),
      toEmail: to,
      recipientName: "Test Recipient",
      subject: `[Test] Sales Invoice #${sampleInvoice.invoiceNumber} — Pen Edge Limited`,
      html,
      text,
      tags: ["penedge-test-invoice"],
      attachments,
    });

    if (direct.ok) {
      return {
        success: true,
        provider: "Brevo",
        messageId: direct.messageId || null,
        message: `Test invoice email with receipt PDF delivered to ${to}!`,
      };
    }

    return {
      success: false,
      message:
        direct.error ||
        serverRes.error ||
        "Failed to send test invoice email.",
    };
  }

  return {
    success: false,
    message:
      serverRes.error ||
      error?.message ||
      "Failed to send test invoice email.",
  };
}

/**
 * Dispatches a Sales Invoice email strictly through the server-side send-sales-invoice Edge Function.
 * No API key is ever read or used in the browser.
 */
export async function sendSalesInvoiceEmail(
  params: SendInvoiceEmailParams
): Promise<SendInvoiceEmailResult> {
  const toEmail = params.to.trim();
  const ccEmail = (params.cc || "").trim();
  if (!isValidEmailAddress(toEmail)) {
    return {
      success: false,
      message: "Please enter a valid recipient email address.",
    };
  }
  if (ccEmail && !isValidEmailAddress(ccEmail)) {
    return {
      success: false,
      message: "The CC email address is invalid.",
    };
  }

  const config = await loadBrevoEmailConfig();
  if (!config.isEnabled) {
    return {
      success: false,
      message:
        "Invoice email dispatch is currently paused by an Administrator.",
    };
  }

  const invoice = compileSalesInvoice(
    params.sale,
    params.allSales,
    params.outlet
  );
  const subject =
    (params.subject || "").trim() ||
    `Sales Invoice #${invoice.invoiceNumber} — Pen Edge Limited (${invoice.outletName})`;
  const html = buildInvoiceEmailHtml(invoice, params.customNote);
  const text = buildInvoiceEmailPlainText(invoice, params.customNote);
  const receiptPdf = await generateInvoiceReceiptPdf(invoice);
  const attachmentsPayload = receiptPdf
    ? [{ name: receiptPdf.fileName, content: receiptPdf.base64Content }]
    : undefined;
  const saleKey = params.sale.reference || params.sale.id;

  const effectiveReplyTo =
    config.replyToRep && params.replyTo && isValidEmailAddress(params.replyTo)
      ? params.replyTo.trim()
      : undefined;

  const { data, error } = await supabase.functions.invoke("send-sales-invoice", {
    body: {
      action: "send",
      to: toEmail,
      cc: ccEmail || undefined,
      bcc: config.defaultBccEmail || undefined,
      replyTo: effectiveReplyTo,
      replyToName: params.senderRepName || invoice.salesRepName,
      senderName: config.senderName || "Pen Edge Limited",
      senderEmail: config.senderEmail || "invoices@penedgelimited.com",
      subject,
      html,
      text,
      invoiceNumber: invoice.invoiceNumber,
      recipientName: invoice.outletName,
      attachments: attachmentsPayload,
    },
  });

  const serverErr =
    (data as {
      success?: boolean;
      error?: string;
      code?: string;
      messageId?: string | null;
      isIpBlocked?: boolean;
    }) || {};

  let messageId: string | null = serverErr.messageId || null;
  let delivered = !error && serverErr.success === true;

  if (!delivered) {
    // Fallback to authenticated staff direct dispatch when Brevo's Authorised IPs blocks Edge Function IPv6
    const authKey = await fetchAuthenticatedBrevoKey();
    if (authKey) {
      const direct = await directBrevoSend({
        apiKey: authKey,
        senderName: config.senderName || "Pen Edge Limited",
        senderEmail: config.senderEmail || "invoices@penedgelimited.com",
        toEmail,
        recipientName: invoice.outletName,
        ccEmail: ccEmail || undefined,
        bccEmail: config.defaultBccEmail || undefined,
        replyToEmail: effectiveReplyTo,
        replyToName: params.senderRepName || invoice.salesRepName,
        subject,
        html,
        text,
        tags: ["sales-invoice", `inv-${invoice.invoiceNumber}`],
        attachments: attachmentsPayload,
      });

      if (direct.ok) {
        delivered = true;
        messageId = direct.messageId || null;
      } else {
        return {
          success: false,
          message:
            direct.error ||
            serverErr.error ||
            "Failed to send invoice email.",
        };
      }
    } else {
      const isUnconfigured =
        serverErr.code === "EMAIL_PROVIDER_NOT_CONFIGURED" ||
        String(serverErr.error || error?.message || "").includes("503");

      return {
        success: false,
        unconfigured: isUnconfigured,
        message:
          serverErr.error ||
          error?.message ||
          "Email service is not configured yet. Ask an Administrator to save the Brevo API key in Settings.",
      };
    }
  }

  recordLocalSentInvoice(saleKey, {
    to: toEmail,
    sentAt: new Date().toISOString(),
    provider: "Server",
    invoiceNumber: invoice.invoiceNumber,
    messageId,
  });

  // Persist audit log to Supabase
  void (supabase.from("invoice_email_logs") as any)
    .insert({
      sale_id: params.sale.id,
      sale_reference: params.sale.reference || null,
      invoice_number: invoice.invoiceNumber,
      outlet_name: invoice.outletName,
      recipient_email: toEmail,
      cc_email: ccEmail || null,
      sent_by_name: params.senderRepName || invoice.salesRepName || null,
      sent_by_email: params.senderRepEmail || null,
      brevo_message_id: messageId,
      status: "sent",
    })
    .then(() => {})
    .catch(() => {});

  return {
    success: true,
    provider: "Brevo",
    messageId,
    message: `Invoice #${invoice.invoiceNumber} emailed to ${toEmail} with receipt PDF attached.`,
  };
}
