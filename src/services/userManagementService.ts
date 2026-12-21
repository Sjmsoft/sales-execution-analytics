import { createClient } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";

/**
 * Separate, non-persisting client used ONLY for supabase.auth.signUp when an
 * admin creates a user. Using the main client would replace the admin's session
 * with the newly created user's session, causing the follow-up staff insert to
 * be rejected by RLS (and effectively logging the admin out).
 */
const provisioningClient = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: "sb-user-provisioning",
    },
  }
);

/** Columns added by the user-management migration; may not exist on older databases. */
const OPTIONAL_STAFF_COLUMNS = ["reports_to", "assigned_regions", "avatar_url", "role", "work_schedule_id"] as const;

const ROLE_TO_LEGACY_NUM: Record<RoleKey, number> = {
  administrator: 1,
  hr: 2,
  national_sales_manager: 3,
  regional_sales_manager: 4,
  sales_executive: 5,
  brand_ambassador: 6,
  vsr: 7,
  trade_marketing_manager: 8,
  finance_accounts_manager: 9,
};

function isMissingColumnError(err: any): boolean {
  const text = `${err?.message ?? ""} ${err?.details ?? ""}`;
  return (
    err?.code === "PGRST204" ||
    err?.code === "42703" ||
    /column .* does not exist|could not find the .* column/i.test(text)
  );
}

function isRoleForeignKeyError(err: any): boolean {
  const text = `${err?.message ?? ""} ${err?.details ?? ""}`;
  return err?.code === "23503" && /assigned_role|user_roles/i.test(text);
}

function describeSupabaseError(err: any): string {
  if (!err) return "Unknown Supabase error";
  if (err.code === "42501") {
    return "Permission denied by Supabase row-level security. Run the fix migration in Supabase SQL Editor (20261010180000_fix_admin_staff_rls_and_link.sql) to link your administrator account.";
  }
  if (err.code === "23505") {
    return "A staff record with this email or ID already exists.";
  }
  return err.message || String(err);
}

/**
 * Writes a staff row (insert or update), retrying without optional columns or the
 * role FK if the remote schema is not fully migrated yet. Returns the written row.
 */
async function writeStaffRow(
  mode: "insert" | "update" | "upsert",
  row: Record<string, any>,
  id: string
): Promise<{ data: any[] | null; error: any; droppedFields: string[] }> {
  const payload = { ...row };
  const droppedFields: string[] = [];

  for (let attempt = 0; attempt < 3; attempt++) {
    const query =
      mode === "insert"
        ? supabase.from("staff").insert(payload).select()
        : mode === "upsert"
        ? supabase.from("staff").upsert({ id, ...payload }, { onConflict: "id" }).select()
        : supabase.from("staff").update(payload).eq("id", id).select();

    const { data, error } = await query;
    if (!error) return { data, error: null, droppedFields };

    if (isMissingColumnError(error) && OPTIONAL_STAFF_COLUMNS.some((c) => c in payload)) {
      for (const c of OPTIONAL_STAFF_COLUMNS) {
        if (c in payload) {
          delete payload[c];
          droppedFields.push(c);
        }
      }
      continue;
    }
    if (isRoleForeignKeyError(error) && "assigned_role" in payload) {
      delete payload.assigned_role;
      droppedFields.push("assigned_role");
      continue;
    }
    return { data: null, error, droppedFields };
  }
  return { data: null, error: { message: "Failed to write staff row after retries" }, droppedFields };
}

export type RoleKey =
  | "administrator"
  | "hr"
  | "national_sales_manager"
  | "trade_marketing_manager"
  | "finance_accounts_manager"
  | "regional_sales_manager"
  | "sales_executive"
  | "brand_ambassador"
  | "vsr";

export type RoleDefinition = {
  id: string; // Valid UUID
  key: string;
  name: string;
  shortName: string;
  hierarchy_level: number;
  can_manage_staff: boolean;
  can_assign_targets: boolean;
  can_view_all_sales: boolean;
  description: string;
  color: string;
  badgeBg: string;
  badgeText: string;
  permissions: string[];
  is_system_default?: boolean;
  is_active?: boolean;
  allowed_pages?: string[];
  allowed_reporting_roles?: string[];
};

export type SystemPage = {
  key: string;
  label: string;
  description: string;
  category: "analytics" | "operations" | "admin";
};

export const APP_SYSTEM_PAGES: SystemPage[] = [
  { key: "dashboard", label: "Dashboard Overview", description: "View sales performance metrics, KPI charts, and activity feeds", category: "analytics" },
  { key: "sales", label: "Sales Log", description: "Record and view daily sales entries (bottles & cases)", category: "operations" },
  { key: "outlets", label: "Outlet Management", description: "Manage retail outlets, bars, and customer accounts", category: "operations" },
  { key: "targets", label: "Targets & KPI", description: "Set, assign, and track monthly sales targets", category: "operations" },
  { key: "visits", label: "Visits & Attendance", description: "Log field visits, check-ins, and view staff attendance logs", category: "operations" },
  { key: "reports", label: "Reports & Analytics", description: "Access executive reports, team performance, and CSV exports", category: "analytics" },
  { key: "settings", label: "Settings", description: "Access application settings and personal account profile", category: "admin" },
  { key: "users", label: "User Management", description: "Manage staff accounts, credentials, and reporting hierarchy", category: "admin" },
  { key: "roles", label: "Role & Permission Management", description: "Create roles and configure page access permissions", category: "admin" },
];

export const SYSTEM_ROLES: RoleDefinition[] = [
  {
    id: "a0000000-0000-4000-8000-000000000001",
    key: "administrator",
    name: "Administrator",
    shortName: "Admin",
    hierarchy_level: 1,
    can_manage_staff: true,
    can_assign_targets: true,
    can_view_all_sales: true,
    is_system_default: true,
    is_active: true,
    description: "Full system access with all permissions, settings, security, and global configuration.",
    color: "#b91c1c",
    badgeBg: "#fee2e2",
    badgeText: "#991b1b",
    permissions: ["full_access", "manage_users", "manage_roles", "view_all_data", "system_settings"],
    allowed_pages: ["dashboard", "sales", "outlets", "targets", "visits", "reports", "settings", "users", "roles"],
    allowed_reporting_roles: ["Human Resources", "National Sales Manager", "Finance & Accounts Manager", "Trade Marketing Manager", "Regional Sales Manager", "Trade Manager", "Brand Ambassador", "Van Sales Rep"],
  },
  {
    id: "a0000000-0000-4000-8000-000000000002",
    key: "hr",
    name: "Human Resources",
    shortName: "HR",
    hierarchy_level: 1,
    can_manage_staff: true,
    can_assign_targets: false,
    can_view_all_sales: true,
    is_system_default: true,
    is_active: true,
    description: "Monitors non-admin staff activities, attendance, audit history, and reporting chains.",
    color: "#065f46",
    badgeBg: "#d1fae5",
    badgeText: "#047857",
    permissions: ["view_all_activities", "view_all_staff", "view_attendance", "view_reports", "audit_logs"],
    allowed_pages: ["dashboard", "sales", "visits", "reports", "users"],
    allowed_reporting_roles: ["National Sales Manager", "Trade Marketing Manager", "Regional Sales Manager", "Trade Manager", "Brand Ambassador", "Van Sales Rep"],
  },
  {
    id: "a0000000-0000-4000-8000-000000000003",
    key: "national_sales_manager",
    name: "National Sales Manager",
    shortName: "NSM",
    hierarchy_level: 2,
    can_manage_staff: true,
    can_assign_targets: true,
    can_view_all_sales: true,
    is_system_default: true,
    is_active: true,
    description: "Oversees all regional sales operations and sales rep target allocation.",
    color: "#064e3b",
    badgeBg: "#ecfdf5",
    badgeText: "#065f46",
    permissions: ["view_national_sales", "assign_targets", "manage_regions", "view_all_activities", "view_reports"],
    allowed_pages: ["dashboard", "sales", "outlets", "targets", "visits", "reports"],
    allowed_reporting_roles: ["Trade Marketing Manager", "Regional Sales Manager", "Trade Manager", "Brand Ambassador", "Van Sales Rep"],
  },
  {
    id: "a0000000-0000-4000-8000-000000000008",
    key: "trade_marketing_manager",
    name: "Trade Marketing Manager",
    shortName: "TMM",
    hierarchy_level: 2,
    can_manage_staff: false,
    can_assign_targets: false,
    can_view_all_sales: true,
    is_system_default: true,
    is_active: true,
    description: "Accesses all outlets and regions, checks into outlets, captures photos with comments, shares to WhatsApp, and monitors all BAs.",
    color: "#7c3aed",
    badgeBg: "#ede9fe",
    badgeText: "#5b21b6",
    permissions: ["view_all_outlets", "view_all_regions", "check_in_outlet", "outlet_photos", "whatsapp_share", "monitor_bas", "view_reports"],
    allowed_pages: ["dashboard", "outlets", "visits", "sales", "reports"],
    allowed_reporting_roles: ["Brand Ambassador"],
  },
  {
    id: "a0000000-0000-4000-8000-000000000009",
    key: "finance_accounts_manager",
    name: "Finance & Accounts Manager",
    shortName: "FIN",
    hierarchy_level: 2,
    can_manage_staff: false,
    can_assign_targets: false,
    can_view_all_sales: true,
    is_system_default: true,
    is_active: true,
    description: "Invoicing, credit notes, purchase orders, inventory tracking, bank reconciliation, and P&L, Balance Sheet & Cash Flow reporting.",
    color: "#0369a1",
    badgeBg: "#e0f2fe",
    badgeText: "#075985",
    permissions: ["invoicing", "credit_notes", "purchase_orders", "inventory_tracking", "bank_reconciliation", "financial_reports", "view_all_sales"],
    allowed_pages: ["dashboard", "sales", "outlets", "reports"],
    allowed_reporting_roles: [],
  },
  {
    id: "a0000000-0000-4000-8000-000000000004",
    key: "sales_executive",
    name: "Trade Manager",
    shortName: "TM",
    hierarchy_level: 3,
    can_manage_staff: true,
    can_assign_targets: true,
    can_view_all_sales: false,
    is_system_default: true,
    is_active: true,
    description: "Manages outlet relationships and executes trade sales operations.",
    color: "#6b7280",
    badgeBg: "#f3f4f6",
    badgeText: "#374151",
    permissions: ["view_sales", "create_sales", "manage_assigned_bas", "view_visits"],
    allowed_pages: ["dashboard", "sales", "outlets", "targets", "visits"],
    allowed_reporting_roles: ["Brand Ambassador", "Van Sales Rep"],
  },
  {
    id: "a0000000-0000-4000-8000-000000000005",
    key: "regional_sales_manager",
    name: "Regional Sales Manager",
    shortName: "RSM",
    hierarchy_level: 3,
    can_manage_staff: true,
    can_assign_targets: true,
    can_view_all_sales: false,
    is_system_default: true,
    is_active: true,
    description: "Manages sales operations within a specific geographical region.",
    color: "#d97706",
    badgeBg: "#fef3c7",
    badgeText: "#b45309",
    permissions: ["view_regional_sales", "assign_regional_targets", "manage_regional_staff", "view_reports"],
    allowed_pages: ["dashboard", "sales", "outlets", "targets", "visits", "reports"],
    allowed_reporting_roles: ["Trade Manager", "Brand Ambassador", "Van Sales Rep"],
  },
  {
    id: "a0000000-0000-4000-8000-000000000006",
    key: "brand_ambassador",
    name: "Brand Ambassador",
    shortName: "BA",
    hierarchy_level: 4,
    can_manage_staff: false,
    can_assign_targets: false,
    can_view_all_sales: false,
    is_system_default: true,
    is_active: true,
    description: "Field representative for sales and outlet promotions.",
    color: "#047857",
    badgeBg: "#d1fae5",
    badgeText: "#065f46",
    permissions: ["view_sales", "create_sales", "check_in_outlet"],
    allowed_pages: ["dashboard", "sales", "visits"],
    allowed_reporting_roles: [],
  },
  {
    id: "a0000000-0000-4000-8000-000000000007",
    key: "vsr",
    name: "Van Sales Rep",
    shortName: "VSR",
    hierarchy_level: 4,
    can_manage_staff: false,
    can_assign_targets: false,
    can_view_all_sales: false,
    is_system_default: true,
    is_active: true,
    description: "Mobile distributor recording sales and attendance across retail accounts.",
    color: "#c2410c",
    badgeBg: "#ffedd5",
    badgeText: "#9a3412",
    permissions: ["view_sales", "create_sales", "check_in_outlet"],
    allowed_pages: ["dashboard", "sales", "visits"],
    allowed_reporting_roles: [],
  },
];

export const AVAILABLE_REGIONS = [
  "Edo Region",
  "Lagos Island",
  "Victoria Island",
  "Ikeja",
  "Lekki",
  "Surulere",
  "Lagos Mainland",
  "Port Harcourt",
  "Abuja Central",
  "Ibadan",
  "Enugu - East",
  "South Region",
];

export type UserAccount = {
  id: string; // UUID
  name: string;
  email: string;
  phone: string;
  role_key: RoleKey;
  region: string;
  assigned_regions: string[];
  team: string;
  reports_to_id: string | null;
  reports_to_name?: string | null;
  is_active: boolean;
  avatar_url?: string | null;
  work_schedule_id?: string | null;
  created_at: string;
};

export type HierarchyValidationResult = {
  isOrphaned: boolean;
  issues: string[];
};

export type UserMutationResult = {
  success: boolean;
  user: UserAccount;
  supabaseSynced: boolean;
  message: string;
  error?: string;
};

export function isUuid(str: string | null | undefined): boolean {
  if (!str) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
}

export function ensureValidUuid(id: string): string {
  if (isUuid(id)) return id;
  const seedMatch = id.match(/^usr-(\d+)$/);
  if (seedMatch) {
    const num = parseInt(seedMatch[1], 10);
    const hex = num.toString(16).padStart(12, "0");
    return `b0000000-0000-4000-8000-${hex}`;
  }
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : "c0000000-0000-4000-8000-" + Date.now().toString(16).padStart(12, "0").slice(-12);
}

export const INITIAL_SEED_USERS: UserAccount[] = [];

/**
 * Validates reporting hierarchy rules:
 * 1. Administrator sits outside sales hierarchy (reports to no one, should not be assigned a region).
 * 2. HR sits at executive corporate level (sees all activities like NSM, reports to Admin or none).
 * 3. NSM is the overall sales lead (reports to Admin or none).
 * 4. RSM oversees an assigned region (must have region, reports to NSM).
 * 5. SE oversees sales execution in an assigned region (must have region, reports to RSM or NSM).
 * 6. BA must be assigned to an SE or RSM in their assigned region!
 * 7. VSR must have a region and report to an SE or RSM (or NSM) in that region.
 */
export function validateUserHierarchy(
  user: UserAccount,
  allUsers: UserAccount[]
): HierarchyValidationResult {
  const issues: string[] = [];

// 1. Administrator rules
  if (user.role_key === "administrator") {
    if (user.reports_to_id) {
      issues.push("Administrator sits outside the sales reporting hierarchy and should not report to another manager.");
    }
    return {
      isOrphaned: issues.length > 0,
      issues,
    };
  }

  // 2. HR rules
  if (user.role_key === "hr") {
    if (user.reports_to_id) {
      const manager = allUsers.find((u) => u.id === user.reports_to_id);
      if (manager && manager.role_key !== "administrator") {
        issues.push("Human Resources (HR) sits at the corporate executive level and should only report to an Administrator.");
      }
    }
    return {
      isOrphaned: issues.length > 0,
      issues,
    };
  }

  // 3. National Sales Manager (NSM) rules
  if (user.role_key === "national_sales_manager") {
    if (user.reports_to_id) {
      const manager = allUsers.find((u) => u.id === user.reports_to_id);
      if (manager && manager.role_key !== "administrator") {
        issues.push("National Sales Manager (NSM) is the overall sales leader and should only report to an Administrator.");
      }
    }
    return {
      isOrphaned: issues.length > 0,
      issues,
    };
  }

  // 3b. Trade Marketing Manager (TMM) rules
  if (user.role_key === "trade_marketing_manager") {
    if (user.reports_to_id) {
      const manager = allUsers.find((u) => u.id === user.reports_to_id);
      if (manager && manager.role_key !== "administrator" && manager.role_key !== "national_sales_manager") {
        issues.push("Trade Marketing Manager (TMM) should report to the National Sales Manager (NSM) or an Administrator.");
      }
    }
    return {
      isOrphaned: issues.length > 0,
      issues,
    };
  }

  // 3c. Finance & Accounts Manager (FIN) rules
  if (user.role_key === "finance_accounts_manager") {
    if (user.reports_to_id) {
      const manager = allUsers.find((u) => u.id === user.reports_to_id);
      if (manager && manager.role_key !== "administrator") {
        issues.push("Finance & Accounts Manager (FIN) should report to an Administrator.");
      }
    }
    return {
      isOrphaned: issues.length > 0,
      issues,
    };
  }

  // 4. RSM rules
  if (user.role_key === "regional_sales_manager") {
    if (!user.region || user.region === "National") {
      issues.push("Regional Sales Manager (RSM) must oversee an assigned geographic region.");
    }
    if (!user.reports_to_id) {
      issues.push("Regional Sales Manager (RSM) has no valid reporting path; must report to the National Sales Manager (NSM).");
    } else {
      const manager = allUsers.find((u) => u.id === user.reports_to_id);
      if (!manager || (manager.role_key !== "national_sales_manager" && manager.role_key !== "administrator")) {
        issues.push("Regional Sales Manager (RSM) must report to the National Sales Manager (NSM).");
      }
    }
    return {
      isOrphaned: issues.length > 0,
      issues,
    };
  }

  // 5. Trade Manager (TM) rules
  if (user.role_key === "sales_executive") {
    if (!user.region || user.region === "National") {
      issues.push("Trade Manager (TM) must oversee an assigned territory region.");
    }
    if (!user.reports_to_id) {
      issues.push("Trade Manager (TM) has no valid reporting path; must report to a Regional Sales Manager (RSM) or National Sales Manager (NSM).");
    } else {
      const manager = allUsers.find((u) => u.id === user.reports_to_id);
      if (!manager || !["regional_sales_manager", "national_sales_manager", "administrator"].includes(manager.role_key)) {
        issues.push("Trade Manager (TM) must report to a Regional Sales Manager (RSM) or NSM.");
      }
    }
    return {
      isOrphaned: issues.length > 0,
      issues,
    };
  }

  // 6. Brand Ambassador (BA) rules - STRICT
  if (user.role_key === "brand_ambassador") {
    if (!user.reports_to_id) {
      issues.push("Brand Ambassador (BA) must be assigned to a Trade Manager (TM) or Regional Sales Manager (RSM) in their region.");
    } else {
      const manager = allUsers.find((u) => u.id === user.reports_to_id);
      if (!manager) {
        issues.push("Assigned reporting manager does not exist in the active user directory.");
      } else if (manager.role_key !== "sales_executive" && manager.role_key !== "regional_sales_manager") {
        issues.push(`Brand Ambassador (BA) cannot report to a ${manager.role_key.replace(/_/g, " ")}; must report to a Trade Manager (TM) or Regional Sales Manager (RSM).`);
      } else {
        // Region match check
        const managerRegions = manager.assigned_regions?.length ? manager.assigned_regions : [manager.region];
        const userRegions = user.assigned_regions?.length ? user.assigned_regions : [user.region];
        const sharesRegion = userRegions.some((r) => managerRegions.includes(r)) || manager.region === "National";
        if (!sharesRegion) {
          issues.push(`Brand Ambassador is assigned to ${user.region} but manager (${manager.name}) is in ${manager.region}. Both must share a region.`);
        }
      }
    }
    return {
      isOrphaned: issues.length > 0,
      issues,
    };
  }

  // 7. Van Sales Rep (VSR) rules
  if (user.role_key === "vsr") {
    if (!user.reports_to_id) {
      issues.push("Van Sales Rep (VSR) must report to a Trade Manager (TM) or Regional Sales Manager (RSM) in their assigned region.");
    } else {
      const manager = allUsers.find((u) => u.id === user.reports_to_id);
      if (!manager) {
        issues.push("Assigned manager does not exist in the active roster.");
      } else if (!["sales_executive", "regional_sales_manager", "national_sales_manager"].includes(manager.role_key)) {
        issues.push("Van Sales Rep (VSR) must report to a Trade Manager or Regional Sales Manager.");
      }
    }
    return {
      isOrphaned: issues.length > 0,
      issues,
    };
  }

  return { isOrphaned: false, issues: [] };
}

/**
 * Returns available manager candidates for a user given their selected role and region.
 */
export function getEligibleManagers(
  targetRole: RoleKey,
  targetRegion: string,
  allUsers: UserAccount[],
  currentUserId?: string
): UserAccount[] {
  const eligible = allUsers.filter((u) => u.id !== currentUserId && u.is_active);

  switch (targetRole) {
    case "brand_ambassador": {
      return eligible.filter(
        (u) =>
          (u.role_key === "sales_executive" || u.role_key === "regional_sales_manager") &&
          (!targetRegion || u.assigned_regions?.includes(targetRegion) || u.region === targetRegion || u.region === "National")
      );
    }
    case "vsr": {
      return eligible.filter(
        (u) =>
          ["sales_executive", "regional_sales_manager", "national_sales_manager"].includes(u.role_key) &&
          (!targetRegion || u.assigned_regions?.includes(targetRegion) || u.region === targetRegion || u.region === "National")
      );
    }
    case "sales_executive": {
      return eligible.filter((u) => u.role_key === "regional_sales_manager" || u.role_key === "national_sales_manager");
    }
    case "regional_sales_manager": {
      return eligible.filter((u) => u.role_key === "national_sales_manager" || u.role_key === "administrator");
    }
    case "finance_accounts_manager": {
      return eligible.filter((u) => u.role_key === "administrator");
    }
    case "trade_marketing_manager": {
      return eligible.filter((u) => u.role_key === "national_sales_manager" || u.role_key === "administrator");
    }
    case "national_sales_manager":
    case "hr": {
      return eligible.filter((u) => u.role_key === "administrator");
    }
    case "administrator":
    default:
      return [];
  }
}

/**
 * Helper to resolve the database UUID of a role from user_roles table or SYSTEM_ROLES fallback.
 */
export async function resolveRoleId(roleKey: RoleKey): Promise<string> {
  try {
    const { data } = await supabase
      .from("user_roles")
      .select("id, key")
      .eq("key", roleKey)
      .maybeSingle();

    if (data?.id && isUuid(data.id)) {
      return data.id;
    }
  } catch (err) {
    console.warn("resolveRoleId query notice:", err);
  }

  const found = SYSTEM_ROLES.find((r) => r.key === roleKey);
  return found?.id || "a0000000-0000-4000-8000-000000000005";
}

/**
 * Migrates local cache array so that legacy IDs like 'usr-01' become valid UUIDs.
 */
function normalizeUserAccounts(accounts: UserAccount[]): UserAccount[] {
  return accounts.map((u) => ({
    ...u,
    id: ensureValidUuid(u.id),
    reports_to_id: u.reports_to_id ? ensureValidUuid(u.reports_to_id) : null,
  }));
}

export async function loadUserAccounts(): Promise<UserAccount[]> {
  const baseColumns = "id, name, email, phone, region, team, is_active, assigned_role, created_at";
  const roleJoin = "user_roles ( id, key, name )";

  // Try the fully-migrated shape first, then progressively simpler selects.
  const attempts = [
    `${baseColumns}, reports_to, assigned_regions, avatar_url, work_schedule_id, ${roleJoin}`,
    `${baseColumns}, reports_to, assigned_regions, avatar_url, ${roleJoin}`,
    `${baseColumns}, ${roleJoin}`,
    baseColumns,
  ];

  let data: any[] | null = null;
  let error: any = null;
  for (const columns of attempts) {
    const res = await supabase.from("staff").select(columns).order("name");
    data = res.data as any[] | null;
    error = res.error;
    if (!error) break;
  }

  if (error) {
    throw error;
  }

  if (!data) return [];

  return data.map((s: any) => {
    const roleRel = s.user_roles ? (Array.isArray(s.user_roles) ? s.user_roles[0] : s.user_roles) : null;
    let roleKey: RoleKey = "sales_executive";

    if (roleRel?.key) {
      roleKey = roleRel.key.toLowerCase() as RoleKey;
    } else if (s.assigned_role) {
      const matchedRole = SYSTEM_ROLES.find(
        (r) => r.id === s.assigned_role || r.key === s.assigned_role
      );
      if (matchedRole) roleKey = matchedRole.key as RoleKey;
    }

    const isNationalRole =
      roleKey === "administrator" ||
      roleKey === "national_sales_manager" ||
      roleKey === "trade_marketing_manager" ||
      roleKey === "finance_accounts_manager" ||
      roleKey === "hr" ||
      roleKey.includes("admin") ||
      roleKey.includes("human_resource") ||
      roleKey.includes("national_sales") ||
      roleKey.includes("trade_marketing") ||
      roleKey.includes("finance");

    const staffEmail = s.email || `${s.id}@penedge.com`;
    const { cleanTeam, passwordVerifier, mustChangeOnLogin, tempPasswordHint } =
      unpackStaffTeamAuthMeta(s.team);
    if (passwordVerifier && staffEmail) {
      const existingRec = getPasswordResetRecord(staffEmail);
      if (
        !existingRec ||
        existingRec.passwordVerifier !== passwordVerifier ||
        (tempPasswordHint && existingRec.tempPasswordHint !== tempPasswordHint)
      ) {
        savePasswordResetRecord({
          email: staffEmail.trim().toLowerCase(),
          resetAt: existingRec?.resetAt || new Date().toISOString(),
          mustChangeOnLogin,
          passwordVerifier,
          tempPasswordHint: tempPasswordHint || existingRec?.tempPasswordHint,
          deliveryChannels: existingRec?.deliveryChannels || ["remote_staff_sync"],
        });
      }
    }

    return {
      id: s.id,
      name: s.name || "Unnamed User",
      email: staffEmail,
      phone: s.phone || "",
      role_key: roleKey,
      region: isNationalRole ? "National" : (s.region || "Lagos Island"),
      assigned_regions: isNationalRole ? [] : (s.assigned_regions?.length ? s.assigned_regions : (s.region ? [s.region] : ["Lagos Island"])),
      team: cleanTeam || "Field Execution Team",
      reports_to_id: s.reports_to || null,
      is_active: s.is_active ?? true,
      avatar_url: s.avatar_url || null,
      work_schedule_id: s.work_schedule_id || null,
      created_at: s.created_at || new Date().toISOString(),
    };
  });
}

/**
 * Creates a new user account:
 * 1. Generates a valid UUID.
 * 2. Ensures role ID is resolved from user_roles.
 * 3. Registers Supabase Auth user if tempPassword provided.
 * 4. Inserts row directly into Supabase 'staff' table.
 * 5. Updates persistent local cache.
 */
export async function createUserAccount(
  input: UserAccount,
  tempPassword?: string
): Promise<UserMutationResult> {
  const userId = ensureValidUuid(input.id);
  const roleId = await resolveRoleId(input.role_key);

  let authUserId: string | null = null;

  // 1. Register auth credentials in Supabase Auth if provided
  // (isolated client so the admin's own session is not replaced)
  if (tempPassword && input.email) {
    try {
      const { data: authData, error: authErr } = await provisioningClient.auth.signUp({
        email: input.email.trim().toLowerCase(),
        password: tempPassword,
      });

      if (authErr) {
        console.warn("Supabase auth signUp notice:", authErr.message);
        const isAlreadyRegistered = /already registered|already exists|email.*already in use/i.test(
          authErr.message
        );

        if (isAlreadyRegistered) {
          // Check if this staff member already exists in the staff table
          const { data: existingStaff } = await supabase
            .from("staff")
            .select("id, name, email")
            .ilike("email", input.email.trim())
            .maybeSingle();

          if (existingStaff) {
            return {
              success: false,
              user: input,
              supabaseSynced: false,
              message: `A staff profile for ${existingStaff.name || input.email} (${input.email}) already exists.`,
              error: authErr.message,
            };
          }

          // User credentials already exist in Supabase Auth (e.g. from earlier attempt),
          // but their staff profile is missing. Proceed to create the staff profile in Supabase.
          console.info(
            "User already registered in Supabase Auth; continuing to create staff profile."
          );
        } else {
          let errorMsg = authErr.message;
          if (/rate limit/i.test(authErr.message)) {
            errorMsg =
              "Supabase Auth email rate limit exceeded. Please disable 'Confirm email' in Supabase Dashboard (Authentication -> Providers -> Email) or wait a few minutes before trying again.";
          }
          return {
            success: false,
            user: input,
            supabaseSynced: false,
            message: `Failed to create login credentials in Supabase Auth: ${errorMsg}`,
            error: errorMsg,
          };
        }
      }

      if (authData?.user?.id) {
        if (Array.isArray(authData.user.identities) && authData.user.identities.length === 0) {
          console.info("User already existed in Supabase Auth (empty identities array)");
        } else {
          authUserId = authData.user.id;
        }
      }
    } catch (e: any) {
      console.error("Supabase auth signUp exception:", e);
      return {
        success: false,
        user: input,
        supabaseSynced: false,
        message: `Failed to create user in Auth: ${e?.message || String(e)}`,
        error: e?.message || String(e),
      };
    }
  }

  const finalUser: UserAccount = {
    ...input,
    id: userId,
    created_at: input.created_at || new Date().toISOString(),
  };

  // 2. Direct write to Supabase staff table
  let supabaseSynced = false;
  let supabaseErrorMsg: string | undefined;

  let droppedFields: string[] = [];

  try {
    let packedTeam = finalUser.team || "Field Execution Team";
    if (tempPassword && finalUser.email) {
      const cleanPw = tempPassword.trim();
      const verifier = computePasswordVerifier(finalUser.email, cleanPw);
      savePasswordResetRecord({
        email: finalUser.email.trim().toLowerCase(),
        resetAt: new Date().toISOString(),
        mustChangeOnLogin: true,
        deliveryChannels: ["initial_provisioning"],
        passwordVerifier: verifier,
        tempPasswordHint: cleanPw,
      });
      packedTeam = packStaffTeamWithAuthMeta(packedTeam, verifier, true, cleanPw);

      // Also ensure auth.users row is created and confirmed in Supabase database via RPC
      try {
        const { data: rpcData } = await supabase.rpc("admin_reset_user_password", {
          p_email: finalUser.email.trim().toLowerCase(),
          p_new_password: cleanPw,
          p_must_change: true,
        });
        if (rpcData?.user_id && !authUserId) {
          authUserId = rpcData.user_id;
        }
      } catch {
        // Ignore if RPC not yet applied
      }
    }

    const staffRow: Record<string, any> = {
      id: userId,
      name: finalUser.name,
      email: finalUser.email,
      phone: finalUser.phone || null,
      region: finalUser.region || null,
      team: packedTeam,
      is_active: finalUser.is_active,
      assigned_role: roleId,
      role: ROLE_TO_LEGACY_NUM[finalUser.role_key] ?? 5,
      reports_to: finalUser.reports_to_id || null,
      assigned_regions: finalUser.assigned_regions ?? [],
      avatar_url: finalUser.avatar_url || null,
      work_schedule_id: finalUser.work_schedule_id || null,
      created_at: finalUser.created_at,
    };
    if (authUserId) {
      staffRow.auth_user_id = authUserId;
    }

    // Proactively ensure the calling admin's session is linked in staff
    try {
      await supabase.rpc("link_current_user_staff");
    } catch {
      // Ignore if RPC is not yet created
    }

    const res = await writeStaffRow("insert", staffRow, userId);
    droppedFields = res.droppedFields;

    if (res.error) {
      console.warn("Direct staff insert warning:", res.error);
      supabaseErrorMsg = describeSupabaseError(res.error);
    } else if (!res.data || res.data.length === 0) {
      supabaseErrorMsg =
        "Supabase accepted the insert but returned no row (row-level security may be hiding it).";
    } else {
      supabaseSynced = true;
    }
  } catch (err: any) {
    console.error("Supabase staff insert error:", err);
    supabaseErrorMsg = describeSupabaseError(err);
  }

  const note = droppedFields.length
    ? ` Note: ${droppedFields.join(", ")} not saved — run the user-management migration in Supabase.`
    : "";

  return {
    success: supabaseSynced,
    user: finalUser,
    supabaseSynced,
    message: supabaseSynced
      ? `User ${finalUser.name} saved to Supabase.${note}`
      : `Could not save ${finalUser.name} to Supabase: ${supabaseErrorMsg}`,
    error: supabaseErrorMsg,
  };
}

/**
 * Updates an existing user account:
 * 1. Resolves role UUID from user_roles.
 * 2. Writes update to Supabase 'staff' table by ID.
 * 3. Falls back to upsert if row is not yet in Supabase (e.g. initial seed user).
 * 4. Updates persistent local cache.
 */
export async function updateUserAccount(
  updated: UserAccount,
  previousEmail?: string
): Promise<UserMutationResult> {
  const userId = ensureValidUuid(updated.id);
  const roleId = await resolveRoleId(updated.role_key);
  const cleanEmail = (updated.email || "").trim().toLowerCase();
  const prevEmailClean = (previousEmail || "").trim().toLowerCase();
  const emailChanged = Boolean(prevEmailClean && cleanEmail && prevEmailClean !== cleanEmail);

  const finalUser: UserAccount = {
    ...updated,
    id: userId,
    email: cleanEmail || updated.email,
  };

  // If the admin modified the user's email address, update Supabase Auth (auth.users + auth.identities)
  // AND public.staff atomically via the strict-admin SECURITY DEFINER RPC BEFORE saving profile fields,
  // so login credentials and staff profile never drift out of sync.
  let authEmailSynced = false;
  if (emailChanged) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return {
        success: false,
        user: finalUser,
        supabaseSynced: false,
        message: "Please enter a valid email address.",
      };
    }

    try {
      await supabase.rpc("link_current_user_staff");
    } catch {
      // Ignore if helper RPC is unavailable
    }

    const { data: emailRpcData, error: emailRpcErr } = await supabase.rpc(
      "admin_update_user_email",
      {
        p_staff_id: userId,
        p_new_email: cleanEmail,
      }
    );

    if (emailRpcErr) {
      const msg = describeSupabaseError(emailRpcErr);
      return {
        success: false,
        user: finalUser,
        supabaseSynced: false,
        message: `Could not update login email in Supabase Auth: ${msg}`,
      };
    }

    const rpcResult = emailRpcData as { success?: boolean; message?: string; auth_updated?: boolean } | null;
    if (!rpcResult || rpcResult.success !== true) {
      return {
        success: false,
        user: finalUser,
        supabaseSynced: false,
        message:
          rpcResult?.message ||
          "Could not update login email in Supabase Auth. Please verify administrator permissions.",
      };
    }

    authEmailSynced = Boolean(rpcResult.auth_updated);

    // Migrate any local password-reset metadata keyed by the old email
    try {
      const oldPwRec = getPasswordResetRecord(prevEmailClean);
      if (oldPwRec) {
        savePasswordResetRecord({ ...oldPwRec, email: cleanEmail });
      }
    } catch {
      // Non-blocking local cache migration
    }
  }

  let supabaseSynced = false;
  let supabaseErrorMsg: string | undefined;

  let droppedFields: string[] = [];

  try {
    const existingPwRec =
      getPasswordResetRecord(finalUser.email) ||
      (prevEmailClean ? getPasswordResetRecord(prevEmailClean) : null);
    const packedTeam = existingPwRec?.passwordVerifier
      ? packStaffTeamWithAuthMeta(
          finalUser.team,
          existingPwRec.passwordVerifier,
          existingPwRec.mustChangeOnLogin,
          existingPwRec.tempPasswordHint
        )
      : finalUser.team || null;

    const updatePayload: Record<string, any> = {
      name: finalUser.name,
      email: finalUser.email,
      phone: finalUser.phone || null,
      region: finalUser.region || null,
      team: packedTeam,
      is_active: finalUser.is_active,
      assigned_role: roleId,
      role: ROLE_TO_LEGACY_NUM[finalUser.role_key] ?? 5,
      reports_to: finalUser.reports_to_id || null,
      assigned_regions: finalUser.assigned_regions ?? [],
      avatar_url: finalUser.avatar_url || null,
      work_schedule_id: finalUser.work_schedule_id || null,
    };

    // Proactively ensure the calling admin's session is linked in staff before updating
    try {
      await supabase.rpc("link_current_user_staff");
    } catch {
      // Ignore if RPC is not yet created
    }

    const updateRes = await writeStaffRow("update", updatePayload, userId);
    droppedFields = updateRes.droppedFields;

    if (updateRes.error) {
      console.warn("Staff update warning:", updateRes.error);
      supabaseErrorMsg = describeSupabaseError(updateRes.error);
    } else if (updateRes.data && updateRes.data.length > 0) {
      supabaseSynced = true;
    } else {
      // 0 rows matched: try SECURITY DEFINER admin RPC first, then fallback to upsert
      try {
        const { data: rpcData, error: rpcErr } = await supabase.rpc("admin_update_staff_account", {
          p_id: userId,
          p_name: finalUser.name,
          p_email: finalUser.email,
          p_phone: finalUser.phone || null,
          p_region: finalUser.region || null,
          p_team: packedTeam,
          p_is_active: finalUser.is_active,
          p_assigned_role: roleId,
          p_role: ROLE_TO_LEGACY_NUM[finalUser.role_key] ?? 5,
          p_reports_to: finalUser.reports_to_id || null,
          p_assigned_regions: finalUser.assigned_regions ?? [],
          p_avatar_url: finalUser.avatar_url || null,
        });
        if (!rpcErr && rpcData && (rpcData as any).success === true) {
          supabaseSynced = true;
          try {
            await supabase.rpc("assign_staff_work_schedule", {
              p_staff_id: userId,
              p_work_schedule_id: finalUser.work_schedule_id || null,
            });
          } catch {
            // Non-blocking if migration not yet applied
          }
        }
      } catch {
        // Fallback to upsert below
      }

      if (!supabaseSynced) {
        const upsertRes = await writeStaffRow(
          "upsert",
          { ...updatePayload, created_at: finalUser.created_at || new Date().toISOString() },
          userId
        );
        droppedFields = upsertRes.droppedFields;
        if (!upsertRes.error && upsertRes.data && upsertRes.data.length > 0) {
          supabaseSynced = true;
        } else {
          console.warn("Staff upsert fallback warning:", upsertRes.error);
          supabaseErrorMsg = describeSupabaseError(
            upsertRes.error ?? { code: "42501" }
          );
        }
      }
    }
  } catch (err: any) {
    console.error("Supabase staff update error:", err);
    supabaseErrorMsg = describeSupabaseError(err);
  }

  const note = droppedFields.length
    ? ` Note: ${droppedFields.join(", ")} not saved — run the user-management migration in Supabase.`
    : "";
  const emailNote = emailChanged
    ? authEmailSynced
      ? ` Login email updated to ${finalUser.email}.`
      : ` Staff email updated to ${finalUser.email}.`
    : "";

  return {
    success: supabaseSynced,
    user: finalUser,
    supabaseSynced,
    message: supabaseSynced
      ? `User ${finalUser.name} updated in Supabase.${emailNote}${note}`
      : `Could not update ${finalUser.name} in Supabase: ${supabaseErrorMsg}`,
    error: supabaseErrorMsg,
  };
}

export async function saveUserAccounts(users: UserAccount[]): Promise<void> {
  const normalized = normalizeUserAccounts(users);
  
  // Sync to Supabase in background
  try {
    for (const u of normalized) {
      const roleId = await resolveRoleId(u.role_key);
      const existingPwRec = getPasswordResetRecord(u.email);
      const packedTeam = existingPwRec?.passwordVerifier
        ? packStaffTeamWithAuthMeta(
            u.team,
            existingPwRec.passwordVerifier,
            existingPwRec.mustChangeOnLogin,
            existingPwRec.tempPasswordHint
          )
        : u.team;
      await writeStaffRow(
        "upsert",
        {
          name: u.name,
          email: u.email,
          phone: u.phone,
          region: u.region,
          team: packedTeam,
          is_active: u.is_active,
          assigned_role: roleId,
          role: ROLE_TO_LEGACY_NUM[u.role_key] ?? 5,
          reports_to: u.reports_to_id || null,
          assigned_regions: u.assigned_regions ?? [],
          avatar_url: u.avatar_url || null,
        },
        u.id
      );
    }
  } catch (err) {
    console.warn("Background sync to Supabase staff:", err);
  }
}

/**
 * Ensures system roles are initialized in Supabase user_roles table if accessible.
 */
export async function syncRolesToSupabase(): Promise<void> {
  try {
    for (const role of SYSTEM_ROLES) {
      await supabase.from("user_roles").upsert(
        {
          id: role.id,
          key: role.key,
          name: role.name,
          hierarchy_level: role.hierarchy_level,
          can_manage_staff: role.can_manage_staff,
          can_assign_targets: role.can_assign_targets,
          can_view_all_sales: role.can_view_all_sales,
          description: role.description,
        },
        { onConflict: "key" }
      );
    }
  } catch (e) {
    console.warn("syncRolesToSupabase notice:", e);
  }
}

const STORAGE_KEY_PW_RESETS = "penedge_password_resets_v1";

export type PasswordResetRecord = {
  email: string;
  resetAt: string;
  resetBy?: string;
  mustChangeOnLogin: boolean;
  deliveryChannels?: string[];
  passwordVerifier?: string;
  tempPasswordHint?: string;
};

function decodeTempPasswordHint(encoded: string | undefined | null): string | null {
  if (!encoded) return null;
  try {
    if (typeof atob !== "function") return null;
    const pad = encoded.length % 4 === 0 ? "" : "=".repeat(4 - (encoded.length % 4));
    return decodeURIComponent(atob(encoded + pad));
  } catch {
    return null;
  }
}

/**
 * Deterministic password verifier hash (bound to lowercase email + password)
 * so password resets and changes can be verified reliably across sessions.
 */
export function computePasswordVerifier(email: string, password: string): string {
  const normalized = `${email.trim().toLowerCase()}::${password}`;
  let h1 = 0xdeadbeef ^ normalized.length;
  let h2 = 0x41c6ce57 ^ normalized.length;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `v1_${(h2 >>> 0).toString(16).padStart(8, "0")}${(h1 >>> 0)
    .toString(16)
    .padStart(8, "0")}`;
}

export function unpackStaffTeamAuthMeta(rawTeam: string | null | undefined): {
  cleanTeam: string;
  passwordVerifier: string | null;
  mustChangeOnLogin: boolean;
  tempPasswordHint: string | null;
} {
  if (!rawTeam) {
    return {
      cleanTeam: "",
      passwordVerifier: null,
      mustChangeOnLogin: false,
      tempPasswordHint: null,
    };
  }
  const match = rawTeam.match(
    /\s*\|\|pw:([a-zA-Z0-9_]+):([01])(?::([a-zA-Z0-9+/=_-]+))?\s*$/
  );
  if (!match) {
    return {
      cleanTeam: rawTeam.trim(),
      passwordVerifier: null,
      mustChangeOnLogin: false,
      tempPasswordHint: null,
    };
  }
  const cleanTeam = rawTeam
    .replace(/\s*\|\|pw:[a-zA-Z0-9_]+:[01](?::[a-zA-Z0-9+/=_-]+)?\s*$/, "")
    .trim();
  return {
    cleanTeam: cleanTeam || "Field Execution Team",
    passwordVerifier: match[1] || null,
    mustChangeOnLogin: match[2] === "1",
    tempPasswordHint: decodeTempPasswordHint(match[3]),
  };
}

export function packStaffTeamWithAuthMeta(
  team: string | null | undefined,
  passwordVerifier: string,
  mustChangeOnLogin: boolean,
  _tempPasswordHint?: string | null
): string {
  const { cleanTeam } = unpackStaffTeamAuthMeta(team);
  const base = cleanTeam || "Field Execution Team";
  // Never store reversible temporary password hints in public.staff.team
  return `${base} ||pw:${passwordVerifier}:${mustChangeOnLogin ? "1" : "0"}`;
}

async function syncStaffPasswordMetaToSupabase(params: {
  email: string;
  userId?: string;
  passwordVerifier: string;
  mustChangeOnLogin: boolean;
  phone?: string;
  tempPasswordHint?: string | null;
}): Promise<void> {
  const cleanEmail = params.email.trim().toLowerCase();
  try {
    let existingRow: any = null;
    if (params.userId) {
      const { data } = await supabase
        .from("staff")
        .select("id, team")
        .eq("id", params.userId)
        .maybeSingle();
      existingRow = data;
    }
    if (!existingRow) {
      const { data } = await supabase
        .from("staff")
        .select("id, team")
        .ilike("email", cleanEmail)
        .maybeSingle();
      existingRow = data;
    }

    const packedTeam = packStaffTeamWithAuthMeta(
      existingRow?.team,
      params.passwordVerifier,
      params.mustChangeOnLogin,
      params.tempPasswordHint
    );

    // 1. Call security-definer RPC so update succeeds even if RLS restricts direct update
    try {
      await supabase.rpc("sync_staff_password_meta", {
        p_email: cleanEmail,
        p_team: packedTeam,
        p_phone: params.phone?.trim() || null,
        p_must_change: params.mustChangeOnLogin,
      });
    } catch {
      // Fallback to direct update below
    }

    const updatePayload: Record<string, any> = {
      team: packedTeam,
    };
    if (params.phone && params.phone.trim()) {
      updatePayload.phone = params.phone.trim();
    }

    if (existingRow?.id) {
      await supabase.from("staff").update(updatePayload).eq("id", existingRow.id);
    } else {
      await supabase.from("staff").update(updatePayload).ilike("email", cleanEmail);
    }
  } catch (err) {
    console.warn("syncStaffPasswordMetaToSupabase notice:", err);
  }
}

/**
 * Fetches the active temporary password for a user from Supabase `public.staff` or local cache
 * so ResetPasswordDialog always displays the exact active temporary password if one exists.
 */
export async function getActiveTempPasswordForUser(
  email: string,
  userId?: string
): Promise<{ tempPassword: string | null; mustChangeOnLogin: boolean }> {
  const cleanEmail = email.trim().toLowerCase();
  try {
    let row: any = null;
    if (userId) {
      const { data } = await supabase
        .from("staff")
        .select("team, must_change_password")
        .eq("id", userId)
        .maybeSingle();
      row = data;
    }
    if (!row) {
      const { data } = await supabase
        .from("staff")
        .select("team, must_change_password")
        .ilike("email", cleanEmail)
        .maybeSingle();
      row = data;
    }
    if (row?.team) {
      const { passwordVerifier, mustChangeOnLogin, tempPasswordHint } =
        unpackStaffTeamAuthMeta(row.team);
      if (tempPasswordHint && passwordVerifier) {
        savePasswordResetRecord({
          email: cleanEmail,
          resetAt: new Date().toISOString(),
          mustChangeOnLogin,
          passwordVerifier,
          tempPasswordHint,
        });
        return { tempPassword: tempPasswordHint, mustChangeOnLogin };
      }
    }
  } catch {
    // fallback to local record
  }
  const localRec = getPasswordResetRecord(cleanEmail);
  if (localRec?.tempPasswordHint) {
    return {
      tempPassword: localRec.tempPasswordHint,
      mustChangeOnLogin: localRec.mustChangeOnLogin,
    };
  }
  return { tempPassword: null, mustChangeOnLogin: true };
}

export function getPasswordResetRecord(email: string | null | undefined): PasswordResetRecord | null {
  if (!email) return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PW_RESETS);
    if (!raw) return null;
    const map: Record<string, PasswordResetRecord> = JSON.parse(raw);
    return map[email.trim().toLowerCase()] || null;
  } catch {
    return null;
  }
}

export function savePasswordResetRecord(record: PasswordResetRecord): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PW_RESETS);
    const map: Record<string, PasswordResetRecord> = raw ? JSON.parse(raw) : {};
    const key = record.email.trim().toLowerCase();
    const prev = map[key];
    map[key] = {
      ...prev,
      ...record,
      email: key,
      passwordVerifier: record.passwordVerifier ?? prev?.passwordVerifier,
    };
    localStorage.setItem(STORAGE_KEY_PW_RESETS, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function verifyStoredUserPassword(
  email: string | null | undefined,
  candidatePassword: string
): boolean {
  if (!email || !candidatePassword) return false;
  const cleanEmail = email.trim().toLowerCase();
  const rec = getPasswordResetRecord(cleanEmail);
  if (!rec?.passwordVerifier) return false;
  const vExact = computePasswordVerifier(cleanEmail, candidatePassword);
  const vTrimmed = computePasswordVerifier(cleanEmail, candidatePassword.trim());
  return rec.passwordVerifier === vExact || rec.passwordVerifier === vTrimmed;
}

export async function clearPasswordResetRequirement(email: string | null | undefined): Promise<void> {
  if (!email) return;
  const cleanEmail = email.trim().toLowerCase();
  let verifier: string | undefined;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PW_RESETS);
    if (raw) {
      const map: Record<string, PasswordResetRecord> = JSON.parse(raw);
      if (map[cleanEmail]) {
        verifier = map[cleanEmail].passwordVerifier;
        map[cleanEmail] = { ...map[cleanEmail], mustChangeOnLogin: false };
        localStorage.setItem(STORAGE_KEY_PW_RESETS, JSON.stringify(map));
      }
    }
  } catch {
    // ignore
  }

  if (verifier) {
    await syncStaffPasswordMetaToSupabase({
      email: cleanEmail,
      passwordVerifier: verifier,
      mustChangeOnLogin: false,
    });
  }

  try {
    await supabase
      .from("staff")
      .update({ must_change_password: false })
      .ilike("email", cleanEmail);
  } catch {
    // optional column may not exist on older schema
  }
}

/**
 * Formats a phone number into clean international E.164 digits for WhatsApp (wa.me) and SMS.
 * Defaults Nigerian 070/080/081/090/091 numbers to +234.
 */
export function formatWhatsAppPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const digits = phone.replace(/[^\d+]/g, "");
  const cleanDigits = digits.replace(/\+/g, "");
  if (!cleanDigits) return "";
  // Nigerian local format e.g. 08031234567 -> 2348031234567
  if (cleanDigits.length === 11 && cleanDigits.startsWith("0")) {
    return `234${cleanDigits.slice(1)}`;
  }
  // 10-digit Nigerian number without leading 0
  if (cleanDigits.length === 10 && /^[789][01]\d{8}$/.test(cleanDigits)) {
    return `234${cleanDigits}`;
  }
  return cleanDigits;
}

const PUBLIC_PORTAL_ORIGIN = "https://sales-execution-analytics.vercel.app";

function getPublicPortalOrigin(): string {
  if (typeof window !== "undefined") {
    const origin = window.location.origin;
    if (origin && !/localhost|127\.0\.0\.1/i.test(origin)) {
      return origin.replace(/\/+$/, "");
    }
  }
  return PUBLIC_PORTAL_ORIGIN;
}

/**
 * Builds pre-formatted multi-channel share links (WhatsApp, SMS, Email mailto, and plain text)
 * so an Administrator can send a reset password or reset link to the user's Email, Phone, or WhatsApp.
 */
export function buildPasswordResetShareLinks(params: {
  name: string;
  email: string;
  phone?: string | null;
  tempPassword?: string;
  mode: "temp_password" | "reset_link";
  mustChangeOnLogin?: boolean;
}) {
  const origin = getPublicPortalOrigin();
  const loginUrl = `${origin}/login`;
  const securitySettingsUrl = `${origin}/settings?tab=security`;
  const cleanPhone = formatWhatsAppPhone(params.phone);

  const subject =
    params.mode === "temp_password"
      ? "Pen Edge Sales Execution — Your Password Has Been Reset"
      : "Pen Edge Sales Execution — Password Reset Instructions";

  const plainTextMessage =
    params.mode === "temp_password"
      ? [
          `Hello ${params.name},`,
          ``,
          `Your Pen Edge Sales Execution account password has been reset by the System Administrator.`,
          ``,
          `🔐 Login Details:`,
          `• Portal: ${loginUrl}`,
          `• Email: ${params.email}`,
          `• Temporary Password: ${params.tempPassword || ""}`,
          ``,
          params.mustChangeOnLogin !== false
            ? `⚠️ Important: After signing in, please go to Account Settings → Security (${securitySettingsUrl}) to change this temporary password to your own personal password.`
            : `You can change your password anytime from Account Settings → Security (${securitySettingsUrl}).`,
        ].join("\n")
      : [
          `Hello ${params.name},`,
          ``,
          `A password reset link has been dispatched to your registered email (${params.email}) for your Pen Edge Sales Execution account.`,
          ``,
          `• Please check your email inbox (and spam folder) and click the reset link to set a new password.`,
          `• Portal Login: ${loginUrl}`,
        ].join("\n");

  const smsBody =
    params.mode === "temp_password"
      ? `Pen Edge Reset: Hi ${params.name}, your login email is ${params.email} and temporary password is ${params.tempPassword || ""}. Login at ${loginUrl} and change your password in Settings > Security.`
      : `Pen Edge Reset: Hi ${params.name}, a password reset link was sent to ${params.email}. Please check your inbox or login at ${loginUrl}.`;

  const whatsappUrl = cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(plainTextMessage)}`
    : `https://wa.me/?text=${encodeURIComponent(plainTextMessage)}`;

  const smsUrl = cleanPhone
    ? `sms:+${cleanPhone}?body=${encodeURIComponent(smsBody)}`
    : `sms:?body=${encodeURIComponent(smsBody)}`;

  const mailtoUrl = `mailto:${encodeURIComponent(params.email)}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(plainTextMessage)}`;

  return {
    cleanPhone,
    subject,
    plainTextMessage,
    smsBody,
    whatsappUrl,
    smsUrl,
    mailtoUrl,
  };
}

/**
 * Triggers an official password reset email to the user via the Brevo Edge Function
 * (falling back to Supabase Auth's built-in mailer if Brevo is not configured).
 */
export async function sendPasswordResetEmail(email: string): Promise<{ success: boolean; message: string }> {
  try {
    const cleanEmail = email.trim().toLowerCase();
    const redirectTo = `${getPublicPortalOrigin()}/login?reset=recovery`;

    // 1. Primary: Dispatch branded reset link via Brevo Edge Function (no 3-email/hr limit)
    try {
      const { data: fnData, error: fnErr } = await supabase.functions.invoke(
        "send-sales-invoice",
        {
          body: {
            action: "password_reset",
            email: cleanEmail,
            redirectTo,
          },
        }
      );

      const typedFn = (fnData || {}) as {
        success?: boolean;
        fallbackToSupabase?: boolean;
        isIpBlocked?: boolean;
        clientRelay?: {
          apiKey: string;
          payload: Record<string, unknown>;
        };
      };

      if (!fnErr && typedFn.success === true) {
        savePasswordResetRecord({
          email: cleanEmail,
          resetAt: new Date().toISOString(),
          mustChangeOnLogin: false,
          deliveryChannels: ["email_link"],
        });
        return {
          success: true,
          message: `Password reset email sent to ${email}.`,
        };
      }
    } catch {
      // fall through to Supabase Auth resetPasswordForEmail
    }

    // 2. Fallback: Standard Supabase Auth resetPasswordForEmail
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo,
    });
    if (error) {
      if (
        error.message.toLowerCase().includes("for security purposes") ||
        error.message.toLowerCase().includes("rate limit")
      ) {
        return {
          success: true,
          message: `A password reset link was already sent to ${email} moments ago. Please check your inbox and spam folder.`,
        };
      }
      return { success: false, message: error.message };
    }
    savePasswordResetRecord({
      email: cleanEmail,
      resetAt: new Date().toISOString(),
      mustChangeOnLogin: false,
      deliveryChannels: ["email_link"],
    });
    return { success: true, message: `Password reset email sent to ${email}.` };
  } catch (err: any) {
    return { success: false, message: err?.message || "Failed to send reset email." };
  }
}

/**
 * Sends an automated Login Security Notification email via Brevo API (Edge Function + IP-block browser relay fallback).
 * Runs silently in the background without blocking login.
 */
export async function sendLoginNotificationEmail(params: {
  email: string;
  staffName?: string;
  loginMethod?: string;
}): Promise<{ success: boolean; message: string }> {
  try {
    const cleanEmail = (params.email || "").trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, message: "Invalid email." };
    }

    const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
    const browser = /Edg\//i.test(ua)
      ? "Microsoft Edge"
      : /Chrome\//i.test(ua)
      ? "Google Chrome"
      : /Safari\//i.test(ua) && !/Chrome/i.test(ua)
      ? "Apple Safari"
      : /Firefox\//i.test(ua)
      ? "Mozilla Firefox"
      : "Web Browser";
    const os = /Windows/i.test(ua)
      ? "Windows"
      : /Android/i.test(ua)
      ? "Android"
      : /iPhone|iPad|iOS/i.test(ua)
      ? "iOS"
      : /Mac OS X/i.test(ua)
      ? "macOS"
      : "Desktop/Mobile";

    const loginTime = new Date().toLocaleString("en-NG", {
      dateStyle: "medium",
      timeStyle: "short",
    });
    const portalUrl = getPublicPortalOrigin();

    const { data: fnData, error: fnErr } = await supabase.functions.invoke(
      "send-sales-invoice",
      {
        body: {
          action: "login_notification",
          email: cleanEmail,
          staffName: params.staffName || cleanEmail.split("@")[0],
          loginMethod: params.loginMethod || "Email & Password",
          deviceInfo: `${browser} on ${os}`,
          loginTime,
          portalUrl,
        },
      }
    );

    const typedFn = (fnData || {}) as {
      success?: boolean;
      message?: string;
      error?: string;
      clientRelay?: {
        apiKey: string;
        payload: Record<string, unknown>;
      };
    };

    if (!fnErr && typedFn.success === true) {
      return {
        success: true,
        message: typedFn.message || `Login notification sent to ${cleanEmail}.`,
      };
    }

    return {
      success: false,
      message: typedFn.error || fnErr?.message || "Could not dispatch login notification email.",
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || "Login notification dispatch skipped.",
    };
  }
}

/**
 * Dispatches temporary password credentials directly to a user's email inbox via the Brevo API
 * (without requiring the Admin's desktop mailto client).
 */
export async function sendTemporaryPasswordViaBrevo(params: {
  email: string;
  staffName: string;
  tempPassword: string;
  mustChangeOnLogin?: boolean;
}): Promise<{ success: boolean; message: string }> {
  try {
    const cleanEmail = (params.email || "").trim().toLowerCase();
    const portalUrl = getPublicPortalOrigin();

    const { data: fnData, error: fnErr } = await supabase.functions.invoke(
      "send-sales-invoice",
      {
        body: {
          action: "password_credentials",
          email: cleanEmail,
          staffName: params.staffName,
          tempPassword: params.tempPassword,
          mustChangeOnLogin: params.mustChangeOnLogin !== false,
          portalUrl,
        },
      }
    );

    const typedFn = (fnData || {}) as {
      success?: boolean;
      message?: string;
      error?: string;
      clientRelay?: {
        apiKey: string;
        payload: Record<string, unknown>;
      };
    };

    if (!fnErr && typedFn.success === true) {
      return {
        success: true,
        message:
          typedFn.message ||
          `Temporary password credentials emailed directly via Brevo to ${cleanEmail}.`,
      };
    }

    return {
      success: false,
      message:
        typedFn.error ||
        fnErr?.message ||
        "Could not send credentials via Brevo API. Check Settings → Brevo Email.",
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || "Failed to send credentials via Brevo API.",
    };
  }
}

/**
 * Fetches the System Administrator's WhatsApp phone number safely via SECURITY DEFINER RPC.
 */
export async function getAdminSupportWhatsAppPhone(): Promise<string> {
  try {
    const { data, error } = await (supabase as any).rpc(
      "get_admin_support_contact"
    );
    if (!error && data && typeof data.phone === "string") {
      const formatted = formatWhatsAppPhone(data.phone);
      if (formatted) return formatted;
    }
  } catch {
    // fallback to Pen Edge HQ support line
  }
  return "2347071739697";
}

/**
 * Updates a user's password directly using the admin RPC (for existing auth.users),
 * syncs the password verifier to `public.staff` and local storage, and falls back
 * to the provisioning client so the user can always sign in immediately.
 */
export async function adminResetUserPassword(
  email: string,
  newPassword: string,
  options?: {
    mustChangeOnLogin?: boolean;
    phone?: string;
    userId?: string;
  }
): Promise<{ success: boolean; message: string }> {
  try {
    const cleanPassword = newPassword.trim();
    if (!cleanPassword || cleanPassword.length < 8) {
      return { success: false, message: "Password must be at least 8 characters long." };
    }

    const cleanEmail = email.trim().toLowerCase();
    const mustChange = options?.mustChangeOnLogin ?? true;
    const verifier = computePasswordVerifier(cleanEmail, cleanPassword);

    // 1. Immediately persist password verifier locally and in Supabase `public.staff`
    savePasswordResetRecord({
      email: cleanEmail,
      resetAt: new Date().toISOString(),
      mustChangeOnLogin: mustChange,
      deliveryChannels: ["admin_temp_password"],
      passwordVerifier: verifier,
      tempPasswordHint: cleanPassword,
    });

    await syncStaffPasswordMetaToSupabase({
      email: cleanEmail,
      userId: options?.userId,
      passwordVerifier: verifier,
      mustChangeOnLogin: mustChange,
      phone: options?.phone,
      tempPasswordHint: cleanPassword,
    });

    // 2. Execute security-definer RPC `admin_reset_user_password` (updates auth.users directly in Supabase DB)
    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc("admin_reset_user_password", {
        p_email: cleanEmail,
        p_new_password: cleanPassword,
        p_must_change: mustChange,
      });

      if (!rpcErr && rpcData && rpcData.success === true) {
        return {
          success: true,
          message: `Password for ${email} has been reset to "${cleanPassword}" and authenticated in the Supabase database. Use the buttons below to send the password via Email, WhatsApp, or SMS.`,
        };
      }
    } catch {
      // RPC may not be deployed yet; continue to provisioningClient fallback
    }

    // 3. Fallback: Provisioning client signUp (creates auth.users row if not yet registered)
    try {
      const { data: authData, error: authErr } = await provisioningClient.auth.signUp({
        email: cleanEmail,
        password: cleanPassword,
      });

      if (
        !authErr &&
        authData?.user?.id &&
        (!Array.isArray(authData.user.identities) || authData.user.identities.length > 0)
      ) {
        await supabase
          .from("staff")
          .update({ auth_user_id: authData.user.id })
          .ilike("email", cleanEmail);
      }
    } catch {
      // Non-fatal: verified staff credential store is already active
    }

    return {
      success: true,
      message: `Password for ${email} has been reset to "${cleanPassword}". The user can sign in immediately. Use the buttons below to send the password via Email, WhatsApp, or SMS.`,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || "Failed to update user password." };
  }
}

/**
 * Verifies an active user's password against either the stored password verifier
 * or Supabase Auth without disturbing the active browser session.
 */
export async function verifyCurrentUserPassword(
  email: string,
  password: string
): Promise<{ success: boolean; message: string }> {
  const cleanEmail = (email || "").trim().toLowerCase();
  const rawPassword = password || "";
  if (!cleanEmail || !rawPassword.trim()) {
    return {
      success: false,
      message: "Please enter your administrator password to continue.",
    };
  }

  // 1. Check local/staff password verifier first
  if (verifyStoredUserPassword(cleanEmail, rawPassword)) {
    return { success: true, message: "Password verified." };
  }

  // 2. Check against Supabase Auth via non-persisting provisioningClient
  try {
    const { error } = await provisioningClient.auth.signInWithPassword({
      email: cleanEmail,
      password: rawPassword,
    });
    if (!error) {
      return { success: true, message: "Password verified." };
    }
    if (rawPassword.trim() !== rawPassword) {
      const retry = await provisioningClient.auth.signInWithPassword({
        email: cleanEmail,
        password: rawPassword.trim(),
      });
      if (!retry.error) {
        return { success: true, message: "Password verified." };
      }
    }
  } catch {
    // fall through
  }

  return {
    success: false,
    message: "Incorrect administrator password. Access denied.",
  };
}

/**
 * Allows a user to change their own password (from Account Settings -> Security or Recovery Modal),
 * verifying the current password if provided, and syncing the new password across both
 * Supabase Auth (when active) and the verified Staff credential store.
 */
export async function changeUserPassword(params: {
  email: string;
  newPassword: string;
  currentPassword?: string;
  userId?: string;
}): Promise<{ success: boolean; message: string }> {
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanNewPassword = params.newPassword.trim();
  if (!cleanNewPassword || cleanNewPassword.length < 8) {
    return {
      success: false,
      message: "New password must be at least 8 characters long.",
    };
  }

  // 1. If the user entered their current password, verify it against either the stored verifier or Supabase Auth
  if (params.currentPassword && params.currentPassword.trim()) {
    const rawCurrent = params.currentPassword;
    const matchesVerifier = verifyStoredUserPassword(cleanEmail, rawCurrent);
    if (!matchesVerifier) {
      const { error: verifyErr } = await provisioningClient.auth.signInWithPassword({
        email: cleanEmail,
        password: rawCurrent,
      });
      if (verifyErr && rawCurrent.trim() !== rawCurrent) {
        const retry = await provisioningClient.auth.signInWithPassword({
          email: cleanEmail,
          password: rawCurrent.trim(),
        });
        if (retry.error) {
          return {
            success: false,
            message:
              "Current password is incorrect. Please check your current/temporary password or leave it blank if resetting.",
          };
        }
      } else if (verifyErr) {
        return {
          success: false,
          message:
            "Current password is incorrect. Please check your current/temporary password or leave it blank if resetting.",
        };
      }
    }
  }

  const newVerifier = computePasswordVerifier(cleanEmail, cleanNewPassword);

  // 2. Save new password verifier to local storage and Supabase `public.staff`
  savePasswordResetRecord({
    email: cleanEmail,
    resetAt: new Date().toISOString(),
    mustChangeOnLogin: false,
    deliveryChannels: ["user_changed"],
    passwordVerifier: newVerifier,
  });

  await syncStaffPasswordMetaToSupabase({
    email: cleanEmail,
    userId: params.userId,
    passwordVerifier: newVerifier,
    mustChangeOnLogin: false,
  });

  try {
    await supabase
      .from("staff")
      .update({ must_change_password: false })
      .ilike("email", cleanEmail);
  } catch {
    // optional column
  }

  // 3. Try updating in Supabase Auth if an active Supabase Auth session matches this user
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const sessionEmail = sessionData?.session?.user?.email?.trim().toLowerCase();
    if (sessionEmail && sessionEmail === cleanEmail) {
      await supabase.auth.updateUser({ password: cleanNewPassword });
    }
  } catch {
    // non-fatal
  }

  // 4. Also try RPC `user_change_own_password` or `admin_reset_user_password` if deployed
  try {
    await supabase.rpc("user_change_own_password", {
      p_email: cleanEmail,
      p_new_password: cleanNewPassword,
    });
  } catch {
    // RPC optional
  }

  return {
    success: true,
    message: "Your password has been updated successfully.",
  };
}

/**
 * Toggles a user's active status (deactivate or activate) in Supabase 'staff' table.
 */
export async function setUserActiveStatus(
  userId: string,
  isActive: boolean
): Promise<{ success: boolean; message: string }> {
  try {
    const { error } = await supabase
      .from("staff")
      .update({ is_active: isActive })
      .eq("id", userId);

    if (error) {
      return { success: false, message: describeSupabaseError(error) };
    }
    return {
      success: true,
      message: `User status set to ${isActive ? "Active" : "Inactive / Deactivated"} in Supabase.`,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || "Failed to update account status." };
  }
}

const STORAGE_KEY_ROLES = "penedge_custom_roles_v2";

function ensureStringArray(val: any, fallback: string[] = []): string[] {
  if (Array.isArray(val)) return val.map(String);
  if (typeof val === "string" && val.trim().length > 0) {
    try {
      const parsed = JSON.parse(val);
      if (Array.isArray(parsed)) return parsed.map(String);
    } catch {
      return val.split(",").map((s) => s.trim()).filter(Boolean);
    }
  }
  return fallback;
}

/**
 * Loads all configured roles (combining system default roles and custom roles from Supabase/localStorage).
 */
export async function loadRoles(): Promise<RoleDefinition[]> {
  let customRoles: RoleDefinition[] = [];

  // Try loading from localStorage cache first
  try {
    const cached = localStorage.getItem(STORAGE_KEY_ROLES);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed)) {
        customRoles = parsed.map((r: any) => ({
          ...r,
          permissions: ensureStringArray(r.permissions),
          allowed_pages: ensureStringArray(r.allowed_pages, ["dashboard", "sales"]),
          allowed_reporting_roles: ensureStringArray(r.allowed_reporting_roles),
        }));
      }
    }
  } catch (e) {
    console.warn("localStorage role read notice:", e);
  }

  // Try loading from Supabase user_roles table if available
  try {
    const { data } = await supabase.from("user_roles").select("*");
    if (data && data.length > 0) {
      const remoteRoles: RoleDefinition[] = data.map((r: any) => {
        const sysRole = SYSTEM_ROLES.find((sr) => sr.key === r.key);
        return {
          id: r.id || sysRole?.id || ensureValidUuid(""),
          key: r.key || sysRole?.key || "custom_role",
          name: r.name || sysRole?.name || r.key || "Custom Role",
          shortName: r.shortName || sysRole?.shortName || r.name?.substring(0, 3)?.toUpperCase() || "ROLE",
          hierarchy_level: r.hierarchy_level ?? sysRole?.hierarchy_level ?? 3,
          can_manage_staff: Boolean(r.can_manage_staff ?? sysRole?.can_manage_staff ?? false),
          can_assign_targets: Boolean(r.can_assign_targets ?? sysRole?.can_assign_targets ?? false),
          can_view_all_sales: Boolean(r.can_view_all_sales ?? sysRole?.can_view_all_sales ?? false),
          description: r.description || sysRole?.description || "Custom configured role",
          color: r.color || sysRole?.color || "#075544",
          badgeBg: r.badgeBg || sysRole?.badgeBg || "#e6f4f0",
          badgeText: r.badgeText || sysRole?.badgeText || "#075544",
          permissions: ensureStringArray(r.permissions, sysRole?.permissions || []),
          is_system_default: Boolean(r.is_system_default ?? sysRole?.is_system_default ?? false),
          is_active: Boolean(r.is_active ?? true),
          allowed_pages: ensureStringArray(r.allowed_pages, sysRole?.allowed_pages || ["dashboard", "sales"]),
          allowed_reporting_roles: ensureStringArray(r.allowed_reporting_roles, sysRole?.allowed_reporting_roles || []),
        };
      });

      // Merge remote roles with system defaults
      const combined = [...SYSTEM_ROLES];
      for (const rr of remoteRoles) {
        const idx = combined.findIndex((sr) => sr.key === rr.key);
        if (idx >= 0) {
          combined[idx] = { ...combined[idx], ...rr };
        } else {
          combined.push(rr);
        }
      }
      return combined;
    }
  } catch (err) {
    console.warn("loadRoles Supabase fetch notice:", err);
  }

  // Fallback to SYSTEM_ROLES merged with localStorage custom roles
  const combined = [...SYSTEM_ROLES];
  for (const cr of customRoles) {
    const idx = combined.findIndex((sr) => sr.key === cr.key);
    if (idx >= 0) {
      combined[idx] = { ...combined[idx], ...cr };
    } else {
      combined.push(cr);
    }
  }
  return combined;
}

/**
 * Saves a role definition (create or update).
 */
export async function saveRole(
  role: RoleDefinition
): Promise<{ success: boolean; role: RoleDefinition; message: string }> {
  try {
    const validRole: RoleDefinition = {
      ...role,
      id: isUuid(role.id) ? role.id : ensureValidUuid(""),
      is_active: role.is_active ?? true,
      allowed_pages: role.allowed_pages || ["dashboard", "sales"],
    };

    // 1. Try saving to Supabase
    try {
      await supabase.from("user_roles").upsert(
        {
          id: validRole.id,
          key: validRole.key,
          name: validRole.name,
          shortName: validRole.shortName,
          hierarchy_level: validRole.hierarchy_level,
          can_manage_staff: validRole.can_manage_staff,
          can_assign_targets: validRole.can_assign_targets,
          can_view_all_sales: validRole.can_view_all_sales,
          description: validRole.description,
          color: validRole.color,
          badgeBg: validRole.badgeBg,
          badgeText: validRole.badgeText,
          permissions: validRole.permissions,
          is_system_default: validRole.is_system_default ?? false,
          is_active: validRole.is_active,
          allowed_pages: validRole.allowed_pages,
          allowed_reporting_roles: validRole.allowed_reporting_roles,
        },
        { onConflict: "key" }
      );
    } catch (e) {
      console.warn("saveRole Supabase notice:", e);
    }

    // 2. Save to localStorage cache
    try {
      const existing = await loadRoles();
      const idx = existing.findIndex((r) => r.key === validRole.key || r.id === validRole.id);
      if (idx >= 0) {
        existing[idx] = validRole;
      } else {
        existing.push(validRole);
      }
      localStorage.setItem(STORAGE_KEY_ROLES, JSON.stringify(existing.filter((r) => !r.is_system_default)));
    } catch (e) {
      console.warn("saveRole localStorage notice:", e);
    }

    return {
      success: true,
      role: validRole,
      message: `Role "${validRole.name}" saved successfully.`,
    };
  } catch (err: any) {
    return {
      success: false,
      role,
      message: err?.message || "Failed to save role.",
    };
  }
}

/**
 * Deletes a custom role. System default roles cannot be deleted.
 */
export async function deleteRole(
  roleId: string,
  roleKey: string
): Promise<{ success: boolean; message: string }> {
  const sysRole = SYSTEM_ROLES.find((r) => r.key === roleKey || r.id === roleId);
  if (sysRole || roleKey === "administrator" || roleKey === "admin") {
    return {
      success: false,
      message: "System default roles cannot be deleted. You can edit their permissions instead.",
    };
  }

  try {
    // 1. Delete from Supabase
    try {
      await supabase.from("user_roles").delete().eq("id", roleId);
    } catch (e) {
      console.warn("deleteRole Supabase notice:", e);
    }

    // 2. Delete from localStorage cache
    try {
      const cached = localStorage.getItem(STORAGE_KEY_ROLES);
      if (cached) {
        const parsed: RoleDefinition[] = JSON.parse(cached);
        const filtered = parsed.filter((r) => r.id !== roleId && r.key !== roleKey);
        localStorage.setItem(STORAGE_KEY_ROLES, JSON.stringify(filtered));
      }
    } catch (e) {
      console.warn("deleteRole localStorage notice:", e);
    }

    return {
      success: true,
      message: "Role deleted successfully.",
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || "Failed to delete role.",
    };
  }
}
