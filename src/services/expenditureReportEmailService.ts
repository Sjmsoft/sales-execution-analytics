import { supabase } from "../lib/supabase";
import { getCachedCompanyDetails } from "./companyDetailsService";
import { isValidEmailAddress, loadBrevoEmailConfig } from "./invoiceEmailService";
import {
  generateExpenditureReportPdf,
  type ExpenditureReportPdfInput,
} from "../utils/expenditureReportPdf";

function fmtN(v: number): string {
  return `₦${Math.round(Number(v || 0)).toLocaleString("en-NG")}`;
}

export async function sendExpenditureReportEmail(params: {
  to: string;
  cc?: string;
  message?: string;
  senderEmail?: string | null;
  report: ExpenditureReportPdfInput;
}): Promise<{ success: boolean; message: string }> {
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
  const pdf = await generateExpenditureReportPdf(params.report);
  const periodLabel =
    params.report.fromDate || params.report.toDate
      ? `${params.report.fromDate || "Start"} to ${params.report.toDate || "Present"}`
      : "All Time";

  const subject = `Expenditure Report (${periodLabel}) — ${company.companyName}`;
  const html = `
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;max-width:600px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
    <div style="background:linear-gradient(135deg,#064e3b 0%,#0284c7 100%);padding:20px 24px;color:#fff;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;opacity:0.88;">${company.companyName} • Finance &amp; Accounts</div>
      <h1 style="margin:6px 0 0;font-size:20px;font-weight:800;">Expenditure Summary Report</h1>
      <div style="margin-top:4px;font-size:13px;opacity:0.9;">Period: ${periodLabel}</div>
    </div>
    <div style="padding:20px 24px;font-size:13.5px;color:#334155;">
      <p style="margin:0 0 14px;">Please find attached the <strong>Expenditure Summary Report PDF</strong> for <strong>${periodLabel}</strong>.</p>
      <table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;margin-bottom:14px;">
        <tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;">Gross Spend</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-weight:700;">${fmtN(params.report.gross)} (${params.report.count} entries)</td></tr>
        <tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;">Net Amount</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-weight:700;">${fmtN(params.report.net)}</td></tr>
        <tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;">Input VAT (7.5%)</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-weight:700;">${fmtN(params.report.vat)}</td></tr>
        <tr><td style="padding:8px 12px;color:#64748b;">Paid Ratio</td><td style="padding:8px 12px;font-weight:700;">${params.report.paidPct}% (${fmtN(params.report.paid)})</td></tr>
      </table>
      ${params.message?.trim() ? `<div style="padding:10px 12px;background:#f8fafc;border-left:3px solid #047857;border-radius:6px;margin-bottom:14px;">${params.message.trim()}</div>` : ""}
      <p style="margin:14px 0 0;font-size:12px;color:#94a3b8;">Prepared by ${params.report.generatedBy || "Finance Manager"} • ${company.companyName}</p>
    </div>
  </div>`;

  const text = `${company.companyName} — Expenditure Report (${periodLabel})\nGross Spend: ${fmtN(params.report.gross)} (${params.report.count} entries)\nNet: ${fmtN(params.report.net)}\nVAT: ${fmtN(params.report.vat)}\nPaid Ratio: ${params.report.paidPct}%\n\nPDF report is attached.`;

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
      replyToName: params.report.generatedBy || company.companyName,
      senderName: config.senderName || company.companyName,
      senderEmail: config.senderEmail || "invoices@penedgelimited.com",
      subject,
      html,
      text,
      invoiceNumber: `EXP-RPT-${params.report.fromDate || "ALL"}`,
      recipientName: toEmail,
      attachments: [{ name: pdf.fileName, content: pdf.base64Content }],
    },
  });

  const serverRes = (data as { success?: boolean; error?: string }) || {};
  if (!error && serverRes.success === true) {
    return { success: true, message: `Expenditure report PDF emailed to ${toEmail}.` };
  }

  return {
    success: false,
    message:
      serverRes.error ||
      error?.message ||
      "Failed to email expenditure report PDF. Verify Brevo settings in Settings → Email Integration.",
  };
}
