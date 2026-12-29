import { useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  Camera,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ExternalLink,
  Eye,
  FileText,
  LogOut,
  MapPin,
  Pencil,
  RotateCcw,
  Store,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import type { VisitRecord } from "../../services/visitsService";
import { distanceInMeters, formatDate } from "./visitsUtils";
import { TableSkeleton } from "../../components/ui/Skeleton";

export type SortField = "date" | "outlet" | "staff" | "duration" | "status" | "outcome";
export type SortDirection = "asc" | "desc";

type VisitsTableProps = {
  visits: VisitRecord[];
  allFilteredCount: number;
  selectedIds: string[];
  onToggleSelected: (id: string) => void;
  onToggleAll: () => void;
  currentPage: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  sortField: SortField;
  sortDirection: SortDirection;
  onSort: (field: SortField) => void;
  isMobile?: boolean;
  onDeleteVisit?: (visit: VisitRecord) => void;
  onEditVisit?: (visit: VisitRecord) => void;
  canAdminEdit?: boolean;
  restrictActionsToAttendance?: boolean;
  onAdminCheckOut?: (visit: VisitRecord) => void;
  canAdminCheckOut?: boolean;
  isAttendanceTab?: boolean;
  onResetFilters?: () => void;
  hasActiveFilters?: boolean;
  awaitingFilter?: boolean;
  totalAvailableCount?: number;
  loading?: boolean;
};

function formatVisitStatusLabel(visit: VisitRecord): string {
  if (visit.status === "Active") {
    return visit.type === "attendance" ? "On Shift" : "In Progress";
  }
  return visit.status;
}

function formatVisitOutcomeLabel(visit: VisitRecord): string {
  if (
    visit.status === "Active" &&
    (!visit.outcome || visit.outcome.toLowerCase() === "pending")
  ) {
    return "Awaiting Check-Out";
  }
  return visit.outcome;
}

function formatVisitNoteForDisplay(visit: VisitRecord): string | null {
  const raw = (visit.notes || "").trim();
  if (!raw) return null;

  const geoMatch = raw.match(/\[Geofence:\s*[^|\]]*\|\s*Dist:\s*([^|\]]+?)(?:\s*\|[^\]]*)?\]/i);
  const cleanedUserNote = raw
    .replace(/\[Geofence:[^\]]*\]/gi, "")
    .replace(/\[PhotoHash:[^\]]*\]/gi, "")
    .replace(/\[Uncalibrated Outlet GPS\]/gi, "")
    .replace(/^\s*[-|•·]+\s*/, "")
    .trim();

  if (cleanedUserNote) {
    return cleanedUserNote;
  }

  if (geoMatch) {
    const distRaw = geoMatch[1].trim();
    const distLabel = distRaw && distRaw !== "0m" ? ` (${distRaw} from perimeter)` : "";
    if (visit.status === "Active") {
      return visit.type === "attendance"
        ? `Shift in progress — GPS check-in verified${distLabel}`
        : `Outlet visit in progress — GPS check-in verified${distLabel}`;
    }
    return `GPS check-in verified${distLabel}`;
  }

  return null;
}

type VisitAuditFlag = {
  code: "rapid" | "duplicate_outlet" | "duplicate_photo" | "impossible_travel";
  label: string;
  detail: string;
};

function computeAuditFlagsMap(visits: VisitRecord[]): Map<string, VisitAuditFlag[]> {
  const flagsMap = new Map<string, VisitAuditFlag[]>();
  const addFlag = (id: string, flag: VisitAuditFlag) => {
    const existing = flagsMap.get(id) || [];
    if (!existing.some((f) => f.code === flag.code)) {
      existing.push(flag);
      flagsMap.set(id, existing);
    }
  };

  const outletDayBuckets = new Map<string, string[]>();
  const photoHashBuckets = new Map<string, string[]>();

  visits.forEach((v) => {
    if (v.type === "outlet" && v.status === "Completed") {
      const hasShortSeconds =
        typeof v.durationSeconds === "number" && v.durationSeconds < 120;
      const timeMatch = (v.time || "").match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
      const sameMinute = Boolean(timeMatch && timeMatch[1] === timeMatch[2]);
      if (hasShortSeconds || sameMinute) {
        addFlag(v.id, {
          code: "rapid",
          label: "Rapid Visit",
          detail:
            typeof v.durationSeconds === "number"
              ? `Completed in ${v.durationSeconds}s (< 2 min dwell time)`
              : "Checked in and out within the same minute",
        });
      }
    }

    if (v.type === "outlet" && v.date) {
      const staffKey = (v.staffId || v.staff || "").trim().toLowerCase();
      const outletKey = (v.outletId || v.outlet || "").trim().toLowerCase();
      if (staffKey && outletKey) {
        const key = `${staffKey}::${outletKey}::${v.date}`;
        const list = outletDayBuckets.get(key) || [];
        list.push(v.id);
        outletDayBuckets.set(key, list);
      }
    }

    const hashMatch = (v.notes || "").match(/\[PhotoHash:([a-f0-9]+)\]/i);
    if (hashMatch && hashMatch[1]) {
      const hKey = hashMatch[1].toLowerCase();
      const list = photoHashBuckets.get(hKey) || [];
      list.push(v.id);
      photoHashBuckets.set(hKey, list);
    }
  });

  outletDayBuckets.forEach((ids) => {
    if (ids.length > 1) {
      ids.forEach((id) =>
        addFlag(id, {
          code: "duplicate_outlet",
          label: "Duplicate Outlet",
          detail: `Same outlet visited ${ids.length} times on the same day`,
        })
      );
    }
  });

  photoHashBuckets.forEach((ids) => {
    if (ids.length > 1) {
      ids.forEach((id) =>
        addFlag(id, {
          code: "duplicate_photo",
          label: "Reused Photo",
          detail: `Identical photo hash detected across ${ids.length} visits`,
        })
      );
    }
  });

  const byStaffDay = new Map<string, VisitRecord[]>();
  visits.forEach((v) => {
    if (v.gpsLatitude && v.gpsLongitude && v.checkInIso && v.date) {
      const key = `${(v.staffId || v.staff || "").toLowerCase()}::${v.date}`;
      const list = byStaffDay.get(key) || [];
      list.push(v);
      byStaffDay.set(key, list);
    }
  });

  byStaffDay.forEach((list) => {
    if (list.length < 2) return;
    const sorted = [...list].sort(
      (a, b) => new Date(a.checkInIso!).getTime() - new Date(b.checkInIso!).getTime()
    );
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      const gapSec = Math.abs(
        (new Date(curr.checkInIso!).getTime() - new Date(prev.checkInIso!).getTime()) / 1000
      );
      if (gapSec <= 120) {
        const dist = distanceInMeters(
          { latitude: prev.gpsLatitude!, longitude: prev.gpsLongitude! },
          { latitude: curr.gpsLatitude!, longitude: curr.gpsLongitude! }
        );
        if (dist > 2000) {
          addFlag(curr.id, {
            code: "impossible_travel",
            label: "Travel Anomaly",
            detail: `${(dist / 1000).toFixed(1)} km from previous visit (${prev.outlet}) in ${Math.round(gapSec)}s`,
          });
        }
      }
    }
  });

  return flagsMap;
}

export function VisitsTable({
  visits,
  allFilteredCount,
  selectedIds,
  onToggleSelected,
  onToggleAll,
  currentPage,
  pageSize,
  onPageChange,
  onPageSizeChange,
  sortField,
  sortDirection,
  onSort,
  isMobile = false,
  onDeleteVisit,
  onEditVisit,
  canAdminEdit = false,
  restrictActionsToAttendance = false,
  onAdminCheckOut,
  canAdminCheckOut = false,
  isAttendanceTab = false,
  onResetFilters,
  hasActiveFilters = false,
  awaitingFilter = false,
  totalAvailableCount = 0,
  loading = false,
}: VisitsTableProps) {
  const [previewPhoto, setPreviewPhoto] = useState<{ url: string; title: string; ref?: string | null } | null>(null);
  const [previewPhotoFailed, setPreviewPhotoFailed] = useState(false);
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});
  const auditFlagsMap = useMemo(() => computeAuditFlagsMap(visits), [visits]);

  if (loading) {
    return (
      <div className="visits-table-container">
        <div style={{ padding: 16, background: "#ffffff", borderRadius: 12, border: "1px solid #e2e8f0" }}>
          <TableSkeleton rows={Math.min(pageSize, 8)} cols={8} />
        </div>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(allFilteredCount / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startRecord = allFilteredCount === 0 ? 0 : (safeCurrentPage - 1) * pageSize + 1;
  const endRecord = Math.min(safeCurrentPage * pageSize, allFilteredCount);
  const allCurrentPageSelected =
    visits.length > 0 && visits.every((v) => selectedIds.includes(v.id));

  // Compute pagination page numbers with smart ellipsis
  const getPageNumbers = () => {
    if (totalPages <= 5) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    if (safeCurrentPage <= 3) {
      return [1, 2, 3, 4, "...", totalPages];
    }
    if (safeCurrentPage >= totalPages - 2) {
      return [1, "...", totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
    }
    return [1, "...", safeCurrentPage - 1, safeCurrentPage, safeCurrentPage + 1, "...", totalPages];
  };

  const renderSortIndicator = (field: SortField) => {
    if (sortField !== field) {
      return <span className="sort-indicator neutral">↕</span>;
    }
    return (
      <span className="sort-indicator active">
        {sortDirection === "asc" ? "↑" : "↓"}
      </span>
    );
  };

  return (
    <div className="visits-table-container">
      {/* ── Desktop View (Table) ──────────────────────────────────── */}
      <div className={`visits-table-wrap ${isMobile ? "mobile-hidden" : ""}`}>
        <table className="visits-table">
          <thead>
            <tr>
              <th style={{ width: 44 }}>
                <input
                  type="checkbox"
                  aria-label="Select all visits on this page"
                  checked={allCurrentPageSelected}
                  onChange={onToggleAll}
                />
              </th>
              <th className="sortable-header" onClick={() => onSort("outlet")}>
                <span>{isAttendanceTab ? "Shift Location" : "Outlet"}</span>
                {renderSortIndicator("outlet")}
              </th>
              <th className="sortable-header" onClick={() => onSort("staff")}>
                <span>Representative</span>
                {renderSortIndicator("staff")}
              </th>
              <th className="sortable-header" onClick={() => onSort("date")}>
                <span>{isAttendanceTab ? "Shift Date" : "Visit Date"}</span>
                {renderSortIndicator("date")}
              </th>
              <th>Time</th>
              <th className="sortable-header" onClick={() => onSort("duration")}>
                <span>{isAttendanceTab ? "Shift Duration" : "Duration"}</span>
                {renderSortIndicator("duration")}
              </th>
              <th className="sortable-header" onClick={() => onSort("status")}>
                <span>Status &amp; Outcome</span>
                {renderSortIndicator("status")}
              </th>
              <th>Verification</th>
              <th style={{ textAlign: "right", paddingRight: 16 }}>Evidence &amp; Actions</th>
            </tr>
          </thead>
          <tbody>
            {!visits.length ? (
              <tr className="visits-empty-row">
                <td colSpan={9} className="visits-empty-table-td">
                  <div className="visits-empty-state">
                    <div className="visits-empty-icon-wrap">
                      <Store size={36} className="empty-icon" />
                    </div>
                    <h4 className="visits-empty-title">
                      {awaitingFilter
                        ? isAttendanceTab
                          ? "Select a filter to view attendance history"
                          : "Select a filter to view outlet visit history"
                        : isAttendanceTab
                        ? "No attendance records found"
                        : "No visits found"}
                    </h4>
                    <p className="visits-empty-description">
                      {awaitingFilter
                        ? "Choose a User Role, User, Region, Outlet, Status, Outcome, Quick Search, or click Apply Range / Quick Range above to load records."
                        : isAttendanceTab
                        ? "No shift attendance check-ins match your current criteria, date range, or active filters."
                        : "No visit records match your current criteria, date range, or active filters."}
                    </p>
                    {awaitingFilter && totalAvailableCount > 0 && (
                      <span
                        style={{
                          display: "inline-block",
                          marginTop: 6,
                          padding: "4px 10px",
                          borderRadius: 999,
                          fontSize: "0.76rem",
                          fontWeight: 700,
                          background: "#ecfdf5",
                          color: "#065f46",
                          border: "1px solid #a7f3d0",
                        }}
                      >
                        {totalAvailableCount} record{totalAvailableCount === 1 ? "" : "s"} available in this date range
                      </span>
                    )}
                    {!awaitingFilter && hasActiveFilters && onResetFilters && (
                      <button
                        type="button"
                        className="empty-state-clear-btn"
                        onClick={onResetFilters}
                      >
                        <RotateCcw size={13} />
                        <span>Clear All Filters</span>
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              visits.map((visit) => {
                const isSelected = selectedIds.includes(visit.id);

                const displayNote = formatVisitNoteForDisplay(visit);
                const statusLabel = formatVisitStatusLabel(visit);
                const outcomeLabel = formatVisitOutcomeLabel(visit);
                const durationLabel =
                  visit.status === "Active" && visit.duration === "Active"
                    ? "Ongoing"
                    : visit.duration;

                return (
                  <tr key={visit.id} className={isSelected ? "row-selected" : ""}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select ${visit.outlet}`}
                        checked={isSelected}
                        onChange={() => onToggleSelected(visit.id)}
                      />
                    </td>
                    <td>
                      <div className="visits-outlet-cell">
                        <div className="outlet-avatar-cube">
                          <Store size={15} />
                        </div>
                        <div className="outlet-cell-copy">
                          <strong className="outlet-name-text" title={visit.outlet}>{visit.outlet}</strong>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 2 }}>
                            <small className="outlet-id-tag">ID: {visit.id.slice(0, 8)}</small>
                            {displayNote && (
                              <span
                                className="outlet-note-badge"
                                title={visit.notes || displayNote}
                              >
                                <FileText size={10} style={{ flexShrink: 0 }} />
                                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{displayNote}</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="visits-staff-cell">
                        <UserRound size={14} className="staff-icon" />
                        <span>{visit.staff}</span>
                      </div>
                    </td>
                    <td>
                      <div className="date-cell">
                        <span>{formatDate(visit.date)}</span>
                      </div>
                    </td>
                    <td>
                      <span className="time-badge">
                        {visit.status === "Active" ? `Checked in ${visit.time}` : visit.time}
                      </span>
                    </td>
                    <td>
                      <span className="duration-pill">
                        <Clock3 size={12} />
                        {durationLabel}
                      </span>
                    </td>
                    <td>
                      <div className="status-cell-stack">
                        <span className={`visit-status-badge status-${visit.status.toLowerCase()}`}>
                          {statusLabel}
                        </span>
                        <span className={`visit-outcome-badge outcome-${visit.outcome.toLowerCase()}`}>
                          {outcomeLabel}
                        </span>
                      </div>
                    </td>
                    <td>
                      <div className="verification-badges-row">
                        {(() => {
                          const isUncalibrated = (visit.notes || "").includes("[Uncalibrated Outlet GPS]");
                          const flags = auditFlagsMap.get(visit.id) || [];
                          return (
                            <>
                              <span
                                className={`verification-chip ${
                                  isUncalibrated
                                    ? "gps-missing"
                                    : visit.gps
                                    ? "gps-valid"
                                    : "gps-missing"
                                }`}
                                title={
                                  isUncalibrated
                                    ? "Outlet has no registered GPS coordinates — perimeter could not be verified"
                                    : undefined
                                }
                              >
                                <MapPin size={11} />
                                {isUncalibrated
                                  ? "Uncalibrated GPS"
                                  : visit.gps
                                  ? "GPS Captured"
                                  : "GPS Pending"}
                              </span>
                              {visit.photo && (
                                <button
                                  type="button"
                                  className={`verification-chip photo-valid ${visit.photoUrl ? "clickable" : ""}`}
                                  onClick={() => {
                                    if (visit.photoUrl) {
                                      setPreviewPhoto({
                                        url: visit.photoUrl,
                                        title: `${visit.outlet} photo proof (${visit.staff})`,
                                      });
                                    }
                                  }}
                                  title={visit.photoUrl ? "Click to view photo proof" : "Photo evidence on file"}
                                  style={{ cursor: visit.photoUrl ? "pointer" : "default", border: "none" }}
                                >
                                  <Camera size={11} />
                                  Photo Proof
                                </button>
                              )}
                              {flags.map((flag) => (
                                <span
                                  key={flag.code}
                                  title={flag.detail}
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 3,
                                    padding: "2px 7px",
                                    borderRadius: 999,
                                    fontSize: "10.5px",
                                    fontWeight: 700,
                                    background:
                                      flag.code === "duplicate_photo" || flag.code === "impossible_travel"
                                        ? "#fee2e2"
                                        : "#fef3c7",
                                    color:
                                      flag.code === "duplicate_photo" || flag.code === "impossible_travel"
                                        ? "#b91c1c"
                                        : "#92400e",
                                    border: `1px solid ${
                                      flag.code === "duplicate_photo" || flag.code === "impossible_travel"
                                        ? "#fecaca"
                                        : "#fde68a"
                                    }`,
                                  }}
                                >
                                  <AlertTriangle size={10} />
                                  {flag.label}
                                </span>
                              ))}
                            </>
                          );
                        })()}
                      </div>
                    </td>
                    <td>
                      <div className="actions-cell-right">
                        {visit.photoUrl && !failedThumbs[visit.id] ? (
                          <button
                            type="button"
                            className="visit-photo-thumb-btn"
                            onClick={() => {
                              setPreviewPhotoFailed(false);
                              setPreviewPhoto({
                                url: visit.photoUrl!,
                                title: `${visit.outlet} checkout photo`,
                                ref: visit.signOutPhotoRef,
                              });
                            }}
                            title="View sign-out photo"
                          >
                            <img
                              src={visit.photoUrl}
                              alt={`Photo at ${visit.outlet}`}
                              onError={() => setFailedThumbs((prev) => ({ ...prev, [visit.id]: true }))}
                            />
                            <span className="zoom-hint">
                              <Eye size={12} />
                            </span>
                          </button>
                        ) : visit.photo || failedThumbs[visit.id] ? (
                          <button
                            type="button"
                            className={`visit-photo-thumb-btn ${failedThumbs[visit.id] ? "thumb-failed" : "thumb-fallback"}`}
                            onClick={() => {
                              setPreviewPhotoFailed(false);
                              setPreviewPhoto({
                                url: visit.photoUrl || "",
                                title: `${visit.outlet} checkout photo`,
                                ref: visit.signOutPhotoRef,
                              });
                            }}
                            title={failedThumbs[visit.id] ? "Photo not found — click to view reference" : "Photo evidence on file"}
                          >
                            <Camera size={14} />
                            <span className="zoom-hint">
                              <Eye size={12} />
                            </span>
                          </button>
                        ) : (
                          <span className="no-photo-text">No photo</span>
                        )}

                        {canAdminEdit && onEditVisit && (!restrictActionsToAttendance || visit.type === "attendance") && (
                          <button
                            type="button"
                            className="visit-row-checkout-btn"
                            style={{
                              background: "#eff6ff",
                              color: "#1d4ed8",
                              border: "1px solid #bfdbfe",
                            }}
                            onClick={() => onEditVisit(visit)}
                            title={`Edit entry for ${visit.staff}`}
                            aria-label={`Edit entry for ${visit.staff}`}
                          >
                            <Pencil size={13} />
                            <span>Edit</span>
                          </button>
                        )}

                        {visit.status === "Active" && canAdminCheckOut && onAdminCheckOut && (!restrictActionsToAttendance || visit.type === "attendance") && (
                          <button
                            type="button"
                            className="visit-row-checkout-btn"
                            onClick={() => onAdminCheckOut(visit)}
                            title={`Admin / HR Check-Out: Force sign-out for ${visit.staff}`}
                            aria-label={`Check out ${visit.staff}`}
                          >
                            <LogOut size={13} />
                            <span>Check Out</span>
                          </button>
                        )}

                        {onDeleteVisit && (
                          <button
                            type="button"
                            className="visit-row-delete-btn"
                            onClick={() => onDeleteVisit(visit)}
                            title="Delete visit record"
                            aria-label={`Delete record for ${visit.outlet}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              }))}
          </tbody>
        </table>
      </div>

      {/* ── Mobile View (Responsive Feed Cards) ──────────────────── */}
      <div className={`visits-mobile-feed ${!isMobile ? "desktop-hidden" : ""}`}>
        {!visits.length ? (
          <div className="visits-empty-state">
            <div className="visits-empty-icon-wrap">
              <Store size={36} className="empty-icon" />
            </div>
            <h4 className="visits-empty-title">
              {awaitingFilter
                ? isAttendanceTab
                  ? "Select a filter to view attendance history"
                  : "Select a filter to view outlet visit history"
                : isAttendanceTab
                ? "No attendance records found"
                : "No visits found"}
            </h4>
            <p className="visits-empty-description">
              {awaitingFilter
                ? "Choose a User Role, User, Region, Outlet, Status, Outcome, Quick Search, or click Apply Range / Quick Range above to load records."
                : isAttendanceTab
                ? "No shift attendance check-ins match your current criteria, date range, or active filters."
                : "No visit records match your current criteria, date range, or active filters."}
            </p>
            {awaitingFilter && totalAvailableCount > 0 && (
              <span
                style={{
                  display: "inline-block",
                  marginTop: 6,
                  padding: "4px 10px",
                  borderRadius: 999,
                  fontSize: "0.76rem",
                  fontWeight: 700,
                  background: "#ecfdf5",
                  color: "#065f46",
                  border: "1px solid #a7f3d0",
                }}
              >
                {totalAvailableCount} record{totalAvailableCount === 1 ? "" : "s"} available in this date range
              </span>
            )}
            {!awaitingFilter && hasActiveFilters && onResetFilters && (
              <button
                type="button"
                className="empty-state-clear-btn"
                onClick={onResetFilters}
              >
                <RotateCcw size={13} />
                <span>Clear All Filters</span>
              </button>
            )}
          </div>
        ) : (
          visits.map((visit) => {
            const isSelected = selectedIds.includes(visit.id);
            const displayNote = formatVisitNoteForDisplay(visit);
            const statusLabel = formatVisitStatusLabel(visit);
            const outcomeLabel = formatVisitOutcomeLabel(visit);

            return (
              <div
                key={visit.id}
                className={`visit-mobile-card ${isSelected ? "card-selected" : ""}`}
              >
                <div className="card-top-row">
                  <div className="card-outlet-heading">
                    <input
                      type="checkbox"
                      aria-label={`Select ${visit.outlet}`}
                      checked={isSelected}
                      onChange={() => onToggleSelected(visit.id)}
                    />
                    <div>
                      <strong className="card-outlet-title">{visit.outlet}</strong>
                      <span className="card-sub-id">ID: {visit.id.slice(0, 8)}</span>
                    </div>
                  </div>
                  <div className="card-status-cluster">
                    <span className={`visit-status-badge status-${visit.status.toLowerCase()}`}>
                      {statusLabel}
                    </span>
                    <span className={`visit-outcome-badge outcome-${visit.outcome.toLowerCase()}`}>
                      {outcomeLabel}
                    </span>
                  </div>
                </div>

                {displayNote && (
                  <div
                    title={visit.notes || displayNote}
                    style={{
                      margin: "8px 0 2px",
                      padding: "6px 8px",
                      background: "#edf3f0",
                      borderRadius: 6,
                      fontSize: 12,
                      color: "#30403a",
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 6,
                    }}
                  >
                    <FileText size={13} style={{ marginTop: 2, flexShrink: 0, color: "#166534" }} />
                    <span style={{ wordBreak: "break-word" }}>{displayNote}</span>
                  </div>
                )}

                <div className="card-meta-grid">
                  <div className="card-meta-item">
                    <UserRound size={13} className="text-muted" />
                    <span>{visit.staff}</span>
                  </div>
                  <div className="card-meta-item">
                    <Calendar size={13} className="text-muted" />
                    <span>{formatDate(visit.date)}</span>
                  </div>
                  <div className="card-meta-item">
                    <Clock3 size={13} className="text-muted" />
                    <span>
                      {visit.status === "Active"
                        ? `Checked in ${visit.time} · Ongoing`
                        : `${visit.time} (${visit.duration})`}
                    </span>
                  </div>
                </div>

                <div className="card-bottom-bar">
                  <div className="card-verification-chips">
                    <span className={`verification-chip ${visit.gps ? "gps-valid" : "gps-missing"}`}>
                      <MapPin size={11} />
                      {visit.gps ? "GPS Verified" : "No GPS"}
                    </span>
                    {visit.photo && (
                      <span className="verification-chip photo-valid">
                        <Camera size={11} />
                        Photo
                      </span>
                    )}
                  </div>

                  <div className="card-action-btns">
                    {visit.photoUrl && (
                      <button
                        type="button"
                        className="mobile-photo-preview-btn"
                        onClick={() =>
                          setPreviewPhoto({
                            url: visit.photoUrl!,
                            title: `${visit.outlet} checkout photo`,
                          })
                        }
                      >
                        <Eye size={13} />
                        <span>Photo</span>
                      </button>
                    )}
                    {canAdminEdit && onEditVisit && (!restrictActionsToAttendance || visit.type === "attendance") && (
                      <button
                        type="button"
                        className="mobile-card-checkout-btn"
                        style={{
                          background: "#eff6ff",
                          color: "#1d4ed8",
                          border: "1px solid #bfdbfe",
                        }}
                        onClick={() => onEditVisit(visit)}
                        title={`Edit entry for ${visit.staff}`}
                      >
                        <Pencil size={13} />
                        <span>Edit</span>
                      </button>
                    )}
                    {visit.status === "Active" && canAdminCheckOut && onAdminCheckOut && (!restrictActionsToAttendance || visit.type === "attendance") && (
                      <button
                        type="button"
                        className="mobile-card-checkout-btn"
                        onClick={() => onAdminCheckOut(visit)}
                        title={`Admin / HR Check-Out: Force sign-out for ${visit.staff}`}
                      >
                        <LogOut size={13} />
                        <span>Check Out</span>
                      </button>
                    )}
                    {onDeleteVisit && (
                      <button
                        type="button"
                        className="mobile-card-del-btn"
                        onClick={() => onDeleteVisit(visit)}
                        title="Delete visit"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* ── Professional Pagination Bar ──────────────────────────── */}
      {allFilteredCount > 0 && (
        <div className="visits-pagination-bar">
          <div className="pagination-summary">
            <span>
              Showing <strong>{startRecord}</strong>–<strong>{endRecord}</strong> of{" "}
              <strong>{allFilteredCount}</strong> {isAttendanceTab ? "check-ins" : "visits"}
            </span>

            <div className="pagination-page-size-wrap">
              <span>Show</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  onPageSizeChange(Number(e.target.value));
                  onPageChange(1);
                }}
                aria-label="Rows per page"
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
              <span>per page</span>
            </div>
          </div>

          <div className="pagination-controls">
            <button
              type="button"
              className="page-nav-arrow"
              onClick={() => onPageChange(1)}
              disabled={safeCurrentPage <= 1}
              title="First Page"
              aria-label="First page"
            >
              «
            </button>
            <button
              type="button"
              className="page-nav-arrow"
              onClick={() => onPageChange(safeCurrentPage - 1)}
              disabled={safeCurrentPage <= 1}
              title="Previous Page"
              aria-label="Previous page"
            >
              <ChevronLeft size={15} />
            </button>

            <div className="page-number-buttons">
              {getPageNumbers().map((num, idx) =>
                num === "..." ? (
                  <span key={`ellipsis-${idx}`} className="page-ellipsis">
                    …
                  </span>
                ) : (
                  <button
                    key={num}
                    type="button"
                    className={`page-num-btn ${safeCurrentPage === num ? "active" : ""}`}
                    onClick={() => onPageChange(Number(num))}
                  >
                    {num}
                  </button>
                )
              )}
            </div>

            <button
              type="button"
              className="page-nav-arrow"
              onClick={() => onPageChange(safeCurrentPage + 1)}
              disabled={safeCurrentPage >= totalPages}
              title="Next Page"
              aria-label="Next page"
            >
              <ChevronRight size={15} />
            </button>
            <button
              type="button"
              className="page-nav-arrow"
              onClick={() => onPageChange(totalPages)}
              disabled={safeCurrentPage >= totalPages}
              title="Last Page"
              aria-label="Last page"
            >
              »
            </button>
          </div>
        </div>
      )}

      {/* ── Photo Lightbox Modal ─────────────────────────────────── */}
      {previewPhoto && (
        <div
          className="photo-lightbox-backdrop"
          onClick={() => setPreviewPhoto(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="photo-lightbox-content"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="photo-lightbox-header">
              <h4>{previewPhoto.title}</h4>
              <div className="lightbox-header-actions">
                <a
                  href={previewPhoto.url}
                  target="_blank"
                  rel="noreferrer"
                  className="lightbox-open-external"
                  title="Open full resolution in new tab"
                >
                  <ExternalLink size={15} />
                </a>
                <button
                  type="button"
                  className="lightbox-close-btn"
                  onClick={() => setPreviewPhoto(null)}
                  aria-label="Close photo preview"
                >
                  <X size={17} />
                </button>
              </div>
            </div>
            <div className="photo-lightbox-body">
              {previewPhotoFailed || !previewPhoto.url ? (
                <div style={{ padding: "32px 20px", textAlign: "center", color: "#64748b" }}>
                  <div style={{ width: 48, height: 48, borderRadius: 12, background: "#fef3c7", color: "#d97706", display: "grid", placeItems: "center", margin: "0 auto 12px" }}>
                    <AlertCircle size={26} />
                  </div>
                  <strong style={{ display: "block", fontSize: 16, color: "#1e293b", marginBottom: 6 }}>
                    Photo Not Found
                  </strong>
                  <p style={{ fontSize: 13, color: "#64748b", maxWidth: 440, margin: "0 auto 14px", lineHeight: 1.5 }}>
                    The photo could not be found or loaded from storage.
                  </p>
                  {previewPhoto.ref && (
                    <div style={{ fontSize: 12, background: "#f1f5f9", padding: "6px 12px", borderRadius: 6, display: "inline-block", fontFamily: "monospace", color: "#475569" }}>
                      File Reference: {previewPhoto.ref}
                    </div>
                  )}
                </div>
              ) : (
                <img
                  src={previewPhoto.url}
                  alt={previewPhoto.title}
                  onError={() => setPreviewPhotoFailed(true)}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
