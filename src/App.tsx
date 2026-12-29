import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
} from "react-router-dom";

import "./App.css";

import Login from "./pages/Login";
import WelcomeLandingPage from "./pages/WelcomeLandingPage";

import Dashboard from "./pages/Dashboard";
import TmmDashboard from "./pages/TmmDashboard";
import FinanceDashboard from "./pages/FinanceDashboard";
import Sales from "./pages/Sales";
import Outlets from "./pages/Outlets";
import Inventory from "./pages/Inventory";
import Posm from "./pages/Posm";
import Visits from "./pages/Visits";
import CheckIn from "./pages/CheckIn";
import Targets from "./pages/Targets";
import Reports from "./pages/Reports";
import FieldPerformance from "./pages/FieldPerformance";
import Staff from "./pages/Staff";
import TeamActivity from "./pages/TeamActivity";
import Settings from "./pages/Settings";
import NewSalePage from "./pages/NewSalePage";
import Messages from "./pages/Messages";
import Notifications from "./pages/Notifications";

import {
  AuthProvider,
  useAuth,
} from "./context/AuthContext";

import AppLayout from "./components/layout/AppLayout";
import ProtectedRoute from "./routes/ProtectedRoute";
import {
  canAccessInventory,
  canAccessPosm,
  isBrandAmbassadorRole,
  isExecutiveRole,
  isFieldBaOrVsrRole,
  isFinanceManagerRole,
  isHrRole,
  isTradeMarketingManagerRole,
} from "./services/dataScopeService";

function HomeDashboardRoute() {
  const { staff, role, loading } = useAuth();
  if (loading) return null;
  if (isFinanceManagerRole(staff, role)) {
    return <FinanceDashboard />;
  }
  if (isTradeMarketingManagerRole(staff, role)) {
    return <TmmDashboard />;
  }
  if (isExecutiveRole(staff, role)) {
    return <Dashboard />;
  }
  if (isFieldBaOrVsrRole(staff, role)) {
    return <Navigate to="/check-in" replace />;
  }
  return <Navigate to="/sales" replace />;
}

function InventoryRoute({ children }: { children: React.ReactNode }) {
  const { staff, role, loading } = useAuth();
  if (loading) return null;
  if (canAccessInventory(staff, role)) {
    return <>{children}</>;
  }
  if (isTradeMarketingManagerRole(staff, role)) {
    return <Navigate to="/tmm-dashboard" replace />;
  }
  if (isFieldBaOrVsrRole(staff, role)) {
    return <Navigate to="/check-in" replace />;
  }
  return <Navigate to="/" replace />;
}

function PosmRoute({ children }: { children: React.ReactNode }) {
  const { staff, role, loading } = useAuth();
  if (loading) return null;
  if (canAccessPosm(staff, role)) {
    return <>{children}</>;
  }
  if (isFinanceManagerRole(staff, role)) {
    return <Navigate to="/finance" replace />;
  }
  if (isFieldBaOrVsrRole(staff, role)) {
    return <Navigate to="/check-in" replace />;
  }
  return <Navigate to="/" replace />;
}

function FinanceRoute({ children }: { children: React.ReactNode }) {
  const { staff, role, loading } = useAuth();
  if (loading) return null;
  if (isFinanceManagerRole(staff, role)) {
    return <>{children}</>;
  }
  if (isTradeMarketingManagerRole(staff, role)) {
    return <Navigate to="/tmm-dashboard" replace />;
  }
  if (isFieldBaOrVsrRole(staff, role)) {
    return <Navigate to="/check-in" replace />;
  }
  return <Navigate to="/" replace />;
}

function TmmRoute({ children }: { children: React.ReactNode }) {
  const { staff, role, loading } = useAuth();
  if (loading) return null;
  if (isTradeMarketingManagerRole(staff, role)) {
    return <>{children}</>;
  }
  if (isFinanceManagerRole(staff, role)) {
    return <Navigate to="/finance" replace />;
  }
  if (isExecutiveRole(staff, role)) {
    return <Navigate to="/" replace />;
  }
  if (isFieldBaOrVsrRole(staff, role)) {
    return <Navigate to="/check-in" replace />;
  }
  return <Navigate to="/sales" replace />;
}



function NonFinanceRoute({ children }: { children: React.ReactNode }) {
  const { staff, role, loading } = useAuth();
  if (loading) return null;
  if (isFinanceManagerRole(staff, role)) {
    return <Navigate to="/finance" replace />;
  }
  return <>{children}</>;
}

function ReportsRoute({ children }: { children: React.ReactNode }) {
  const { staff, role, loading } = useAuth();
  if (loading) return null;
  if (isFieldBaOrVsrRole(staff, role)) {
    return <Navigate to="/check-in" replace />;
  }
  if (isTradeMarketingManagerRole(staff, role)) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

function BaRestrictedRoute({ children }: { children: React.ReactNode }) {
  const { staff, role, loading } = useAuth();
  if (loading) return null;
  const isBA = isFieldBaOrVsrRole(staff, role);

  if (isBA) {
    return <Navigate to="/check-in" replace />;
  }
  return <>{children}</>;
}

function OutletVisitRoute({ children }: { children: React.ReactNode }) {
  const { staff, role, loading } = useAuth();
  if (loading) return null;
  if (isHrRole(staff, role)) {
    return <Navigate to="/" replace />;
  }
  if (isBrandAmbassadorRole(staff, role)) {
    return <Navigate to="/attendance" replace />;
  }
  return <>{children}</>;
}

function CheckInRoute({ children }: { children: React.ReactNode }) {
  const { staff, role, loading } = useAuth();
  if (loading) return null;
  if (isHrRole(staff, role)) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

function ApplicationRoutes() {
  const { user, staff, role, isPasswordRecovery, mustChangePassword } = useAuth();
  const roleKey = (role?.key || staff?.user_roles?.key || staff?.assigned_role || "").toLowerCase();
  const isBA = roleKey === "brand_ambassador" || roleKey === "ba" || roleKey === "vsr";
  const isTMM = isTradeMarketingManagerRole(staff, role);
  const isFIN = isFinanceManagerRole(staff, role);
  const isExecutive =
    !isTMM &&
    !isFIN &&
    (roleKey === "administrator" ||
      roleKey === "admin" ||
      roleKey === "national_sales_manager" ||
      roleKey === "nsm" ||
      roleKey === "hr" ||
      role?.hierarchy_level === 1 ||
      (role?.hierarchy_level === 2 && role?.can_view_all_sales === true));

  return (
    <Routes>
      <Route
        path="/login"
        element={
          user && !isPasswordRecovery ? (
            <Navigate
              to={
                mustChangePassword
                  ? "/settings?tab=security&forceChange=1"
                  : "/welcome"
              }
              replace
            />
          ) : (
            <Login />
          )
        }
      />

      <Route
        path="/welcome"
        element={
          isPasswordRecovery ? (
            <Navigate to="/login?reset=recovery" replace />
          ) : user ? (
            mustChangePassword ? (
              <Navigate to="/settings?tab=security&forceChange=1" replace />
            ) : (
              <WelcomeLandingPage />
            )
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />

      <Route
        path="/*"
        element={
          isPasswordRecovery ? (
            <Navigate to="/login?reset=recovery" replace />
          ) : (
            <ProtectedRoute>
            <AppLayout>
              <Routes>
                {/* Home Dashboard: Executive Command Center (Admin/NSM/HR) or TMM Dashboard (TMM) */}
                <Route
                  path="/"
                  element={<HomeDashboardRoute />}
                />

                {/* Finance & Accounts Hub (FIN only) */}
                <Route
                  path="/finance"
                  element={
                    <FinanceRoute>
                      <FinanceDashboard />
                    </FinanceRoute>
                  }
                />

                {/* Trade Marketing Manager Dashboard (TMM only) */}
                <Route
                  path="/tmm-dashboard"
                  element={
                    <TmmRoute>
                      <TmmDashboard />
                    </TmmRoute>
                  }
                />

                {/* Unified Field Check-In & Attendance (Hidden from HR) */}
                <Route
                  path="/check-in"
                  element={
                    <CheckInRoute>
                      <CheckIn />
                    </CheckInRoute>
                  }
                />
                <Route
                  path="/attendance"
                  element={
                    <CheckInRoute>
                      <CheckIn />
                    </CheckInRoute>
                  }
                />
                <Route
                  path="/visits/check-in"
                  element={
                    <OutletVisitRoute>
                      <CheckIn />
                    </OutletVisitRoute>
                  }
                />
                <Route
                  path="/visits/new"
                  element={
                    <OutletVisitRoute>
                      <CheckIn />
                    </OutletVisitRoute>
                  }
                />
                <Route
                  path="/new-visit"
                  element={
                    <OutletVisitRoute>
                      <CheckIn />
                    </OutletVisitRoute>
                  }
                />
                <Route
                  path="/outlet-visit"
                  element={
                    <OutletVisitRoute>
                      <CheckIn />
                    </OutletVisitRoute>
                  }
                />

                {/* In-App Communications & Calls (Teams & WhatsApp Hub) */}
                <Route
                  path="/messages"
                  element={<Messages />}
                />

                {/* Sales: Available to BA, sales reps, and managers (Finance uses Finance Hub) */}
                <Route
                  path="/sales"
                  element={
                    <NonFinanceRoute>
                      <Sales />
                    </NonFinanceRoute>
                  }
                />

                <Route
                  path="/sales/tracker"
                  element={
                    <NonFinanceRoute>
                      <Sales />
                    </NonFinanceRoute>
                  }
                />

                <Route
                  path="/sales/new"
                  element={
                    <NonFinanceRoute>
                      <NewSalePage />
                    </NonFinanceRoute>
                  }
                />

                <Route
                  path="/new-sale"
                  element={
                    <NonFinanceRoute>
                      <NewSalePage />
                    </NonFinanceRoute>
                  }
                />

                {/* Outlets Directory: Restricted from BA */}
                <Route
                  path="/outlets"
                  element={
                    <BaRestrictedRoute>
                      <Outlets />
                    </BaRestrictedRoute>
                  }
                />

                {/* Warehouse & Inventory Control: Admin & NSM only */}
                <Route
                  path="/inventory"
                  element={
                    <InventoryRoute>
                      <Inventory />
                    </InventoryRoute>
                  }
                />

                {/* Point of Sales Materials (POSM): TMM, Admin & NSM only */}
                <Route
                  path="/posm"
                  element={
                    <PosmRoute>
                      <Posm />
                    </PosmRoute>
                  }
                />

                {/* Visits / Attendance History */}
                <Route
                  path="/visits"
                  element={<Visits />}
                />

                {/* Targets: Available to BA (sees respective targets) */}
                <Route
                  path="/targets"
                  element={<Targets />}
                />

                <Route
                  path="/reports"
                  element={
                    <ReportsRoute>
                      <Reports />
                    </ReportsRoute>
                  }
                />
                <Route
                  path="/reports/field-performance"
                  element={
                    <ReportsRoute>
                      <FieldPerformance />
                    </ReportsRoute>
                  }
                />

                <Route
                  path="/staff"
                  element={
                    <BaRestrictedRoute>
                      <Staff />
                    </BaRestrictedRoute>
                  }
                />
                <Route
                  path="/team"
                  element={
                    <BaRestrictedRoute>
                      <Staff />
                    </BaRestrictedRoute>
                  }
                />
                <Route
                  path="/visits/activity"
                  element={
                    <BaRestrictedRoute>
                      <TeamActivity />
                    </BaRestrictedRoute>
                  }
                />
                <Route
                  path="/team/activity"
                  element={
                    <BaRestrictedRoute>
                      <TeamActivity />
                    </BaRestrictedRoute>
                  }
                />
                <Route
                  path="/team-activity"
                  element={
                    <BaRestrictedRoute>
                      <TeamActivity />
                    </BaRestrictedRoute>
                  }
                />

                <Route
                  path="/settings"
                  element={<Settings />}
                />

                <Route
                  path="/settings/notifications"
                  element={<Notifications />}
                />

                <Route
                  path="/notifications"
                  element={<Notifications />}
                />

                <Route
                  path="*"
                  element={
                    <Navigate
                      to={isBA ? "/check-in" : isExecutive || isTMM || isFIN ? "/" : "/sales"}
                      replace
                    />
                  }
                />
              </Routes>
            </AppLayout>
          </ProtectedRoute>
          )
        }
      />
    </Routes>
  );
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ApplicationRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;