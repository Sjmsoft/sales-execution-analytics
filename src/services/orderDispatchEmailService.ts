import { supabase } from "../lib/supabase";
import { getCachedCompanyDetails } from "./companyDetailsService";
import { isValidEmailAddress, loadBrevoEmailConfig } from "./invoiceEmailService";
import { formatCasesAndBottles, type StockMovement, type Warehouse } from "./inventoryService";
import type { Outlet } from "./referenceService";

export interface SendDispatchEmailParams {
  movement: StockMovement;
  warehouse?: Warehouse | null;
  outlet?: Outlet | null;
  to: string;
  cc?: string;
  customNote?: string;
  senderName?: string;
  senderEmail?: string;
}

export interface SendDispatchEmailResult {
  success: boolean;
  provider?: string;
  messageId?: string | null;
  message: string;
}

export interface SentDispatchEmailRecord {
  to: string;
  sentAt: string;
  referenceNo: string;
  messageId?: string | null;
}

const STORAGE_KEY_SENT_DISPATCHES = "penedge_sent_dispatch_emails_v1";

function readSentMap(): Record<string, SentDispatchEmailRecord> {
  try {
    if (typeof localStorage === "undefined") return {};
    const raw = localStorage.getItem(STORAGE_KEY_SENT_DISPATCHES);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeSentRecord(key: string, record: SentDispatchEmailRecord) {
  try {
    if (typeof localStorage === "undefined") return;
    const map = readSentMap();
    map[key] = record;
    localStorage.setItem(STORAGE_KEY_SENT_DISPATCHES, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getSentDispatchEmailMap(): Record<string, SentDispatchEmailRecord> {
  return readSentMap();
}

function escapeHtml(raw: string): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatNaira(v: number): string {
  return `₦${Number(v || 0).toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;
}

export function buildDispatchEmailHtml(params: {
  movement: StockMovement;
  warehouse?: Warehouse | null;
  outlet?: Outlet | null;
  customNote?: string;
}): string {
  const company = getCachedCompanyDetails();
  const { movement, warehouse, outlet, customNote } = params;
  const qty = Math.abs(movement.quantityBottles || 0);
  const bpc = Math.max(1, movement.bottlesPerCase || 12);
  const qtyFormatted = formatCasesAndBottles(qty, bpc);
  const isMt = movement.movementType === "mt_direct_order";
  const channelLabel = isMt ? "Modern Trade Direct Fulfillment" : "Regional Warehouse Dispatch";
  const dateText = new Date(movement.createdAt).toLocaleString("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const totalValue = qty * Number(movement.unitCost || 0);

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:24px;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0;">
    <tr>
      <td style="background:linear-gradient(135deg,#0f172a,#065f46);padding:22px 26px;color:#ffffff;">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;opacity:0.85;">${escapeHtml(company.companyName)}</div>
        <h1 style="margin:6px 0 0;font-size:21px;font-weight:800;">Order Dispatch Notice</h1>
        <div style="margin-top:6px;font-size:13px;opacity:0.9;">Ref: <strong>${escapeHtml(movement.referenceNo)}</strong> &bull; ${escapeHtml(channelLabel)}</div>
      </td>
    </tr>
    <tr>
      <td style="padding:22px 26px;">
        <p style="margin:0 0 16px;font-size:14px;color:#334155;line-height:1.5;">
          Hello${outlet?.contact_person_name ? ` ${escapeHtml(outlet.contact_person_name)}` : ""},<br/>
          Your order has been dispatched from <strong>${escapeHtml(warehouse?.name || "our warehouse")}</strong>. Below are the dispatch details:
        </p>

        <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e2e8f0;border-radius:10px;border-collapse:separate;overflow:hidden;font-size:13px;">
          <tr style="background:#f8fafc;">
            <td style="padding:10px 14px;color:#64748b;font-weight:700;width:40%;border-bottom:1px solid #e2e8f0;">Outlet</td>
            <td style="padding:10px 14px;font-weight:700;color:#0f172a;border-bottom:1px solid #e2e8f0;">${escapeHtml(movement.outletName || outlet?.name || "—")}</td>
          </tr>
          ${outlet?.address ? `<tr>
            <td style="padding:10px 14px;color:#64748b;font-weight:700;border-bottom:1px solid #e2e8f0;">Delivery Address</td>
            <td style="padding:10px 14px;color:#334155;border-bottom:1px solid #e2e8f0;">${escapeHtml(outlet.address)}${outlet.state ? `, ${escapeHtml(outlet.state)}` : ""}</td>
          </tr>` : ""}
          <tr style="background:#f8fafc;">
            <td style="padding:10px 14px;color:#64748b;font-weight:700;border-bottom:1px solid #e2e8f0;">Dispatching Warehouse</td>
            <td style="padding:10px 14px;color:#0f172a;border-bottom:1px solid #e2e8f0;">${escapeHtml(warehouse?.name || "Warehouse")}${warehouse?.code ? ` (${escapeHtml(warehouse.code)})` : ""}</td>
          </tr>
          <tr>
            <td style="padding:10px 14px;color:#64748b;font-weight:700;border-bottom:1px solid #e2e8f0;">Product (SKU)</td>
            <td style="padding:10px 14px;font-weight:700;color:#0f172a;border-bottom:1px solid #e2e8f0;">${escapeHtml(movement.productName)}</td>
          </tr>
          <tr style="background:#f0fdf4;">
            <td style="padding:10px 14px;color:#065f46;font-weight:700;border-bottom:1px solid #e2e8f0;">Quantity Dispatched</td>
            <td style="padding:10px 14px;font-weight:800;color:#065f46;border-bottom:1px solid #e2e8f0;">${escapeHtml(qtyFormatted)} (${qty.toLocaleString("en-NG")} bottles)</td>
          </tr>
          ${totalValue > 0 ? `<tr>
            <td style="padding:10px 14px;color:#64748b;font-weight:700;border-bottom:1px solid #e2e8f0;">Estimated Value</td>
            <td style="padding:10px 14px;font-weight:700;color:#0f172a;border-bottom:1px solid #e2e8f0;">${escapeHtml(formatNaira(totalValue))}</td>
          </tr>` : ""}
          <tr style="background:#f8fafc;">
            <td style="padding:10px 14px;color:#64748b;font-weight:700;border-bottom:1px solid #e2e8f0;">Dispatched At</td>
            <td style="padding:10px 14px;color:#334155;border-bottom:1px solid #e2e8f0;">${escapeHtml(dateText)}</td>
          </tr>
          <tr>
            <td style="padding:10px 14px;color:#64748b;font-weight:700;">Dispatched By</td>
            <td style="padding:10px 14px;color:#334155;">${escapeHtml(movement.createdByName || "Warehouse Operations")}</td>
          </tr>
        </table>

        ${movement.reason ? `<div style="margin-top:14px;padding:10px 14px;background:#f8fafc;border-left:3px solid #059669;font-size:12.5px;color:#334155;"><strong>Reference / Note:</strong> ${escapeHtml(movement.reason)}</div>` : ""}
        ${customNote?.trim() ? `<div style="margin-top:12px;padding:10px 14px;background:#fffbeb;border-left:3px solid #d97706;font-size:12.5px;color:#78350f;"><strong>Additional Message:</strong> ${escapeHtml(customNote.trim())}</div>` : ""}

        <p style="margin:20px 0 0;font-size:12px;color:#64748b;line-height:1.5;">
          ${warehouse?.contactPhone || warehouse?.contactEmail ? `Warehouse Contact: ${escapeHtml([warehouse.managerName, warehouse.contactPhone, warehouse.contactEmail].filter(Boolean).join(" • "))}<br/>` : ""}
          ${escapeHtml(company.companyName)} &bull; ${escapeHtml(company.phone)} &bull; ${escapeHtml(company.email)}
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildDispatchEmailPlainText(params: {
  movement: StockMovement;
  warehouse?: Warehouse | null;
  outlet?: Outlet | null;
  customNote?: string;
}): string {
  const company = getCachedCompanyDetails();
  const { movement, warehouse, outlet, customNote } = params;
  const qty = Math.abs(movement.quantityBottles || 0);
  const bpc = Math.max(1, movement.bottlesPerCase || 12);
  const lines = [
    `${company.companyName} — Order Dispatch Notice`,
    `Reference: ${movement.referenceNo}`,
    `Channel: ${movement.movementType === "mt_direct_order" ? "Modern Trade Direct" : "Regional Dispatch"}`,
    `Outlet: ${movement.outletName || outlet?.name || "—"}`,
    outlet?.address ? `Address: ${outlet.address}${outlet.state ? `, ${outlet.state}` : ""}` : null,
    `Warehouse: ${warehouse?.name || "Warehouse"}`,
    `Product: ${movement.productName}`,
    `Quantity: ${formatCasesAndBottles(qty, bpc)} (${qty.toLocaleString("en-NG")} bottles)`,
    `Dispatched At: ${new Date(movement.createdAt).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}`,
    `Dispatched By: ${movement.createdByName || "Warehouse Operations"}`,
    movement.reason ? `Note: ${movement.reason}` : null,
    customNote?.trim() ? `Message: ${customNote.trim()}` : null,
  ].filter(Boolean);
  return lines.join("\n");
}

/**
 * Sends an Order Dispatch Notice email through the server-side `send-sales-invoice` Edge Function (Brevo).
 */
export async function sendDispatchedOrderEmail(
  params: SendDispatchEmailParams
): Promise<SendDispatchEmailResult> {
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
      message: "Email dispatch is currently paused in Settings → Email Integration.",
    };
  }

  const company = getCachedCompanyDetails();
  const outletLabel = params.movement.outletName || params.outlet?.name || "Outlet";
  const subject = `Order Dispatched [${params.movement.referenceNo}] — ${outletLabel} (${company.companyName})`;
  const html = buildDispatchEmailHtml(params);
  const text = buildDispatchEmailPlainText(params);

  const effectiveReplyTo =
    config.replyToRep && params.senderEmail && isValidEmailAddress(params.senderEmail)
      ? params.senderEmail.trim()
      : undefined;

  const { data, error } = await supabase.functions.invoke("send-sales-invoice", {
    body: {
      action: "send",
      to: toEmail,
      cc: ccEmail || undefined,
      bcc: config.defaultBccEmail || undefined,
      replyTo: effectiveReplyTo,
      replyToName: params.senderName || company.companyName,
      senderName: config.senderName || company.companyName,
      senderEmail: config.senderEmail || "invoices@penedgelimited.com",
      subject,
      html,
      text,
      invoiceNumber: params.movement.referenceNo,
      recipientName: outletLabel,
    },
  });

  const serverRes =
    (data as { success?: boolean; error?: string; messageId?: string | null }) || {};

  if (!error && serverRes.success === true) {
    const sentAt = new Date().toISOString();
    const key = params.movement.id || params.movement.referenceNo;
    writeSentRecord(key, {
      to: toEmail,
      sentAt,
      referenceNo: params.movement.referenceNo,
      messageId: serverRes.messageId || null,
    });

    // Persist email status in Supabase so Resend badge syncs across all devices
    if (params.movement.id) {
      try {
        await (supabase.from("stock_movements") as any)
          .update({
            email_sent_to: toEmail,
            email_sent_at: sentAt,
          })
          .eq("id", params.movement.id);
      } catch {
        // Non-blocking: email was already delivered
      }
    }

    return {
      success: true,
      provider: "Brevo",
      messageId: serverRes.messageId || null,
      message: `Dispatch notice (${params.movement.referenceNo}) emailed to ${toEmail}.`,
    };
  }

  return {
    success: false,
    message:
      serverRes.error ||
      error?.message ||
      "Failed to send dispatch email. Verify Brevo settings in Settings → Email Integration.",
  };
}
