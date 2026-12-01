import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Loader2,
  Mail,
  Paperclip,
  Send,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import type { Sale } from "../../services/salesService";
import type { InvoiceOutletInfo } from "./PenEdgeInvoiceModal";
import { getCachedCompanyDetails } from "../../services/companyDetailsService";
import {
  buildInvoiceEmailPlainText,
  buildMailtoInvoiceUrl,
  compileSalesInvoice,
  getCachedBrevoEmailConfig,
  isValidEmailAddress,
  loadBrevoEmailConfig,
  saveBrevoEmailConfig,
  sendSalesInvoiceEmail,
  verifyBrevoConnection,
  type BrevoEmailConfig,
} from "../../services/invoiceEmailService";
import { generateInvoiceReceiptPdf } from "../../utils/invoicePdfGenerator";

type EmailInvoiceModalProps = {
  sale: Sale;
  allSales?: Sale[];
  outletsList?: InvoiceOutletInfo[];
  senderName?: string | null;
  senderEmail?: string | null;
  isAdmin?: boolean;
  onClose: () => void;
  onSent?: (recipientEmail: string, invoiceNumber: string, provider?: string) => void;
};

export function EmailInvoiceModal({
  sale,
  allSales = [],
  outletsList = [],
  senderName,
  senderEmail,
  isAdmin = false,
  onClose,
  onSent,
}: EmailInvoiceModalProps) {
  const matchedOutlet = useMemo(() => {
    const targetName = (sale.outlet || "").trim().toLowerCase();
    return outletsList.find(
      (o) =>
        (sale.outlet_id && o.id === sale.outlet_id) ||
        (targetName && o.name.trim().toLowerCase() === targetName)
    );
  }, [sale.outlet_id, sale.outlet, outletsList]);

  const invoice = useMemo(
    () => compileSalesInvoice(sale, allSales, matchedOutlet),
    [sale, allSales, matchedOutlet]
  );

  const safeAttachmentName = useMemo(() => {
    const safeNum = invoice.invoiceNumber.replace(/[^A-Za-z0-9_-]/g, "");
    return `PenEdge-Receipt-${safeNum || "Invoice"}.pdf`;
  }, [invoice.invoiceNumber]);

  const [toEmail, setToEmail] = useState(() => invoice.recipientEmailHint || "");
  const [ccEmail, setCcEmail] = useState("");
  const companyDetails = getCachedCompanyDetails();
  const [subject, setSubject] = useState(
    () =>
      `Sales Invoice #${invoice.invoiceNumber} — ${companyDetails.companyName} (${invoice.outletName})`
  );
  const [customNote, setCustomNote] = useState(
    () =>
      `Dear ${
        matchedOutlet?.contact_person_name?.trim() || invoice.outletName
      },\nThank you for your patronage. Please find attached your official commercial sales invoice and receipt from ${companyDetails.companyName}.`
  );

  const [sending, setSending] = useState(false);
  const [previewingPdf, setPreviewingPdf] = useState(false);
  const [copiedText, setCopiedText] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{
    type: "success" | "error" | "unconfigured";
    message: string;
  } | null>(null);

  // Email API configuration state (synced with Supabase)
  const [brevoConfig, setBrevoConfig] = useState<BrevoEmailConfig>(() =>
    getCachedBrevoEmailConfig()
  );
  const [showBrevoSetup, setShowBrevoSetup] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  useEffect(() => {
    let active = true;
    loadBrevoEmailConfig().then((cfg) => {
      if (active) setBrevoConfig(cfg);
    });
    return () => {
      active = false;
    };
  }, []);

  const cleanRepEmail = (senderEmail || "").trim();
  const canCcSelf = Boolean(cleanRepEmail && isValidEmailAddress(cleanRepEmail));

  const handleToggleCcSelf = () => {
    if (!canCcSelf) return;
    if (ccEmail.trim().toLowerCase() === cleanRepEmail.toLowerCase()) {
      setCcEmail("");
    } else {
      setCcEmail(cleanRepEmail);
    }
  };

  const handlePreviewAttachment = async () => {
    setPreviewingPdf(true);
    try {
      const pdf = await generateInvoiceReceiptPdf(invoice);
      if (!pdf) return;
      const url = URL.createObjectURL(pdf.blob);
      const win = window.open(url, "_blank");
      if (!win) {
        const a = document.createElement("a");
        a.href = url;
        a.download = pdf.fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } finally {
      setPreviewingPdf(false);
    }
  };

  const handleSaveBrevoQuickSetup = async () => {
    setSavingConfig(true);
    setVerifyMsg(null);
    try {
      const check = await verifyBrevoConnection(brevoConfig.brevoApiKey);
      let nextCfg = { ...brevoConfig };
      if (
        check.success &&
        check.verifiedSenders.length > 0 &&
        (!nextCfg.senderEmail ||
          nextCfg.senderEmail === "invoices@penedgelimited.com")
      ) {
        const activeSender =
          check.verifiedSenders.find((s) => s.active) || check.verifiedSenders[0];
        if (activeSender) {
          nextCfg = {
            ...nextCfg,
            senderEmail: activeSender.email,
            senderName: nextCfg.senderName || activeSender.name || "Pen Edge Limited",
          };
          setBrevoConfig(nextCfg);
        }
      }

      const saveRes = await saveBrevoEmailConfig(
        nextCfg,
        senderName || senderEmail || "Admin"
      );

      if (saveRes.success) {
        setBrevoConfig((prev) => ({
          ...prev,
          brevoApiKey: "",
          hasApiKey: true,
        }));
      }

      if (!check.success) {
        setVerifyMsg({ ok: false, text: check.message });
        return;
      }

      setVerifyMsg({
        ok: true,
        text: `${check.message} ${saveRes.message}`,
      });
      setStatusBanner(null);
      setTimeout(() => {
        setShowBrevoSetup(false);
        setVerifyMsg(null);
      }, 1400);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    setStatusBanner(null);

    if (!isValidEmailAddress(toEmail)) {
      setStatusBanner({
        type: "error",
        message: "Please enter a valid recipient email address.",
      });
      return;
    }

    setSending(true);
    try {
      const res = await sendSalesInvoiceEmail({
        sale,
        allSales,
        outlet: matchedOutlet,
        to: toEmail,
        cc: ccEmail || undefined,
        replyTo: canCcSelf ? cleanRepEmail : undefined,
        subject,
        customNote,
        senderRepName: senderName || sale.staff || undefined,
        senderRepEmail: cleanRepEmail || undefined,
      });

      if (res.success) {
        setStatusBanner({
          type: "success",
          message: res.message,
        });
        onSent?.(toEmail.trim(), invoice.invoiceNumber, res.provider);
      } else {
        setStatusBanner({
          type: res.unconfigured ? "unconfigured" : "error",
          message: res.message,
        });
        if (res.unconfigured && isAdmin) {
          setShowBrevoSetup(true);
        }
      }
    } finally {
      setSending(false);
    }
  };

  const handleOpenMailClient = () => {
    const bodyText = buildInvoiceEmailPlainText(invoice, customNote);
    const mailtoUrl = buildMailtoInvoiceUrl({
      to: toEmail.trim(),
      cc: ccEmail.trim() || undefined,
      subject:
        subject.trim() ||
        `Sales Invoice #${invoice.invoiceNumber} — Pen Edge Limited`,
      bodyText,
    });
    window.location.href = mailtoUrl;
  };

  const handleCopyInvoiceText = async () => {
    try {
      const bodyText = buildInvoiceEmailPlainText(invoice, customNote);
      await navigator.clipboard.writeText(bodyText);
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 2000);
    } catch {
      // ignore clipboard error
    }
  };

  const modalNode = (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10020,
        background: "rgba(15, 23, 42, 0.65)",
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        overflowY: "auto",
      }}
      onClick={onClose}
      role="presentation"
    >
      <div
        style={{
          width: "100%",
          maxWidth: 600,
          maxHeight: "calc(100dvh - 32px)",
          background: "#ffffff",
          borderRadius: 14,
          boxShadow: "0 24px 56px -12px rgba(15, 23, 42, 0.38)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          border: "1px solid #e2e8f0",
        }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Email Sales Invoice ${invoice.invoiceNumber}`}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            padding: "16px 20px",
            background: "linear-gradient(135deg, #075544 0%, #0b2559 100%)",
            color: "#ffffff",
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 10,
                background: "rgba(255, 255, 255, 0.14)",
                display: "grid",
                placeItems: "center",
                flexShrink: 0,
              }}
            >
              <Mail size={19} />
            </div>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: "#ffffff" }}>
                  Email Sales Invoice
                </h3>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: "2px 8px",
                    borderRadius: 999,
                    background: "rgba(255,255,255,0.16)",
                    color: "#e2e8f0",
                  }}
                >
                  #{invoice.invoiceNumber}
                </span>
              </div>
              <p style={{ margin: "2px 0 0", fontSize: 12, color: "rgba(255,255,255,0.8)" }}>
                {invoice.outletName} • Total: ₦{invoice.grandTotal.toLocaleString()}
              </p>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowBrevoSetup((prev) => !prev)}
                style={{
                  background: showBrevoSetup
                    ? "rgba(255,255,255,0.26)"
                    : "rgba(255,255,255,0.12)",
                  border: "1px solid rgba(255,255,255,0.24)",
                  color: "#ffffff",
                  borderRadius: 8,
                  padding: "6px 10px",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                }}
                title="Configure Email API Settings (Admin)"
              >
                <Settings size={13} />
                <span>Settings</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close email dialog"
              style={{
                background: "rgba(255,255,255,0.1)",
                border: "none",
                color: "#ffffff",
                borderRadius: 8,
                padding: 6,
                cursor: "pointer",
                display: "inline-flex",
              }}
            >
              <X size={17} />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div
          style={{
            padding: "18px 20px",
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 14,
          }}
        >
          {/* Admin Quick Setup Drawer */}
          {isAdmin && showBrevoSetup && (
            <div
              style={{
                background: "#f8fafc",
                border: "1px solid #cbd5e1",
                borderRadius: 10,
                padding: 14,
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                <strong style={{ fontSize: 12.5, color: "#0f172a" }}>
                  Email API Configuration
                </strong>
                <Link
                  to="/settings?tab=brevoEmail"
                  onClick={onClose}
                  style={{ fontSize: 11.5, fontWeight: 600, color: "#075544" }}
                >
                  Open Full Email Settings & Logs →
                </Link>
              </div>

              <div>
                <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#475569", marginBottom: 4 }}>
                  API Key (xkeysib-...) *
                </label>
                <input
                  type="password"
                  value={brevoConfig.brevoApiKey}
                  onChange={(e) =>
                    setBrevoConfig((prev) => ({ ...prev, brevoApiKey: e.target.value }))
                  }
                  placeholder={
                    brevoConfig.hasApiKey
                      ? "•••••••••••• (Stored securely on server — paste new key to rotate)"
                      : "xkeysib-..."
                  }
                  style={{
                    width: "100%",
                    height: 36,
                    padding: "0 10px",
                    borderRadius: 7,
                    border: "1px solid #cbd5e1",
                    fontSize: 12.5,
                    fontFamily: "monospace",
                    boxSizing: "border-box",
                  }}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#475569", marginBottom: 4 }}>
                    Sender Name
                  </label>
                  <input
                    type="text"
                    value={brevoConfig.senderName}
                    onChange={(e) =>
                      setBrevoConfig((prev) => ({ ...prev, senderName: e.target.value }))
                    }
                    placeholder="Pen Edge Limited"
                    style={{
                      width: "100%",
                      height: 36,
                      padding: "0 10px",
                      borderRadius: 7,
                      border: "1px solid #cbd5e1",
                      fontSize: 12.5,
                      boxSizing: "border-box",
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#475569", marginBottom: 4 }}>
                    Verified Sender Email *
                  </label>
                  <input
                    type="email"
                    value={brevoConfig.senderEmail}
                    onChange={(e) =>
                      setBrevoConfig((prev) => ({ ...prev, senderEmail: e.target.value }))
                    }
                    placeholder="invoices@penedgelimited.com"
                    style={{
                      width: "100%",
                      height: 36,
                      padding: "0 10px",
                      borderRadius: 7,
                      border: "1px solid #cbd5e1",
                      fontSize: 12.5,
                      boxSizing: "border-box",
                    }}
                  />
                </div>
              </div>

              {verifyMsg && (
                <div
                  style={{
                    padding: "8px 10px",
                    borderRadius: 7,
                    fontSize: 12,
                    fontWeight: 600,
                    background: verifyMsg.ok ? "#ecfdf5" : "#fef2f2",
                    color: verifyMsg.ok ? "#065f46" : "#991b1b",
                    border: verifyMsg.ok ? "1px solid #a7f3d0" : "1px solid #fecaca",
                  }}
                >
                  {verifyMsg.text}
                </div>
              )}

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setShowBrevoSetup(false)}
                  style={{
                    height: 32,
                    padding: "0 12px",
                    borderRadius: 7,
                    border: "1px solid #cbd5e1",
                    background: "#ffffff",
                    fontSize: 12,
                    fontWeight: 600,
                    color: "#475569",
                    cursor: "pointer",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveBrevoQuickSetup()}
                  disabled={savingConfig || (!brevoConfig.brevoApiKey.trim() && !brevoConfig.hasApiKey)}
                  style={{
                    height: 32,
                    padding: "0 14px",
                    borderRadius: 7,
                    border: "none",
                    background: "#075544",
                    fontSize: 12,
                    fontWeight: 600,
                    color: "#ffffff",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                  }}
                >
                  {savingConfig ? <Loader2 size={13} className="spin" /> : <ShieldCheck size={13} />}
                  <span>{savingConfig ? "Verifying & Saving..." : "Verify & Save"}</span>
                </button>
              </div>
            </div>
          )}

          {/* Status Feedback Banner */}
          {statusBanner && (
            <div
              role="status"
              style={{
                padding: "11px 14px",
                borderRadius: 10,
                fontSize: 12.5,
                lineHeight: 1.45,
                display: "flex",
                alignItems: "flex-start",
                gap: 9,
                background:
                  statusBanner.type === "success"
                    ? "#ecfdf5"
                    : statusBanner.type === "unconfigured"
                    ? "#fffbeb"
                    : "#fef2f2",
                border:
                  statusBanner.type === "success"
                    ? "1px solid #a7f3d0"
                    : statusBanner.type === "unconfigured"
                    ? "1px solid #fde68a"
                    : "1px solid #fecaca",
                color:
                  statusBanner.type === "success"
                    ? "#065f46"
                    : statusBanner.type === "unconfigured"
                    ? "#92400e"
                    : "#991b1b",
              }}
            >
              {statusBanner.type === "success" ? (
                <CheckCircle2 size={17} style={{ flexShrink: 0, marginTop: 1, color: "#059669" }} />
              ) : (
                <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
              )}
              <div style={{ flex: 1, fontWeight: 600 }}>{statusBanner.message}</div>
            </div>
          )}

          {/* Invoice Summary Preview Card */}
          <div
            style={{
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
              borderRadius: 10,
              padding: "12px 14px",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 8,
                paddingBottom: 8,
                borderBottom: "1px solid #e2e8f0",
              }}
            >
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>
                  Invoice Summary
                </div>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: "#0f172a" }}>
                  {invoice.outletAddressLine}
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#075544" }}>
                  #{invoice.invoiceNumber}
                </div>
                <div style={{ fontSize: 11.5, color: "#64748b" }}>{invoice.invoiceDate}</div>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 8 }}>
              {invoice.lineItems.map((item, idx) => (
                <div
                  key={idx}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 12.5,
                    color: "#334155",
                  }}
                >
                  <span>
                    <strong>{item.product}</strong> × {item.quantity} {item.unitLabel}
                  </span>
                  <strong style={{ color: "#0f172a" }}>₦{item.total.toLocaleString()}</strong>
                </div>
              ))}
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                paddingTop: 8,
                borderTop: "1px dashed #cbd5e1",
                fontSize: 12,
              }}
            >
              <span style={{ color: "#059669", fontWeight: 600 }}>
                Paid: ₦{invoice.amountPaid.toLocaleString()}
              </span>
              <span
                style={{
                  color: invoice.balanceDue > 0 ? "#dc2626" : "#059669",
                  fontWeight: 700,
                }}
              >
                Balance Due: ₦{invoice.balanceDue.toLocaleString()}
              </span>
              <strong style={{ fontSize: 13.5, color: "#0f172a" }}>
                Total: ₦{invoice.grandTotal.toLocaleString()}
              </strong>
            </div>

            {/* Attached Receipt PDF Indicator */}
            <div
              style={{
                marginTop: 10,
                padding: "8px 11px",
                borderRadius: 8,
                background: "#ecfdf5",
                border: "1px solid #a7f3d0",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, color: "#065f46", fontWeight: 600 }}>
                <Paperclip size={13.5} />
                <span>Attached Receipt: <strong>{safeAttachmentName}</strong></span>
              </div>
              <button
                type="button"
                onClick={() => void handlePreviewAttachment()}
                disabled={previewingPdf}
                style={{
                  border: "1px solid #6ee7b7",
                  background: "#ffffff",
                  color: "#065f46",
                  borderRadius: 6,
                  padding: "3px 9px",
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                }}
                title="Preview the attached receipt PDF"
              >
                <FileText size={11.5} />
                <span>{previewingPdf ? "Generating..." : "Preview PDF"}</span>
              </button>
            </div>
          </div>

          {/* Email Form */}
          <form id="email-invoice-form" onSubmit={handleSend} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div>
              <label
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: "#334155",
                  textTransform: "uppercase",
                  letterSpacing: "0.03em",
                  marginBottom: 5,
                }}
              >
                <span>Recipient Email (Customer / Outlet) *</span>
                {invoice.recipientEmailHint && (
                  <span style={{ color: "#059669", fontWeight: 600, textTransform: "none" }}>
                    Auto-filled from outlet profile
                  </span>
                )}
              </label>
              <input
                type="email"
                required
                value={toEmail}
                onChange={(e) => setToEmail(e.target.value)}
                placeholder="customer@outletdomain.com"
                autoFocus
                style={{
                  width: "100%",
                  height: 40,
                  padding: "0 12px",
                  borderRadius: 8,
                  border: "1px solid #cbd5e1",
                  fontSize: 13.5,
                  color: "#0f172a",
                  boxSizing: "border-box",
                  outline: "none",
                }}
              />
            </div>

            <div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 5,
                }}
              >
                <label
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: "#334155",
                    textTransform: "uppercase",
                    letterSpacing: "0.03em",
                  }}
                >
                  CC Email (Optional)
                </label>
                {canCcSelf && (
                  <button
                    type="button"
                    onClick={handleToggleCcSelf}
                    style={{
                      border: "1px solid #a7f3d0",
                      background:
                        ccEmail.trim().toLowerCase() === cleanRepEmail.toLowerCase()
                          ? "#075544"
                          : "#ecfdf5",
                      color:
                        ccEmail.trim().toLowerCase() === cleanRepEmail.toLowerCase()
                          ? "#ffffff"
                          : "#065f46",
                      borderRadius: 999,
                      padding: "2px 9px",
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {ccEmail.trim().toLowerCase() === cleanRepEmail.toLowerCase()
                      ? `✓ CC'd: ${cleanRepEmail}`
                      : `+ CC Myself (${cleanRepEmail})`}
                  </button>
                )}
              </div>
              <input
                type="email"
                value={ccEmail}
                onChange={(e) => setCcEmail(e.target.value)}
                placeholder="accounts@company.com (optional)"
                style={{
                  width: "100%",
                  height: 38,
                  padding: "0 12px",
                  borderRadius: 8,
                  border: "1px solid #cbd5e1",
                  fontSize: 13,
                  color: "#0f172a",
                  boxSizing: "border-box",
                  outline: "none",
                }}
              />
            </div>

            <div>
              <label
                style={{
                  display: "block",
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: "#334155",
                  textTransform: "uppercase",
                  letterSpacing: "0.03em",
                  marginBottom: 5,
                }}
              >
                Email Subject
              </label>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                style={{
                  width: "100%",
                  height: 38,
                  padding: "0 12px",
                  borderRadius: 8,
                  border: "1px solid #cbd5e1",
                  fontSize: 13,
                  color: "#0f172a",
                  boxSizing: "border-box",
                  outline: "none",
                }}
              />
            </div>

            <div>
              <label
                style={{
                  display: "block",
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: "#334155",
                  textTransform: "uppercase",
                  letterSpacing: "0.03em",
                  marginBottom: 5,
                }}
              >
                Note to Customer (Included Above Invoice)
              </label>
              <textarea
                rows={3}
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                style={{
                  width: "100%",
                  padding: "9px 12px",
                  borderRadius: 8,
                  border: "1px solid #cbd5e1",
                  fontSize: 13,
                  color: "#0f172a",
                  fontFamily: "inherit",
                  resize: "vertical",
                  boxSizing: "border-box",
                  outline: "none",
                }}
              />
            </div>
          </form>
        </div>

        {/* Footer Actions */}
        <div
          style={{
            padding: "14px 20px",
            background: "#f8fafc",
            borderTop: "1px solid #e2e8f0",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button
              type="button"
              onClick={handleOpenMailClient}
              title="Open pre-filled invoice in your device's default email app"
              style={{
                height: 36,
                padding: "0 11px",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                color: "#334155",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
              }}
            >
              <ExternalLink size={13} />
              <span>Mail App</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyInvoiceText()}
              title="Copy formatted invoice text to clipboard"
              style={{
                height: 36,
                padding: "0 11px",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                color: "#334155",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
              }}
            >
              {copiedText ? <Check size={13} color="#059669" /> : <Copy size={13} />}
              <span>{copiedText ? "Copied" : "Copy"}</span>
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                height: 38,
                padding: "0 14px",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                color: "#475569",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {statusBanner?.type === "success" ? "Done" : "Cancel"}
            </button>

            <button
              type="submit"
              form="email-invoice-form"
              disabled={sending}
              style={{
                height: 38,
                padding: "0 18px",
                borderRadius: 8,
                border: "none",
                background: sending ? "#64748b" : "#075544",
                color: "#ffffff",
                fontSize: 13,
                fontWeight: 700,
                cursor: sending ? "not-allowed" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                boxShadow: "0 2px 6px rgba(7, 85, 68, 0.22)",
              }}
            >
              {sending ? (
                <>
                  <Loader2 size={15} className="spin" />
                  <span>Sending email...</span>
                </>
              ) : (
                <>
                  <Send size={14} />
                  <span>Send email</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(modalNode, document.body)
    : modalNode;
}
