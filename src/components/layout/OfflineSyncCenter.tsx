import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Cloud,
  CloudOff,
  Download,
  MapPin,
  RefreshCw,
  ShoppingCart,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import {
  SYNC_QUEUE_EVENT,
  discardQueueItem,
  exportQueueBackupJson,
  formatRelativeSyncTime,
  getSyncQueueSnapshot,
  retrySyncItem,
  syncAllOfflineQueues,
  type SyncQueueSnapshot,
  type UnifiedSyncQueueItem,
} from "../../services/offlineSyncService";

const OPEN_SYNC_CENTER_EVENT = "penedge:open-sync-center";

export function openOfflineSyncCenter() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OPEN_SYNC_CENTER_EVENT));
  }
}

export function useOfflineSyncQueue() {
  const [snapshot, setSnapshot] = useState<SyncQueueSnapshot>(() => getSyncQueueSnapshot());
  const [, setClockTick] = useState(0);

  const refresh = useCallback(() => {
    setSnapshot(getSyncQueueSnapshot());
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      refresh();
      void syncAllOfflineQueues().then(refresh);
    };
    const handleOffline = () => refresh();
    const handleQueueUpdate = () => refresh();
    const handleStorage = () => refresh();

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener(SYNC_QUEUE_EVENT, handleQueueUpdate);
    window.addEventListener("storage", handleStorage);

    // Periodic relative-time refresh + gentle auto-retry for transient pending items when online
    const interval = window.setInterval(() => {
      setClockTick((t) => t + 1);
      const current = getSyncQueueSnapshot();
      const hasRetryablePending = current.items.some(
        (i) => i.status === "pending" || i.conflictType === "network"
      );
      if (current.isOnline && !current.isSyncing && hasRetryablePending) {
        void syncAllOfflineQueues().then(refresh);
      }
    }, 45000);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener(SYNC_QUEUE_EVENT, handleQueueUpdate);
      window.removeEventListener("storage", handleStorage);
      window.clearInterval(interval);
    };
  }, [refresh]);

  return { snapshot, refresh };
}

/** Compact Sync Status Pill rendered in the top Header bar on every page. */
export function HeaderSyncStatusPill() {
  const { snapshot } = useOfflineSyncQueue();
  const { isOnline, isSyncing, counts, lastSyncedAt } = snapshot;
  const issueCount = counts.conflicts + counts.errors;

  let bg = "#ecfdf5";
  let border = "#a7f3d0";
  let color = "#065f46";
  let label = "Synced";
  let icon = <Cloud size={14} />;

  if (!isOnline) {
    bg = "#fef3c7";
    border = "#fde68a";
    color = "#92400e";
    label = counts.total > 0 ? `Offline · ${counts.total}` : "Offline";
    icon = <WifiOff size={13} />;
  } else if (isSyncing) {
    bg = "#eff6ff";
    border = "#bfdbfe";
    color = "#1d4ed8";
    label = "Syncing…";
    icon = <RefreshCw size={13} className="spin" />;
  } else if (issueCount > 0) {
    bg = "#fef2f2";
    border = "#fecaca";
    color = "#b91c1c";
    label = `${issueCount} ${issueCount === 1 ? "Conflict" : "Conflicts"}`;
    icon = <AlertTriangle size={13} />;
  } else if (counts.total > 0) {
    bg = "#fffbeb";
    border = "#fde68a";
    color = "#b45309";
    label = `${counts.total} Pending`;
    icon = <CloudOff size={13} />;
  }

  const tooltip = !isOnline
    ? `Offline — ${counts.total} record(s) queued locally. Click to open Sync Queue Center.`
    : counts.total > 0
    ? `${counts.total} record(s) waiting to sync (${issueCount} need attention). Last synced: ${formatRelativeSyncTime(lastSyncedAt)}.`
    : `Connected to Supabase · Last synced: ${formatRelativeSyncTime(lastSyncedAt)}. Click to inspect Sync Queue Center.`;

  return (
    <button
      type="button"
      onClick={openOfflineSyncCenter}
      title={tooltip}
      aria-label="Open Offline Sync Queue Center"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "5px 10px",
        background: bg,
        border: `1px solid ${border}`,
        color,
        borderRadius: 999,
        fontSize: "0.75rem",
        fontWeight: 700,
        cursor: "pointer",
        whiteSpace: "nowrap",
        transition: "all 0.15s ease",
      }}
    >
      {icon}
      <span className="desktop-only">{label}</span>
      {counts.total > 0 && (
        <span
          className="mobile-only"
          style={{
            fontSize: "0.7rem",
            fontWeight: 800,
          }}
        >
          {counts.total}
        </span>
      )}
    </button>
  );
}

type QueueTab = "all" | "conflicts" | "sales" | "visits" | "photos";

/** Global Offline Sync Status Banner + Slide-Over Queue Manager & Conflict Resolution Drawer. */
export default function OfflineSyncCenter() {
  const { snapshot, refresh } = useOfflineSyncQueue();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<QueueTab>("all");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string>("");

  useEffect(() => {
    const onOpen = () => {
      refresh();
      setDrawerOpen(true);
    };
    window.addEventListener(OPEN_SYNC_CENTER_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SYNC_CENTER_EVENT, onOpen);
  }, [refresh]);

  const { isOnline, isSyncing, counts, items, lastSyncedAt } = snapshot;
  const issueCount = counts.conflicts + counts.errors;
  const showBanner = !isOnline || isSyncing || counts.total > 0;

  const filteredItems = useMemo(() => {
    if (activeTab === "conflicts") {
      return items.filter((i) => i.status === "conflict" || i.status === "error");
    }
    if (activeTab === "sales") return items.filter((i) => i.kind === "sale");
    if (activeTab === "visits") {
      return items.filter((i) => i.kind === "visit_checkin" || i.kind === "visit_checkout");
    }
    if (activeTab === "photos") return items.filter((i) => i.kind === "photo");
    return items;
  }, [items, activeTab]);

  async function handleSyncAll() {
    setSyncNotice("");
    const res = await syncAllOfflineQueues();
    refresh();
    if (res.remaining === 0 && res.synced > 0) {
      setSyncNotice(`Synced ${res.synced} queued record${res.synced === 1 ? "" : "s"} to Supabase.`);
    } else if (res.remaining === 0) {
      setSyncNotice("Everything is up to date with Supabase.");
    } else if (res.synced > 0) {
      setSyncNotice(
        `Synced ${res.synced} record${res.synced === 1 ? "" : "s"}; ${res.remaining} still require attention.`
      );
    } else {
      setSyncNotice(
        isOnline
          ? `${res.remaining} record${res.remaining === 1 ? "" : "s"} could not sync yet. Review conflict details below.`
          : "Device is offline. Records are safely saved locally and will sync once connected."
      );
    }
  }

  async function handleRetrySingle(item: UnifiedSyncQueueItem) {
    setBusyKey(item.key);
    setSyncNotice("");
    try {
      const ok = await retrySyncItem(item.key);
      refresh();
      if (ok) {
        setSyncNotice(`Synced "${item.title}" to Supabase.`);
      }
    } finally {
      setBusyKey(null);
    }
  }

  function handleDiscardSingle(item: UnifiedSyncQueueItem) {
    const confirmMsg =
      item.conflictType === "duplicate"
        ? `Discard local duplicate "${item.title}" and keep the existing Supabase server record?`
        : `Remove "${item.title}" from the local offline queue? This cannot be undone (you can export a JSON backup first).`;
    if (!window.confirm(confirmMsg)) return;
    discardQueueItem(item.key);
    refresh();
    setSyncNotice(`Removed "${item.title}" from local queue.`);
  }

  const kindMeta = (kind: UnifiedSyncQueueItem["kind"]) => {
    if (kind === "sale") return { label: "Sale", icon: <ShoppingCart size={13} />, bg: "#ecfdf5", color: "#065f46" };
    if (kind === "visit_checkin") return { label: "Check-In", icon: <MapPin size={13} />, bg: "#eff6ff", color: "#1d4ed8" };
    if (kind === "visit_checkout") return { label: "Check-Out", icon: <CheckCircle2 size={13} />, bg: "#f0fdf4", color: "#15803d" };
    return { label: "Photo", icon: <Camera size={13} />, bg: "#faf5ff", color: "#7e22ce" };
  };

  return (
    <>
      {/* ── SLIM GLOBAL OFFLINE / PENDING SYNC STATUS BAR ── */}
      {showBanner && (
        <div
          role="status"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "10px",
            padding: "8px 18px",
            background: !isOnline
              ? "linear-gradient(90deg, #fffbeb 0%, #fef3c7 100%)"
              : issueCount > 0
              ? "linear-gradient(90deg, #fef2f2 0%, #fee2e2 100%)"
              : "linear-gradient(90deg, #eff6ff 0%, #dbeafe 100%)",
            borderBottom: `1px solid ${
              !isOnline ? "#fcd34d" : issueCount > 0 ? "#fca5a5" : "#93c5fd"
            }`,
            color: !isOnline ? "#92400e" : issueCount > 0 ? "#991b1b" : "#1e40af",
            fontSize: "12.5px",
            fontWeight: 600,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            {!isOnline ? (
              <WifiOff size={15} />
            ) : isSyncing ? (
              <RefreshCw size={15} className="spin" />
            ) : issueCount > 0 ? (
              <AlertTriangle size={15} />
            ) : (
              <CloudOff size={15} />
            )}
            <span>
              {!isOnline
                ? `Offline Mode — ${
                    counts.total > 0
                      ? `${counts.total} unsynced record${counts.total === 1 ? "" : "s"} saved safely on this device`
                      : "new sales & visits will queue automatically until signal returns"
                  }`
                : isSyncing
                ? `Syncing ${counts.total} queued record${counts.total === 1 ? "" : "s"} to Supabase…`
                : issueCount > 0
                ? `${counts.total} record${counts.total === 1 ? "" : "s"} in queue · ${issueCount} conflict/error${
                    issueCount === 1 ? "" : "s"
                  } need attention`
                : `${counts.total} queued record${counts.total === 1 ? "" : "s"} waiting to sync to Supabase`}
            </span>
            <span style={{ opacity: 0.78, fontWeight: 500 }}>
              • Last synced: {formatRelativeSyncTime(lastSyncedAt)}
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            {isOnline && counts.total > 0 && (
              <button
                type="button"
                disabled={isSyncing}
                onClick={() => void handleSyncAll()}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                  padding: "4px 10px",
                  borderRadius: "6px",
                  border: "none",
                  background: issueCount > 0 ? "#b91c1c" : "#075544",
                  color: "#ffffff",
                  fontSize: "12px",
                  fontWeight: 700,
                  cursor: isSyncing ? "not-allowed" : "pointer",
                }}
              >
                <RefreshCw size={12} className={isSyncing ? "spin" : ""} />
                <span>{isSyncing ? "Syncing…" : "Sync Now"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              style={{
                padding: "4px 10px",
                borderRadius: "6px",
                border: "1px solid currentColor",
                background: "rgba(255,255,255,0.65)",
                color: "inherit",
                fontSize: "12px",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Open Queue ({counts.total})
            </button>
          </div>
        </div>
      )}

      {/* ── SLIDE-OVER SYNC QUEUE CENTER & CONFLICT RESOLUTION DRAWER ── */}
      {drawerOpen &&
        createPortal(
          <div
            onClick={() => setDrawerOpen(false)}
            style={{
              position: "fixed",
              inset: 0,
              background: "rgba(15, 23, 42, 0.55)",
              backdropFilter: "blur(3px)",
              zIndex: 9998,
              display: "flex",
              justifyContent: "flex-end",
            }}
          >
            <aside
              role="dialog"
              aria-modal="true"
              aria-label="Offline Sync Queue Center"
              onClick={(e) => e.stopPropagation()}
              style={{
                width: "min(520px, 100vw)",
                height: "100%",
                background: "#ffffff",
                display: "flex",
                flexDirection: "column",
                boxShadow: "-12px 0 32px rgba(15, 23, 42, 0.18)",
                color: "#0f172a",
              }}
            >
              {/* Drawer Header */}
              <div
                style={{
                  padding: "18px 22px",
                  background: "linear-gradient(135deg, #064e3b 0%, #092c1f 100%)",
                  color: "#ffffff",
                  display: "flex",
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                  gap: "12px",
                }}
              >
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <h2 style={{ margin: 0, fontSize: "17px", fontWeight: 700, color: "#ffffff" }}>
                      Offline Sync Queue Center
                    </h2>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                        padding: "2px 8px",
                        borderRadius: "999px",
                        fontSize: "11px",
                        fontWeight: 700,
                        background: isOnline ? "rgba(52, 211, 153, 0.2)" : "rgba(251, 191, 36, 0.25)",
                        color: isOnline ? "#a7f3d0" : "#fde68a",
                      }}
                    >
                      {isOnline ? <Wifi size={11} /> : <WifiOff size={11} />}
                      {isOnline ? "Online" : "Offline"}
                    </span>
                  </div>
                  <div style={{ fontSize: "12px", color: "#cbd5e1", marginTop: "4px", display: "flex", alignItems: "center", gap: "6px" }}>
                    <Clock size={12} />
                    <span>Last synced: {formatRelativeSyncTime(lastSyncedAt)}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close Sync Queue Center"
                  style={{
                    background: "rgba(255,255,255,0.12)",
                    border: "none",
                    color: "#ffffff",
                    borderRadius: "8px",
                    padding: "6px",
                    cursor: "pointer",
                    display: "inline-flex",
                  }}
                >
                  <X size={18} />
                </button>
              </div>

              {/* Action Toolbar & KPI Strip */}
              <div
                style={{
                  padding: "14px 22px",
                  borderBottom: "1px solid #e2e8f0",
                  background: "#f8fafc",
                  display: "flex",
                  flexDirection: "column",
                  gap: "12px",
                }}
              >
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(4, 1fr)",
                    gap: "8px",
                  }}
                >
                  {[
                    { label: "Sales", value: counts.sales, accent: "#065f46" },
                    { label: "Visits", value: counts.visits, accent: "#1d4ed8" },
                    { label: "Photos", value: counts.photos, accent: "#7e22ce" },
                    { label: "Conflicts", value: issueCount, accent: issueCount > 0 ? "#b91c1c" : "#475569" },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      style={{
                        background: "#ffffff",
                        border: "1px solid #e2e8f0",
                        borderRadius: "10px",
                        padding: "8px 10px",
                        textAlign: "center",
                      }}
                    >
                      <div style={{ fontSize: "18px", fontWeight: 800, color: stat.accent }}>
                        {stat.value}
                      </div>
                      <div style={{ fontSize: "11px", fontWeight: 600, color: "#64748b" }}>
                        {stat.label}
                      </div>
                    </div>
                  ))}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    disabled={!isOnline || isSyncing}
                    onClick={() => void handleSyncAll()}
                    style={{
                      flex: "1 1 160px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "6px",
                      height: "36px",
                      padding: "0 14px",
                      borderRadius: "8px",
                      border: "none",
                      background: !isOnline ? "#cbd5e1" : "#075544",
                      color: "#ffffff",
                      fontSize: "12.5px",
                      fontWeight: 700,
                      cursor: !isOnline || isSyncing ? "not-allowed" : "pointer",
                    }}
                  >
                    <RefreshCw size={14} className={isSyncing ? "spin" : ""} />
                    <span>{isSyncing ? "Syncing Queue…" : "Sync All Now"}</span>
                  </button>

                  <button
                    type="button"
                    disabled={counts.total === 0}
                    onClick={exportQueueBackupJson}
                    title="Download a JSON backup of all queued offline items"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      height: "36px",
                      padding: "0 12px",
                      borderRadius: "8px",
                      border: "1px solid #cbd5e1",
                      background: "#ffffff",
                      color: counts.total === 0 ? "#94a3b8" : "#334155",
                      fontSize: "12.5px",
                      fontWeight: 600,
                      cursor: counts.total === 0 ? "not-allowed" : "pointer",
                    }}
                  >
                    <Download size={14} />
                    <span>Backup JSON</span>
                  </button>
                </div>

                {syncNotice && (
                  <div
                    style={{
                      padding: "8px 12px",
                      borderRadius: "8px",
                      background: "#ecfdf5",
                      border: "1px solid #a7f3d0",
                      color: "#065f46",
                      fontSize: "12px",
                      fontWeight: 600,
                    }}
                  >
                    {syncNotice}
                  </div>
                )}

                {/* Filter Tabs */}
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  {(
                    [
                      { id: "all", label: `All (${counts.total})` },
                      { id: "conflicts", label: `Conflicts (${issueCount})` },
                      { id: "sales", label: `Sales (${counts.sales})` },
                      { id: "visits", label: `Visits (${counts.visits})` },
                      { id: "photos", label: `Photos (${counts.photos})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      style={{
                        padding: "5px 10px",
                        borderRadius: "999px",
                        border: "1px solid",
                        borderColor: activeTab === tab.id ? "#075544" : "#cbd5e1",
                        background: activeTab === tab.id ? "#075544" : "#ffffff",
                        color: activeTab === tab.id ? "#ffffff" : "#475569",
                        fontSize: "11.5px",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Queue Items List */}
              <div
                style={{
                  flex: 1,
                  overflowY: "auto",
                  padding: "16px 22px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "12px",
                }}
              >
                {filteredItems.length === 0 ? (
                  <div
                    style={{
                      textAlign: "center",
                      padding: "48px 20px",
                      borderRadius: "12px",
                      background: "#f8fafc",
                      border: "1px dashed #cbd5e1",
                    }}
                  >
                    <CheckCircle2 size={36} style={{ color: "#10b981", marginBottom: "10px" }} />
                    <div style={{ fontSize: "15px", fontWeight: 700, color: "#0f172a" }}>
                      {counts.total === 0
                        ? "All Field Records Synced"
                        : "No Items in This Filter"}
                    </div>
                    <p style={{ fontSize: "12.5px", color: "#64748b", margin: "6px 0 0" }}>
                      {counts.total === 0
                        ? "Your device has no pending offline sales, visits, or photos waiting to reach Supabase."
                        : "Switch tabs above to inspect other queued records."}
                    </p>
                  </div>
                ) : (
                  filteredItems.map((item) => {
                    const meta = kindMeta(item.kind);
                    const isItemBusy = busyKey === item.key || item.status === "syncing";
                    const isConflict = item.status === "conflict";
                    const isError = item.status === "error";

                    return (
                      <div
                        key={item.key}
                        style={{
                          borderRadius: "12px",
                          border: `1px solid ${
                            isConflict ? "#fca5a5" : isError ? "#fcd34d" : "#e2e8f0"
                          }`,
                          background: isConflict
                            ? "#fffafa"
                            : isError
                            ? "#fffdf5"
                            : "#ffffff",
                          padding: "14px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "10px",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "8px" }}>
                          <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: 0 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                              <span
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                  padding: "2px 8px",
                                  borderRadius: "999px",
                                  fontSize: "11px",
                                  fontWeight: 700,
                                  background: meta.bg,
                                  color: meta.color,
                                }}
                              >
                                {meta.icon}
                                {meta.label}
                              </span>
                              <span
                                style={{
                                  padding: "2px 8px",
                                  borderRadius: "999px",
                                  fontSize: "11px",
                                  fontWeight: 700,
                                  background: isConflict
                                    ? "#fee2e2"
                                    : isError
                                    ? "#fef3c7"
                                    : isItemBusy
                                    ? "#dbeafe"
                                    : "#f1f5f9",
                                  color: isConflict
                                    ? "#b91c1c"
                                    : isError
                                    ? "#92400e"
                                    : isItemBusy
                                    ? "#1d4ed8"
                                    : "#475569",
                                }}
                              >
                                {isItemBusy
                                  ? "Syncing…"
                                  : isConflict
                                  ? "Conflict"
                                  : isError
                                  ? "Retry Needed"
                                  : "Pending"}
                              </span>
                              {item.retryCount > 0 && (
                                <span style={{ fontSize: "11px", color: "#64748b" }}>
                                  Attempts: {item.retryCount}
                                </span>
                              )}
                            </div>

                            <strong style={{ fontSize: "13.5px", color: "#0f172a" }}>
                              {item.title}
                            </strong>
                            <span style={{ fontSize: "12px", color: "#64748b" }}>
                              {item.subtitle}
                              {item.amount ? ` · ₦${item.amount.toLocaleString()}` : ""}
                            </span>
                            {item.queuedAt && (
                              <span style={{ fontSize: "11.5px", color: "#94a3b8" }}>
                                Queued {formatRelativeSyncTime(item.queuedAt)}
                              </span>
                            )}
                          </div>

                          {item.photoPreviewUrl && (
                            <img
                              src={item.photoPreviewUrl}
                              alt="Queued evidence"
                              style={{
                                width: "48px",
                                height: "48px",
                                borderRadius: "8px",
                                objectFit: "cover",
                                border: "1px solid #e2e8f0",
                                flexShrink: 0,
                              }}
                            />
                          )}
                        </div>

                        {/* Conflict / Error Resolution Box */}
                        {(isConflict || isError) && item.lastError && (
                          <div
                            style={{
                              padding: "8px 10px",
                              borderRadius: "8px",
                              background: isConflict ? "#fef2f2" : "#fffbeb",
                              border: `1px solid ${isConflict ? "#fecaca" : "#fde68a"}`,
                              color: isConflict ? "#991b1b" : "#92400e",
                              fontSize: "12px",
                              lineHeight: 1.45,
                            }}
                          >
                            <div style={{ fontWeight: 700 }}>{item.lastError}</div>
                            {item.conflictResolutionHint && (
                              <div style={{ marginTop: "3px", opacity: 0.9 }}>
                                {item.conflictResolutionHint}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Per-item Resolution Actions */}
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "8px" }}>
                          <button
                            type="button"
                            disabled={!isOnline || isItemBusy}
                            onClick={() => void handleRetrySingle(item)}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "5px",
                              padding: "5px 10px",
                              borderRadius: "6px",
                              border: "1px solid #075544",
                              background: "#ffffff",
                              color: "#075544",
                              fontSize: "12px",
                              fontWeight: 700,
                              cursor: !isOnline || isItemBusy ? "not-allowed" : "pointer",
                              opacity: !isOnline || isItemBusy ? 0.55 : 1,
                            }}
                          >
                            <RefreshCw size={12} className={isItemBusy ? "spin" : ""} />
                            <span>Retry Sync</span>
                          </button>

                          <button
                            type="button"
                            disabled={isItemBusy}
                            onClick={() => handleDiscardSingle(item)}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "5px",
                              padding: "5px 10px",
                              borderRadius: "6px",
                              border: "1px solid #fecaca",
                              background: "#fef2f2",
                              color: "#b91c1c",
                              fontSize: "12px",
                              fontWeight: 600,
                              cursor: isItemBusy ? "not-allowed" : "pointer",
                            }}
                          >
                            <Trash2 size={12} />
                            <span>
                              {item.conflictType === "duplicate"
                                ? "Keep Server (Discard)"
                                : "Discard Local"}
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </aside>
          </div>,
          document.body
        )}
    </>
  );
}
