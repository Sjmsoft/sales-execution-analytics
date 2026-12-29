import { supabase } from "../lib/supabase";
import { isValidEmailAddress, loadBrevoEmailConfig } from "./invoiceEmailService";
import { getCachedCompanyDetails } from "./companyDetailsService";
import { formatPosmCurrency } from "./posmService";

export interface PosmDispatchEmailParams {
  to: string;
  cc?: string;
  referenceNo: string;
  itemName: string;
  itemSku?: string;
  quantity: number;
  unit: string;
  unitCost: number;
  totalValue: number;
  fromLocation: string;
  toLabel: string;
  dispatchMethod?: string | null;
  waybillNo?: string | null;
  promotionName?: string | null;
  recipientName?: string | null;
  recipientPhone?: string | null;
  status: string;
  notes?: string | null;
  dispatchedByName?: string | null;
  dispatchedByEmail?: string | null;
  dispatchedAt?: string;
}

export interface PosmDispatchEmailResult {
  success: boolean;
  message: string;
  messageId?: string | null;
}

function escapeHtml(val?: string | null): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildHtml(p: PosmDispatchEmailParams, companyName: string): string {
  const dateStr = new Date(p.dispatchedAt || new Date().toISOString()).toLocaleString("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  const rows: [string, string][] = [
    ["Reference No.", p.referenceNo],
    ["Material", `${p.itemName}${p.itemSku ? ` (${p.itemSku})` : ""}`],
    ["Quantity", `${p.quantity.toLocaleString()} ${p.unit}`],
    ["Estimated Value", formatPosmCurrency(p.totalValue)],
    ["From Storage", p.fromLocation],
    ["Sent To", p.toLabel],
    ["Promotion / Campaign", p.promotionName || "General"],
    ["Dispatch Method", p.dispatchMethod || "—"],
    ["Waybill / Tracking #", p.waybillNo || "—"],
    ["Recipient", `${p.recipientName || "—"}${p.recipientPhone ? ` (${p.recipientPhone})` : ""}`],
    ["Status", p.status.replace(/_/g, " ").toUpperCase()],
    ["Dispatched By", p.dispatchedByName || "Trade Marketing"],
    ["Dispatched At", dateStr],
  ];

  const rowsHtml = rows
    .map(
      ([label, value]) => `
        <tr>
          <td style="padding:9px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;font-size:13px;font-weight:600;width:38%;">${escapeHtml(label)}</td>
          <td style="padding:9px 12px;border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:13px;font-weight:600;">${escapeHtml(value)}</td>
        </tr>`
    )
    .join("");

  return `
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
    <div style="background:linear-gradient(135deg,#064e3b 0%,#047857 100%);padding:22px 24px;color:#ffffff;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;opacity:0.88;">${escapeHtml(companyName)} • POSM Dispatch Notice</div>
      <h1 style="margin:6px 0 0;font-size:20px;font-weight:800;">Promotional Materials Dispatched</h1>
      <div style="margin-top:4px;font-size:13px;opacity:0.9;">Ref: ${escapeHtml(p.referenceNo)}</div>
    </div>
    <div style="padding:20px 24px;">
      <p style="margin:0 0 14px;font-size:13.5px;color:#334155;line-height:1.5;">
        Hello${p.recipientName ? ` ${escapeHtml(p.recipientName)}` : ""},<br/>
        The following Point of Sales Materials (POSM) have been dispatched. Please review the details below:
      </p>
      <table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
        ${rowsHtml}
      </table>
      ${
        p.notes
          ? `<div style="margin-top:16px;padding:12px 14px;background:#f8fafc;border-left:3px solid #047857;border-radius:6px;font-size:13px;color:#334155;"><strong>Notes:</strong> ${escapeHtml(p.notes)}</div>`
          : ""
      }
      <p style="margin:20px 0 0;font-size:12px;color:#94a3b8;">
        Sent automatically by ${escapeHtml(companyName)} Sales Execution Platform.
      </p>
    </div>
  </div>`;
}

function buildPlainText(p: PosmDispatchEmailParams, companyName: string): string {
  const lines = [
    `${companyName} — POSM Dispatch Notice`,
    `Reference: ${p.referenceNo}`,
    `Material: ${p.itemName}${p.itemSku ? ` (${p.itemSku})` : ""}`,
    `Quantity: ${p.quantity.toLocaleString()} ${p.unit}`,
    `Estimated Value: ${formatPosmCurrency(p.totalValue)}`,
    `From Storage: ${p.fromLocation}`,
    `Sent To: ${p.toLabel}`,
    `Promotion: ${p.promotionName || "General"}`,
    `Method: ${p.dispatchMethod || "—"}`,
    p.waybillNo ? `Waybill / Tracking #: ${p.waybillNo}` : null,
    p.recipientName ? `Recipient: ${p.recipientName}${p.recipientPhone ? ` (${p.recipientPhone})` : ""}` : null,
    `Status: ${p.status.replace(/_/g, " ").toUpperCase()}`,
    `Dispatched By: ${p.dispatchedByName || "Trade Marketing"}`,
    p.notes ? `Notes: ${p.notes}` : null,
  ].filter(Boolean);
  return lines.join("\n");
}

export async function sendPosmDispatchEmail(
  params: PosmDispatchEmailParams
): Promise<PosmDispatchEmailResult> {
  const toEmail = params.to.trim();
  const ccEmail = (params.cc || "").trim();

  if (!isValidEmailAddress(toEmail)) {
    return { success: false, message: "Please enter a valid recipient email address." };
  }
  if (ccEmail && !isValidEmailAddress(ccEmail)) {
    return { success: false, message: "The CC email address is invalid." };
  }

  const config = await loadBrevoEmailConfig();
  if (!config.isEnabled) {
    return {
      success: false,
      message: "Email dispatch is paused in Settings → Email Integration.",
    };
  }

  const company = getCachedCompanyDetails();
  const subject = `POSM Dispatched [${params.referenceNo}] — ${params.itemName} (${params.quantity} ${params.unit}) → ${params.toLabel}`;
  const html = buildHtml(params, company.companyName);
  const text = buildPlainText(params, company.companyName);

  const effectiveReplyTo =
    config.replyToRep && params.dispatchedByEmail && isValidEmailAddress(params.dispatchedByEmail)
      ? params.dispatchedByEmail.trim()
      : undefined;

  const { data, error } = await supabase.functions.invoke("send-sales-invoice", {
    body: {
      action: "send",
      to: toEmail,
      cc: ccEmail || undefined,
      bcc: config.defaultBccEmail || undefined,
      replyTo: effectiveReplyTo,
      replyToName: params.dispatchedByName || company.companyName,
      senderName: config.senderName || company.companyName,
      senderEmail: config.senderEmail || "invoices@penedgelimited.com",
      subject,
      html,
      text,
      invoiceNumber: params.referenceNo,
      recipientName: params.recipientName || params.toLabel,
    },
  });

  const serverRes = (data as { success?: boolean; error?: string; messageId?: string | null }) || {};
  if (!error && serverRes.success === true) {
    return {
      success: true,
      messageId: serverRes.messageId || null,
      message: `POSM dispatch email sent to ${toEmail}.`,
    };
  }

  return {
    success: false,
    message:
      serverRes.error ||
      error?.message ||
      "Failed to send POSM dispatch email. Verify Brevo settings in Settings → Email Integration.",
  };
}
