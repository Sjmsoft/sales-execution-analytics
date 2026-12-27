import { useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Pencil, Save, X } from "lucide-react";
import type { Outlet } from "../../services/referenceService";
import {
  updateVisitRecord,
  type VisitRecord,
  type VisitType,
} from "../../services/visitsService";
import {
  getVisitOutcomes,
  type VisitOutcomeItem,
} from "../../services/visitOutcomeService";
import { useDragPosition } from "./useDragPosition";
import { VISIT_OUTCOMES } from "./visitsUtils";

type EditVisitDialogProps = {
  visit: VisitRecord;
  outlets: Outlet[];
  adminStaffName?: string;
  onSaved: (updated: VisitRecord) => void;
  onClose: () => void;
};

const ATTENDANCE_OUTCOMES = [
  "Successful",
  "Shift Completed",
  "Partial Shift",
  "Excused",
  "Duty Completed",
  "Pending",
];

const EDIT_REASON_PRESETS = [
  "Wrong check-in time",
  "Wrong check-out time",
  "Wrong outlet / station",
  "Wrong entry type",
  "Forgot to check out",
  "Correcting status / outcome",
];

function toDateTimeLocalValue(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function fromDateTimeLocalToIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export function EditVisitDialog({
  visit,
  outlets,
  adminStaffName,
  onSaved,
  onClose,
}: EditVisitDialogProps) {
  const [visitType, setVisitType] = useState<VisitType>(visit.type);
  const [outletId, setOutletId] = useState<string>(visit.outletId || "");
  const [checkInLocal, setCheckInLocal] = useState<string>(() =>
    toDateTimeLocalValue(visit.checkInIso || `${visit.date}T08:00:00`)
  );
  const [checkOutLocal, setCheckOutLocal] = useState<string>(() =>
    toDateTimeLocalValue(visit.checkOutIso)
  );
  const [status, setStatus] = useState<VisitRecord["status"]>(visit.status);
  const [outcome, setOutcome] = useState<string>(visit.outcome || "Pending");
  const [notes, setNotes] = useState<string>(visit.notes || "");
  const [editReason, setEditReason] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [configuredOutcomes, setConfiguredOutcomes] = useState<VisitOutcomeItem[]>([]);
  const { position, startDrag } = useDragPosition();

  useEffect(() => {
    let active = true;
    getVisitOutcomes()
      .then((items) => {
        if (active) setConfiguredOutcomes(items.filter((i) => i.is_active));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const outcomeOptions = useMemo(() => {
    const base =
      visitType === "attendance"
        ? ATTENDANCE_OUTCOMES
        : configuredOutcomes.length > 0
          ? configuredOutcomes.map((o) => o.name)
          : VISIT_OUTCOMES;
    const set = new Set<string>(base);
    if (outcome) set.add(outcome);
    return Array.from(set);
  }, [visitType, configuredOutcomes, outcome]);

  const sortedOutlets = useMemo(
    () => [...outlets].sort((a, b) => a.name.localeCompare(b.name)),
    [outlets]
  );

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    const checkInIso = fromDateTimeLocalToIso(checkInLocal);
    if (!checkInIso) {
      setError("Please enter a valid check-in date and time.");
      return;
    }

    const checkOutIso = checkOutLocal.trim()
      ? fromDateTimeLocalToIso(checkOutLocal)
      : null;
    if (checkOutLocal.trim() && !checkOutIso) {
      setError("Please enter a valid check-out date and time.");
      return;
    }

    if (checkOutIso && new Date(checkOutIso).getTime() < new Date(checkInIso).getTime()) {
      setError("Check-out time cannot be earlier than check-in time.");
      return;
    }

    if (!editReason.trim()) {
      setError("Please provide a short reason for this admin correction.");
      return;
    }

    setSaving(true);
    try {
      const updated = await updateVisitRecord(visit.id, {
        visitType,
        outletId: outletId || undefined,
        checkInAt: checkInIso,
        checkOutAt: checkOutIso,
        status,
        outcome: outcome.trim() || "Pending",
        notes,
        editReason: editReason.trim(),
        editedByName: adminStaffName || "Admin",
      });
      onSaved(updated);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save changes.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="visit-log-backdrop" onClick={onClose}>
      <section
        className="signout-dialog admin-override"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-visit-title"
        onClick={(e) => e.stopPropagation()}
        style={{
          transform: `translate(${position.x}px, ${position.y}px)`,
          maxWidth: 560,
          width: "95vw",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <header
          onPointerDown={startDrag}
          style={{
            background: "linear-gradient(135deg, #064e3b 0%, #047857 100%)",
            color: "#ffffff",
            cursor: "move",
          }}
        >
          <span style={{ background: "rgba(255,255,255,0.2)", color: "#a7f3d0" }}>
            <Pencil size={18} />
          </span>
          <div>
            <h3 id="edit-visit-title" style={{ color: "#ffffff" }}>
              Edit Attendance / Check-In Entry
            </h3>
            <p style={{ color: "#d1fae5" }}>
              {visit.staff} • Current: {visit.outlet} ({visit.date})
            </p>
          </div>
          <button
            type="button"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={onClose}
            aria-label="Close edit dialog"
            style={{ color: "#ffffff" }}
          >
            <X size={20} />
          </button>
        </header>

        <form
          onSubmit={handleSave}
          style={{
            padding: "18px 20px",
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 14,
          }}
        >
          {error && (
            <div
              role="alert"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                background: "#fef2f2",
                border: "1px solid #fecaca",
                color: "#b91c1c",
                padding: "10px 12px",
                borderRadius: 8,
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              <AlertCircle size={16} style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}

          {/* Type & Status */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12.5, fontWeight: 600, color: "#334155" }}>
              Entry Type
              <select
                value={visitType}
                onChange={(e) => setVisitType(e.target.value as VisitType)}
                style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13.5 }}
              >
                <option value="attendance">Daily Attendance (Shift)</option>
                <option value="outlet">Outlet Trade Visit</option>
              </select>
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12.5, fontWeight: 600, color: "#334155" }}>
              Status
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as VisitRecord["status"])}
                style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13.5 }}
              >
                <option value="Active">Active (Open)</option>
                <option value="Completed">Completed</option>
                <option value="Pending">Pending</option>
              </select>
            </label>
          </div>

          {/* Location / Outlet */}
          <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12.5, fontWeight: 600, color: "#334155" }}>
            {visitType === "attendance" ? "Duty Station / Outlet" : "Outlet"}
            <select
              value={outletId}
              onChange={(e) => setOutletId(e.target.value)}
              style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13.5 }}
            >
              <option value="">{visit.outlet || "Keep current location"}</option>
              {sortedOutlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                  {o.state ? ` — ${o.state}` : ""}
                </option>
              ))}
            </select>
          </label>

          {/* Check-In & Check-Out Timestamps */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12.5, fontWeight: 600, color: "#334155" }}>
              Check-In Date &amp; Time *
              <input
                type="datetime-local"
                value={checkInLocal}
                onChange={(e) => setCheckInLocal(e.target.value)}
                required
                style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12.5, fontWeight: 600, color: "#334155" }}>
              <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span>Check-Out Date &amp; Time</span>
                {checkOutLocal && (
                  <button
                    type="button"
                    onClick={() => {
                      setCheckOutLocal("");
                      if (status === "Completed") setStatus("Active");
                    }}
                    style={{
                      border: 0,
                      background: "transparent",
                      color: "#047857",
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: "pointer",
                      padding: 0,
                    }}
                  >
                    Clear
                  </button>
                )}
              </span>
              <input
                type="datetime-local"
                value={checkOutLocal}
                onChange={(e) => {
                  setCheckOutLocal(e.target.value);
                  if (e.target.value && status === "Active") {
                    setStatus("Completed");
                  }
                }}
                style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}
              />
            </label>
          </div>

          {/* Outcome */}
          <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12.5, fontWeight: 600, color: "#334155" }}>
            Outcome
            <select
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
              style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13.5 }}
            >
              {outcomeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>

          {/* Notes */}
          <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12.5, fontWeight: 600, color: "#334155" }}>
            Notes
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="Optional entry notes..."
              style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13, resize: "vertical" }}
            />
          </label>

          {/* Required Audit Correction Reason */}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={{ fontSize: 12.5, fontWeight: 700, color: "#065f46" }}>
              Reason for Admin Correction *
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {EDIT_REASON_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setEditReason(preset)}
                  style={{
                    fontSize: 11.5,
                    fontWeight: 600,
                    padding: "4px 9px",
                    borderRadius: 999,
                    border: editReason === preset ? "1px solid #047857" : "1px solid #cbd5e1",
                    background: editReason === preset ? "#ecfdf5" : "#f8fafc",
                    color: editReason === preset ? "#065f46" : "#475569",
                    cursor: "pointer",
                  }}
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
              placeholder="e.g. User selected wrong outlet / wrong check-in time"
              required
              style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}
            />
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: 10,
              paddingTop: 10,
              borderTop: "1px solid #e2e8f0",
              marginTop: 4,
            }}
          >
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              style={{
                padding: "9px 16px",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                color: "#334155",
                fontWeight: 600,
                fontSize: 13.5,
                cursor: "pointer",
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                padding: "9px 18px",
                borderRadius: 8,
                border: 0,
                background: saving ? "#6ee7b7" : "#047857",
                color: "#ffffff",
                fontWeight: 700,
                fontSize: 13.5,
                cursor: saving ? "not-allowed" : "pointer",
              }}
            >
              {saving ? (
                <span>Saving...</span>
              ) : (
                <>
                  <Save size={15} />
                  <span>Save Changes</span>
                </>
              )}
            </button>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, color: "#64748b" }}>
            <CheckCircle2 size={13} color="#059669" />
            <span>Changes save directly to Supabase with an audit timestamp and your name.</span>
          </div>
        </form>
      </section>
    </div>
  );
}
