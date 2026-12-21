import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Activity,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ImagePlus,
  Loader2,
  MapPin,
  MapPinPlus,
  MessageCircle,
  Search,
  Send,
  Settings2,
  Store,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { getOutlets, type Outlet } from "../services/referenceService";
import { getVisits, type VisitRecord } from "../services/visitsService";
import { getSales, type Sale } from "../services/salesService";
import { loadUserAccounts, type UserAccount } from "../services/userManagementService";
import {
  loadCompanyDetails,
  saveCompanyDetails,
  type CompanyDetails,
} from "../services/companyDetailsService";
import {
  createOutletPhotoReport,
  deleteOutletPhotoReport,
  loadOutletPhotoReports,
  markPhotoSharedToWhatsApp,
  shareOutletPhotoToWhatsApp,
  type OutletPhotoReport,
} from "../services/tmmPhotoService";
import { ExternalWhatsAppContactsPanel } from "../components/whatsapp/ExternalWhatsAppContactsPanel";
import { Skeleton } from "../components/ui/Skeleton";

function todayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatNaira(amount: number): string {
  return `₦${Number(amount || 0).toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;
}

function isBaUser(user: UserAccount): boolean {
  const k = (user.role_key || "").toLowerCase();
  return k === "brand_ambassador" || k === "ba";
}

function getOutletRegionLabel(outlet: Outlet): string {
  return (outlet.region || outlet.region_id || outlet.state || "Unassigned").trim();
}

export default function TmmDashboard() {
  const { staff, role } = useAuth();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);

  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [visits, setVisits] = useState<VisitRecord[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [photos, setPhotos] = useState<OutletPhotoReport[]>([]);
  const [companyDetails, setCompanyDetails] = useState<CompanyDetails | null>(null);

  // Filters
  const [selectedRegion, setSelectedRegion] = useState("ALL");
  const [baSearch, setBaSearch] = useState("");
  const [outletSearch, setOutletSearch] = useState("");
  const [outletPage, setOutletPage] = useState(1);
  const [outletPageSize, setOutletPageSize] = useState(12);

  // Quick Photo Capture Form
  const [photoOutletId, setPhotoOutletId] = useState("");
  const [photoComment, setPhotoComment] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // WhatsApp Group Settings Modal
  const [waModalOpen, setWaModalOpen] = useState(false);
  const [waGroupName, setWaGroupName] = useState("");
  const [waGroupUrl, setWaGroupUrl] = useState("");
  const [savingWa, setSavingWa] = useState(false);

  // Toast feedback
  const [toast, setToast] = useState<{ type: "success" | "info" | "error"; text: string } | null>(null);
  const showToast = useCallback((type: "success" | "info" | "error", text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);

    try {
      const [outletsRes, visitsRes, salesRes, usersRes, photosRes, companyRes] =
        await Promise.all([
          getOutlets().catch(() => [] as Outlet[]),
          getVisits().catch(() => [] as VisitRecord[]),
          getSales().catch(() => [] as Sale[]),
          loadUserAccounts().catch(() => [] as UserAccount[]),
          loadOutletPhotoReports().catch(() => [] as OutletPhotoReport[]),
          loadCompanyDetails().catch(() => null),
        ]);

      setOutlets(outletsRes);
      setVisits(visitsRes);
      setSales(salesRes);
      setUsers(usersRes);
      setPhotos(photosRes);
      if (companyRes) {
        setCompanyDetails(companyRes);
        setWaGroupName(companyRes.whatsappGroupName || "PenEdge Trade Marketing Group");
        setWaGroupUrl(companyRes.whatsappGroupUrl || "");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Clean up object URL preview
  useEffect(() => {
    return () => {
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    };
  }, [photoPreviewUrl]);

  const today = todayYmd();

  // Unique regions across all outlets and staff
  const regions = useMemo(() => {
    const set = new Set<string>();
    outlets.forEach((o) => {
      const r = getOutletRegionLabel(o);
      if (r && r !== "Unassigned") set.add(r);
    });
    users.forEach((u) => {
      if (u.region && u.region !== "National") set.add(u.region.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [outlets, users]);

  // Filtered outlets
  const filteredOutlets = useMemo(() => {
    const q = outletSearch.trim().toLowerCase();
    return outlets.filter((o) => {
      const reg = getOutletRegionLabel(o);
      if (selectedRegion !== "ALL" && reg.toLowerCase() !== selectedRegion.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      return (
        (o.name || "").toLowerCase().includes(q) ||
        reg.toLowerCase().includes(q) ||
        (o.address || "").toLowerCase().includes(q)
      );
    });
  }, [outlets, selectedRegion, outletSearch]);

  // Reset outlets pagination when filter/search/page size changes
  useEffect(() => {
    setOutletPage(1);
  }, [selectedRegion, outletSearch, outletPageSize]);

  const totalOutletPages = Math.max(1, Math.ceil(filteredOutlets.length / outletPageSize));
  const safeOutletPage = Math.min(outletPage, totalOutletPages);
  const outletStartIdx = (safeOutletPage - 1) * outletPageSize;
  const paginatedOutlets = useMemo(
    () => filteredOutlets.slice(outletStartIdx, outletStartIdx + outletPageSize),
    [filteredOutlets, outletStartIdx, outletPageSize]
  );

  // Build compact page button list (e.g. 1 ... 4 5 6 ... 48)
  const visiblePageNumbers = useMemo(() => {
    const pages: (number | "ellipsis")[] = [];
    if (totalOutletPages <= 7) {
      for (let i = 1; i <= totalOutletPages; i++) pages.push(i);
      return pages;
    }
    pages.push(1);
    if (safeOutletPage > 3) pages.push("ellipsis");
    const start = Math.max(2, safeOutletPage - 1);
    const end = Math.min(totalOutletPages - 1, safeOutletPage + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (safeOutletPage < totalOutletPages - 2) pages.push("ellipsis");
    pages.push(totalOutletPages);
    return pages;
  }, [totalOutletPages, safeOutletPage]);

  // All active BAs with today's activity summary
  const baMonitorRows = useMemo(() => {
    const bas = users.filter((u) => u.is_active !== false && isBaUser(u));
    const q = baSearch.trim().toLowerCase();

    const todayVisitsByStaff = new Map<string, VisitRecord[]>();
    visits.forEach((v) => {
      if (v.date !== today) return;
      const key = v.staffId || v.staff.toLowerCase();
      const arr = todayVisitsByStaff.get(key) || [];
      arr.push(v);
      todayVisitsByStaff.set(key, arr);
    });

    const todaySalesByStaff = new Map<string, Sale[]>();
    sales.forEach((s) => {
      const saleDate = (s.sale_date || s.created_at || "").slice(0, 10);
      if (saleDate !== today) return;
      const key = s.staff_id || (s.staff || "").toLowerCase();
      const arr = todaySalesByStaff.get(key) || [];
      arr.push(s);
      todaySalesByStaff.set(key, arr);
    });

    return bas
      .map((ba) => {
        const vList =
          todayVisitsByStaff.get(ba.id) ||
          todayVisitsByStaff.get((ba.name || "").toLowerCase()) ||
          [];
        const sList =
          todaySalesByStaff.get(ba.id) ||
          todaySalesByStaff.get((ba.name || "").toLowerCase()) ||
          [];

        const activeVisit = vList.find((v) => v.status === "Active");
        const latestVisit = vList[0];
        const revenueToday = sList.reduce((acc, s) => acc + Number(s.total_amount || 0), 0);

        let status: "Active" | "Checked Out" | "No Check-In" = "No Check-In";
        if (activeVisit) status = "Active";
        else if (vList.length > 0) status = "Checked Out";

        return {
          id: ba.id,
          name: ba.name,
          region: ba.region || "Unassigned",
          status,
          currentOutlet: activeVisit?.outlet || latestVisit?.outlet || "—",
          checkInTime: activeVisit?.time || latestVisit?.time || "—",
          visitsToday: vList.length,
          salesToday: sList.length,
          revenueToday,
        };
      })
      .filter((row) => {
        if (
          selectedRegion !== "ALL" &&
          row.region.toLowerCase() !== selectedRegion.toLowerCase()
        ) {
          return false;
        }
        if (!q) return true;
        return (
          row.name.toLowerCase().includes(q) ||
          row.region.toLowerCase().includes(q) ||
          row.currentOutlet.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const order = { Active: 0, "Checked Out": 1, "No Check-In": 2 };
        if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
        return a.name.localeCompare(b.name);
      });
  }, [users, visits, sales, today, selectedRegion, baSearch]);

  const filteredPhotos = useMemo(() => {
    if (selectedRegion === "ALL") return photos;
    return photos.filter(
      (p) => (p.region || "").toLowerCase() === selectedRegion.toLowerCase()
    );
  }, [photos, selectedRegion]);

  // KPI metrics
  const activeBaCount = baMonitorRows.filter((b) => b.status === "Active").length;
  const checkedInTodayCount = baMonitorRows.filter((b) => b.status !== "No Check-In").length;
  const sharedPhotosCount = photos.filter((p) => Boolean(p.sharedToWhatsappAt)).length;

  function handleSelectPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    setPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
  }

  function clearPhotoForm() {
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    setPhotoComment("");
    setPhotoOutletId("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleSavePhoto(shareImmediately: boolean) {
    if (!photoFile) {
      showToast("error", "Please take or select an outlet picture first.");
      return;
    }
    const selectedOutlet = outlets.find((o) => o.id === photoOutletId);
    if (!selectedOutlet) {
      showToast("error", "Please select an outlet for this picture.");
      return;
    }

    setSavingPhoto(true);
    try {
      const { report, savedRemotely, warning } = await createOutletPhotoReport({
        file: photoFile,
        outletId: selectedOutlet.id,
        outletName: selectedOutlet.name,
        region: getOutletRegionLabel(selectedOutlet),
        staffId: staff?.id || null,
        staffName: staff?.name || "Trade Marketing Manager",
        staffRole: role?.name || "Trade Marketing Manager",
        comment: photoComment,
      });

      setPhotos((prev) => [report, ...prev]);

      if (shareImmediately) {
        try {
          const shareRes = await shareOutletPhotoToWhatsApp({
            report,
            groupUrl: companyDetails?.whatsappGroupUrl,
            groupName: companyDetails?.whatsappGroupName,
            rawFile: photoFile,
          });
          const sharedAt = await markPhotoSharedToWhatsApp(report.id);
          setPhotos((prev) =>
            prev.map((p) =>
              p.id === report.id ? { ...p, sharedToWhatsappAt: sharedAt } : p
            )
          );
          showToast("success", shareRes.message);
        } catch (err: any) {
          if (err?.name === "AbortError") {
            showToast("info", "Photo saved. WhatsApp share cancelled.");
          } else {
            showToast("info", "Photo saved, but WhatsApp share could not open automatically.");
          }
        }
      } else {
        showToast(
          savedRemotely ? "success" : "info",
          savedRemotely
            ? `Saved photo for ${selectedOutlet.name}.`
            : warning || `Saved photo locally for ${selectedOutlet.name}.`
        );
      }

      clearPhotoForm();
    } catch (err: any) {
      showToast("error", err?.message || "Failed to save outlet photo.");
    } finally {
      setSavingPhoto(false);
    }
  }

  async function handleShareExisting(report: OutletPhotoReport) {
    setSharingId(report.id);
    try {
      const res = await shareOutletPhotoToWhatsApp({
        report,
        groupUrl: companyDetails?.whatsappGroupUrl,
        groupName: companyDetails?.whatsappGroupName,
      });
      const sharedAt = await markPhotoSharedToWhatsApp(report.id);
      setPhotos((prev) =>
        prev.map((p) =>
          p.id === report.id ? { ...p, sharedToWhatsappAt: sharedAt } : p
        )
      );
      showToast("success", res.message);
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        showToast("error", err?.message || "Could not share to WhatsApp.");
      }
    } finally {
      setSharingId(null);
    }
  }

  async function handleDeletePhoto(photoId: string) {
    await deleteOutletPhotoReport(photoId);
    setPhotos((prev) => prev.filter((p) => p.id !== photoId));
    showToast("info", "Photo report removed.");
  }

  async function handleSaveWhatsAppSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!companyDetails) return;
    setSavingWa(true);
    try {
      const res = await saveCompanyDetails(
        {
          ...companyDetails,
          whatsappGroupName: waGroupName.trim() || "PenEdge Trade Marketing Group",
          whatsappGroupUrl: waGroupUrl.trim(),
        },
        staff?.name || "Trade Marketing Manager"
      );
      setCompanyDetails(res.details);
      setWaModalOpen(false);
      showToast(
        res.savedRemotely ? "success" : "info",
        res.savedRemotely
          ? "Company WhatsApp group saved."
          : res.warning || "Saved WhatsApp group locally."
      );
    } finally {
      setSavingWa(false);
    }
  }

  if (loading) {
    return <TmmDashboardSkeleton />;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, paddingBottom: 32 }}>
      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          style={{
            position: "fixed",
            bottom: 24,
            right: 24,
            zIndex: 1000,
            maxWidth: 380,
            padding: "12px 16px",
            borderRadius: 12,
            background:
              toast.type === "success"
                ? "#065f46"
                : toast.type === "error"
                ? "#991b1b"
                : "#1e293b",
            color: "#ffffff",
            fontSize: 13,
            fontWeight: 500,
            boxShadow: "0 12px 30px rgba(15, 23, 42, 0.25)",
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            style={{ background: "none", border: "none", color: "#fff", cursor: "pointer", padding: 2 }}
            aria-label="Close message"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* ── Header Banner ── */}
      <div
        style={{
          background: "linear-gradient(135deg, #4c1d95 0%, #6d28d9 55%, #065f46 100%)",
          borderRadius: 16,
          padding: "22px 24px",
          color: "#ffffff",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          boxShadow: "0 10px 26px rgba(76, 29, 149, 0.2)",
        }}
      >
        <div>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "rgba(255,255,255,0.16)", padding: "4px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase", marginBottom: 8 }}>
            <MapPin size={12} />
            <span>All Regions &amp; Outlets Access</span>
          </div>
          <h1 style={{ margin: 0, fontSize: "clamp(20px, 3vw, 26px)", fontWeight: 800, letterSpacing: "-0.02em" }}>
            Trade Marketing Dashboard
          </h1>
          <p style={{ margin: "6px 0 0", fontSize: 13.5, color: "rgba(255,255,255,0.88)" }}>
            Check into any outlet, capture photos with comments, post to WhatsApp, and monitor all BAs.
          </p>
        </div>
      </div>

      {/* ── Region Filter Bar ── */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <label htmlFor="tmm-region-filter" style={{ fontSize: 13, fontWeight: 600, color: "#475569" }}>
            Region Filter:
          </label>
          <select
            id="tmm-region-filter"
            value={selectedRegion}
            onChange={(e) => setSelectedRegion(e.target.value)}
            style={{
              padding: "7px 12px",
              borderRadius: 8,
              border: "1px solid #cbd5e1",
              background: "#ffffff",
              fontSize: 13,
              fontWeight: 600,
              color: "#0f172a",
            }}
          >
            <option value="ALL">All Regions ({regions.length})</option>
            {regions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        {companyDetails?.whatsappGroupUrl && (
          <a
            href={companyDetails.whatsappGroupUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              fontSize: 12.5,
              fontWeight: 600,
              color: "#15803d",
              textDecoration: "none",
            }}
          >
            <MessageCircle size={14} />
            <span>Open {companyDetails.whatsappGroupName || "WhatsApp Group"}</span>
            <ExternalLink size={12} />
          </a>
        )}
      </div>

      {/* ── 4 Summary KPI Cards ── */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14 }}>
        <KpiCard
          label="Accessible Outlets"
          value={filteredOutlets.length}
          subtitle={`${regions.length} active regions`}
          icon={<Store size={20} style={{ color: "#7c3aed" }} />}
          accentBg="#f5f3ff"
        />
        <KpiCard
          label="BAs Active Now"
          value={activeBaCount}
          subtitle={`${checkedInTodayCount} of ${baMonitorRows.length} checked in today`}
          icon={<Users size={20} style={{ color: "#059669" }} />}
          accentBg="#ecfdf5"
        />
        <KpiCard
          label="Outlet Photos Logged"
          value={filteredPhotos.length}
          subtitle={`${sharedPhotosCount} shared to WhatsApp`}
          icon={<Camera size={20} style={{ color: "#0284c7" }} />}
          accentBg="#f0f9ff"
        />
        <KpiCard
          label="BA Revenue Today"
          value={formatNaira(baMonitorRows.reduce((sum, b) => sum + b.revenueToday, 0))}
          subtitle={`${baMonitorRows.reduce((sum, b) => sum + b.salesToday, 0)} sales logged today`}
          icon={<Activity size={20} style={{ color: "#d97706" }} />}
          accentBg="#fffbeb"
        />
      </div>

      {/* ── Row 1: Photo Capture + Live BA Monitor ── */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 18 }}>
        {/* Card A: Take Outlet Picture & Comment */}
        <section style={cardStyle}>
          <div style={cardHeaderStyle}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ ...iconBoxStyle, background: "#f5f3ff", color: "#7c3aed" }}>
                <Camera size={18} />
              </div>
              <div>
                <h2 style={cardTitleStyle}>Take Outlet Picture &amp; Comment</h2>
                <p style={cardSubStyle}>Capture display photos &amp; share directly to the WhatsApp group</p>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div>
              <label style={labelStyle} htmlFor="tmm-photo-outlet">
                Select Outlet
              </label>
              <select
                id="tmm-photo-outlet"
                value={photoOutletId}
                onChange={(e) => setPhotoOutletId(e.target.value)}
                style={inputStyle}
              >
                <option value="">— Choose any outlet —</option>
                {outlets
                  .slice()
                  .sort((a, b) => (a.name || "").localeCompare(b.name || ""))
                  .map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name} ({getOutletRegionLabel(o)})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label style={labelStyle}>Outlet Picture</label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleSelectPhoto}
                style={{ display: "none" }}
              />
              {photoPreviewUrl ? (
                <div style={{ position: "relative", borderRadius: 10, overflow: "hidden", border: "1px solid #e2e8f0" }}>
                  <img
                    src={photoPreviewUrl}
                    alt="Outlet preview"
                    style={{ width: "100%", height: 190, objectFit: "cover", display: "block" }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      URL.revokeObjectURL(photoPreviewUrl);
                      setPhotoPreviewUrl(null);
                      setPhotoFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                    style={{
                      position: "absolute",
                      top: 8,
                      right: 8,
                      width: 28,
                      height: 28,
                      borderRadius: 999,
                      border: "none",
                      background: "rgba(15,23,42,0.7)",
                      color: "#fff",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "pointer",
                    }}
                    aria-label="Remove photo"
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  style={{
                    width: "100%",
                    padding: "24px 16px",
                    borderRadius: 10,
                    border: "1.5px dashed #cbd5e1",
                    background: "#f8fafc",
                    color: "#475569",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 6,
                    cursor: "pointer",
                  }}
                >
                  <ImagePlus size={24} style={{ color: "#7c3aed" }} />
                  <span style={{ fontSize: 13, fontWeight: 600 }}>Tap to Take Photo or Upload</span>
                  <span style={{ fontSize: 11.5, color: "#94a3b8" }}>Supports camera capture on mobile</span>
                </button>
              )}
            </div>

            <div>
              <label style={labelStyle} htmlFor="tmm-photo-comment">
                Comment / Observation
              </label>
              <textarea
                id="tmm-photo-comment"
                rows={3}
                value={photoComment}
                onChange={(e) => setPhotoComment(e.target.value)}
                placeholder="e.g. Chiller fully stocked, POS branding visible, good shelf placement..."
                style={{ ...inputStyle, resize: "vertical" }}
              />
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 2 }}>
              <button
                type="button"
                disabled={savingPhoto}
                onClick={() => void handleSavePhoto(false)}
                style={{
                  flex: "1 1 130px",
                  padding: "10px 14px",
                  borderRadius: 10,
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#0f172a",
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: savingPhoto ? "wait" : "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                }}
              >
                {savingPhoto ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                <span>Save Photo</span>
              </button>

              <button
                type="button"
                disabled={savingPhoto}
                onClick={() => void handleSavePhoto(true)}
                style={{
                  flex: "1 1 180px",
                  padding: "10px 14px",
                  borderRadius: 10,
                  border: "none",
                  background: "#16a34a",
                  color: "#ffffff",
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: savingPhoto ? "wait" : "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                }}
              >
                <Send size={15} />
                <span>Save &amp; Send to WhatsApp</span>
              </button>
            </div>
          </div>
        </section>

        {/* Card B: BA Activity Monitor */}
        <section style={cardStyle}>
          <div style={cardHeaderStyle}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ ...iconBoxStyle, background: "#ecfdf5", color: "#059669" }}>
                <Users size={18} />
              </div>
              <div>
                <h2 style={cardTitleStyle}>Brand Ambassador Activity</h2>
                <p style={cardSubStyle}>Live check-ins &amp; sales today across all regions</p>
              </div>
            </div>
            <Link
              to="/visits/activity"
              style={{ fontSize: 12.5, fontWeight: 700, color: "#059669", textDecoration: "none" }}
            >
              Full Monitor →
            </Link>
          </div>

          <div style={{ position: "relative", marginBottom: 10 }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
            <input
              type="text"
              value={baSearch}
              onChange={(e) => setBaSearch(e.target.value)}
              placeholder="Search BA by name, region, or outlet..."
              style={{ ...inputStyle, paddingLeft: 32 }}
            />
          </div>

          <div style={{ maxHeight: 330, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
            {baMonitorRows.length === 0 ? (
              <div style={{ padding: 24, textAlign: "center", color: "#94a3b8", fontSize: 13 }}>
                No Brand Ambassadors match the current filter.
              </div>
            ) : (
              baMonitorRows.map((ba) => (
                <div
                  key={ba.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    padding: "10px 12px",
                    borderRadius: 10,
                    border: "1px solid #f1f5f9",
                    background: "#f8fafc",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 13.5, color: "#0f172a" }}>{ba.name}</strong>
                      <span
                        style={{
                          fontSize: 10.5,
                          fontWeight: 700,
                          padding: "2px 7px",
                          borderRadius: 999,
                          background:
                            ba.status === "Active"
                              ? "#dcfce7"
                              : ba.status === "Checked Out"
                              ? "#e0f2fe"
                              : "#f1f5f9",
                          color:
                            ba.status === "Active"
                              ? "#166534"
                              : ba.status === "Checked Out"
                              ? "#075985"
                              : "#64748b",
                        }}
                      >
                        {ba.status}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: "#64748b", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {ba.region} • {ba.currentOutlet}
                    </div>
                  </div>

                  <div style={{ textAlign: "right", flexShrink: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a" }}>
                      {formatNaira(ba.revenueToday)}
                    </div>
                    <div style={{ fontSize: 11, color: "#64748b" }}>
                      {ba.salesToday} sale{ba.salesToday === 1 ? "" : "s"} • {ba.visitsToday} check-in{ba.visitsToday === 1 ? "" : "s"}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* ── Row 2: Recent Outlet Photos Gallery ── */}
      <section style={cardStyle}>
        <div style={cardHeaderStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ ...iconBoxStyle, background: "#f0f9ff", color: "#0284c7" }}>
              <ImagePlus size={18} />
            </div>
            <div>
              <h2 style={cardTitleStyle}>Outlet Photo Reports</h2>
              <p style={cardSubStyle}>Recent pictures &amp; comments ready to share to the WhatsApp group</p>
            </div>
          </div>
        </div>

        {filteredPhotos.length === 0 ? (
          <div style={{ padding: "28px 16px", textAlign: "center", color: "#94a3b8", fontSize: 13 }}>
            No outlet photos captured yet. Use the form above to take your first outlet picture!
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: 14 }}>
            {filteredPhotos.map((p) => (
              <div
                key={p.id}
                style={{
                  border: "1px solid #e2e8f0",
                  borderRadius: 12,
                  overflow: "hidden",
                  background: "#ffffff",
                  display: "flex",
                  flexDirection: "column",
                }}
              >
                <div style={{ position: "relative", height: 155, background: "#f1f5f9" }}>
                  <img
                    src={p.resolvedUrl || p.photoUrl}
                    alt={p.outletName}
                    style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                  />
                  {p.sharedToWhatsappAt && (
                    <span
                      style={{
                        position: "absolute",
                        top: 8,
                        left: 8,
                        background: "#16a34a",
                        color: "#ffffff",
                        fontSize: 10.5,
                        fontWeight: 700,
                        padding: "3px 8px",
                        borderRadius: 999,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                      }}
                    >
                      <CheckCircle2 size={11} />
                      Shared
                    </span>
                  )}
                </div>

                <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: "#0f172a" }}>{p.outletName}</div>
                  <div style={{ fontSize: 11.5, color: "#64748b" }}>
                    {p.region || "All Regions"} • {new Date(p.createdAt).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}
                  </div>
                  {p.comment && (
                    <p style={{ margin: "4px 0 0", fontSize: 12.5, color: "#334155", lineHeight: 1.45, flex: 1 }}>
                      {p.comment}
                    </p>
                  )}

                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
                    <button
                      type="button"
                      disabled={sharingId === p.id}
                      onClick={() => void handleShareExisting(p)}
                      style={{
                        flex: 1,
                        padding: "7px 10px",
                        borderRadius: 8,
                        border: "none",
                        background: "#16a34a",
                        color: "#ffffff",
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 6,
                      }}
                    >
                      {sharingId === p.id ? <Loader2 size={13} className="animate-spin" /> : <MessageCircle size={13} />}
                      <span>{p.sharedToWhatsappAt ? "Resend" : "Send to WhatsApp"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDeletePhoto(p.id)}
                      style={{
                        padding: "7px 9px",
                        borderRadius: 8,
                        border: "1px solid #e2e8f0",
                        background: "#ffffff",
                        color: "#dc2626",
                        cursor: "pointer",
                      }}
                      title="Delete photo"
                      aria-label="Delete photo"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── Row 3: External WhatsApp Numbers (TMM, NSM, HR & Admin) ── */}
      <ExternalWhatsAppContactsPanel compact />

      {/* ── Row 4: Outlets Directory Snapshot (Quick Check-In) ── */}
      <section style={cardStyle}>
        <div style={cardHeaderStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ ...iconBoxStyle, background: "#fffbeb", color: "#d97706" }}>
              <Store size={18} />
            </div>
            <div>
              <h2 style={cardTitleStyle}>All Outlets &amp; Regions</h2>
              <p style={cardSubStyle}>Quick access to check in to any outlet via Outlet Trade Visits</p>
            </div>
          </div>
          <Link to="/outlets" style={{ fontSize: 12.5, fontWeight: 700, color: "#7c3aed", textDecoration: "none" }}>
            Open Directory →
          </Link>
        </div>

        <div style={{ position: "relative", marginBottom: 10, maxWidth: 380 }}>
          <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
          <input
            type="text"
            value={outletSearch}
            onChange={(e) => setOutletSearch(e.target.value)}
            placeholder="Search outlets by name, region, or address..."
            style={{ ...inputStyle, paddingLeft: 32 }}
          />
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b", fontSize: 11.5, textTransform: "uppercase" }}>
                <th style={{ padding: "8px 10px" }}>Outlet</th>
                <th style={{ padding: "8px 10px" }}>Region</th>
                <th style={{ padding: "8px 10px" }}>Address</th>
                <th style={{ padding: "8px 10px", textAlign: "right" }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {paginatedOutlets.map((o) => (
                <tr key={o.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                  <td style={{ padding: "10px", fontWeight: 600, color: "#0f172a" }}>{o.name}</td>
                  <td style={{ padding: "10px", color: "#475569" }}>{getOutletRegionLabel(o)}</td>
                  <td style={{ padding: "10px", color: "#64748b", maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {o.address || "—"}
                  </td>
                  <td style={{ padding: "10px", textAlign: "right" }}>
                    <button
                      type="button"
                      onClick={() => navigate(`/visits/check-in?outletId=${encodeURIComponent(o.id)}`)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        padding: "6px 10px",
                        borderRadius: 7,
                        border: "none",
                        background: "#f5f3ff",
                        color: "#6d28d9",
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      <MapPinPlus size={13} />
                      <span>Check In</span>
                    </button>
                  </td>
                </tr>
              ))}
              {filteredOutlets.length === 0 && (
                <tr>
                  <td colSpan={4} style={{ padding: 20, textAlign: "center", color: "#94a3b8" }}>
                    No outlets match your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        {filteredOutlets.length > 0 && (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              paddingTop: 14,
              marginTop: 4,
              borderTop: "1px solid #f1f5f9",
              fontSize: 12.5,
              color: "#64748b",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span>
                Showing <strong style={{ color: "#0f172a" }}>{outletStartIdx + 1}</strong>–
                <strong style={{ color: "#0f172a" }}>
                  {Math.min(outletStartIdx + outletPageSize, filteredOutlets.length)}
                </strong>{" "}
                of <strong style={{ color: "#0f172a" }}>{filteredOutlets.length}</strong> outlets
              </span>
              <select
                value={outletPageSize}
                onChange={(e) => setOutletPageSize(Number(e.target.value))}
                aria-label="Outlets per page"
                style={{
                  padding: "4px 8px",
                  borderRadius: 7,
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  fontSize: 12,
                  color: "#334155",
                  fontWeight: 600,
                }}
              >
                <option value={12}>12 / page</option>
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
              </select>
            </div>

            {totalOutletPages > 1 && (
              <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
                <button
                  type="button"
                  disabled={safeOutletPage <= 1}
                  onClick={() => setOutletPage((p) => Math.max(1, p - 1))}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "6px 10px",
                    borderRadius: 7,
                    border: "1px solid #e2e8f0",
                    background: safeOutletPage <= 1 ? "#f8fafc" : "#ffffff",
                    color: safeOutletPage <= 1 ? "#94a3b8" : "#334155",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: safeOutletPage <= 1 ? "not-allowed" : "pointer",
                  }}
                >
                  <ChevronLeft size={14} />
                  <span>Prev</span>
                </button>

                {visiblePageNumbers.map((item, idx) =>
                  item === "ellipsis" ? (
                    <span key={`el-${idx}`} style={{ padding: "0 4px", color: "#94a3b8" }}>
                      …
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setOutletPage(item)}
                      style={{
                        minWidth: 30,
                        height: 30,
                        padding: "0 8px",
                        borderRadius: 7,
                        border: item === safeOutletPage ? "none" : "1px solid #e2e8f0",
                        background: item === safeOutletPage ? "#7c3aed" : "#ffffff",
                        color: item === safeOutletPage ? "#ffffff" : "#334155",
                        fontSize: 12,
                        fontWeight: item === safeOutletPage ? 700 : 600,
                        cursor: "pointer",
                      }}
                      aria-current={item === safeOutletPage ? "page" : undefined}
                    >
                      {item}
                    </button>
                  )
                )}

                <button
                  type="button"
                  disabled={safeOutletPage >= totalOutletPages}
                  onClick={() => setOutletPage((p) => Math.min(totalOutletPages, p + 1))}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "6px 10px",
                    borderRadius: 7,
                    border: "1px solid #e2e8f0",
                    background: safeOutletPage >= totalOutletPages ? "#f8fafc" : "#ffffff",
                    color: safeOutletPage >= totalOutletPages ? "#94a3b8" : "#334155",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: safeOutletPage >= totalOutletPages ? "not-allowed" : "pointer",
                  }}
                >
                  <span>Next</span>
                  <ChevronRight size={14} />
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* ── WhatsApp Group Settings Modal ── */}
      {waModalOpen && (
        <div
          onClick={() => setWaModalOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            zIndex: 999,
          }}
        >
          <form
            onSubmit={handleSaveWhatsAppSettings}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 440,
              background: "#ffffff",
              borderRadius: 16,
              padding: 24,
              boxShadow: "0 20px 50px rgba(15, 23, 42, 0.25)",
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Settings2 size={18} style={{ color: "#16a34a" }} />
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: "#0f172a" }}>
                  Company WhatsApp Group
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setWaModalOpen(false)}
                style={{ background: "none", border: "none", cursor: "pointer", color: "#64748b" }}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ margin: 0, fontSize: 12.5, color: "#64748b", lineHeight: 1.45 }}>
              Paste your company WhatsApp group invite link so outlet pictures and comments open directly to the right group.
            </p>

            <div>
              <label style={labelStyle} htmlFor="wa-group-name">
                Group Name
              </label>
              <input
                id="wa-group-name"
                type="text"
                value={waGroupName}
                onChange={(e) => setWaGroupName(e.target.value)}
                placeholder="PenEdge Trade Marketing Group"
                style={inputStyle}
              />
            </div>

            <div>
              <label style={labelStyle} htmlFor="wa-group-url">
                WhatsApp Group Invite URL
              </label>
              <input
                id="wa-group-url"
                type="url"
                value={waGroupUrl}
                onChange={(e) => setWaGroupUrl(e.target.value)}
                placeholder="https://chat.whatsapp.com/..."
                style={inputStyle}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 6 }}>
              <button
                type="button"
                onClick={() => setWaModalOpen(false)}
                style={{
                  padding: "9px 14px",
                  borderRadius: 8,
                  border: "1px solid #cbd5e1",
                  background: "#fff",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingWa}
                style={{
                  padding: "9px 16px",
                  borderRadius: 8,
                  border: "none",
                  background: "#16a34a",
                  color: "#fff",
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                {savingWa && <Loader2 size={14} className="animate-spin" />}
                <span>Save Group Link</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function TmmDashboardSkeleton() {
  return (
    <div
      style={{ display: "flex", flexDirection: "column", gap: 20, paddingBottom: 32 }}
      aria-busy="true"
      aria-label="Loading Trade Marketing Dashboard"
    >
      {/* Header Banner Skeleton */}
      <div
        style={{
          background: "linear-gradient(135deg, #4c1d95 0%, #6d28d9 55%, #065f46 100%)",
          borderRadius: 16,
          padding: "22px 24px",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          opacity: 0.85,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: "1 1 260px" }}>
          <Skeleton width={190} height={22} borderRadius={999} style={{ background: "rgba(255,255,255,0.22)" }} />
          <Skeleton width="62%" height={28} borderRadius={8} style={{ background: "rgba(255,255,255,0.28)" }} />
          <Skeleton width="80%" height={15} borderRadius={6} style={{ background: "rgba(255,255,255,0.18)" }} />
        </div>
      </div>

      {/* Region Filter Bar Skeleton */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Skeleton width={85} height={16} borderRadius={5} />
          <Skeleton width={170} height={34} borderRadius={8} />
        </div>
        <Skeleton width={210} height={18} borderRadius={6} />
      </div>

      {/* 4 KPI Cards Skeleton */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14 }}>
        {Array.from({ length: 4 }).map((_, idx) => (
          <div key={idx} style={cardStyle}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1 }}>
                <Skeleton width="58%" height={13} borderRadius={5} />
                <Skeleton width="42%" height={28} borderRadius={7} />
                <Skeleton width="72%" height={12} borderRadius={4} />
              </div>
              <Skeleton width={38} height={38} borderRadius={10} />
            </div>
          </div>
        ))}
      </div>

      {/* Row 1: Photo Capture + Live BA Monitor Skeleton */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 18 }}>
        {/* Photo Capture Card Skeleton */}
        <section style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
            <Skeleton width={38} height={38} borderRadius={10} />
            <div style={{ display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
              <Skeleton width="56%" height={16} borderRadius={5} />
              <Skeleton width="78%" height={12} borderRadius={4} />
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <Skeleton width="100%" height={38} borderRadius={8} />
            <Skeleton width="100%" height={116} borderRadius={10} />
            <Skeleton width="100%" height={76} borderRadius={8} />
            <div style={{ display: "flex", gap: 10 }}>
              <Skeleton width="40%" height={38} borderRadius={10} />
              <Skeleton width="60%" height={38} borderRadius={10} />
            </div>
          </div>
        </section>

        {/* Live BA Monitor Card Skeleton */}
        <section style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1 }}>
              <Skeleton width={38} height={38} borderRadius={10} />
              <div style={{ display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
                <Skeleton width="54%" height={16} borderRadius={5} />
                <Skeleton width="70%" height={12} borderRadius={4} />
              </div>
            </div>
            <Skeleton width={82} height={14} borderRadius={5} />
          </div>
          <Skeleton width="100%" height={36} borderRadius={8} style={{ marginBottom: 10 }} />
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  padding: "10px 12px",
                  borderRadius: 10,
                  border: "1px solid #f1f5f9",
                  background: "#f8fafc",
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
                  <Skeleton width="48%" height={14} borderRadius={5} />
                  <Skeleton width="65%" height={11} borderRadius={4} />
                </div>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 5 }}>
                  <Skeleton width={68} height={14} borderRadius={5} />
                  <Skeleton width={92} height={11} borderRadius={4} />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Row 2: Outlet Photo Reports Gallery Skeleton */}
      <section style={cardStyle}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
          <Skeleton width={38} height={38} borderRadius={10} />
          <div style={{ display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
            <Skeleton width={190} height={16} borderRadius={5} />
            <Skeleton width={290} height={12} borderRadius={4} />
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: 14 }}>
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} style={{ border: "1px solid #e2e8f0", borderRadius: 12, overflow: "hidden" }}>
              <Skeleton width="100%" height={155} borderRadius={0} />
              <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                <Skeleton width="65%" height={14} borderRadius={5} />
                <Skeleton width="85%" height={11} borderRadius={4} />
                <Skeleton width="100%" height={30} borderRadius={8} />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Row 3: Outlets Table Skeleton */}
      <section style={cardStyle}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1 }}>
            <Skeleton width={38} height={38} borderRadius={10} />
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <Skeleton width={180} height={16} borderRadius={5} />
              <Skeleton width={260} height={12} borderRadius={4} />
            </div>
          </div>
          <Skeleton width={110} height={14} borderRadius={5} />
        </div>
        <Skeleton width="100%" height={36} borderRadius={8} style={{ maxWidth: 380, marginBottom: 12 }} />
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {Array.from({ length: 4 }).map((_, idx) => (
            <Skeleton key={idx} width="100%" height={40} borderRadius={8} />
          ))}
        </div>
      </section>
    </div>
  );
}

function KpiCard({
  label,
  value,
  subtitle,
  icon,
  accentBg,
}: {
  label: string;
  value: string | number;
  subtitle: string;
  icon: React.ReactNode;
  accentBg: string;
}) {
  return (
    <div style={cardStyle}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
        <div>
          <div style={{ fontSize: 12, fontWeight: 600, color: "#64748b" }}>{label}</div>
          <div style={{ fontSize: 24, fontWeight: 800, color: "#0f172a", marginTop: 4, letterSpacing: "-0.02em" }}>
            {value}
          </div>
          <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 4 }}>{subtitle}</div>
        </div>
        <div style={{ ...iconBoxStyle, background: accentBg }}>{icon}</div>
      </div>
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  background: "#ffffff",
  border: "1px solid #e2e8f0",
  borderRadius: 14,
  padding: "18px 20px",
  boxShadow: "0 2px 10px rgba(15, 23, 42, 0.04)",
};

const cardHeaderStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "space-between",
  gap: 12,
  marginBottom: 14,
  flexWrap: "wrap",
};

const cardTitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 15.5,
  fontWeight: 800,
  color: "#0f172a",
};

const cardSubStyle: React.CSSProperties = {
  margin: "2px 0 0",
  fontSize: 12,
  color: "#64748b",
};

const iconBoxStyle: React.CSSProperties = {
  width: 38,
  height: 38,
  borderRadius: 10,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
};

const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: 12,
  fontWeight: 600,
  color: "#334155",
  marginBottom: 5,
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "9px 11px",
  borderRadius: 8,
  border: "1px solid #cbd5e1",
  background: "#ffffff",
  fontSize: 13,
  color: "#0f172a",
  boxSizing: "border-box",
};
