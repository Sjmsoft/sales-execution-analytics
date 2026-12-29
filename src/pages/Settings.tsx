import { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";

import {
  User,
  Lock,
  Bell,
  Palette,
  Globe,
  Shield,
  Check,
  CheckCheck,
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  Trash2,
  X,
  Users,
  Wine,
  ShieldCheck,
  MapPin,
  Building2,
  CreditCard,
  CheckCircle2,
  Compass,
  MessageSquare,
  Sun,
  Moon,
  Monitor,
  RotateCcw,
  Sparkles,
  Sliders,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  LogOut,
  KeyRound,
  Mail,
  RefreshCw,
  Copy,
  History,
  Fingerprint,
  CalendarDays,
} from "lucide-react";
import {
  isBiometricSupported,
  detectDeviceFriendlyName,
  getBiometricCredentialsForEmail,
  registerBiometricLogin,
  removeBiometricCredential,
  type EnrolledBiometricCredential,
} from "../services/biometricAuthService";
import { useAppearance, THEME_COLOR_OPTIONS } from "../hooks/useAppearance";
import { useAuth } from "../context/AuthContext";
import { isAdminRole } from "../services/dataScopeService";
import { supabase } from "../lib/supabase";
import {
  sendPasswordResetEmail,
  getPasswordResetRecord,
  changeUserPassword,
  verifyCurrentUserPassword,
} from "../services/userManagementService";
import { UserManagementSection } from "./settings/UserManagementSection";
import { DrinksAndProductsSection } from "./settings/DrinksAndProductsSection";
import { PricingHistorySection } from "./settings/PricingHistorySection";
import { RoleManagementSection } from "./settings/RoleManagementSection";
import { RegionsSection } from "./settings/RegionsSection";
import { OutletTypesSection } from "./settings/OutletTypesSection";
import { PaymentMethodsSection } from "./settings/PaymentMethodsSection";
import { VisitOutcomesSection } from "./settings/VisitOutcomesSection";
import { GeofencingSection } from "./settings/GeofencingSection";
import { CommunicationsSection } from "./settings/CommunicationsSection";
import { BrevoEmailSection } from "./settings/BrevoEmailSection";
import { CompanyDetailsSection } from "./settings/CompanyDetailsSection";
import { WorkSchedulesSection } from "./settings/WorkSchedulesSection";
import { canManageWorkSchedules } from "../services/workScheduleService";
import { SettingsSkeleton } from "../components/ui/Skeleton";
import {
  getNotifications,
  getUnreadNotificationsCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  clearNotification,
  clearAllNotifications,
  subscribeNotifications,
  type NotificationItem,
} from "../services/notificationService";

/* ─── Types ─────────────────────────────────────── */

type TabId =
  | "profile"
  | "security"
  | "notifications"
  | "appearance"
  | "regional"
  | "privacy"
  | "drinksAndProducts"
  | "pricingHistory"
  | "users"
  | "roles"
  | "regions"
  | "outletTypes"
  | "paymentMethods"
  | "visitOutcomes"
  | "geofencing"
  | "communications"
  | "brevoEmail"
  | "companyDetails"
  | "workSchedules";

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

/* ─── Sub-components ─────────────────────────────── */

function Toggle({
  id,
  checked,
  onChange,
}: {
  id: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      id={id}
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`settings-toggle${checked ? " settings-toggle--on" : ""}`}
      type="button"
    >
      <span className="settings-toggle-thumb" />
    </button>
  );
}

const TAB_LABELS: Record<TabId, string> = {
  profile: "Profile",
  security: "Security",
  notifications: "Notifications",
  appearance: "Appearance",
  regional: "Regional & Language",
  privacy: "Privacy & Security",
  drinksAndProducts: "Drinks & Products",
  pricingHistory: "Pricing History",
  outletTypes: "Outlet Types",
  paymentMethods: "Payment Methods",
  visitOutcomes: "Visit Outcomes",
  regions: "Regions",
  geofencing: "Geofencing & Integrations",
  communications: "Communications & Calls",
  brevoEmail: "Brevo Email (Invoices)",
  users: "User Management",
  roles: "Role Management",
  companyDetails: "Company Details",
  workSchedules: "Work Schedules",
};

function SubnavButton({
  id,
  icon: Icon,
  label,
  active,
  collapsed = false,
  onClick,
}: {
  id: TabId;
  icon: React.ElementType;
  label: string;
  active: boolean;
  collapsed?: boolean;
  onClick: (id: TabId) => void;
}) {
  return (
    <button
      onClick={() => onClick(id)}
      className={`settings-tab${active ? " settings-tab--active" : ""}${collapsed ? " settings-tab--collapsed" : ""}`}
      type="button"
      title={label}
      aria-label={label}
    >
      <Icon size={16} aria-hidden="true" className="settings-tab-icon" />
      {!collapsed && <span>{label}</span>}
      {collapsed && active && <span className="settings-tab-active-dot" />}
    </button>
  );
}

function SettingRow({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="settings-row">
      <div className="settings-row-text">
        <span className="settings-row-label">{label}</span>
        {description && (
          <span className="settings-row-desc">{description}</span>
        )}
      </div>
      <div className="settings-row-control">{children}</div>
    </div>
  );
}


function SaveBar({
  state,
  dirty = false,
  saveLabel = "Save changes",
  onSave,
  onReset,
}: {
  state: SaveState;
  dirty?: boolean;
  saveLabel?: string;
  onSave: () => void;
  onReset: () => void;
}) {
  const isActionable = dirty || state === "dirty" || state === "saving" || state === "error";

  return (
    <div className="settings-savebar" style={{ marginTop: "1.25rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {state === "error" && (
          <span className="settings-savebar-error">
            <AlertCircle size={15} /> Something went wrong. Try again.
          </span>
        )}
        {state === "saved" && (
          <span className="settings-savebar-ok">
            <Check size={15} /> Saved successfully.
          </span>
        )}
        {state !== "error" && state !== "saved" && (
          <span style={{ fontSize: "0.8rem", color: isActionable ? "#0f766e" : "#64748b", fontWeight: isActionable ? 600 : 400 }}>
            {isActionable ? "You have unsaved changes." : "All changes are up to date."}
          </span>
        )}
      </div>
      <div className="settings-savebar-actions" style={{ marginLeft: "auto" }}>
        <button
          type="button"
          className="btn-ghost-sm"
          onClick={onReset}
          disabled={!isActionable || state === "saving"}
        >
          Discard
        </button>
        <button
          type="button"
          className="btn-primary-sm"
          onClick={onSave}
          disabled={!isActionable || state === "saving"}
        >
          {state === "saving" ? (
            <>
              <Loader2 size={14} className="spin" /> Saving…
            </>
          ) : (
            saveLabel
          )}
        </button>
      </div>
    </div>
  );
}

/* ─── Main Page ───────────────────────────────────── */

export default function Settings() {
  const { user, staff, role, loading: authLoading, refreshStaff, signOut } = useAuth();
  const isAdmin = isAdminRole(staff, role);
  const canManageSchedules = canManageWorkSchedules(staff, role);

  const [searchParams, setSearchParams] = useSearchParams();
  const rawParamTab = searchParams.get("tab");
  const accountTabs: TabId[] = ["profile", "security", "notifications", "appearance", "regional", "privacy"];

  const isTabAllowed = (tab: TabId): boolean => {
    if (accountTabs.includes(tab)) return true;
    if (tab === "workSchedules") return canManageSchedules;
    return isAdmin;
  };

  const initialTab: TabId =
    rawParamTab === "drinkCategories" || rawParamTab === "productPricing"
      ? isAdmin
        ? "drinksAndProducts"
        : "security"
      : rawParamTab && rawParamTab in TAB_LABELS
      ? !isTabAllowed(rawParamTab as TabId)
        ? "security"
        : (rawParamTab as TabId)
      : "profile";

  /* tab state */
  const [activeTab, setActiveTabState] = useState<TabId>(initialTab);

  // Sync activeTab when URL query param ?tab=... changes
  useEffect(() => {
    const paramTab = searchParams.get("tab");
    if (paramTab === "drinkCategories" || paramTab === "productPricing") {
      setActiveTabState(isAdmin ? "drinksAndProducts" : "security");
      return;
    }
    if (paramTab && paramTab in TAB_LABELS) {
      const targetTab = !isTabAllowed(paramTab as TabId) ? "security" : (paramTab as TabId);
      if (targetTab !== activeTab) {
        setActiveTabState(targetTab);
      }
    }
  }, [searchParams, activeTab, isAdmin, canManageSchedules]);

  const setActiveTab = (tab: TabId) => {
    setActiveTabState(tab);
    setSearchParams({ tab }, { replace: true });
    if (typeof window !== "undefined" && window.innerWidth <= 900) {
      setMenuSidebarCollapsed(true);
    }
  };

  /* settings menu sidebar collapse state */
  const [menuSidebarCollapsed, setMenuSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("settings_menu_collapsed") === "true";
    } catch {
      return false;
    }
  });

  const toggleMenuSidebar = () => {
    setMenuSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("settings_menu_collapsed", String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  /* settings menu groups collapse state */
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem("settings_collapsed_groups");
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups((prev) => {
      const next = { ...prev, [groupId]: !prev[groupId] };
      try {
        localStorage.setItem("settings_collapsed_groups", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    const group1 = ["profile", "security", "notifications", "appearance", "regional", "privacy"];
    const group2 = ["drinksAndProducts", "pricingHistory", "outletTypes", "paymentMethods", "visitOutcomes", "regions"];
    const group3 = ["geofencing", "communications", "brevoEmail"];
    const group4 = ["users", "roles"];

    if (group1.includes(activeTab) && collapsedGroups.account) {
      setCollapsedGroups((prev) => ({ ...prev, account: false }));
    } else if (group2.includes(activeTab) && collapsedGroups.catalog) {
      setCollapsedGroups((prev) => ({ ...prev, catalog: false }));
    } else if (group3.includes(activeTab) && collapsedGroups.integrations) {
      setCollapsedGroups((prev) => ({ ...prev, integrations: false }));
    } else if (group4.includes(activeTab) && collapsedGroups.admin) {
      setCollapsedGroups((prev) => ({ ...prev, admin: false }));
    }
  }, [activeTab]);

  /* ── Profile section ── */
  const [profileName, setProfileName] = useState(staff?.name ?? "");
  const [profilePhone, setProfilePhone] = useState(staff?.phone ?? "");
  const [profileEmail, setProfileEmail] = useState(
    user?.email ?? ""
  );
  const [profileSave, setProfileSave] = useState<SaveState>("idle");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync form fields when auth data loads
    setProfileName(staff?.name ?? "");
    setProfilePhone(staff?.phone ?? "");
    setProfileEmail(user?.email ?? "");
  }, [staff, user]);

  const isProfileDirty =
    profileName.trim() !== (staff?.name ?? "").trim() ||
    (profilePhone ?? "").trim() !== (staff?.phone ?? "").trim() ||
    profileEmail.trim() !== (user?.email ?? "").trim();

  async function saveProfile() {
    setProfileSave("saving");
    try {
      if (staff?.id) {
        const { error: staffErr } = await supabase
          .from("staff")
          .update({
            name: profileName.trim() || staff.name,
            phone: profilePhone.trim() || null,
            email: profileEmail.trim() || staff.email,
          })
          .eq("id", staff.id);
        if (staffErr) {
          console.warn("Staff update notice:", staffErr);
        }
      }
      if (user && profileEmail.trim() && profileEmail.trim() !== user.email) {
        await supabase.auth.updateUser({ email: profileEmail.trim() });
      }
      await refreshStaff();
      setProfileSave("saved");
      setTimeout(() => setProfileSave("idle"), 3000);
    } catch {
      setProfileSave("error");
    }
  }

  /* ── Security section ── */
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [securitySave, setSecuritySave] = useState<SaveState>("idle");
  const [pwError, setPwError] = useState("");
  const [copiedSuggestedPw, setCopiedSuggestedPw] = useState(false);
  const [resetEmailStatus, setResetEmailStatus] = useState<{ type: "ok" | "err"; msg: string } | null>(null);
  const [sendingResetEmail, setSendingResetEmail] = useState(false);
  const [pwResetRecord, setPwResetRecord] = useState(() => getPasswordResetRecord(user?.email));

  // Biometric / Fingerprint Login state
  const [bioSupported, setBioSupported] = useState(false);
  const [bioCredentials, setBioCredentials] = useState<EnrolledBiometricCredential[]>([]);
  const [bioDeviceName, setBioDeviceName] = useState(() => detectDeviceFriendlyName());
  const [bioAuthPassword, setBioAuthPassword] = useState("");
  const [bioEnrolling, setBioEnrolling] = useState(false);
  const [bioStatus, setBioStatus] = useState<{ type: "ok" | "err"; msg: string } | null>(null);

  useEffect(() => {
    setPwResetRecord(getPasswordResetRecord(user?.email));
    const targetEmail = user?.email || staff?.email;
    setBioCredentials(getBiometricCredentialsForEmail(targetEmail));
    void isBiometricSupported().then(setBioSupported);
  }, [user?.email, staff?.email]);

  async function handleEnrollFingerprint() {
    const targetEmail = user?.email || staff?.email || "";
    setBioStatus(null);
    if (!bioAuthPassword) {
      setBioStatus({
        type: "err",
        msg: "Enter your current password once to authorize fingerprint login on this device.",
      });
      return;
    }
    setBioEnrolling(true);
    try {
      const res = await registerBiometricLogin({
        email: targetEmail,
        staffName: staff?.name || targetEmail,
        passwordForVault: bioAuthPassword,
        friendlyName: bioDeviceName,
      });
      if (res.success) {
        setBioAuthPassword("");
        setBioCredentials(getBiometricCredentialsForEmail(targetEmail));
        setBioStatus({ type: "ok", msg: res.message });
      } else {
        setBioStatus({ type: "err", msg: res.message });
      }
    } finally {
      setBioEnrolling(false);
    }
  }

  function handleRemoveFingerprint(credId: string) {
    removeBiometricCredential(credId);
    const targetEmail = user?.email || staff?.email;
    setBioCredentials(getBiometricCredentialsForEmail(targetEmail));
    setBioStatus({
      type: "ok",
      msg: "Fingerprint login removed from this device.",
    });
  }

  const isSecurityDirty = Boolean(currentPw || newPw || confirmPw);

  function generateStrongUserPassword() {
    const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    const lower = "abcdefghijkmnopqrstuvwxyz";
    const nums = "23456789";
    const syms = "!@#$%&*";
    let generated =
      "Pen" +
      upper.charAt(Math.floor(Math.random() * upper.length)) +
      lower.charAt(Math.floor(Math.random() * lower.length));
    for (let i = 0; i < 4; i++) {
      generated += nums.charAt(Math.floor(Math.random() * nums.length));
    }
    generated += syms.charAt(Math.floor(Math.random() * syms.length));
    setNewPw(generated);
    setConfirmPw(generated);
    setShowNewPw(true);
    setShowConfirmPw(true);
    setPwError("");
  }

  async function handleSendSelfResetEmail() {
    const targetEmail = user?.email || staff?.email;
    if (!targetEmail) {
      setResetEmailStatus({ type: "err", msg: "No email address found on your account." });
      return;
    }
    setSendingResetEmail(true);
    setResetEmailStatus(null);
    try {
      const res = await sendPasswordResetEmail(targetEmail);
      if (res.success) {
        setResetEmailStatus({
          type: "ok",
          msg: `Password reset link sent to ${targetEmail}. Check your email inbox or spam folder.`,
        });
      } else {
        setResetEmailStatus({ type: "err", msg: res.message });
      }
    } catch (err: any) {
      setResetEmailStatus({ type: "err", msg: err?.message || "Could not send reset email." });
    } finally {
      setSendingResetEmail(false);
    }
  }

  async function savePassword() {
    setPwError("");
    if (!newPw || newPw.trim().length < 8) {
      setPwError("New password must be at least 8 characters.");
      return;
    }
    if (newPw !== confirmPw) {
      setPwError("New password and confirmation do not match.");
      return;
    }
    const targetEmail = user?.email || staff?.email;
    if (!targetEmail) {
      setPwError("Could not determine your staff email address.");
      return;
    }

    setSecuritySave("saving");
    try {
      const res = await changeUserPassword({
        email: targetEmail,
        newPassword: newPw,
        currentPassword: currentPw.trim() ? currentPw : undefined,
        userId: staff?.id,
      });

      if (!res.success) {
        setPwError(res.message);
        setSecuritySave("error");
        return;
      }

      setPwResetRecord(getPasswordResetRecord(targetEmail));
      await refreshStaff();
      setCurrentPw("");
      setNewPw("");
      setConfirmPw("");
      setSecuritySave("saved");
      setTimeout(() => setSecuritySave("idle"), 3500);
    } catch (err: any) {
      setPwError(err?.message || "Failed to update password.");
      setSecuritySave("error");
    }
  }

  /* ── Notifications section ── */
  const [notifSaleAlert, setNotifSaleAlert] = useState<boolean>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("sea_notif_prefs_v1") || "{}");
      return saved.notifSaleAlert ?? true;
    } catch {
      return true;
    }
  });
  const [notifTargetAlert, setNotifTargetAlert] = useState<boolean>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("sea_notif_prefs_v1") || "{}");
      return saved.notifTargetAlert ?? true;
    } catch {
      return true;
    }
  });
  const [notifWeeklyReport, setNotifWeeklyReport] = useState<boolean>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("sea_notif_prefs_v1") || "{}");
      return saved.notifWeeklyReport ?? false;
    } catch {
      return false;
    }
  });
  const [notifSystemUpdate, setNotifSystemUpdate] = useState<boolean>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("sea_notif_prefs_v1") || "{}");
      return saved.notifSystemUpdate ?? true;
    } catch {
      return true;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        "sea_notif_prefs_v1",
        JSON.stringify({
          notifSaleAlert,
          notifTargetAlert,
          notifWeeklyReport,
          notifSystemUpdate,
        })
      );
    } catch {
      // ignore storage errors
    }
  }, [notifSaleAlert, notifTargetAlert, notifWeeklyReport, notifSystemUpdate]);

  const [settingsNotifs, setSettingsNotifs] = useState<NotificationItem[]>(() => getNotifications());
  const [settingsUnreadCount, setSettingsUnreadCount] = useState<number>(() => getUnreadNotificationsCount());

  useEffect(() => {
    const unsub = subscribeNotifications((items) => {
      setSettingsNotifs(items);
      setSettingsUnreadCount(items.filter((n) => !n.isRead).length);
    });
    return () => unsub();
  }, []);

  /* ── Appearance section ── */
  const {
    colorScheme,
    setColorScheme,
    themeColor,
    setThemeColor,
    compactMode,
    setCompactMode,
    sidebarCollapsed,
    setSidebarCollapsed,
    resolvedTheme,
    resetToDefaults,
  } = useAppearance();

  /* ── Regional section ── */
  const defaultTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Lagos";
  const [currency, setCurrency] = useState<string>(() => {
    try {
      return JSON.parse(localStorage.getItem("sea_regional_prefs_v1") || "{}").currency || "NGN";
    } catch {
      return "NGN";
    }
  });
  const [dateFormat, setDateFormat] = useState<string>(() => {
    try {
      return JSON.parse(localStorage.getItem("sea_regional_prefs_v1") || "{}").dateFormat || "DD/MM/YYYY";
    } catch {
      return "DD/MM/YYYY";
    }
  });
  const [timezone, setTimezone] = useState<string>(() => {
    try {
      return JSON.parse(localStorage.getItem("sea_regional_prefs_v1") || "{}").timezone || defaultTz;
    } catch {
      return defaultTz;
    }
  });
  const [regionalSave, setRegionalSave] = useState<SaveState>("idle");

  function saveRegionalPreferences() {
    setRegionalSave("saving");
    try {
      localStorage.setItem(
        "sea_regional_prefs_v1",
        JSON.stringify({ currency, dateFormat, timezone })
      );
      setRegionalSave("saved");
      setTimeout(() => setRegionalSave("idle"), 3000);
    } catch {
      setRegionalSave("error");
    }
  }

  /* ── Privacy section ── */
  const [shareAnalytics, setShareAnalytics] = useState<boolean>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("sea_privacy_prefs_v1") || "{}");
      return saved.shareAnalytics ?? true;
    } catch {
      return true;
    }
  });
  const [sessionTimeout, setSessionTimeout] = useState<string>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("sea_privacy_prefs_v1") || "{}");
      return saved.sessionTimeout ?? "60";
    } catch {
      return "60";
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        "sea_privacy_prefs_v1",
        JSON.stringify({ shareAnalytics, sessionTimeout })
      );
    } catch {
      // ignore
    }
  }, [shareAnalytics, sessionTimeout]);

  /* ── Admin Password Security Gate for Integrations & Tracking ── */
  const INTEGRATIONS_UNLOCK_KEY = "penedge_integrations_unlocked_v1";
  const INTEGRATIONS_UNLOCK_TTL_MS = 15 * 60 * 1000; // 15-minute secure vault window
  const integrationTabs: TabId[] = ["brevoEmail", "geofencing", "communications"];

  const [integrationsUnlocked, setIntegrationsUnlocked] = useState<boolean>(() => {
    try {
      const raw = sessionStorage.getItem(INTEGRATIONS_UNLOCK_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      return (
        parsed?.unlocked === true &&
        typeof parsed?.expiresAt === "number" &&
        Date.now() < parsed.expiresAt
      );
    } catch {
      return false;
    }
  });
  const [vaultPassword, setVaultPassword] = useState("");
  const [showVaultPassword, setShowVaultPassword] = useState(false);
  const [vaultVerifying, setVaultVerifying] = useState(false);
  const [vaultError, setVaultError] = useState("");

  async function handleUnlockIntegrations(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setVaultError("");
    if (!isAdmin) {
      setVaultError("Restricted: Only Administrator accounts are authorized to access Integrations & Tracking.");
      return;
    }
    const adminEmail = user?.email || staff?.email || "";
    if (!adminEmail) {
      setVaultError("Unable to verify administrator email address.");
      return;
    }
    if (!vaultPassword.trim()) {
      setVaultError("Please enter your administrator password to unlock this section.");
      return;
    }

    setVaultVerifying(true);
    try {
      const res = await verifyCurrentUserPassword(adminEmail, vaultPassword);
      if (!res.success) {
        setVaultError(res.message);
        return;
      }
      const expiresAt = Date.now() + INTEGRATIONS_UNLOCK_TTL_MS;
      try {
        sessionStorage.setItem(
          INTEGRATIONS_UNLOCK_KEY,
          JSON.stringify({ unlocked: true, email: adminEmail, expiresAt })
        );
      } catch {}
      setVaultPassword("");
      setShowVaultPassword(false);
      setIntegrationsUnlocked(true);
    } finally {
      setVaultVerifying(false);
    }
  }

  function handleLockIntegrations() {
    try {
      sessionStorage.removeItem(INTEGRATIONS_UNLOCK_KEY);
    } catch {}
    setIntegrationsUnlocked(false);
    setVaultPassword("");
    setVaultError("");
  }

  if (authLoading) {
    return (
      <div className="settings-page">
        <SettingsSkeleton />
      </div>
    );
  }

  return (
    <div className="settings-page">
      {/* Page header */}
      <div className="settings-page-header">
        <div>
          <h1 className="settings-page-title">{isAdmin ? "Settings" : "Account & Security Settings"}</h1>
          <p className="settings-page-subtitle">
            {isAdmin
              ? "Manage your account preferences and application settings"
              : "Update your personal profile, change your password, and customize your workspace"}
          </p>
        </div>
      </div>

      {/* Executive Profile Card at top */}
      <div className="settings-profile-card">
        <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
          <div className="settings-profile-avatar">
            {(staff?.name ?? user?.email ?? "?")[0].toUpperCase()}
          </div>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <h3 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 700, color: "#ffffff" }}>
                {staff?.name ?? "User"}
              </h3>
              <span className="settings-role-badge">
                {staff?.user_roles?.name ?? "Staff"}
              </span>
            </div>
            <p style={{ margin: "4px 0 0 0", fontSize: "0.85rem", opacity: 0.9, color: "#e2e8f0" }}>
              {user?.email ?? "—"} &bull; {staff?.region ? `${staff.region} Region` : "National Level"}
            </p>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <span style={{ fontSize: "0.75rem", background: "rgba(255,255,255,0.14)", padding: "4px 10px", borderRadius: "12px", border: "1px solid rgba(255,255,255,0.2)" }}>
            ● System Active
          </span>
        </div>
      </div>

      {/* Main layout */}
      <div className={`settings-layout${menuSidebarCollapsed ? " settings-layout--collapsed" : ""}`}>
        <aside
          className={`settings-sidebar${menuSidebarCollapsed ? " settings-sidebar--collapsed" : ""}`}
          aria-label="Settings Navigation"
        >
          {/* Top Collapse/Expand Toggle Header */}
          <div
            className={`settings-sidebar-header${menuSidebarCollapsed ? " settings-sidebar-header--collapsed" : ""}`}
            onClick={menuSidebarCollapsed ? toggleMenuSidebar : undefined}
            style={{ cursor: menuSidebarCollapsed ? "pointer" : "default" }}
          >
            {!menuSidebarCollapsed ? (
              <div style={{ display: "flex", alignItems: "center", minWidth: 0 }}>
                <span className="settings-sidebar-header-title">Settings Navigation</span>
              </div>
            ) : (
              <span className="settings-sidebar-current-pill">
                {TAB_LABELS[activeTab]}
              </span>
            )}
            <button
              type="button"
              className="settings-sidebar-collapse-btn"
              onClick={(e) => {
                e.stopPropagation();
                toggleMenuSidebar();
              }}
              title={menuSidebarCollapsed ? "Expand settings menu" : "Collapse settings menu"}
              aria-label={menuSidebarCollapsed ? "Expand settings menu" : "Collapse settings menu"}
            >
              {menuSidebarCollapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
            </button>
          </div>

          {/* Group 1: My Account */}
          <div className="settings-sidebar-group">
            {!menuSidebarCollapsed ? (
              <button
                type="button"
                className="settings-sidebar-group-header"
                onClick={() => toggleGroup("account")}
                aria-expanded={!collapsedGroups.account}
              >
                <span className="settings-sidebar-group-title">My Account</span>
                <ChevronDown
                  size={14}
                  className={`settings-group-chevron${collapsedGroups.account ? " settings-group-chevron--collapsed" : ""}`}
                />
              </button>
            ) : (
              <div className="settings-sidebar-divider" title="My Account" />
            )}
            {(!collapsedGroups.account || menuSidebarCollapsed) && (
              <div className="settings-sidebar-group-items">
                <SubnavButton id="profile" icon={User} label="Profile" active={activeTab === "profile"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
                <SubnavButton id="security" icon={Lock} label="Security" active={activeTab === "security"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
                <SubnavButton id="notifications" icon={Bell} label="Notifications" active={activeTab === "notifications"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
                <SubnavButton id="appearance" icon={Palette} label="Appearance" active={activeTab === "appearance"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
                <SubnavButton id="regional" icon={Globe} label="Regional & Language" active={activeTab === "regional"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
                <SubnavButton id="privacy" icon={Shield} label="Privacy & Security" active={activeTab === "privacy"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
              </div>
            )}
          </div>

          {/* Group 2: Product Catalog (Admin only) */}
          {isAdmin && (
            <div className="settings-sidebar-group">
              {!menuSidebarCollapsed ? (
                <button
                  type="button"
                  className="settings-sidebar-group-header"
                  onClick={() => toggleGroup("catalog")}
                  aria-expanded={!collapsedGroups.catalog}
                >
                  <span className="settings-sidebar-group-title">Product Catalog & Regions</span>
                  <ChevronDown
                    size={14}
                    className={`settings-group-chevron${collapsedGroups.catalog ? " settings-group-chevron--collapsed" : ""}`}
                  />
                </button>
              ) : (
                <div className="settings-sidebar-divider" title="Product Catalog & Regions" />
              )}
              {(!collapsedGroups.catalog || menuSidebarCollapsed) && (
                <div className="settings-sidebar-group-items">
                  <SubnavButton id="drinksAndProducts" icon={Wine} label="Drinks & Products" active={activeTab === "drinksAndProducts"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
                  <SubnavButton id="pricingHistory" icon={History} label="Pricing History" active={activeTab === "pricingHistory"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
                  <SubnavButton id="outletTypes" icon={Building2} label="Outlet Types" active={activeTab === "outletTypes"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
                  <SubnavButton id="paymentMethods" icon={CreditCard} label="Payment Methods" active={activeTab === "paymentMethods"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
                  <SubnavButton id="visitOutcomes" icon={CheckCircle2} label="Visit Outcomes" active={activeTab === "visitOutcomes"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
                  <SubnavButton id="regions" icon={MapPin} label="Regions" active={activeTab === "regions"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
                </div>
              )}
            </div>
          )}

          {/* Group 3: Integrations & Field Tracking (Admin only) */}
          {isAdmin && (
            <div className="settings-sidebar-group">
              {!menuSidebarCollapsed ? (
                <button
                  type="button"
                  className="settings-sidebar-group-header"
                  onClick={() => toggleGroup("integrations")}
                  aria-expanded={!collapsedGroups.integrations}
                >
                  <span className="settings-sidebar-group-title">Integrations & Tracking</span>
                  <ChevronDown
                    size={14}
                    className={`settings-group-chevron${collapsedGroups.integrations ? " settings-group-chevron--collapsed" : ""}`}
                  />
                </button>
              ) : (
                <div className="settings-sidebar-divider" title="Integrations & Tracking" />
              )}
              {(!collapsedGroups.integrations || menuSidebarCollapsed) && (
                <div className="settings-sidebar-group-items">
                  <SubnavButton id="brevoEmail" icon={Mail} label="Brevo Email (Invoices)" active={activeTab === "brevoEmail"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
                  <SubnavButton id="geofencing" icon={Compass} label="Geofencing & Integrations" active={activeTab === "geofencing"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
                  <SubnavButton id="communications" icon={MessageSquare} label="Communications & Calls" active={activeTab === "communications"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
                </div>
              )}
            </div>
          )}

          {/* Group 4: Administration & Workforce */}
          {(isAdmin || canManageSchedules) && (
            <div className="settings-sidebar-group">
              {!menuSidebarCollapsed ? (
                <button
                  type="button"
                  className="settings-sidebar-group-header"
                  onClick={() => toggleGroup("admin")}
                  aria-expanded={!collapsedGroups.admin}
                >
                  <span className="settings-sidebar-group-title">
                    {isAdmin ? "Administration" : "Workforce"}
                  </span>
                  <ChevronDown
                    size={14}
                    className={`settings-group-chevron${collapsedGroups.admin ? " settings-group-chevron--collapsed" : ""}`}
                  />
                </button>
              ) : (
                <div className="settings-sidebar-divider" title="Administration" />
              )}
              {(!collapsedGroups.admin || menuSidebarCollapsed) && (
                <div className="settings-sidebar-group-items">
                  {isAdmin && (
                    <SubnavButton id="companyDetails" icon={Building2} label="Company Details" active={activeTab === "companyDetails"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
                  )}
                  {canManageSchedules && (
                    <SubnavButton id="workSchedules" icon={CalendarDays} label="Work Schedules" active={activeTab === "workSchedules"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
                  )}
                  {isAdmin && (
                    <SubnavButton id="users" icon={Users} label="User Management" active={activeTab === "users"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
                  )}
                  {isAdmin && (
                    <SubnavButton id="roles" icon={ShieldCheck} label="Role Management" active={activeTab === "roles"} collapsed={menuSidebarCollapsed} onClick={setActiveTab} />
                  )}
                </div>
              )}
            </div>
          )}
        </aside>

        <main className={`settings-content ${activeTab === "companyDetails" || activeTab === "workSchedules" || activeTab === "users" || activeTab === "drinksAndProducts" || activeTab === "roles" || activeTab === "regions" || activeTab === "outletTypes" || activeTab === "paymentMethods" || activeTab === "visitOutcomes" || activeTab === "geofencing" || activeTab === "communications" || activeTab === "brevoEmail" ? "settings-content--bare" : ""}`}>
          {/* ── Profile ── */}
          {activeTab === "profile" && (
            <div className="settings-section-content">
              <div className="settings-section-titles" style={{ marginBottom: '1.5rem' }}>
                <h3 className="settings-section-title">Profile Information</h3>
                <p className="settings-section-subtitle">
                  {isAdmin
                    ? "Name, email, and contact details"
                    : "Read-only profile details. Contact an Administrator to request updates."}
                </p>
              </div>
          <div className="settings-form">
            <div className="settings-form-grid">
              <div className="settings-field">
                <label htmlFor="sett-name">Full name</label>
                <input
                  id="sett-name"
                  type="text"
                  value={profileName}
                  readOnly={!isAdmin}
                  className={!isAdmin ? "settings-field--readonly" : undefined}
                  onChange={(e) => {
                    if (!isAdmin) return;
                    setProfileName(e.target.value);
                    setProfileSave("idle");
                  }}
                  placeholder="Your name"
                />
              </div>
              <div className="settings-field">
                <label htmlFor="sett-phone">Phone number</label>
                <input
                  id="sett-phone"
                  type="tel"
                  value={profilePhone ?? ""}
                  readOnly={!isAdmin}
                  className={!isAdmin ? "settings-field--readonly" : undefined}
                  onChange={(e) => {
                    if (!isAdmin) return;
                    setProfilePhone(e.target.value);
                    setProfileSave("idle");
                  }}
                  placeholder="+234 800 000 0000"
                />
              </div>
              <div className="settings-field settings-field--full">
                <label htmlFor="sett-email">Email address</label>
                <input
                  id="sett-email"
                  type="email"
                  value={profileEmail}
                  readOnly={!isAdmin}
                  className={!isAdmin ? "settings-field--readonly" : undefined}
                  onChange={(e) => {
                    if (!isAdmin) return;
                    setProfileEmail(e.target.value);
                    setProfileSave("idle");
                  }}
                  placeholder="you@example.com"
                />
              </div>
              {staff && (
                <>
                  <div className="settings-field">
                    <label>Region</label>
                    <input
                      type="text"
                      value={staff.region ?? "—"}
                      readOnly
                      className="settings-field--readonly"
                    />
                  </div>
                  <div className="settings-field">
                    <label>Team</label>
                    <input
                      type="text"
                      value={staff.team ?? "—"}
                      readOnly
                      className="settings-field--readonly"
                    />
                  </div>
                </>
              )}
            </div>
          </div>
          {isAdmin && (
            <SaveBar
              state={profileSave}
              dirty={isProfileDirty}
              saveLabel="Save profile changes"
              onSave={saveProfile}
              onReset={() => {
                setProfileName(staff?.name ?? "");
                setProfilePhone(staff?.phone ?? "");
                setProfileEmail(user?.email ?? "");
                setProfileSave("idle");
              }}
            />
          )}
            </div>
          )}

          {/* ── Security ── */}
          {activeTab === "security" && (
            <div className="settings-section-content">
              <div className="settings-section-titles" style={{ marginBottom: "1.5rem" }}>
                <h3 className="settings-section-title">Password &amp; Account Security</h3>
                <p className="settings-section-subtitle">
                  Change your login password or request a password reset link via Email or WhatsApp
                </p>
              </div>

              {/* Temporary Password Reset Banner (if Admin recently reset this user's password) */}
              {pwResetRecord?.mustChangeOnLogin && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "10px",
                    background: "#fffbeb",
                    border: "1px solid #fde68a",
                    color: "#92400e",
                    padding: "12px 16px",
                    borderRadius: "10px",
                    marginBottom: "1.25rem",
                    fontSize: "0.84rem",
                  }}
                >
                  <KeyRound size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <strong style={{ display: "block", marginBottom: 2 }}>
                      Temporary Password Active
                    </strong>
                    <span>
                      Your password was recently reset by an Administrator. Please set your new personal password below to secure your account.
                    </span>
                  </div>
                </div>
              )}

              <div className="settings-form">
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: "10px",
                    marginBottom: "12px",
                  }}
                >
                  <p className="settings-section-note" style={{ margin: 0 }}>
                    Enter a strong password (at least 8 characters) to update your account credentials.
                  </p>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <button
                      type="button"
                      onClick={generateStrongUserPassword}
                      className="btn-ghost-sm"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        border: "1px solid #cbd5e1",
                        background: "#f8fafc",
                      }}
                    >
                      <RefreshCw size={13} />
                      <span>Suggest Strong Password</span>
                    </button>
                    {newPw && (
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(newPw);
                          setCopiedSuggestedPw(true);
                          setTimeout(() => setCopiedSuggestedPw(false), 2000);
                        }}
                        className="btn-ghost-sm"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                          border: "1px solid #cbd5e1",
                          background: "#ffffff",
                        }}
                      >
                        {copiedSuggestedPw ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copiedSuggestedPw ? "Copied" : "Copy"}</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="settings-form-grid">
                  <div className="settings-field settings-field--full settings-field--pw">
                    <label htmlFor="sett-cur-pw">
                      Current password <span style={{ fontWeight: 400, color: "#64748b" }}>(optional if using a reset link)</span>
                    </label>
                    <div className="settings-pw-wrap">
                      <input
                        id="sett-cur-pw"
                        type={showCurrentPw ? "text" : "password"}
                        value={currentPw}
                        onChange={(e) => {
                          setCurrentPw(e.target.value);
                          if (pwError) setPwError("");
                        }}
                        placeholder="Enter current password to verify"
                      />
                      <button
                        type="button"
                        className="settings-pw-eye"
                        onClick={() => setShowCurrentPw((v) => !v)}
                        aria-label={showCurrentPw ? "Hide" : "Show"}
                      >
                        {showCurrentPw ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                  <div className="settings-field settings-field--pw">
                    <label htmlFor="sett-new-pw">New password *</label>
                    <div className="settings-pw-wrap">
                      <input
                        id="sett-new-pw"
                        type={showNewPw ? "text" : "password"}
                        value={newPw}
                        onChange={(e) => {
                          setNewPw(e.target.value);
                          if (pwError) setPwError("");
                        }}
                        placeholder="Minimum 8 characters"
                      />
                      <button
                        type="button"
                        className="settings-pw-eye"
                        onClick={() => setShowNewPw((v) => !v)}
                        aria-label={showNewPw ? "Hide" : "Show"}
                      >
                        {showNewPw ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                  <div className="settings-field settings-field--pw">
                    <label htmlFor="sett-conf-pw">Confirm new password *</label>
                    <div className="settings-pw-wrap">
                      <input
                        id="sett-conf-pw"
                        type={showConfirmPw ? "text" : "password"}
                        value={confirmPw}
                        onChange={(e) => {
                          setConfirmPw(e.target.value);
                          if (pwError) setPwError("");
                        }}
                        placeholder="Re-enter new password"
                      />
                      <button
                        type="button"
                        className="settings-pw-eye"
                        onClick={() => setShowConfirmPw((v) => !v)}
                        aria-label={showConfirmPw ? "Hide" : "Show"}
                      >
                        {showConfirmPw ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Live Password Requirements Checklist */}
                {newPw.length > 0 && (
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "12px",
                      marginTop: "12px",
                      padding: "10px 14px",
                      borderRadius: "8px",
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      fontSize: "0.78rem",
                    }}
                  >
                    <span style={{ color: newPw.length >= 8 ? "#059669" : "#64748b", fontWeight: 600 }}>
                      {newPw.length >= 8 ? "✓" : "○"} 8+ characters
                    </span>
                    <span
                      style={{
                        color: /[A-Z]/.test(newPw) && /[a-z]/.test(newPw) ? "#059669" : "#64748b",
                        fontWeight: 600,
                      }}
                    >
                      {/[A-Z]/.test(newPw) && /[a-z]/.test(newPw) ? "✓" : "○"} Upper &amp; lowercase
                    </span>
                    <span style={{ color: /\d/.test(newPw) ? "#059669" : "#64748b", fontWeight: 600 }}>
                      {/\d/.test(newPw) ? "✓" : "○"} Contains a number
                    </span>
                    <span
                      style={{
                        color: confirmPw && newPw === confirmPw ? "#059669" : "#64748b",
                        fontWeight: 600,
                      }}
                    >
                      {confirmPw && newPw === confirmPw ? "✓" : "○"} Passwords match
                    </span>
                  </div>
                )}

                {pwError && (
                  <p className="settings-pw-error" style={{ marginTop: "10px" }}>
                    <AlertCircle size={14} /> {pwError}
                  </p>
                )}
              </div>

                <SaveBar
                state={securitySave}
                dirty={isSecurityDirty}
                saveLabel="Update password"
                onSave={savePassword}
                onReset={() => {
                  setCurrentPw("");
                  setNewPw("");
                  setConfirmPw("");
                  setPwError("");
                  setSecuritySave("idle");
                }}
              />

              {/* Fingerprint & Biometric Login (WebAuthn / Passkey) Card */}
              <div
                style={{
                  marginTop: "24px",
                  padding: "18px 20px",
                  borderRadius: "12px",
                  background: "#ffffff",
                  border: "1px solid #cbd5e1",
                  boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 10,
                        background: "#ecfdf5",
                        color: "#059669",
                        display: "grid",
                        placeItems: "center",
                        flexShrink: 0,
                      }}
                    >
                      <Fingerprint size={21} />
                    </div>
                    <div>
                      <h4 style={{ margin: 0, fontSize: "0.96rem", fontWeight: 700, color: "#0f172a" }}>
                        Fingerprint &amp; Biometric Login
                      </h4>
                      <p style={{ margin: "2px 0 0", fontSize: "0.8rem", color: "#64748b" }}>
                        Sign in faster on this device using Fingerprint, Face ID, Touch ID, or Windows Hello
                      </p>
                    </div>
                  </div>

                  <span
                    style={{
                      fontSize: "0.74rem",
                      fontWeight: 700,
                      padding: "3px 10px",
                      borderRadius: 999,
                      background:
                        bioCredentials.length > 0
                          ? "#ecfdf5"
                          : bioSupported
                          ? "#f1f5f9"
                          : "#fef2f2",
                      color:
                        bioCredentials.length > 0
                          ? "#065f46"
                          : bioSupported
                          ? "#475569"
                          : "#991b1b",
                      border:
                        bioCredentials.length > 0
                          ? "1px solid #a7f3d0"
                          : "1px solid #e2e8f0",
                    }}
                  >
                    {bioCredentials.length > 0
                      ? "Fingerprint Active"
                      : bioSupported
                      ? "Ready to Enroll"
                      : "Not Supported on Device"}
                  </span>
                </div>

                {bioStatus && (
                  <div
                    style={{
                      marginBottom: 12,
                      padding: "9px 12px",
                      borderRadius: 8,
                      fontSize: "0.81rem",
                      fontWeight: 600,
                      background: bioStatus.type === "ok" ? "#ecfdf5" : "#fef2f2",
                      border: `1px solid ${bioStatus.type === "ok" ? "#a7f3d0" : "#fecaca"}`,
                      color: bioStatus.type === "ok" ? "#065f46" : "#991b1b",
                    }}
                  >
                    {bioStatus.msg}
                  </div>
                )}

                {bioCredentials.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
                    {bioCredentials.map((cred) => (
                      <div
                        key={cred.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 10,
                          padding: "10px 12px",
                          borderRadius: 9,
                          background: "#f8fafc",
                          border: "1px solid #e2e8f0",
                          flexWrap: "wrap",
                        }}
                      >
                        <div>
                          <div style={{ fontSize: "0.84rem", fontWeight: 700, color: "#0f172a" }}>
                            {cred.friendlyName}
                          </div>
                          <div style={{ fontSize: "0.75rem", color: "#64748b" }}>
                            Enrolled {new Date(cred.createdAt).toLocaleDateString()} • Account: {cred.email}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveFingerprint(cred.id)}
                          style={{
                            height: 30,
                            padding: "0 11px",
                            borderRadius: 7,
                            border: "1px solid #fecaca",
                            background: "#fef2f2",
                            color: "#b91c1c",
                            fontSize: "0.76rem",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {bioSupported && (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                      gap: 10,
                      alignItems: "end",
                    }}
                  >
                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, color: "#475569", marginBottom: 4 }}>
                        Device Label
                      </label>
                      <input
                        type="text"
                        value={bioDeviceName}
                        onChange={(e) => setBioDeviceName(e.target.value)}
                        placeholder="e.g. My Field Phone"
                        style={{
                          width: "100%",
                          height: 38,
                          padding: "0 11px",
                          borderRadius: 8,
                          border: "1px solid #cbd5e1",
                          fontSize: "0.83rem",
                          boxSizing: "border-box",
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, color: "#475569", marginBottom: 4 }}>
                        Confirm Current Password *
                      </label>
                      <input
                        type="password"
                        value={bioAuthPassword}
                        onChange={(e) => setBioAuthPassword(e.target.value)}
                        placeholder="Enter password once to bind fingerprint"
                        style={{
                          width: "100%",
                          height: 38,
                          padding: "0 11px",
                          borderRadius: 8,
                          border: "1px solid #cbd5e1",
                          fontSize: "0.83rem",
                          boxSizing: "border-box",
                        }}
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleEnrollFingerprint()}
                      disabled={bioEnrolling}
                      style={{
                        height: 38,
                        padding: "0 16px",
                        borderRadius: 8,
                        border: "none",
                        background: "#075544",
                        color: "#ffffff",
                        fontSize: "0.82rem",
                        fontWeight: 700,
                        cursor: bioEnrolling ? "not-allowed" : "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 6,
                      }}
                    >
                      <Fingerprint size={15} />
                      <span>
                        {bioEnrolling
                          ? "Scan Fingerprint..."
                          : bioCredentials.length > 0
                          ? "Re-Enroll Fingerprint"
                          : "Enable Fingerprint Login"}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* Self-Service Password Reset via Email / WhatsApp Card */}
              <div
                style={{
                  marginTop: "24px",
                  padding: "18px 20px",
                  borderRadius: "12px",
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                }}
              >
                <h4 style={{ margin: "0 0 6px 0", fontSize: "0.95rem", fontWeight: 700, color: "#0f172a" }}>
                  Forgot Current Password or Need a Reset Link?
                </h4>
                <p style={{ margin: "0 0 14px 0", fontSize: "0.82rem", color: "#475569", lineHeight: 1.5 }}>
                  You can send a password reset link directly to your registered email (<strong>{user?.email || staff?.email || "—"}</strong>) or request an Administrator password reset via WhatsApp.
                </p>

                {resetEmailStatus && (
                  <div
                    style={{
                      marginBottom: "12px",
                      padding: "9px 12px",
                      borderRadius: "8px",
                      fontSize: "0.81rem",
                      background: resetEmailStatus.type === "ok" ? "#f0fdf4" : "#fef2f2",
                      border: `1px solid ${resetEmailStatus.type === "ok" ? "#bbf7d0" : "#fecaca"}`,
                      color: resetEmailStatus.type === "ok" ? "#166534" : "#991b1b",
                    }}
                  >
                    {resetEmailStatus.msg}
                  </div>
                )}

                <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
                  <button
                    type="button"
                    onClick={() => void handleSendSelfResetEmail()}
                    disabled={sendingResetEmail}
                    className="btn-primary-sm"
                    style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
                  >
                    <Mail size={14} />
                    <span>{sendingResetEmail ? "Sending Reset Link..." : "Send Reset Link to My Email"}</span>
                  </button>

                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(
                      `Hello Admin, please help reset my Pen Edge Sales Execution password.\nName: ${staff?.name || "Staff"}\nEmail: ${user?.email || staff?.email || ""}\nPhone: ${staff?.phone || ""}`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      padding: "8px 14px",
                      borderRadius: "8px",
                      background: "#16a34a",
                      color: "#ffffff",
                      fontSize: "0.82rem",
                      fontWeight: 600,
                      textDecoration: "none",
                    }}
                  >
                    <MessageSquare size={14} />
                    <span>Request Admin Reset via WhatsApp</span>
                  </a>
                </div>
              </div>
            </div>
          )}

          {/* ── Notifications ── */}
          {activeTab === "notifications" && (
            <div className="settings-section-content">
              <div className="settings-section-titles" style={{ marginBottom: '1.5rem' }}>
                <h3 className="settings-section-title">Notifications</h3>
                <p className="settings-section-subtitle">Choose what alerts you receive</p>
              </div>
          <div className="settings-form">
            <SettingRow
              label="Sale confirmation alerts"
              description="Get notified when a sale is recorded successfully"
            >
              <Toggle
                id="notif-sale"
                checked={notifSaleAlert}
                onChange={setNotifSaleAlert}
              />
            </SettingRow>
            <SettingRow
              label="Target milestone alerts"
              description="Receive alerts when you hit 50 %, 75 %, or 100 % of your target"
            >
              <Toggle
                id="notif-target"
                checked={notifTargetAlert}
                onChange={setNotifTargetAlert}
              />
            </SettingRow>
            <SettingRow
              label="Weekly summary report"
              description="A digest of your week's performance sent every Monday"
            >
              <Toggle
                id="notif-weekly"
                checked={notifWeeklyReport}
                onChange={setNotifWeeklyReport}
              />
            </SettingRow>
            <SettingRow
              label="System update announcements"
              description="Be the first to know about new features and improvements"
            >
              <Toggle
                id="notif-system"
                checked={notifSystemUpdate}
                onChange={setNotifSystemUpdate}
              />
            </SettingRow>
          </div>

          {/* ── Active Notifications & Controls Card ── */}
          <div
            style={{
              marginTop: 28,
              background: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: 12,
              padding: "20px 24px",
              boxShadow: "0 1px 3px rgba(0,0,0,0.03)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 16,
                flexWrap: "wrap",
                gap: 12,
              }}
            >
              <div>
                <h4 style={{ margin: "0 0 4px 0", fontSize: 16, fontWeight: 700, color: "#0f172a" }}>
                  Active Notifications & Bulletins
                </h4>
                <p style={{ margin: 0, fontSize: 13, color: "#64748b" }}>
                  {settingsUnreadCount > 0
                    ? `You have ${settingsUnreadCount} unread notification${settingsUnreadCount > 1 ? "s" : ""}.`
                    : "All notifications are marked as read."}
                </p>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <button
                  type="button"
                  onClick={() => markAllNotificationsAsRead()}
                  disabled={settingsUnreadCount === 0}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    padding: "6px 12px",
                    background: "#ecfdf5",
                    color: settingsUnreadCount > 0 ? "#059669" : "#94a3b8",
                    border: "1px solid #a7f3d0",
                    borderRadius: 6,
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: settingsUnreadCount > 0 ? "pointer" : "not-allowed",
                  }}
                >
                  <CheckCheck size={14} />
                  <span>Mark All as Read</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm("Clear all notifications?")) {
                      clearAllNotifications();
                    }
                  }}
                  disabled={settingsNotifs.length === 0}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    padding: "6px 12px",
                    background: "#fef2f2",
                    color: settingsNotifs.length > 0 ? "#dc2626" : "#94a3b8",
                    border: "1px solid #fecaca",
                    borderRadius: 6,
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: settingsNotifs.length > 0 ? "pointer" : "not-allowed",
                  }}
                >
                  <Trash2 size={14} />
                  <span>Clear All</span>
                </button>

                <Link
                  to="/settings/notifications"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "6px 12px",
                    background: "#059669",
                    color: "#ffffff",
                    borderRadius: 6,
                    fontSize: 12,
                    fontWeight: 600,
                    textDecoration: "none",
                  }}
                >
                  <span>Open Full Hub</span>
                </Link>
              </div>
            </div>

            {/* Notification items list */}
            {settingsNotifs.length === 0 ? (
              <div
                style={{
                  padding: "30px 16px",
                  textAlign: "center",
                  background: "#f8fafc",
                  borderRadius: 8,
                  color: "#64748b",
                  fontSize: 13,
                }}
              >
                No active notifications. All notifications have been cleared.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {settingsNotifs.slice(0, 5).map((item) => (
                  <div
                    key={item.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      padding: "10px 14px",
                      background: item.isRead ? "#f8fafc" : "#f0fdf4",
                      border: `1px solid ${item.isRead ? "#e2e8f0" : "#bbf7d0"}`,
                      borderRadius: 8,
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 2 }}>
                        <strong style={{ fontSize: 13, color: item.isRead ? "#334155" : "#064e3b" }}>
                          {item.title}
                        </strong>
                        {!item.isRead && (
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              background: "#dcfce7",
                              color: "#15803d",
                              padding: "1px 5px",
                              borderRadius: 4,
                            }}
                          >
                            Unread
                          </span>
                        )}
                      </div>
                      <p
                        style={{
                          margin: 0,
                          fontSize: 12,
                          color: "#64748b",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {item.message}
                      </p>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={() => markNotificationAsRead(item.id)}
                        disabled={item.isRead}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          padding: "4px 8px",
                          fontSize: 11.5,
                          fontWeight: 600,
                          background: item.isRead ? "#f1f5f9" : "#ffffff",
                          color: item.isRead ? "#94a3b8" : "#059669",
                          border: "1px solid #cbd5e1",
                          borderRadius: 4,
                          cursor: item.isRead ? "default" : "pointer",
                        }}
                        title={item.isRead ? "Already read" : "Mark as read"}
                      >
                        <Check size={12} />
                        <span>{item.isRead ? "Read" : "Mark as Read"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => clearNotification(item.id)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          padding: 5,
                          background: "#ffffff",
                          color: "#64748b",
                          border: "1px solid #cbd5e1",
                          borderRadius: 4,
                          cursor: "pointer",
                        }}
                        title="Clear notification"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  </div>
                ))}
                {settingsNotifs.length > 5 && (
                  <div style={{ textAlign: "center", paddingTop: 8 }}>
                    <Link
                      to="/settings/notifications"
                      style={{ fontSize: 12, fontWeight: 700, color: "#059669", textDecoration: "none" }}
                    >
                      View all {settingsNotifs.length} notifications in Notifications Hub →
                    </Link>
                  </div>
                )}
              </div>
            )}
          </div>
          </div>
          )}

          {/* ── Appearance ── */}
          {activeTab === "appearance" && (
            <div className="settings-section-content appearance-section-container">
              <div className="appearance-header-banner">
                <div className="settings-section-titles">
                  <h3 className="settings-section-title" style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <Palette size={20} style={{ color: "#10b981" }} /> Appearance & Theme
                  </h3>
                  <p className="settings-section-subtitle">
                    Customize display theme, layout density, and desktop navigation preferences
                  </p>
                </div>
                <div className="appearance-status-pill">
                  <CheckCircle2 size={13} />
                  <span>Preferences saved & active</span>
                </div>
              </div>

              {/* Theme Picker Block */}
              <div className="appearance-block">
                <div className="appearance-block-title">
                  <Sparkles size={16} /> Theme & Color Scheme
                </div>
                <p className="appearance-block-desc">
                  Choose your preferred workspace aesthetic. System mode dynamically mirrors your operating system display settings.
                </p>

                <div className="theme-picker-grid">
                  {/* Light Theme Card */}
                  <div
                    className={`theme-card${colorScheme === "light" ? " theme-card--active" : ""}`}
                    onClick={() => setColorScheme("light")}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setColorScheme("light"); }}
                  >
                    <div className="theme-card-preview preview--light">
                      <div className="preview-sidebar" />
                      <div className="preview-body">
                        <div className="preview-header" />
                        <div className="preview-cards">
                          <div className="preview-card" />
                          <div className="preview-card" />
                        </div>
                      </div>
                    </div>
                    <div className="theme-card-info">
                      <div className="theme-card-title-group">
                        <Sun className="theme-card-icon" />
                        <span className="theme-card-title">Light Theme</span>
                      </div>
                      {colorScheme === "light" && (
                        <span className="theme-card-badge">
                          <Check size={11} /> Active
                        </span>
                      )}
                    </div>
                    <p className="theme-card-desc">
                      High-clarity daylight theme with crisp borders and emerald accents.
                    </p>
                  </div>

                  {/* Dark Theme Card */}
                  <div
                    className={`theme-card${colorScheme === "dark" ? " theme-card--active" : ""}`}
                    onClick={() => setColorScheme("dark")}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setColorScheme("dark"); }}
                  >
                    <div className="theme-card-preview preview--dark">
                      <div className="preview-sidebar" />
                      <div className="preview-body">
                        <div className="preview-header" />
                        <div className="preview-cards">
                          <div className="preview-card" />
                          <div className="preview-card" />
                        </div>
                      </div>
                    </div>
                    <div className="theme-card-info">
                      <div className="theme-card-title-group">
                        <Moon className="theme-card-icon" />
                        <span className="theme-card-title">Dark Theme</span>
                      </div>
                      {colorScheme === "dark" && (
                        <span className="theme-card-badge">
                          <Check size={11} /> Active
                        </span>
                      )}
                    </div>
                    <p className="theme-card-desc">
                      Obsidian & deep emerald OLED theme engineered to minimize eye strain.
                    </p>
                  </div>

                  {/* System Theme Card */}
                  <div
                    className={`theme-card${colorScheme === "system" ? " theme-card--active" : ""}`}
                    onClick={() => setColorScheme("system")}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setColorScheme("system"); }}
                  >
                    <div className="theme-card-preview preview--system">
                      <div className="preview-split-box">
                        Auto OS Sync
                      </div>
                    </div>
                    <div className="theme-card-info">
                      <div className="theme-card-title-group">
                        <Monitor className="theme-card-icon" />
                        <span className="theme-card-title">System Auto</span>
                      </div>
                      {colorScheme === "system" && (
                        <span className="theme-card-badge">
                          <Check size={11} /> Active ({resolvedTheme === "dark" ? "Dark" : "Light"})
                        </span>
                      )}
                    </div>
                    <p className="theme-card-desc">
                      Automatically syncs with Windows or macOS daylight and night schedules.
                    </p>
                  </div>
                </div>

                {/* Quick Segmented Switch */}
                <div style={{ marginTop: "12px" }}>
                  <SettingRow
                    label="Quick Scheme Switch"
                    description="Switch active color palette instantly"
                  >
                    <div className="settings-segmented">
                      {(["light", "dark", "system"] as const).map((scheme) => (
                        <button
                          key={scheme}
                          type="button"
                          className={`settings-seg-btn${colorScheme === scheme ? " settings-seg-btn--active" : ""}`}
                          onClick={() => setColorScheme(scheme)}
                        >
                          {scheme === "light" ? "Light" : scheme === "dark" ? "Dark" : "System Sync"}
                        </button>
                      ))}
                    </div>
                  </SettingRow>
                </div>
              </div>

              {/* Theme Accent Color Block */}
              <div className="appearance-block">
                <div className="appearance-block-title">
                  <Palette size={16} /> Theme Color & Brand Accent
                </div>
                <p className="appearance-block-desc">
                  Choose your primary workspace theme color. Harmonizes buttons, charts, navigation indicators, badges, and interactive components across the platform.
                </p>

                {/* Theme Color Cards Grid */}
                <div className="theme-color-grid">
                  {THEME_COLOR_OPTIONS.map((opt) => {
                    const isActive = themeColor === opt.id;
                    return (
                      <div
                        key={opt.id}
                        className={`theme-color-card${isActive ? " theme-color-card--active" : ""}`}
                        style={{
                          "--card-accent": opt.accentHex,
                          "--card-ring": `${opt.accentHex}40`,
                        } as React.CSSProperties}
                        onClick={() => setThemeColor(opt.id)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setThemeColor(opt.id);
                          }
                        }}
                      >
                        <div className="theme-color-card-top">
                          <div className="theme-color-swatch-box">
                            <span
                              className="theme-color-swatch-circle"
                              style={{ background: opt.primaryHex }}
                            >
                              {isActive && <Check size={13} strokeWidth={3} />}
                            </span>
                            <span
                              className="theme-color-swatch-bar"
                              style={{ background: opt.gradient }}
                            />
                          </div>
                          {isActive ? (
                            <span
                              className="theme-color-badge"
                              style={{
                                background: `${opt.accentHex}20`,
                                color: opt.accentHex,
                              }}
                            >
                              <Check size={11} /> Active
                            </span>
                          ) : opt.badgeLabel ? (
                            <span
                              className="theme-color-badge"
                              style={{
                                background: "rgba(100, 116, 139, 0.12)",
                                color: "var(--text-muted)",
                              }}
                            >
                              {opt.badgeLabel}
                            </span>
                          ) : null}
                        </div>

                        <div className="theme-color-card-content">
                          <span className="theme-color-card-title">
                            {opt.name}
                          </span>
                          <p className="theme-color-card-tagline">
                            {opt.tagline}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Quick Swatches Bar */}
                <div className="theme-color-quick-bar">
                  <span className="theme-color-quick-label">Quick Swatches:</span>
                  {THEME_COLOR_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`theme-color-quick-dot${themeColor === opt.id ? " theme-color-quick-dot--active" : ""}`}
                      style={{ background: opt.gradient }}
                      onClick={() => setThemeColor(opt.id)}
                      title={`${opt.name} (${opt.id})`}
                      aria-label={`Select ${opt.name} theme color`}
                    >
                      {themeColor === opt.id && <Check size={14} strokeWidth={3} />}
                    </button>
                  ))}
                </div>

                {/* Live Interactive Preview Showcase */}
                <div className="theme-preview-showcase">
                  <div className="theme-preview-showcase-header">
                    <span className="theme-preview-showcase-title">
                      <Sparkles size={14} /> Live Component Preview
                    </span>
                    <span style={{ fontSize: "11.5px", color: "var(--text-muted)", fontWeight: 600 }}>
                      Active: <strong>{THEME_COLOR_OPTIONS.find((t) => t.id === themeColor)?.name}</strong>
                    </span>
                  </div>

                  <div className="theme-preview-elements">
                    <button type="button" className="theme-preview-btn">
                      <CheckCircle2 size={14} /> Primary Button
                    </button>
                    <span className="theme-preview-pill">
                      <Sparkles size={12} /> Active Status Pill
                    </span>
                    <span className="theme-preview-badge">
                      Target 100%
                    </span>
                    <span className="theme-preview-tab">
                      Active Tab Highlight
                    </span>
                  </div>
                </div>
              </div>

              {/* Information Density / Compact Mode Block */}
              <div className="appearance-block">
                <div className="appearance-block-title">
                  <Sliders size={16} /> Information Density
                </div>
                <p className="appearance-block-desc">
                  Adjust interface padding and table spacing according to your monitor size and reading preferences.
                </p>

                <div className="density-card-container">
                  {/* Comfortable */}
                  <div
                    className={`density-option-card${!compactMode ? " density-option-card--active" : ""}`}
                    onClick={() => setCompactMode(false)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setCompactMode(false); }}
                  >
                    <div className="density-preview-mockup">
                      <div className="density-preview-row">
                        <span className="density-dot" />
                        <span className="density-line" />
                        <span className="density-tag" />
                      </div>
                      <div className="density-preview-row">
                        <span className="density-dot" />
                        <span className="density-line" style={{ width: "60%" }} />
                        <span className="density-tag" />
                      </div>
                    </div>
                    <div className="theme-card-info">
                      <strong className="theme-card-title">Comfortable (Standard)</strong>
                      {!compactMode && (
                        <span className="theme-card-badge"><Check size={11} /> Active</span>
                      )}
                    </div>
                    <p className="theme-card-desc">
                      Standard spacious padding, ideal for everyday browsing and touch displays.
                    </p>
                  </div>

                  {/* Compact */}
                  <div
                    className={`density-option-card compact-active${compactMode ? " density-option-card--active" : ""}`}
                    onClick={() => setCompactMode(true)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setCompactMode(true); }}
                  >
                    <div className="density-preview-mockup">
                      <div className="density-preview-row">
                        <span className="density-dot" />
                        <span className="density-line" />
                        <span className="density-tag" />
                      </div>
                      <div className="density-preview-row">
                        <span className="density-dot" />
                        <span className="density-line" style={{ width: "60%" }} />
                        <span className="density-tag" />
                      </div>
                    </div>
                    <div className="theme-card-info">
                      <strong className="theme-card-title">Compact (High Density)</strong>
                      {compactMode && (
                        <span className="theme-card-badge"><Check size={11} /> Active</span>
                      )}
                    </div>
                    <p className="theme-card-desc">
                      Tighter padding and smaller row heights. Shows up to 35% more data per screen.
                    </p>
                  </div>
                </div>

                <div style={{ marginTop: "12px" }}>
                  <SettingRow
                    label="Compact mode"
                    description="Toggle compact table rows and reduced card padding across all pages"
                  >
                    <Toggle
                      id="compact-mode"
                      checked={compactMode}
                      onChange={setCompactMode}
                    />
                  </SettingRow>
                </div>
              </div>

              {/* Desktop Sidebar Layout Behavior */}
              <div className="appearance-block">
                <div className="appearance-block-title">
                  {sidebarCollapsed ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />} Desktop Navigation
                </div>
                <p className="appearance-block-desc">
                  Choose your default desktop sidebar behavior. You can also toggle this at any time using <strong>Ctrl+B</strong> or the header button.
                </p>

                <SettingRow
                  label="Sidebar default state"
                  description="Choose whether the sidebar opens in full width or compact icon-rail mode"
                >
                  <div className="settings-segmented">
                    <button
                      type="button"
                      className={`settings-seg-btn${!sidebarCollapsed ? " settings-seg-btn--active" : ""}`}
                      onClick={() => setSidebarCollapsed(false)}
                    >
                      Expanded
                    </button>
                    <button
                      type="button"
                      className={`settings-seg-btn${sidebarCollapsed ? " settings-seg-btn--active" : ""}`}
                      onClick={() => setSidebarCollapsed(true)}
                    >
                      Collapsed (Rail)
                    </button>
                  </div>
                </SettingRow>
              </div>

              {/* Actions Footer */}
              <div className="appearance-actions-bar">
                <button
                  type="button"
                  className="appearance-reset-btn"
                  onClick={resetToDefaults}
                  title="Reset appearance to application defaults"
                >
                  <RotateCcw size={14} />
                  <span>Reset to System Defaults</span>
                </button>
                <div style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                  Active profile: <strong>{resolvedTheme === "dark" ? "Dark Mode" : "Light Mode"}</strong> &bull;{" "}
                  <strong>{THEME_COLOR_OPTIONS.find((t) => t.id === themeColor)?.name ?? "Emerald Forest"}</strong> &bull;{" "}
                  {compactMode ? "Compact" : "Standard"} Density
                </div>
              </div>
            </div>
          )}

          {/* ── Regional ── */}
          {activeTab === "regional" && (
            <div className="settings-section-content">
              <div className="settings-section-titles" style={{ marginBottom: '1.5rem' }}>
                <h3 className="settings-section-title">Regional & Language</h3>
                <p className="settings-section-subtitle">Currency, date format, and timezone</p>
              </div>
          <div className="settings-form">
            <div className="settings-form-grid">
              <div className="settings-field">
                <label htmlFor="sett-currency">Currency</label>
                <select
                  id="sett-currency"
                  value={currency}
                  onChange={(e) => {
                    setCurrency(e.target.value);
                    setRegionalSave("dirty");
                  }}
                >
                  <option value="NGN">Nigerian Naira (₦)</option>
                  <option value="USD">US Dollar ($)</option>
                  <option value="GBP">British Pound (£)</option>
                  <option value="EUR">Euro (€)</option>
                </select>
              </div>
              <div className="settings-field">
                <label htmlFor="sett-date-fmt">Date format</label>
                <select
                  id="sett-date-fmt"
                  value={dateFormat}
                  onChange={(e) => {
                    setDateFormat(e.target.value);
                    setRegionalSave("dirty");
                  }}
                >
                  <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                  <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                  <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                </select>
              </div>
              <div className="settings-field settings-field--full">
                <label htmlFor="sett-tz">Timezone</label>
                <input
                  id="sett-tz"
                  type="text"
                  value={timezone}
                  onChange={(e) => {
                    setTimezone(e.target.value);
                    setRegionalSave("dirty");
                  }}
                  placeholder="Africa/Lagos"
                />
              </div>
            </div>
          </div>
          <SaveBar
            state={regionalSave}
            dirty={regionalSave === "dirty"}
            saveLabel="Save regional preferences"
            onSave={saveRegionalPreferences}
            onReset={() => {
              setCurrency("NGN");
              setDateFormat("DD/MM/YYYY");
              setTimezone(defaultTz);
              setRegionalSave("idle");
            }}
          />
          </div>
          )}

          {/* ── Privacy ── */}
          {activeTab === "privacy" && (
            <div className="settings-section-content">
              <div className="settings-section-titles" style={{ marginBottom: '1.5rem' }}>
                <h3 className="settings-section-title">Privacy & Security</h3>
                <p className="settings-section-subtitle">Session management and data sharing</p>
              </div>
          <div className="settings-form">
            <SettingRow
              label="Share usage analytics"
              description="Help improve the app by sharing anonymous usage data"
            >
              <Toggle
                id="share-analytics"
                checked={shareAnalytics}
                onChange={setShareAnalytics}
              />
            </SettingRow>
            <SettingRow
              label="Session timeout"
              description="Automatically sign out after inactivity"
            >
              <select
                id="session-timeout"
                value={sessionTimeout}
                onChange={(e) => setSessionTimeout(e.target.value)}
                className="settings-select-sm"
              >
                <option value="30">30 minutes</option>
                <option value="60">1 hour</option>
                <option value="120">2 hours</option>
                <option value="480">8 hours</option>
                <option value="never">Never</option>
              </select>
            </SettingRow>

            <div className="settings-danger-zone">
              <p className="settings-danger-label">Session Security</p>
              <p style={{ margin: "0 0 12px 0", fontSize: "0.82rem", color: "#64748b" }}>
                Immediately end your active session and require re-authentication.
              </p>
              <button
                className="btn-danger-outline"
                type="button"
                onClick={() => void signOut()}
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <LogOut size={14} />
                Sign out of all devices
              </button>
            </div>
          </div>
          </div>
          )}

          {/* ── Drinks & Products (Admin only) ── */}
          {activeTab === "drinksAndProducts" && isAdmin && (
            <div className="settings-section-content" style={{ padding: 0, background: "transparent", border: "none", boxShadow: "none" }}>
              <DrinksAndProductsSection />
            </div>
          )}

          {/* ── Pricing History (Admin only) ── */}
          {activeTab === "pricingHistory" && isAdmin && (
            <div className="settings-section-content" style={{ padding: 0, background: "transparent", border: "none", boxShadow: "none" }}>
              <PricingHistorySection />
            </div>
          )}

          {/* ── User Management (Admin only) ── */}
          {activeTab === "users" && isAdmin && (
            <div className="settings-section-content" style={{ padding: 0, background: "transparent", border: "none", boxShadow: "none" }}>
              <UserManagementSection />
            </div>
          )}

          {/* ── Role Management (Admin only) ── */}
          {activeTab === "roles" && isAdmin && (
            <div className="settings-section-content" style={{ padding: 0, background: "transparent", border: "none", boxShadow: "none" }}>
              <RoleManagementSection />
            </div>
          )}

          {/* ── Company Details (Admin only) ── */}
          {activeTab === "companyDetails" && isAdmin && (
            <div className="settings-section-content" style={{ padding: 0, background: "transparent", border: "none", boxShadow: "none" }}>
              <CompanyDetailsSection />
            </div>
          )}

          {activeTab === "workSchedules" && canManageSchedules && (
            <div className="settings-section-content" style={{ padding: 0, background: "transparent", border: "none", boxShadow: "none" }}>
              <WorkSchedulesSection />
            </div>
          )}

          {/* ── Regions (Admin only) ── */}
          {activeTab === "regions" && isAdmin && (
            <div className="settings-section-content" style={{ padding: 0, background: "transparent", border: "none", boxShadow: "none" }}>
              <RegionsSection />
            </div>
          )}

          {/* ── Outlet Types (Admin only) ── */}
          {activeTab === "outletTypes" && isAdmin && (
            <div className="settings-section-content" style={{ padding: 0, background: "transparent", border: "none", boxShadow: "none" }}>
              <OutletTypesSection />
            </div>
          )}

          {/* ── Payment Methods (Admin only) ── */}
          {activeTab === "paymentMethods" && isAdmin && (
            <div className="settings-section-content" style={{ padding: 0, background: "transparent", border: "none", boxShadow: "none" }}>
              <PaymentMethodsSection />
            </div>
          )}

          {/* ── Visit Outcomes (Admin only) ── */}
          {activeTab === "visitOutcomes" && isAdmin && (
            <div className="settings-section-content" style={{ padding: 0, background: "transparent", border: "none", boxShadow: "none" }}>
              <VisitOutcomesSection />
            </div>
          )}

          {/* ── Integrations & Tracking Password Vault Gate (Admin + Verified Password Required) ── */}
          {integrationTabs.includes(activeTab) && (
            !isAdmin ? (
              <div
                className="settings-section-content"
                style={{
                  maxWidth: 520,
                  margin: "32px auto",
                  padding: "32px 28px",
                  borderRadius: 16,
                  background: "#ffffff",
                  border: "1px solid #fecaca",
                  boxShadow: "0 10px 30px rgba(15, 23, 42, 0.06)",
                  textAlign: "center",
                }}
              >
                <div
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: 14,
                    background: "#fef2f2",
                    color: "#dc2626",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    marginBottom: 14,
                  }}
                >
                  <Shield size={26} />
                </div>
                <h3 style={{ margin: "0 0 8px", fontSize: "1.15rem", fontWeight: 800, color: "#0f172a" }}>
                  Administrator Access Required
                </h3>
                <p style={{ margin: 0, fontSize: "0.86rem", color: "#64748b", lineHeight: 1.55 }}>
                  Integrations &amp; Tracking settings are restricted exclusively to verified Administrator accounts.
                </p>
              </div>
            ) : !integrationsUnlocked ? (
              <div
                className="settings-section-content"
                style={{
                  maxWidth: 500,
                  margin: "28px auto",
                  padding: "32px 28px",
                  borderRadius: 18,
                  background: "#ffffff",
                  border: "1px solid #cbd5e1",
                  boxShadow: "0 16px 40px -8px rgba(15, 23, 42, 0.08)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 18 }}>
                  <div
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 14,
                      background: "linear-gradient(135deg, #064e3b 0%, #059669 100%)",
                      color: "#ffffff",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                      boxShadow: "0 6px 16px rgba(5, 150, 105, 0.25)",
                    }}
                  >
                    <ShieldCheck size={24} />
                  </div>
                  <div>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        fontSize: "0.7rem",
                        fontWeight: 700,
                        textTransform: "uppercase",
                        letterSpacing: "0.06em",
                        color: "#059669",
                        background: "#ecfdf5",
                        border: "1px solid #a7f3d0",
                        padding: "2px 8px",
                        borderRadius: 999,
                        marginBottom: 4,
                      }}
                    >
                      <Lock size={11} /> Protected Admin Zone
                    </span>
                    <h3 style={{ margin: 0, fontSize: "1.12rem", fontWeight: 800, color: "#0f172a" }}>
                      Unlock {TAB_LABELS[activeTab]}
                    </h3>
                  </div>
                </div>

                <p style={{ margin: "0 0 18px", fontSize: "0.84rem", color: "#475569", lineHeight: 1.55 }}>
                  For security, accessing <strong>Integrations &amp; Tracking</strong> (Brevo Email API, Geofencing &amp; GPS rules, and Field Communications policies) requires administrator password verification.
                </p>

                <div
                  style={{
                    padding: "10px 12px",
                    borderRadius: 10,
                    background: "#f8fafc",
                    border: "1px solid #e2e8f0",
                    marginBottom: 16,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    fontSize: "0.8rem",
                  }}
                >
                  <span style={{ color: "#64748b", fontWeight: 500 }}>Signed-in Administrator</span>
                  <strong style={{ color: "#0f172a" }}>{user?.email || staff?.email}</strong>
                </div>

                <form onSubmit={(e) => void handleUnlockIntegrations(e)}>
                  <label
                    htmlFor="admin-vault-password"
                    style={{
                      display: "block",
                      fontSize: "0.8rem",
                      fontWeight: 700,
                      color: "#1e293b",
                      marginBottom: 6,
                    }}
                  >
                    Confirm Administrator Password *
                  </label>
                  <div style={{ position: "relative", marginBottom: 12 }}>
                    <input
                      id="admin-vault-password"
                      name="admin_vault_unlock_passcode"
                      type={showVaultPassword ? "text" : "password"}
                      autoComplete="current-password"
                      value={vaultPassword}
                      onChange={(e) => {
                        setVaultPassword(e.target.value);
                        if (vaultError) setVaultError("");
                      }}
                      placeholder="Enter your administrator password"
                      autoFocus
                      style={{
                        width: "100%",
                        height: 44,
                        padding: "0 42px 0 14px",
                        borderRadius: 10,
                        border: `1px solid ${vaultError ? "#f87171" : "#cbd5e1"}`,
                        fontSize: "0.88rem",
                        color: "#0f172a",
                        background: "#ffffff",
                        boxSizing: "border-box",
                        outline: "none",
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowVaultPassword((v) => !v)}
                      aria-label={showVaultPassword ? "Hide password" : "Show password"}
                      style={{
                        position: "absolute",
                        right: 10,
                        top: "50%",
                        transform: "translateY(-50%)",
                        background: "transparent",
                        border: "none",
                        color: "#64748b",
                        cursor: "pointer",
                        padding: 4,
                        display: "flex",
                        alignItems: "center",
                      }}
                    >
                      {showVaultPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>

                  {vaultError && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "9px 12px",
                        borderRadius: 9,
                        background: "#fef2f2",
                        border: "1px solid #fecaca",
                        color: "#b91c1c",
                        fontSize: "0.8rem",
                        fontWeight: 600,
                        marginBottom: 14,
                      }}
                    >
                      <AlertCircle size={15} style={{ flexShrink: 0 }} />
                      <span>{vaultError}</span>
                    </div>
                  )}

                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 6 }}>
                    <span style={{ fontSize: "0.75rem", color: "#64748b" }}>
                      Auto-locks after 15 mins or when you leave
                    </span>
                    <button
                      type="submit"
                      disabled={vaultVerifying}
                      style={{
                        height: 42,
                        padding: "0 20px",
                        borderRadius: 10,
                        border: "none",
                        background: "linear-gradient(135deg, #064e3b 0%, #059669 100%)",
                        color: "#ffffff",
                        fontSize: "0.85rem",
                        fontWeight: 700,
                        cursor: vaultVerifying ? "not-allowed" : "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                        boxShadow: "0 4px 12px rgba(5, 150, 105, 0.25)",
                      }}
                    >
                      {vaultVerifying ? (
                        <>
                          <Loader2 size={15} className="spin" />
                          <span>Verifying…</span>
                        </>
                      ) : (
                        <>
                          <KeyRound size={15} />
                          <span>Unlock Section</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </div>
            ) : (
              <div className="settings-section-content" style={{ padding: 0, background: "transparent", border: "none", boxShadow: "none" }}>
                {/* Unlocked Admin Security Status Bar */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 10,
                    padding: "10px 16px",
                    marginBottom: 14,
                    borderRadius: 12,
                    background: "#ecfdf5",
                    border: "1px solid #a7f3d0",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.81rem", color: "#065f46" }}>
                    <ShieldCheck size={16} color="#059669" />
                    <span>
                      <strong>Admin Security Verified:</strong> Integrations &amp; Tracking unlocked for{" "}
                      <strong>{user?.email || staff?.email}</strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleLockIntegrations}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      height: 30,
                      padding: "0 12px",
                      borderRadius: 8,
                      border: "1px solid #059669",
                      background: "#ffffff",
                      color: "#065f46",
                      fontSize: "0.76rem",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    <Lock size={12} />
                    <span>Lock Section</span>
                  </button>
                </div>

                {activeTab === "geofencing" && <GeofencingSection />}
                {activeTab === "communications" && <CommunicationsSection />}
                {activeTab === "brevoEmail" && <BrevoEmailSection />}
              </div>
            )
          )}
        </main>
      </div>
    </div>
  );
}