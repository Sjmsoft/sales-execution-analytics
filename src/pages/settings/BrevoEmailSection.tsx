import { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  RefreshCw,
  Send,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import {
  getCachedBrevoEmailConfig,
  loadBrevoEmailConfig,
  loadInvoiceEmailLogs,
  saveBrevoEmailConfig,
  sendBrevoTestEmail,
  verifyBrevoConnection,
  type BrevoConnectionVerifyResult,
  type BrevoEmailConfig,
  type InvoiceEmailLogRow,
} from "../../services/invoiceEmailService";

export function BrevoEmailSection() {
  const { staff, user } = useAuth();

  const [config, setConfig] = useState<BrevoEmailConfig>(() =>
    getCachedBrevoEmailConfig()
  );
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [showApiKey, setShowApiKey] = useState(false);

  const [saving, setSaving] = useState(false);
  const [saveBanner, setSaveBanner] = useState<{
    type: "ok" | "warn";
    text: string;
  } | null>(null);

  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] =
    useState<BrevoConnectionVerifyResult | null>(null);

  const [testRecipient, setTestRecipient] = useState(
    () => user?.email || staff?.email || ""
  );
  const [sendingTest, setSendingTest] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const [logs, setLogs] = useState<InvoiceEmailLogRow[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const refreshLogs = async () => {
    setLoadingLogs(true);
    try {
      const data = await loadInvoiceEmailLogs(40);
      setLogs(data);
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    let active = true;
    setLoadingConfig(true);
    Promise.all([loadBrevoEmailConfig(), loadInvoiceEmailLogs(40)])
      .then(([loadedCfg, loadedLogs]) => {
        if (!active) return;
        setConfig(loadedCfg);
        setLogs(loadedLogs);
      })
      .finally(() => {
        if (active) setLoadingConfig(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setSaveBanner(null);
    try {
      const res = await saveBrevoEmailConfig(
        config,
        staff?.name || user?.email || "Admin"
      );
      if (res.success) {
        setConfig((prev) => ({
          ...prev,
          brevoApiKey: "",
          hasApiKey: prev.hasApiKey || Boolean(prev.brevoApiKey.trim()),
        }));
      }
      setSaveBanner({
        type: res.syncedToSupabase ? "ok" : "warn",
        text: res.message,
      });
      setTimeout(() => setSaveBanner(null), 5000);
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyKey = async () => {
    setVerifying(true);
    setVerifyResult(null);
    try {
      const res = await verifyBrevoConnection(config.brevoApiKey);
      setVerifyResult(res);
      // Auto-fill verified sender if current sender is still placeholder
      if (
        res.success &&
        res.verifiedSenders.length > 0 &&
        (!config.senderEmail ||
          config.senderEmail === "invoices@penedgelimited.com")
      ) {
        const activeSender =
          res.verifiedSenders.find((s) => s.active) || res.verifiedSenders[0];
        if (activeSender) {
          setConfig((prev) => ({
            ...prev,
            senderEmail: activeSender.email,
            senderName: prev.senderName || activeSender.name || "Pen Edge Limited",
          }));
        }
      }
    } finally {
      setVerifying(false);
    }
  };

  const handleSendTest = async () => {
    setSendingTest(true);
    setTestResult(null);
    try {
      const res = await sendBrevoTestEmail({
        config,
        toEmail: testRecipient,
      });
      setTestResult({ ok: res.success, text: res.message });
    } finally {
      setSendingTest(false);
    }
  };

  const hasKey = Boolean(config.hasApiKey || config.brevoApiKey.trim());

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Top Hero / Status Card */}
      <div
        style={{
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 14,
          padding: "20px 22px",
          boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: 14,
            flexWrap: "wrap",
            marginBottom: 18,
            paddingBottom: 16,
            borderBottom: "1px solid #f1f5f9",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: 11,
                background: "linear-gradient(135deg, #0b996e 0%, #075544 100%)",
                color: "#ffffff",
                display: "grid",
                placeItems: "center",
                flexShrink: 0,
              }}
            >
              <Mail size={20} />
            </div>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: "#0f172a" }}>
                  Brevo Transactional Email (Sales Invoices)
                </h3>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: "3px 9px",
                    borderRadius: 999,
                    background: hasKey && config.isEnabled ? "#ecfdf5" : "#fef3c7",
                    color: hasKey && config.isEnabled ? "#065f46" : "#92400e",
                    border:
                      hasKey && config.isEnabled
                        ? "1px solid #a7f3d0"
                        : "1px solid #fde68a",
                  }}
                >
                  {loadingConfig
                    ? "Loading..."
                    : !config.isEnabled
                      ? "Paused"
                      : hasKey
                        ? "Brevo Key Configured"
                        : "Awaiting Brevo API Key"}
                </span>
              </div>
              <p style={{ margin: "4px 0 0", fontSize: 13, color: "#64748b" }}>
                Enables Sales Representatives to email official Pen Edge Limited commercial invoices directly from the Sales Transactions Ledger via Brevo&apos;s v3 SMTP/REST API.
              </p>
            </div>
          </div>

          <a
            href="https://app.brevo.com/settings/keys/api"
            target="_blank"
            rel="noopener noreferrer"
            style={{
              height: 34,
              padding: "0 12px",
              borderRadius: 8,
              border: "1px solid #cbd5e1",
              background: "#f8fafc",
              color: "#0f172a",
              fontSize: 12,
              fontWeight: 600,
              textDecoration: "none",
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <span>Get Brevo API Key</span>
            <ExternalLink size={13} />
          </a>
        </div>

        {/* Save Banner */}
        {saveBanner && (
          <div
            style={{
              marginBottom: 14,
              padding: "10px 14px",
              borderRadius: 9,
              fontSize: 13,
              fontWeight: 600,
              display: "flex",
              alignItems: "center",
              gap: 8,
              background: saveBanner.type === "ok" ? "#ecfdf5" : "#fffbeb",
              border:
                saveBanner.type === "ok"
                  ? "1px solid #a7f3d0"
                  : "1px solid #fde68a",
              color: saveBanner.type === "ok" ? "#065f46" : "#92400e",
            }}
          >
            <CheckCircle2 size={16} />
            <span>{saveBanner.text}</span>
          </div>
        )}

        {/* Verify Result Banner */}
        {verifyResult && (
          <div
            style={{
              marginBottom: 16,
              padding: "12px 14px",
              borderRadius: 10,
              fontSize: 13,
              background: verifyResult.success ? "#f0fdf4" : "#fef2f2",
              border: verifyResult.success
                ? "1px solid #bbf7d0"
                : "1px solid #fecaca",
              color: verifyResult.success ? "#166534" : "#991b1b",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
              {verifyResult.success ? (
                <ShieldCheck size={17} color="#059669" />
              ) : (
                <AlertCircle size={17} />
              )}
              <span>{verifyResult.message}</span>
            </div>

            {verifyResult.success && (
              <div style={{ marginTop: 8, fontSize: 12, color: "#15803d", display: "flex", gap: 16, flexWrap: "wrap" }}>
                {verifyResult.planType && (
                  <span>
                    Plan: <strong>{verifyResult.planType}</strong>
                  </span>
                )}
                {verifyResult.credits !== null && verifyResult.credits !== undefined && (
                  <span>
                    Remaining Email Credits: <strong>{verifyResult.credits.toLocaleString()}</strong>
                  </span>
                )}
                {verifyResult.verifiedSenders.length > 0 && (
                  <span>
                    Verified Senders:{" "}
                    <strong>
                      {verifyResult.verifiedSenders.map((s) => s.email).join(", ")}
                    </strong>
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Form Fields */}
        <div style={{ display: "flex", flexDirection: "column", gap: 15 }}>
          {/* Enable Toggle */}
          <label
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "10px 14px",
              borderRadius: 10,
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
              cursor: "pointer",
            }}
          >
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: "#0f172a" }}>
                Enable Brevo Invoice Dispatch for All Sales Reps
              </div>
              <div style={{ fontSize: 12, color: "#64748b" }}>
                When enabled, Sales Reps can send customer invoices under the Actions column in Sales Transactions.
              </div>
            </div>
            <input
              type="checkbox"
              checked={config.isEnabled}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, isEnabled: e.target.checked }))
              }
              style={{ width: 18, height: 18, accentColor: "#075544", cursor: "pointer" }}
            />
          </label>

          {/* Brevo API Key */}
          <div>
            <label
              style={{
                display: "block",
                fontSize: 12,
                fontWeight: 700,
                color: "#334155",
                textTransform: "uppercase",
                letterSpacing: "0.03em",
                marginBottom: 6,
              }}
            >
              Brevo v3 API Key *
            </label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <div style={{ position: "relative", flex: 1, minWidth: 260 }}>
                <input
                  type="text"
                  name="brevo_v3_rest_api_token_field"
                  id="brevo-v3-api-key-input"
                  autoComplete="off"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-form-type="other"
                  spellCheck={false}
                  value={config.brevoApiKey}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, brevoApiKey: e.target.value }))
                  }
                  placeholder={
                    config.hasApiKey
                      ? "•••••••••••••••••••••••• (Stored securely on server — paste new key to rotate)"
                      : "xkeysib-..."
                  }
                  style={
                    {
                      width: "100%",
                      height: 40,
                      padding: "0 38px 0 12px",
                      borderRadius: 8,
                      border: "1px solid #cbd5e1",
                      fontSize: 13.5,
                      fontFamily: "monospace",
                      color: "#0f172a",
                      boxSizing: "border-box",
                      WebkitTextSecurity: showApiKey ? "none" : "disc",
                    } as React.CSSProperties
                  }
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((v) => !v)}
                  aria-label={showApiKey ? "Hide API key" : "Show API key"}
                  style={{
                    position: "absolute",
                    right: 8,
                    top: "50%",
                    transform: "translateY(-50%)",
                    background: "transparent",
                    border: "none",
                    color: "#64748b",
                    cursor: "pointer",
                    display: "inline-flex",
                    padding: 4,
                  }}
                >
                  {showApiKey ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handleVerifyKey()}
                disabled={verifying || !hasKey}
                style={{
                  height: 40,
                  padding: "0 16px",
                  borderRadius: 8,
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#0f172a",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor:
                    verifying || !hasKey
                      ? "not-allowed"
                      : "pointer",
                  opacity: !hasKey ? 0.6 : 1,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                {verifying ? (
                  <Loader2 size={15} className="spin" />
                ) : (
                  <ShieldCheck size={15} color="#075544" />
                )}
                <span>{verifying ? "Verifying..." : "Verify Connection"}</span>
              </button>
            </div>
            <span style={{ display: "block", marginTop: 5, fontSize: 11.5, color: "#64748b" }}>
              Use your Brevo REST v3 API key (begins with <code>xkeysib-</code>), stored in Supabase so field reps can dispatch invoices seamlessly.
            </span>
          </div>

          {/* Sender Name & Verified Sender Email */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: 14,
            }}
          >
            <div>
              <label
                style={{
                  display: "block",
                  fontSize: 12,
                  fontWeight: 700,
                  color: "#334155",
                  textTransform: "uppercase",
                  letterSpacing: "0.03em",
                  marginBottom: 6,
                }}
              >
                Sender Display Name
              </label>
              <input
                type="text"
                value={config.senderName}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, senderName: e.target.value }))
                }
                placeholder="Pen Edge Limited"
                style={{
                  width: "100%",
                  height: 39,
                  padding: "0 12px",
                  borderRadius: 8,
                  border: "1px solid #cbd5e1",
                  fontSize: 13.5,
                  color: "#0f172a",
                  boxSizing: "border-box",
                }}
              />
            </div>

            <div>
              <label
                style={{
                  display: "block",
                  fontSize: 12,
                  fontWeight: 700,
                  color: "#334155",
                  textTransform: "uppercase",
                  letterSpacing: "0.03em",
                  marginBottom: 6,
                }}
              >
                Verified Brevo Sender Email *
              </label>
              <input
                type="email"
                value={config.senderEmail}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, senderEmail: e.target.value }))
                }
                placeholder="invoices@penedgelimited.com"
                style={{
                  width: "100%",
                  height: 39,
                  padding: "0 12px",
                  borderRadius: 8,
                  border: "1px solid #cbd5e1",
                  fontSize: 13.5,
                  color: "#0f172a",
                  boxSizing: "border-box",
                }}
              />
              {verifyResult?.verifiedSenders &&
                verifyResult.verifiedSenders.length > 0 && (
                  <div style={{ marginTop: 6, display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {verifyResult.verifiedSenders.map((s) => (
                      <button
                        key={s.email}
                        type="button"
                        onClick={() =>
                          setConfig((prev) => ({
                            ...prev,
                            senderEmail: s.email,
                            senderName: s.name || prev.senderName,
                          }))
                        }
                        style={{
                          padding: "2px 8px",
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 600,
                          border: "1px solid #a7f3d0",
                          background:
                            config.senderEmail === s.email ? "#075544" : "#ecfdf5",
                          color:
                            config.senderEmail === s.email ? "#ffffff" : "#065f46",
                          cursor: "pointer",
                        }}
                      >
                        Use {s.email}
                      </button>
                    ))}
                  </div>
                )}
            </div>
          </div>

          {/* Default BCC & Reply-To Rep */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: 14,
              alignItems: "end",
            }}
          >
            <div>
              <label
                style={{
                  display: "block",
                  fontSize: 12,
                  fontWeight: 700,
                  color: "#334155",
                  textTransform: "uppercase",
                  letterSpacing: "0.03em",
                  marginBottom: 6,
                }}
              >
                Auto-BCC Accounts / Finance Email (Optional)
              </label>
              <input
                type="email"
                value={config.defaultBccEmail}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    defaultBccEmail: e.target.value,
                  }))
                }
                placeholder="accounts@penedgelimited.com (optional)"
                style={{
                  width: "100%",
                  height: 39,
                  padding: "0 12px",
                  borderRadius: 8,
                  border: "1px solid #cbd5e1",
                  fontSize: 13.5,
                  color: "#0f172a",
                  boxSizing: "border-box",
                }}
              />
            </div>

            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 9,
                height: 39,
                padding: "0 12px",
                borderRadius: 8,
                border: "1px solid #e2e8f0",
                background: "#f8fafc",
                fontSize: 13,
                fontWeight: 600,
                color: "#334155",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={config.replyToRep}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    replyToRep: e.target.checked,
                  }))
                }
                style={{ width: 16, height: 16, accentColor: "#075544" }}
              />
              <span>Set Reply-To as Sales Rep&apos;s Email</span>
            </label>
          </div>

          {/* Save Button */}
          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              paddingTop: 10,
              borderTop: "1px solid #f1f5f9",
            }}
          >
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              style={{
                height: 40,
                padding: "0 22px",
                borderRadius: 9,
                border: "none",
                background: "#075544",
                color: "#ffffff",
                fontSize: 13.5,
                fontWeight: 700,
                cursor: saving ? "not-allowed" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                boxShadow: "0 2px 6px rgba(7, 85, 68, 0.2)",
              }}
            >
              {saving ? <Loader2 size={15} className="spin" /> : <Check size={15} />}
              <span>{saving ? "Saving to Supabase..." : "Save Brevo Configuration"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Test Invoice Dispatch Card */}
      <div
        style={{
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 14,
          padding: "18px 22px",
          boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)",
        }}
      >
        <h4 style={{ margin: "0 0 4px", fontSize: 15, fontWeight: 700, color: "#0f172a" }}>
          Send Sample Test Invoice via Brevo
        </h4>
        <p style={{ margin: "0 0 12px", fontSize: 12.5, color: "#64748b" }}>
          Verify end-to-end email delivery and inspect the Pen Edge Limited HTML invoice template in your inbox.
        </p>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input
            type="email"
            value={testRecipient}
            onChange={(e) => setTestRecipient(e.target.value)}
            placeholder="recipient@example.com"
            style={{
              flex: 1,
              minWidth: 240,
              height: 39,
              padding: "0 12px",
              borderRadius: 8,
              border: "1px solid #cbd5e1",
              fontSize: 13.5,
            }}
          />
          <button
            type="button"
            onClick={() => void handleSendTest()}
            disabled={sendingTest || !hasKey}
            style={{
              height: 39,
              padding: "0 18px",
              borderRadius: 8,
              border: "1px solid #075544",
              background: hasKey ? "#ecfdf5" : "#f1f5f9",
              color: hasKey ? "#065f46" : "#94a3b8",
              fontSize: 13,
              fontWeight: 700,
              cursor: sendingTest || !hasKey ? "not-allowed" : "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 7,
            }}
          >
            {sendingTest ? <Loader2 size={14} className="spin" /> : <Send size={14} />}
            <span>{sendingTest ? "Sending Test..." : "Send Test Invoice"}</span>
          </button>
        </div>

        {testResult && (
          <div
            style={{
              marginTop: 10,
              padding: "9px 12px",
              borderRadius: 8,
              fontSize: 12.5,
              fontWeight: 600,
              background: testResult.ok ? "#ecfdf5" : "#fef2f2",
              border: testResult.ok ? "1px solid #a7f3d0" : "1px solid #fecaca",
              color: testResult.ok ? "#065f46" : "#991b1b",
            }}
          >
            {testResult.text}
          </div>
        )}
      </div>

      {/* Recent Sent Invoices Audit Log */}
      <div
        style={{
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 14,
          padding: "18px 22px",
          boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 12,
          }}
        >
          <div>
            <h4 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "#0f172a" }}>
              Emailed Invoices Audit Log ({logs.length})
            </h4>
            <p style={{ margin: "2px 0 0", fontSize: 12, color: "#64748b" }}>
              Invoices dispatched by Sales Representatives via Brevo
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refreshLogs()}
            disabled={loadingLogs}
            style={{
              height: 32,
              padding: "0 11px",
              borderRadius: 7,
              border: "1px solid #cbd5e1",
              background: "#f8fafc",
              color: "#334155",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
            }}
          >
            <RefreshCw size={12} className={loadingLogs ? "spin" : ""} />
            <span>Refresh</span>
          </button>
        </div>

        {logs.length === 0 ? (
          <div
            style={{
              padding: "24px 16px",
              textAlign: "center",
              color: "#64748b",
              fontSize: 13,
              background: "#f8fafc",
              borderRadius: 10,
              border: "1px dashed #e2e8f0",
            }}
          >
            No invoice emails have been dispatched yet.
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 560 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left" }}>
                  <th style={{ padding: "8px 10px", fontSize: 11, color: "#64748b", textTransform: "uppercase" }}>Date & Time</th>
                  <th style={{ padding: "8px 10px", fontSize: 11, color: "#64748b", textTransform: "uppercase" }}>Invoice #</th>
                  <th style={{ padding: "8px 10px", fontSize: 11, color: "#64748b", textTransform: "uppercase" }}>Outlet</th>
                  <th style={{ padding: "8px 10px", fontSize: 11, color: "#64748b", textTransform: "uppercase" }}>Recipient</th>
                  <th style={{ padding: "8px 10px", fontSize: 11, color: "#64748b", textTransform: "uppercase" }}>Sent By</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((row) => (
                  <tr key={row.id} style={{ borderBottom: "1px solid #f1f5f9", fontSize: 12.5 }}>
                    <td style={{ padding: "9px 10px", color: "#475569", whiteSpace: "nowrap" }}>
                      {new Date(row.created_at).toLocaleString("en-NG", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td style={{ padding: "9px 10px", fontWeight: 700, color: "#0f172a" }}>
                      #{row.invoice_number}
                    </td>
                    <td style={{ padding: "9px 10px", color: "#334155" }}>
                      {row.outlet_name || "—"}
                    </td>
                    <td style={{ padding: "9px 10px", color: "#065f46", fontWeight: 600 }}>
                      {row.recipient_email}
                    </td>
                    <td style={{ padding: "9px 10px", color: "#475569" }}>
                      {row.sent_by_name || "Sales Rep"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

