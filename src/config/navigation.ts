export type NavigationItem = {
  label: string;
  path: string;
  icon: string;
  roles: string[];
};

const executiveRoles = [
  "administrator",
  "admin",
  "national_sales_manager",
  "nsm",
  "hr",
];

const generalStaffRoles = [
  "administrator",
  "admin",
  "national_sales_manager",
  "nsm",
  "trade_marketing_manager",
  "tmm",
  "finance_accounts_manager",
  "fin",
  "hr",
  "regional_sales_manager",
  "rsm",
  "sales_executive",
  "se",
  "market_sitter",
];

// BA and VSR roles are permitted on Daily Attendance, Sales, Targets, and Visits (attendance history)
const baAllowedRoles = [
  ...generalStaffRoles,
  "brand_ambassador",
  "ba",
  "vsr",
];

// All staff roles permitted on Messages & Calls and Notifications (Admin, HR, NSM, RSM, SE, BA, VSR, Market Sitter)
const allStaffRoles = [
  ...baAllowedRoles,
  "admin",
  "administrator",
  "hr",
  "national_sales_manager",
  "nsm",
  "trade_marketing_manager",
  "tmm",
  "finance_accounts_manager",
  "fin",
  "regional_sales_manager",
  "rsm",
  "sales_executive",
  "se",
  "market_sitter",
  "brand_ambassador",
  "ba",
  "vsr",
];

export const navigationItems: NavigationItem[] = [
  { label: "Dashboard", path: "/", icon: "dashboard", roles: [...executiveRoles, "trade_marketing_manager", "tmm", "finance_accounts_manager", "fin"] },
  { label: "TMM Dashboard", path: "/tmm-dashboard", icon: "dashboard", roles: ["trade_marketing_manager", "tmm"] },
  { label: "Finance Hub", path: "/finance", icon: "finance", roles: ["finance_accounts_manager", "fin"] },
  { label: "Invoicing", path: "/finance?tab=invoicing", icon: "fin_invoicing", roles: ["finance_accounts_manager", "fin"] },
  { label: "Credit Notes", path: "/finance?tab=credit_notes", icon: "fin_credit_notes", roles: ["finance_accounts_manager", "fin"] },
  { label: "Purchase Orders", path: "/finance?tab=purchase_orders", icon: "fin_po", roles: ["finance_accounts_manager", "fin"] },
  { label: "Inventory", path: "/finance?tab=inventory", icon: "inventory", roles: ["finance_accounts_manager", "fin"] },
  { label: "Bank & Recon.", path: "/finance?tab=banking", icon: "finance", roles: ["finance_accounts_manager", "fin"] },
  { label: "Expenditure", path: "/finance?tab=expenditure", icon: "fin_expenditure", roles: ["finance_accounts_manager", "fin"] },
  { label: "Reports", path: "/finance?tab=reports", icon: "reports", roles: ["finance_accounts_manager", "fin"] },
  { label: "User Guide", path: "/finance?tab=guide", icon: "fin_guide", roles: ["finance_accounts_manager", "fin"] },
  { label: "Check-In & Attendance", path: "/check-in", icon: "attendance", roles: allStaffRoles.filter((r) => r !== "hr") },
  { label: "Messages & Calls", path: "/messages", icon: "messages", roles: allStaffRoles },
  { label: "Sales", path: "/sales", icon: "sales", roles: baAllowedRoles },
  { label: "Targets", path: "/targets", icon: "targets", roles: baAllowedRoles },
  { label: "Outlets", path: "/outlets", icon: "outlets", roles: generalStaffRoles },
  { label: "Inventory", path: "/inventory", icon: "inventory", roles: ["administrator", "admin", "national_sales_manager", "nsm", "finance_accounts_manager", "fin"] },
  { label: "POSM Materials", path: "/posm", icon: "posm", roles: ["administrator", "admin", "national_sales_manager", "nsm", "trade_marketing_manager", "tmm"] },
  { label: "Outlet Visits History", path: "/visits", icon: "visits", roles: allStaffRoles },
  { label: "Reports", path: "/reports", icon: "reports", roles: generalStaffRoles.filter((r) => r !== "trade_marketing_manager" && r !== "tmm") },

  { label: "Field Team Performance", path: "/reports/field-performance", icon: "users", roles: generalStaffRoles.filter((r) => r !== "trade_marketing_manager" && r !== "tmm") },
  { label: "Team", path: "/staff", icon: "team", roles: generalStaffRoles },
  { label: "Team Activity", path: "/visits/activity", icon: "activity", roles: generalStaffRoles },
  { label: "Work Schedules", path: "/settings?tab=workSchedules", icon: "schedules", roles: executiveRoles },
  { label: "Notifications", path: "/notifications", icon: "notifications", roles: allStaffRoles },
  { label: "Settings", path: "/settings", icon: "settings", roles: allStaffRoles },
];
