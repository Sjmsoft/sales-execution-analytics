import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { canManageExternalWhatsApp } from "../../services/dataScopeService";
import {
  EXTERNAL_WHATSAPP_CATEGORIES,
  deleteExternalWhatsAppContact,
  loadExternalWhatsAppContacts,
  openExternalWhatsAppChat,
  saveExternalWhatsAppContact,
  type ExternalWhatsAppContact,
} from "../../services/externalWhatsAppService";

interface ExternalWhatsAppContactsPanelProps {
  /** Optional callback fired whenever the contacts list changes. */
  onContactsChange?: (contacts: ExternalWhatsAppContact[]) => void;
  /** Compact mode slightly reduces padding for embedding in dashboards. */
  compact?: boolean;
}

export function ExternalWhatsAppContactsPanel({
  onContactsChange,
  compact = false,
}: ExternalWhatsAppContactsPanelProps) {
  const { staff, role } = useAuth();
  const canManage = canManageExternalWhatsApp(staff, role);

  const [contacts, setContacts] = useState<ExternalWhatsAppContact[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");

  // Form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [category, setCategory] = useState<string>("Partner");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [notice, setNotice] = useState<{
    type: "success" | "info" | "error";
    text: string;
  } | null>(null);

  const showNotice = useCallback(
    (type: "success" | "info" | "error", text: string) => {
      setNotice({ type, text });
      window.setTimeout(() => {
        setNotice((prev) => (prev?.text === text ? null : prev));
      }, 4500);
    },
    []
  );

  const fetchContacts = useCallback(async () => {
    setLoading(true);
    try {
      const list = await loadExternalWhatsAppContacts();
      setContacts(list);
      onContactsChange?.(list);
    } finally {
      setLoading(false);
    }
  }, [onContactsChange]);

  useEffect(() => {
    if (!canManage) {
      setLoading(false);
      return;
    }
    void fetchContacts();
  }, [canManage, fetchContacts]);

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) => {
      if (categoryFilter !== "ALL" && c.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        (c.notes || "").toLowerCase().includes(q)
      );
    });
  }, [contacts, search, categoryFilter]);

  function resetForm() {
    setEditingId(null);
    setName("");
    setPhone("");
    setCategory("Partner");
    setNotes("");
    setShowForm(false);
  }

  function handleEdit(c: ExternalWhatsAppContact) {
    setEditingId(c.id);
    setName(c.name);
    setPhone(c.phone);
    setCategory(c.category || "General");
    setNotes(c.notes || "");
    setShowForm(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await saveExternalWhatsAppContact({
        id: editingId || undefined,
        name,
        phone,
        category,
        notes,
        addedById: staff?.id || null,
        addedByName: staff?.name || "Manager",
        addedByRole: role?.name || staff?.assigned_role || null,
      });

      setContacts((prev) => {
        const next = editingId
          ? prev.map((item) => (item.id === editingId ? res.contact : item))
          : [res.contact, ...prev];
        onContactsChange?.(next);
        return next;
      });

      resetForm();
      showNotice(
        res.savedRemotely ? "success" : "info",
        res.savedRemotely
          ? `${editingId ? "Updated" : "Added"} WhatsApp contact "${res.contact.name}".`
          : res.warning || `Saved "${res.contact.name}" locally.`
      );
    } catch (err: any) {
      showNotice("error", err?.message || "Could not save WhatsApp contact.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(contact: ExternalWhatsAppContact) {
    setDeletingId(contact.id);
    try {
      const res = await deleteExternalWhatsAppContact(contact.id);
      setContacts((prev) => {
        const next = prev.filter((item) => item.id !== contact.id);
        onContactsChange?.(next);
        return next;
      });
      showNotice(
        res.deletedRemotely ? "info" : "info",
        `Removed "${contact.name}" from external WhatsApp contacts.`
      );
    } finally {
      setDeletingId(null);
    }
  }

  if (!canManage) {
    return null;
  }

  return (
    <section
      style={{
        background: "#ffffff",
        border: "1px solid #e2e8f0",
        borderRadius: 14,
        padding: compact ? "16px 18px" : "20px 24px",
        boxShadow: "0 2px 10px rgba(15, 23, 42, 0.04)",
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          marginBottom: 14,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div
            style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              background: "#dcfce7",
              color: "#15803d",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <MessageCircle size={18} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 800, color: "#0f172a" }}>
              External WhatsApp Numbers
            </h2>
            <p style={{ margin: "2px 0 0", fontSize: 12, color: "#64748b" }}>
              Shared directory for TMM, NSM, HR &amp; Admin to message suppliers, partners, and outlet owners on WhatsApp.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            if (showForm) resetForm();
            else setShowForm(true);
          }}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "8px 14px",
            borderRadius: 9,
            border: "none",
            background: showForm ? "#f1f5f9" : "#16a34a",
            color: showForm ? "#334155" : "#ffffff",
            fontSize: 12.5,
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          {showForm ? <X size={14} /> : <Plus size={14} />}
          <span>{showForm ? "Cancel" : "Add WhatsApp Number"}</span>
        </button>
      </div>

      {/* Inline Feedback Notice */}
      {notice && (
        <div
          role="status"
          style={{
            marginBottom: 12,
            padding: "9px 12px",
            borderRadius: 9,
            fontSize: 12.5,
            fontWeight: 500,
            background:
              notice.type === "success"
                ? "#ecfdf5"
                : notice.type === "error"
                ? "#fef2f2"
                : "#f1f5f9",
            color:
              notice.type === "success"
                ? "#065f46"
                : notice.type === "error"
                ? "#991b1b"
                : "#334155",
            border: `1px solid ${
              notice.type === "success"
                ? "#a7f3d0"
                : notice.type === "error"
                ? "#fecaca"
                : "#e2e8f0"
            }`,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <CheckCircle2 size={14} />
            {notice.text}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            style={{ background: "none", border: "none", cursor: "pointer", color: "inherit", padding: 2 }}
            aria-label="Dismiss"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Add / Edit Form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          style={{
            marginBottom: 16,
            padding: 14,
            borderRadius: 12,
            border: "1px solid #bbf7d0",
            background: "#f0fdf4",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
            gap: 12,
          }}
        >
          <div>
            <label style={labelStyle} htmlFor="ext-wa-name">
              Contact / Business Name *
            </label>
            <input
              id="ext-wa-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Lagos Branding Agency"
              style={inputStyle}
            />
          </div>

          <div>
            <label style={labelStyle} htmlFor="ext-wa-phone">
              WhatsApp Number *
            </label>
            <input
              id="ext-wa-phone"
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. +234 803 123 4567"
              style={inputStyle}
            />
          </div>

          <div>
            <label style={labelStyle} htmlFor="ext-wa-category">
              Category
            </label>
            <select
              id="ext-wa-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              style={inputStyle}
            >
              {EXTERNAL_WHATSAPP_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div style={{ gridColumn: "1 / -1" }}>
            <label style={labelStyle} htmlFor="ext-wa-notes">
              Notes (Optional)
            </label>
            <input
              id="ext-wa-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Regional POS supplier contact, open Mon–Sat"
              style={inputStyle}
            />
          </div>

          <div style={{ gridColumn: "1 / -1", display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button
              type="button"
              onClick={resetForm}
              style={{
                padding: "8px 14px",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                color: "#334155",
                fontSize: 12.5,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              style={{
                padding: "8px 16px",
                borderRadius: 8,
                border: "none",
                background: "#16a34a",
                color: "#ffffff",
                fontSize: 12.5,
                fontWeight: 700,
                cursor: saving ? "wait" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              {saving && <Loader2 size={13} className="animate-spin" />}
              <span>{editingId ? "Update Contact" : "Save WhatsApp Number"}</span>
            </button>
          </div>
        </form>
      )}

      {/* Search & Category Filter */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
        <div style={{ position: "relative", flex: "1 1 220px", maxWidth: 340 }}>
          <Search
            size={14}
            style={{
              position: "absolute",
              left: 10,
              top: "50%",
              transform: "translateY(-50%)",
              color: "#94a3b8",
            }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, phone, or notes..."
            style={{ ...inputStyle, paddingLeft: 32 }}
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          style={{ ...inputStyle, width: "auto", minWidth: 150 }}
          aria-label="Filter by category"
        >
          <option value="ALL">All Categories ({contacts.length})</option>
          {EXTERNAL_WHATSAPP_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      {/* Contacts List */}
      {loading ? (
        <div style={{ padding: 24, textAlign: "center", color: "#64748b", fontSize: 13 }}>
          <Loader2 size={18} className="animate-spin" style={{ verticalAlign: "middle", marginRight: 6 }} />
          Loading external WhatsApp numbers...
        </div>
      ) : filteredContacts.length === 0 ? (
        <div
          style={{
            padding: "24px 16px",
            textAlign: "center",
            color: "#94a3b8",
            fontSize: 13,
            border: "1px dashed #e2e8f0",
            borderRadius: 10,
          }}
        >
          {contacts.length === 0
            ? 'No external WhatsApp numbers added yet. Click "Add WhatsApp Number" to get started.'
            : "No contacts match your search."}
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
            gap: 10,
          }}
        >
          {filteredContacts.map((c) => (
            <div
              key={c.id}
              style={{
                border: "1px solid #e2e8f0",
                borderRadius: 11,
                padding: "12px 14px",
                background: "#f8fafc",
                display: "flex",
                flexDirection: "column",
                gap: 6,
              }}
            >
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: "#0f172a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {c.name}
                  </div>
                  <span
                    style={{
                      display: "inline-block",
                      marginTop: 3,
                      fontSize: 10.5,
                      fontWeight: 700,
                      padding: "2px 7px",
                      borderRadius: 999,
                      background: "#e0f2fe",
                      color: "#0369a1",
                    }}
                  >
                    {c.category}
                  </span>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <button
                    type="button"
                    onClick={() => handleEdit(c)}
                    title="Edit contact"
                    aria-label={`Edit ${c.name}`}
                    style={iconBtnStyle}
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    type="button"
                    disabled={deletingId === c.id}
                    onClick={() => void handleDelete(c)}
                    title="Delete contact"
                    aria-label={`Delete ${c.name}`}
                    style={{ ...iconBtnStyle, color: "#dc2626" }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "#334155", fontWeight: 600 }}>
                <Phone size={12} style={{ color: "#16a34a" }} />
                <span>{c.phone}</span>
              </div>

              {c.notes && (
                <div style={{ fontSize: 11.5, color: "#64748b", lineHeight: 1.4 }}>
                  {c.notes}
                </div>
              )}

              <div style={{ marginTop: 4, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span style={{ fontSize: 10.5, color: "#94a3b8" }}>
                  {c.addedByName ? `Added by ${c.addedByName}` : ""}
                </span>

                <button
                  type="button"
                  onClick={() => openExternalWhatsAppChat(c.phone)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    padding: "5px 10px",
                    borderRadius: 7,
                    border: "none",
                    background: "#16a34a",
                    color: "#ffffff",
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  <MessageCircle size={12} />
                  <span>Chat</span>
                  <ExternalLink size={10} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: 11.5,
  fontWeight: 600,
  color: "#334155",
  marginBottom: 4,
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "8px 10px",
  borderRadius: 8,
  border: "1px solid #cbd5e1",
  background: "#ffffff",
  fontSize: 13,
  color: "#0f172a",
  boxSizing: "border-box",
};

const iconBtnStyle: React.CSSProperties = {
  padding: 5,
  borderRadius: 6,
  border: "1px solid #e2e8f0",
  background: "#ffffff",
  color: "#475569",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
};
