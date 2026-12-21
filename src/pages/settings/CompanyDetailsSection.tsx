import { useEffect, useState } from "react";
import {
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  Globe,
  Hash,
  Loader2,
  Mail,
  MapPin,
  Phone,
  RotateCcw,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import {
  DEFAULT_COMPANY_DETAILS,
  formatCompanyAddressLines,
  getCachedCompanyDetails,
  loadCompanyDetails,
  saveCompanyDetails,
  type CompanyDetails,
} from "../../services/companyDetailsService";
import { ExternalWhatsAppContactsPanel } from "../../components/whatsapp/ExternalWhatsAppContactsPanel";

export function CompanyDetailsSection() {
  const { staff, user } = useAuth();
  const [form, setForm] = useState<CompanyDetails>(() => getCachedCompanyDetails());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: "success" | "warning" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    void loadCompanyDetails()
      .then((details) => {
        if (active) setForm(details);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);

    const name = form.companyName.trim();
    const address = form.address.trim();
    const email = form.email.trim();
    const phone = form.phone.trim();

    if (!name || !address || !email || !phone) {
      setStatusMessage({
        type: "error",
        text: "Company Name, Address, Email, and Phone Number are all required.",
      });
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setStatusMessage({
        type: "error",
        text: "Please enter a valid company email address.",
      });
      return;
    }

    setSaving(true);
    try {
      const editor = staff?.name || user?.email || "Administrator";
      const res = await saveCompanyDetails(
        { ...form, companyName: name, address, email, phone },
        editor
      );
      setForm(res.details);
      if (res.savedRemotely) {
        setStatusMessage({
          type: "success",
          text: "Company details saved and synced across all invoices, emails, and reports.",
        });
      } else {
        setStatusMessage({
          type: "warning",
          text:
            res.warning ||
            "Company details updated locally. Run the company_settings migration in Supabase to sync across all devices.",
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    setForm((prev) => ({
      ...DEFAULT_COMPANY_DETAILS,
      updatedAt: prev.updatedAt,
      updatedBy: prev.updatedBy,
    }));
    setStatusMessage(null);
  };

  const previewAddressLines = formatCompanyAddressLines(form.address);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Section Header Card */}
      <div
        style={{
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 14,
          padding: "20px 24px",
          boxShadow: "0 2px 10px rgba(15, 23, 42, 0.04)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 12,
            marginBottom: 18,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: 11,
                background: "linear-gradient(135deg, #064e3b 0%, #075544 100%)",
                color: "#ffffff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <Building2 size={20} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 800, color: "#0f172a" }}>
                Company Details &amp; Invoice Identity
              </h3>
              <p style={{ margin: "3px 0 0", fontSize: "0.84rem", color: "#64748b" }}>
                Central organization profile displayed on commercial invoices, emailed receipts, and
                executive PDF reports.
              </p>
            </div>
          </div>

          {form.updatedAt && (
            <span
              style={{
                fontSize: "0.75rem",
                color: "#64748b",
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
                padding: "4px 10px",
                borderRadius: 999,
              }}
            >
              Last updated {new Date(form.updatedAt).toLocaleDateString("en-NG")}
              {form.updatedBy ? ` by ${form.updatedBy}` : ""}
            </span>
          )}
        </div>

        {statusMessage && (
          <div
            role="status"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "11px 14px",
              borderRadius: 10,
              marginBottom: 16,
              fontSize: "0.84rem",
              fontWeight: 600,
              background:
                statusMessage.type === "success"
                  ? "#ecfdf5"
                  : statusMessage.type === "warning"
                  ? "#fffbeb"
                  : "#fef2f2",
              border: `1px solid ${
                statusMessage.type === "success"
                  ? "#a7f3d0"
                  : statusMessage.type === "warning"
                  ? "#fde68a"
                  : "#fecaca"
              }`,
              color:
                statusMessage.type === "success"
                  ? "#065f46"
                  : statusMessage.type === "warning"
                  ? "#92400e"
                  : "#991b1b",
            }}
          >
            {statusMessage.type === "success" ? (
              <CheckCircle2 size={16} />
            ) : (
              <AlertCircle size={16} />
            )}
            <span>{statusMessage.text}</span>
          </div>
        )}

        <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))",
              gap: 14,
            }}
          >
            {/* Company Name */}
            <div>
              <label
                htmlFor="company-name-input"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  color: "#334155",
                  marginBottom: 6,
                }}
              >
                <Building2 size={13} color="#075544" />
                <span>Company Name *</span>
              </label>
              <input
                id="company-name-input"
                type="text"
                value={form.companyName}
                onChange={(e) => setForm((p) => ({ ...p, companyName: e.target.value }))}
                placeholder="e.g. PenEdge Limited"
                required
                disabled={loading || saving}
                style={{
                  width: "100%",
                  height: 40,
                  padding: "0 12px",
                  borderRadius: 8,
                  border: "1px solid #cbd5e1",
                  fontSize: "0.88rem",
                  color: "#0f172a",
                  boxSizing: "border-box",
                }}
              />
            </div>

            {/* Official Email */}
            <div>
              <label
                htmlFor="company-email-input"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  color: "#334155",
                  marginBottom: 6,
                }}
              >
                <Mail size={13} color="#075544" />
                <span>Official Email Address *</span>
              </label>
              <input
                id="company-email-input"
                type="email"
                value={form.email}
                onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                placeholder="e.g. Penedgeltd@gmail.com"
                required
                disabled={loading || saving}
                style={{
                  width: "100%",
                  height: 40,
                  padding: "0 12px",
                  borderRadius: 8,
                  border: "1px solid #cbd5e1",
                  fontSize: "0.88rem",
                  color: "#0f172a",
                  boxSizing: "border-box",
                }}
              />
            </div>

            {/* Phone Number */}
            <div>
              <label
                htmlFor="company-phone-input"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  color: "#334155",
                  marginBottom: 6,
                }}
              >
                <Phone size={13} color="#075544" />
                <span>Contact Phone Number *</span>
              </label>
              <input
                id="company-phone-input"
                type="text"
                value={form.phone}
                onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                placeholder="e.g. 234-707-1739697"
                required
                disabled={loading || saving}
                style={{
                  width: "100%",
                  height: 40,
                  padding: "0 12px",
                  borderRadius: 8,
                  border: "1px solid #cbd5e1",
                  fontSize: "0.88rem",
                  color: "#0f172a",
                  boxSizing: "border-box",
                }}
              />
            </div>

            {/* RC / Registration Number (Optional) */}
            <div>
              <label
                htmlFor="company-rc-input"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  color: "#334155",
                  marginBottom: 6,
                }}
              >
                <Hash size={13} color="#64748b" />
                <span>RC / Registration Number (Optional)</span>
              </label>
              <input
                id="company-rc-input"
                type="text"
                value={form.rcNumber || ""}
                onChange={(e) => setForm((p) => ({ ...p, rcNumber: e.target.value }))}
                placeholder="e.g. RC 1234567"
                disabled={loading || saving}
                style={{
                  width: "100%",
                  height: 40,
                  padding: "0 12px",
                  borderRadius: 8,
                  border: "1px solid #cbd5e1",
                  fontSize: "0.88rem",
                  color: "#0f172a",
                  boxSizing: "border-box",
                }}
              />
            </div>
          </div>

          {/* Headquarters Address (Full Width) */}
          <div>
            <label
              htmlFor="company-address-input"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                fontSize: "0.8rem",
                fontWeight: 700,
                color: "#334155",
                marginBottom: 6,
              }}
            >
              <MapPin size={13} color="#075544" />
              <span>Headquarters Address *</span>
            </label>
            <input
              id="company-address-input"
              type="text"
              value={form.address}
              onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
              placeholder="Block 1, Plot 8 The Rock Drive, Lekki Phase 1, Lagos, Nigeria"
              required
              disabled={loading || saving}
              style={{
                width: "100%",
                height: 40,
                padding: "0 12px",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                fontSize: "0.88rem",
                color: "#0f172a",
                boxSizing: "border-box",
              }}
            />
          </div>

          {/* Website (Optional) */}
          <div>
            <label
              htmlFor="company-website-input"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                fontSize: "0.8rem",
                fontWeight: 700,
                color: "#334155",
                marginBottom: 6,
              }}
            >
              <Globe size={13} color="#64748b" />
              <span>Website (Optional)</span>
            </label>
            <input
              id="company-website-input"
              type="text"
              value={form.website || ""}
              onChange={(e) => setForm((p) => ({ ...p, website: e.target.value }))}
              placeholder="e.g. https://penedgelimited.com"
              disabled={loading || saving}
              style={{
                width: "100%",
                height: 40,
                padding: "0 12px",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                fontSize: "0.88rem",
                color: "#0f172a",
                boxSizing: "border-box",
              }}
            />
          </div>

          {/* Actions */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-end",
              gap: 10,
              paddingTop: 8,
              borderTop: "1px solid #f1f5f9",
            }}
          >
            <button
              type="button"
              onClick={handleResetDefaults}
              disabled={saving}
              style={{
                height: 38,
                padding: "0 14px",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                color: "#475569",
                fontSize: "0.83rem",
                fontWeight: 600,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <RotateCcw size={14} />
              <span>Reset Defaults</span>
            </button>

            <button
              type="submit"
              disabled={loading || saving}
              style={{
                height: 38,
                padding: "0 18px",
                borderRadius: 8,
                border: "none",
                background: "linear-gradient(135deg, #064e3b 0%, #075544 100%)",
                color: "#ffffff",
                fontSize: "0.84rem",
                fontWeight: 700,
                cursor: loading || saving ? "not-allowed" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                boxShadow: "0 4px 12px rgba(7, 85, 68, 0.22)",
              }}
            >
              {saving ? <Loader2 size={14} className="spin" /> : <Check size={15} />}
              <span>{saving ? "Saving…" : "Save Company Details"}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Live Invoice Header & Footer Preview */}
      <div
        style={{
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 14,
          overflow: "hidden",
          boxShadow: "0 2px 10px rgba(15, 23, 42, 0.04)",
        }}
      >
        <div
          style={{
            padding: "12px 20px",
            background: "#f8fafc",
            borderBottom: "1px solid #e2e8f0",
            fontSize: "0.78rem",
            fontWeight: 700,
            color: "#475569",
            textTransform: "uppercase",
            letterSpacing: "0.04em",
          }}
        >
          Live Invoice Branding Preview
        </div>
        <div style={{ padding: "18px 22px", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 16 }}>
          <div>
            <div style={{ fontSize: "1.1rem", fontWeight: 800, color: "#0b2559" }}>
              {form.companyName || "PenEdge Limited"}
            </div>
            {form.rcNumber && (
              <div style={{ fontSize: "0.78rem", color: "#64748b", marginTop: 2 }}>
                {form.rcNumber}
              </div>
            )}
          </div>
          <div style={{ textAlign: "right", fontSize: "0.82rem", color: "#0f172a", lineHeight: 1.45, fontWeight: 600 }}>
            {previewAddressLines.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
            <div style={{ color: "#075544", marginTop: 2 }}>{form.email}</div>
          </div>
        </div>
        <div
          style={{
            background: "#0b2559",
            color: "#ffffff",
            padding: "12px 20px",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            fontSize: "0.78rem",
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Phone size={13} /> {form.phone}
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Mail size={13} /> {form.email}
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <MapPin size={13} /> {form.address}
          </span>
        </div>
      </div>

      {/* External WhatsApp Numbers Directory (TMM, NSM, HR & Admin) */}
      <ExternalWhatsAppContactsPanel />
    </div>
  );
}
