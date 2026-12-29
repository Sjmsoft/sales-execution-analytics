import { useMemo, useState, useEffect } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import {
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  FileMinus2,
  FileText,
  Gauge,
  Grid,
  History,
  Landmark,
  LayoutDashboard,
  LogOut,
  MapPin,
  MapPinPlus,
  Megaphone,
  MessageSquare,
  Plus,
  Search,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Store,
  Target,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { getUnreadNotificationsCount, subscribeNotifications } from "../../services/notificationService";
import { getUnreadMessagesCount, messagingEvents } from "../../services/messagingService";
import {
  canAccessInventory,
  canAccessPosm,
  getEffectiveRoleKey,
  isAdminRole,
  isBrandAmbassadorRole,
  isExecutiveRole,
  isFieldBaOrVsrRole,
  isFinanceManagerRole,
  isHrRole,
  isTradeMarketingManagerRole,
  isVsrRole,
} from "../../services/dataScopeService";

type MobileNavProps = {
  isDrawerOpen: boolean;
  onOpenDrawer: () => void;
  onCloseDrawer: () => void;
};

export default function MobileNav({
  isDrawerOpen,
  onOpenDrawer,
  onCloseDrawer,
}: MobileNavProps) {
  const location = useLocation();
  const { staff, role, signOut } = useAuth();
  const [searchQuery, setSearchQuery] = useState("");
  const [showQuickActionModal, setShowQuickActionModal] = useState(false);
  const [unreadNotifCount, setUnreadNotifCount] = useState(() => getUnreadNotificationsCount());
  const [unreadMsgCount, setUnreadMsgCount] = useState(() => getUnreadMessagesCount());

  useEffect(() => {
    const unsub = subscribeNotifications((items) => {
      setUnreadNotifCount(items.filter((n) => !n.isRead).length);
    });
    const updateMsgCount = () => setUnreadMsgCount(getUnreadMessagesCount());
    const unsubMsg1 = messagingEvents.on("new_message", updateMsgCount);
    const unsubMsg2 = messagingEvents.on("conversations_updated", updateMsgCount);
    const unsubMsg3 = messagingEvents.on("messages_updated", updateMsgCount);
    return () => {
      unsub();
      unsubMsg1();
      unsubMsg2();
      unsubMsg3();
    };
  }, []);

  // Calculate user initials
  const initials = useMemo(() => {
    if (!staff?.name) return "PE";
    const parts = staff.name.trim().split(" ");
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return staff.name.slice(0, 2).toUpperCase();
  }, [staff?.name]);

  const roleKey = getEffectiveRoleKey(staff, role);
  const isAdmin = isAdminRole(staff, role);
  const isHR = isHrRole(staff, role);
  const isExecutive = isExecutiveRole(staff, role);
  const isTMM = isTradeMarketingManagerRole(staff, role);
  const isFIN = isFinanceManagerRole(staff, role);
  const isBA = isFieldBaOrVsrRole(staff, role);
  const isOnlyBA = isBrandAmbassadorRole(staff, role);
  const hasInventoryAccess = canAccessInventory(staff, role);
  const hasPosmAccess = canAccessPosm(staff, role);
  const isVsr = isVsrRole(staff, role);
  const isAttendanceExcluded =
    isTMM ||
    isHR ||
    isVsr ||
    roleKey === "regional_sales_manager" ||
    roleKey === "rsm" ||
    roleKey === "sales_executive" ||
    roleKey === "se" ||
    roleKey === "national_sales_manager" ||
    roleKey === "nsm";

  // Main drawer navigation groups
  const navSections = useMemo(
    () =>
      isFIN
        ? [
            {
              title: "Finance & Accounts",
              items: [
                { label: "Finance Hub", path: "/", icon: LayoutDashboard, badge: "Home" },
                { label: "Invoicing", path: "/finance?tab=invoicing", icon: FileText, badge: null },
                { label: "Credit Notes", path: "/finance?tab=credit_notes", icon: FileMinus2, badge: null },
                { label: "Purchase Orders", path: "/finance?tab=purchase_orders", icon: ShoppingBag, badge: null },
                { label: "Inventory", path: "/finance?tab=inventory", icon: Boxes, badge: null },
                { label: "Bank & Recon.", path: "/finance?tab=banking", icon: Landmark, badge: null },
                { label: "Expenditure", path: "/finance?tab=expenditure", icon: Wallet, badge: null },
                { label: "Reports", path: "/finance?tab=reports", icon: BarChart3, badge: null },
                { label: "User Guide", path: "/finance?tab=guide", icon: BookOpen, badge: null },
                { label: "Notifications Hub", path: "/notifications", icon: Bell, badge: unreadNotifCount > 0 ? `${unreadNotifCount}` : null },
                { label: "Settings", path: "/settings?tab=security", icon: Settings, badge: null },
              ],
            },
          ]
        : [
      {
        title: "Field & Trade Operations",
        items: [
          ...(isExecutive || isTMM || isFIN ? [{ label: isTMM ? "TMM Dashboard" : isFIN ? "Finance Hub" : "Dashboard", path: "/", icon: LayoutDashboard, badge: "Home" }] : []),
          { label: "Messages & Calls", path: "/messages", icon: MessageSquare, badge: unreadMsgCount > 0 ? `${unreadMsgCount} new` : "Live" },
          { label: "Notifications Hub", path: "/notifications", icon: Bell, badge: unreadNotifCount > 0 ? `${unreadNotifCount}` : null },
          ...(!isHR
            ? [
                {
                  label: isVsr || isTMM
                    ? "Outlet Trade Visit"
                    : isOnlyBA
                    ? "Daily Attendance"
                    : "Check-In & Attendance",
                  path: "/check-in",
                  icon: ClipboardCheck,
                  badge: "GPS",
                },
              ]
            : []),
          {
            label: isOnlyBA ? "Attendance History" : "Outlet Visits History",
            path: isOnlyBA ? "/visits?tab=attendance" : "/visits",
            icon: History,
            badge: null,
          },
          ...(!isBA ? [{ label: "Outlets Directory", path: "/outlets", icon: Store, badge: null }] : []),
          ...(hasInventoryAccess ? [{ label: "Inventory Control", path: "/inventory", icon: Boxes, badge: "Admin" }] : []),
          ...(hasPosmAccess ? [{ label: "POSM Materials", path: "/posm", icon: Megaphone, badge: "TMM" }] : []),
          { label: "Sales Transactions", path: "/sales", icon: ShoppingCart, badge: null },
          ...(!isTMM && !isHR ? [{ label: "Record New Sale", path: "/sales/new", icon: Plus, badge: "Action" }] : []),
          { label: "Sales Targets", path: "/targets", icon: Target, badge: null },
        ],
      },
      ...(!isBA
        ? [
            {
              title: "Analytics & Performance",
              items: [
                ...(!isTMM
                  ? [
                      { label: "Performance Reports", path: "/reports", icon: BarChart3, badge: null },
                      { label: "Field Team Performance", path: "/reports/field-performance", icon: Users, badge: null },
                    ]
                  : []),
                { label: "Team Activity", path: "/visits/activity", icon: Gauge, badge: "Live" },
              ],
            },
            {
              title: "Team & Configuration",
              items: [
                { label: "Field Team Directory", path: "/staff", icon: Users, badge: null },
                {
                  label: isAdmin ? "System Settings" : "Settings",
                  path: isAdmin ? "/settings" : "/settings?tab=security",
                  icon: Settings,
                  badge: null,
                },
              ],
            },
          ]
        : [
            {
              title: "Account & Security",
              items: [
                {
                  label: "Settings",
                  path: "/settings?tab=security",
                  icon: Settings,
                  badge: null,
                },
              ],
            },
          ]),
    ],
    [isAdmin, isHR, isExecutive, isTMM, isFIN, isBA, isOnlyBA, isVsr, isAttendanceExcluded, unreadNotifCount, unreadMsgCount, hasInventoryAccess, hasPosmAccess],
  );

  // Filtered drawer items for search
  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return navSections;
    return navSections
      .map((section) => ({
        ...section,
        items: section.items.filter(
          (item) =>
            item.label.toLowerCase().includes(q) ||
            section.title.toLowerCase().includes(q),
        ),
      }))
      .filter((section) => section.items.length > 0);
  }, [navSections, searchQuery]);

  return (
    <>
      {/* ── 1. Modern Mobile Bottom Navigation Dock ──────────────── */}
      <nav className="mobile-bottom-nav" aria-label="Mobile Bottom Navigation">
        <div className="mobile-bottom-nav-inner">
          {/* 1. Tab 1: Executive Home or Field Sales */}
          <NavLink
            to={isExecutive || isTMM || isFIN ? "/" : "/sales"}
            end={isExecutive || isTMM || isFIN}
            className={({ isActive }) =>
              `mobile-nav-tab ${isActive ? "active" : ""}`
            }
            aria-label={isExecutive || isTMM || isFIN ? "Dashboard" : "Sales"}
          >
            <div className="tab-icon-wrap">
              {isExecutive || isTMM || isFIN ? <LayoutDashboard size={20} /> : <ShoppingCart size={20} />}
            </div>
            <span className="tab-label">{isExecutive || isTMM || isFIN ? "Home" : "Sales"}</span>
          </NavLink>

          {/* 2. Tab 2: Messages & Calls */}
          <NavLink
            to="/messages"
            className={({ isActive }) =>
              `mobile-nav-tab ${isActive ? "active" : ""}`
            }
            aria-label="Messages & Calls"
          >
            <div className="tab-icon-wrap" style={{ position: "relative" }}>
              <MessageSquare size={20} />
              {unreadMsgCount > 0 && (
                <span
                  style={{
                    position: "absolute",
                    top: -4,
                    right: -6,
                    minWidth: 16,
                    height: 16,
                    padding: "0 4px",
                    borderRadius: 999,
                    background: "#ef4444",
                    color: "#ffffff",
                    fontSize: 10,
                    fontWeight: 700,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {unreadMsgCount > 9 ? "9+" : unreadMsgCount}
                </span>
              )}
            </div>
            <span className="tab-label">Messages</span>
          </NavLink>

          {/* 3. Elevated Center Floating Action Button (Quick Field Action Sheet) */}
          <div className="mobile-nav-fab-container">
            <button
              type="button"
              onClick={() => {
                if (isDrawerOpen) onCloseDrawer();
                setShowQuickActionModal((prev) => !prev);
              }}
              className={`mobile-nav-fab ${
                showQuickActionModal ||
                location.pathname.startsWith("/check-in") ||
                location.pathname.startsWith("/attendance") ||
                location.pathname.startsWith("/visits/check-in")
                  ? "active"
                  : ""
              }`}
              aria-label="Quick Field Check-In & Actions"
              style={{ border: "none", cursor: "pointer" }}
            >
              <div className="fab-inner">
                <MapPinPlus size={22} className="fab-icon" />
              </div>
              <span className="fab-pulse-ring" aria-hidden="true" />
            </button>
            <span className="fab-label">Check-In</span>
          </div>

          {/* 4. Visits History Tab */}
          <NavLink
            to={isOnlyBA ? "/visits?tab=attendance" : "/visits"}
            onClick={() => {
              if (isDrawerOpen) onCloseDrawer();
              if (showQuickActionModal) setShowQuickActionModal(false);
            }}
            className={({ isActive }) =>
              `mobile-nav-tab ${isActive ? "active" : ""}`
            }
            aria-label={isOnlyBA ? "Attendance History" : "Outlet Visits History"}
          >
            <div className="tab-icon-wrap">
              {isOnlyBA ? <History size={20} /> : <Store size={20} />}
            </div>
            <span className="tab-label">{isOnlyBA ? "Attendance" : "Visits"}</span>
          </NavLink>

          {/* 5. More Menu Tab */}
          <button
            type="button"
            className={`mobile-nav-tab mobile-nav-more-tab ${
              isDrawerOpen ? "active" : ""
            }`}
            onClick={() => {
              if (showQuickActionModal) setShowQuickActionModal(false);
              if (isDrawerOpen) {
                onCloseDrawer();
              } else {
                onOpenDrawer();
              }
            }}
            aria-label="Open Full Navigation Menu"
            aria-expanded={isDrawerOpen}
          >
            <div className="tab-icon-wrap">
              <Grid size={20} />
            </div>
            <span className="tab-label">More</span>
          </button>
        </div>
      </nav>

      {/* ── 2. Quick Check-In Modal / Sheet ──────────────────────── */}
      {showQuickActionModal && (
        <div
          className="mobile-quick-action-backdrop"
          onClick={() => setShowQuickActionModal(false)}
        >
          <div
            className="mobile-quick-action-sheet"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Choose Check-In Type"
          >
            <div className="sheet-drag-handle" aria-hidden="true" />
            <div className="quick-action-header">
              <div className="quick-action-title">
                <div className="quick-action-icon-badge">
                  <MapPinPlus size={20} />
                </div>
                <div>
                  <h4>Quick Field Check-In</h4>
                  <p>Select your operational activity to log GPS &amp; evidence</p>
                </div>
              </div>
              <button
                type="button"
                className="sheet-close-btn"
                onClick={() => setShowQuickActionModal(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="quick-action-cards">
              {!isOnlyBA && !isHR && (
                <Link
                  to="/visits/check-in"
                  className="quick-action-card highlight-outlet"
                  onClick={() => setShowQuickActionModal(false)}
                >
                  <div className="qa-card-icon">
                    <Store size={22} />
                  </div>
                  <div className="qa-card-copy">
                    <div className="qa-card-badge">Primary</div>
                    <strong>Outlet Visit Check-In</strong>
                    <span>Audit store inventory, verify GPS location &amp; log visit outcome</span>
                  </div>
                  <ChevronRight size={18} className="qa-arrow" />
                </Link>
              )}

              {!isAttendanceExcluded && (
                <Link
                  to="/attendance"
                  className="quick-action-card highlight-shift"
                  onClick={() => setShowQuickActionModal(false)}
                >
                  <div className="qa-card-icon icon-shift">
                    <ClipboardCheck size={22} />
                  </div>
                  <div className="qa-card-copy">
                    <div className="qa-card-badge badge-shift">Shift</div>
                    <strong>Daily Attendance Check-In</strong>
                    <span>Clock into daily work shift with location verification &amp; selfie photo</span>
                  </div>
                  <ChevronRight size={18} className="qa-arrow" />
                </Link>
              )}

              {!isTMM && !isHR && (
                <Link
                  to="/sales/new"
                  className="quick-action-card highlight-sale"
                  onClick={() => setShowQuickActionModal(false)}
                >
                  <div className="qa-card-icon icon-sale">
                    <ShoppingCart size={22} />
                  </div>
                  <div className="qa-card-copy">
                    <div className="qa-card-badge badge-sale">Sales</div>
                    <strong>Record New Sale</strong>
                    <span>Create direct retail sale receipt for an outlet</span>
                  </div>
                  <ChevronRight size={18} className="qa-arrow" />
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── 3. Modern Full Mobile Drawer (Bottom Sheet Style) ─────── */}
      {isDrawerOpen && (
        <div
          className="mobile-drawer-backdrop"
          onClick={onCloseDrawer}
          aria-hidden="true"
        >
          <aside
            className="mobile-drawer-sheet"
            onClick={(e) => e.stopPropagation()}
            aria-label="Mobile Full Navigation"
          >
            {/* Sheet Handle */}
            <div className="sheet-drag-handle" aria-hidden="true" />

            {/* Header with User Info */}
            <div className="mobile-drawer-header">
              <div className="drawer-user-block">
                <div className="drawer-avatar">{initials}</div>
                <div className="drawer-user-meta">
                  <strong>{staff?.name ?? "Sales Staff"}</strong>
                  <div className="drawer-tags-row">
                    <span className="drawer-role-pill">{role?.name ?? "Field Rep"}</span>
                    {staff?.region && (
                      <span className="drawer-region-pill">
                        <MapPin size={10} />
                        {staff.region}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="drawer-close-icon-btn"
                onClick={onCloseDrawer}
                aria-label="Close navigation sheet"
              >
                <X size={18} />
              </button>
            </div>

            {/* Search Navigation Items */}
            <div className="drawer-search-wrap">
              <Search size={15} className="drawer-search-icon" />
              <input
                type="text"
                placeholder="Search pages, reports &amp; actions..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="drawer-search-input"
                aria-label="Search navigation"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="drawer-search-clear"
                  onClick={() => setSearchQuery("")}
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {/* Navigation Lists */}
            <div className="drawer-scroll-body">
              {filteredSections.map((section) => (
                <div key={section.title} className="drawer-nav-section">
                  <h5 className="drawer-section-title">{section.title}</h5>
                  <div className="drawer-nav-grid">
                    {section.items.map((item) => {
                      const Icon = item.icon;
                      const isActive =
                        item.path === "/"
                          ? location.pathname === "/"
                          : location.pathname.startsWith(item.path);

                      return (
                        <NavLink
                          key={item.path + item.label}
                          to={item.path}
                          onClick={onCloseDrawer}
                          end={item.path === "/"}
                          className={`drawer-nav-item ${isActive ? "active" : ""}`}
                        >
                          <div className="drawer-item-left">
                            <div className="drawer-item-icon-box">
                              <Icon size={17} />
                            </div>
                            <span className="drawer-item-label">{item.label}</span>
                          </div>

                          <div className="drawer-item-right">
                            {item.badge && (
                              <span className="drawer-item-badge">{item.badge}</span>
                            )}
                            {isActive ? (
                              <CheckCircle2 size={14} className="drawer-active-check" />
                            ) : (
                              <ChevronRight size={14} className="drawer-chevron" />
                            )}
                          </div>
                        </NavLink>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Footer with Sign Out */}
            <div className="drawer-footer">
              <button
                type="button"
                className="drawer-signout-btn"
                onClick={() => {
                  onCloseDrawer();
                  signOut();
                }}
              >
                <LogOut size={16} />
                <span>Sign Out of Account</span>
              </button>
              <div className="drawer-meta-text">
                <span>Pen Edge Sales Execution</span>
                <span>v1.0.0</span>
              </div>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
