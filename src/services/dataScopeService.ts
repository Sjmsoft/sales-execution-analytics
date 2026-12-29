import type { Sale } from "./salesService";
import type { VisitRecord } from "./visitsService";
import { doesOutletMatchRegion, type Outlet } from "./referenceService";
import type { TargetRecord } from "./targetsService";

export type RoleTier = "national" | "regional" | "individual";

export interface UserScope {
  tier: RoleTier;
  isNational: boolean;     // Admin, NSM, HR: sees all staff activity data from all regions & all users
  isRegional: boolean;     // RSM, SE: only sees data of staff from their assigned regions
  isIndividual: boolean;   // BA, VSR: only sees their respective sales data and outlets in their regions
  staffId: string;
  staffName: string;
  staffEmail: string;
  roleKey: string;
  assignedRegions: string[]; // List of assigned region names (e.g. ["Lekki", "Edo Region"])
}

function normalize(str?: string | null): string {
  return (str ?? "").trim().toLowerCase();
}

/**
 * Returns the canonical normalized role key for a staff member + role definition.
 */
export function getEffectiveRoleKey(staff: any | null, role: any | null): string {
  return normalize(role?.key || staff?.user_roles?.key || staff?.assigned_role || "");
}

/**
 * Checks whether the user is an HR user (explicitly NOT a system administrator).
 */
export function isHrRole(staff: any | null, role: any | null): boolean {
  const roleKey = getEffectiveRoleKey(staff, role);
  const roleName = normalize(role?.name || staff?.user_roles?.name || "");
  return (
    roleKey === "hr" ||
    roleKey.includes("human_resource") ||
    roleKey.includes("human resource") ||
    roleName.includes("human resource") ||
    roleKey === "a0000000-0000-4000-8000-000000000002"
  );
}

/**
 * Checks whether the user is a true System Administrator.
 * Note: HR has hierarchy_level === 1 in SYSTEM_ROLES, so HR is explicitly excluded here.
 */
export function isAdminRole(staff: any | null, role: any | null): boolean {
  if (isHrRole(staff, role)) return false;
  const roleKey = getEffectiveRoleKey(staff, role);
  const roleName = normalize(role?.name || staff?.user_roles?.name || "");
  return (
    roleKey === "administrator" ||
    roleKey === "admin" ||
    roleKey === "a0000000-0000-4000-8000-000000000001" ||
    roleKey.includes("admin") ||
    roleName.includes("admin") ||
    role?.hierarchy_level === 1 ||
    staff?.role === 1
  );
}

/**
 * Checks whether the user is a Trade Marketing Manager (TMM).
 */
export function isTradeMarketingManagerRole(staff: any | null, role: any | null): boolean {
  const roleKey = getEffectiveRoleKey(staff, role);
  const roleName = normalize(role?.name || staff?.user_roles?.name || "");
  return (
    roleKey === "trade_marketing_manager" ||
    roleKey === "tmm" ||
    roleKey.includes("trade_marketing") ||
    roleName.includes("trade marketing") ||
    roleKey === "a0000000-0000-4000-8000-000000000008"
  );
}

/**
 * Checks whether the user is a Finance & Accounts Manager (FIN / Accountant).
 */
export function isFinanceManagerRole(staff: any | null, role: any | null): boolean {
  const roleKey = getEffectiveRoleKey(staff, role);
  const roleName = normalize(role?.name || staff?.user_roles?.name || "");
  return (
    roleKey === "finance_accounts_manager" ||
    roleKey === "fin" ||
    roleKey === "accountant" ||
    roleKey.includes("finance_accounts") ||
    roleName.includes("finance & accounts") ||
    roleName.includes("accountant") ||
    roleKey === "a0000000-0000-4000-8000-000000000009"
  );
}

/**
 * Checks whether the user can access the Finance & Accounts Hub (FIN only).
 */
export function canAccessFinance(staff: any | null, role: any | null): boolean {
  return isFinanceManagerRole(staff, role);
}

/**
 * Checks whether the user has Executive Command Center access (Admin, NSM, HR, or level-2 executive with all-sales access).
 * Trade Marketing Managers and Finance & Accounts Managers have their own dedicated dashboards.
 */
export function isExecutiveRole(staff: any | null, role: any | null): boolean {
  if (isAdminRole(staff, role) || isHrRole(staff, role)) return true;
  if (isTradeMarketingManagerRole(staff, role) || isFinanceManagerRole(staff, role)) return false;
  const roleKey = getEffectiveRoleKey(staff, role);
  const roleName = normalize(role?.name || staff?.user_roles?.name || "");
  return (
    roleKey === "national_sales_manager" ||
    roleKey === "nsm" ||
    roleKey.includes("national_sales") ||
    roleName.includes("national sales") ||
    roleKey === "a0000000-0000-4000-8000-000000000003" ||
    (role?.hierarchy_level === 2 && (role?.can_view_all_sales === true || role?.can_manage_staff === true))
  );
}

/**
 * Checks whether the user is allowed to add/manage external WhatsApp numbers
 * (Trade Marketing Manager, National Sales Manager, Human Resources, and Administrator).
 */
export function canManageExternalWhatsApp(staff: any | null, role: any | null): boolean {
  if (isAdminRole(staff, role) || isHrRole(staff, role) || isTradeMarketingManagerRole(staff, role)) {
    return true;
  }
  const roleKey = getEffectiveRoleKey(staff, role);
  const roleName = normalize(role?.name || staff?.user_roles?.name || "");
  return (
    roleKey === "national_sales_manager" ||
    roleKey === "nsm" ||
    roleKey.includes("national_sales") ||
    roleName.includes("national sales") ||
    roleKey === "a0000000-0000-4000-8000-000000000003"
  );
}

/**
 * Checks whether the user is allowed to access the Point of Sales Materials (POSM) module.
 * Restricted to Administrator, National Sales Manager (NSM), and Trade Marketing Manager (TMM).
 */
export function canAccessPosm(staff: any | null, role: any | null): boolean {
  if (isAdminRole(staff, role) || isTradeMarketingManagerRole(staff, role)) {
    return true;
  }
  const roleKey = getEffectiveRoleKey(staff, role);
  const roleName = normalize(role?.name || staff?.user_roles?.name || "");
  return (
    roleKey === "national_sales_manager" ||
    roleKey === "nsm" ||
    roleKey.includes("national_sales") ||
    roleName.includes("national sales") ||
    roleKey === "a0000000-0000-4000-8000-000000000003"
  );
}

/**
 * Checks whether the user is allowed to upload sign-out photos from the device gallery
 * (Administrator, National Sales Manager, and Trade Marketing Manager only).
 * All other roles must capture a live camera photo.
 */
export function canUploadFromGallery(staff: any | null, role: any | null): boolean {
  if (isAdminRole(staff, role) || isTradeMarketingManagerRole(staff, role)) {
    return true;
  }
  const roleKey = getEffectiveRoleKey(staff, role);
  const roleName = normalize(role?.name || staff?.user_roles?.name || "");
  return (
    roleKey === "national_sales_manager" ||
    roleKey === "nsm" ||
    roleKey.includes("national_sales") ||
    roleName.includes("national sales") ||
    roleKey === "a0000000-0000-4000-8000-000000000003"
  );
}

/**
 * Checks whether the user is allowed to access the Inventory Management module.
 * Restricted to Administrator, National Sales Manager (NSM), and Finance & Accounts Manager (FIN).
 */
export function canAccessInventory(staff: any | null, role: any | null): boolean {
  if (isAdminRole(staff, role) || isFinanceManagerRole(staff, role)) return true;
  if (isHrRole(staff, role) || isTradeMarketingManagerRole(staff, role)) return false;
  const roleKey = getEffectiveRoleKey(staff, role);
  const roleName = normalize(role?.name || staff?.user_roles?.name || "");
  return (
    roleKey === "national_sales_manager" ||
    roleKey === "nsm" ||
    roleKey.includes("national_sales") ||
    roleName.includes("national sales") ||
    roleKey === "a0000000-0000-4000-8000-000000000003"
  );
}

/**
 * Checks whether the user is a Brand Ambassador (Daily Attendance only, not VSR).
 */
export function isBrandAmbassadorRole(staff: any | null, role: any | null): boolean {
  const roleKey = getEffectiveRoleKey(staff, role);
  const roleName = normalize(role?.name || staff?.user_roles?.name || "");
  return (
    roleKey === "brand_ambassador" ||
    roleKey === "ba" ||
    roleName.includes("brand ambassador")
  );
}

/**
 * Checks whether the user is a Van Sales Representative (VSR - Outlet Trade Visit only).
 */
export function isVsrRole(staff: any | null, role: any | null): boolean {
  const roleKey = getEffectiveRoleKey(staff, role);
  const roleName = normalize(role?.name || staff?.user_roles?.name || "");
  return (
    roleKey === "vsr" ||
    roleKey === "van_sales_rep" ||
    roleKey === "van_sales_representative" ||
    roleName.includes("van sales") ||
    roleName === "vsr"
  );
}

/**
 * Checks whether the user is a restricted field rep (Brand Ambassador or Van Sales Rep).
 */
export function isFieldBaOrVsrRole(staff: any | null, role: any | null): boolean {
  return isBrandAmbassadorRole(staff, role) || isVsrRole(staff, role);
}

function matchRegion(itemRegion: string | null | undefined, assignedRegions: string[]): boolean {
  if (!itemRegion) return false;
  const target = normalize(itemRegion);
  if (!target) return false;
  return assignedRegions.some((r) => {
    const regNorm = normalize(r);
    return regNorm === target || target.includes(regNorm) || regNorm.includes(target);
  });
}

/**
 * Builds a normalized UserScope object from the current authenticated staff and role.
 */
export function getUserScope(staff: any | null, role: any | null): UserScope {
  const roleKey = normalize(role?.key || staff?.user_roles?.key || staff?.assigned_role || "");
  const roleName = normalize(role?.name || staff?.user_roles?.name || "");
  const staffId = staff?.id || "";
  const staffName = staff?.name || "";
  const staffEmail = staff?.email || "";

  // Collect all assigned regions for this staff member
  const rawRegions: string[] = [];
  if (staff?.region && typeof staff.region === "string" && staff.region.trim()) {
    rawRegions.push(staff.region.trim());
  }
  if (Array.isArray(staff?.assigned_regions)) {
    staff.assigned_regions.forEach((r: any) => {
      if (typeof r === "string" && r.trim() && !rawRegions.includes(r.trim())) {
        rawRegions.push(r.trim());
      }
    });
  }

  const isHR = isHrRole(staff, role);
  const isAdmin = isAdminRole(staff, role);
  const isTMM = isTradeMarketingManagerRole(staff, role);
  const isFIN = isFinanceManagerRole(staff, role);

  const isNSM =
    roleKey === "national_sales_manager" ||
    roleKey === "nsm" ||
    roleKey.includes("national_sales") ||
    roleName.includes("national sales") ||
    roleKey === "a0000000-0000-4000-8000-000000000003";

  // Tier 1: National View (Admin, NSM, HR, TMM, FIN) -> Sees all outlets, regions, sales, and inventory
  const isNational =
    isAdmin ||
    isHR ||
    isNSM ||
    isTMM ||
    isFIN ||
    role?.hierarchy_level === 1 ||
    (role?.hierarchy_level === 2 && (role?.can_view_all_sales === true || role?.can_manage_staff === true));

  const isIndividualFieldRole =
    roleKey === "brand_ambassador" ||
    roleKey === "ba" ||
    roleKey === "vsr" ||
    roleKey === "market_sitter";

  // Tier 2: Regional View (RSM, SE) -> Only sees data of staff from their assigned regions
  const isRegional =
    !isNational &&
    !isIndividualFieldRole &&
    (roleKey === "regional_sales_manager" ||
      roleKey === "rsm" ||
      roleKey === "sales_executive" ||
      roleKey === "se" ||
      roleKey === "tm" ||
      roleKey === "trade_manager" ||
      roleName.includes("regional sales") ||
      roleName.includes("sales executive") ||
      roleName.includes("trade manager") ||
      role?.can_manage_staff === true ||
      role?.hierarchy_level === 3);

  // Tier 3: Individual View (BA, VSR, Market Sitter) -> Only sees respective sales data and outlets in their regions
  const isIndividual = !isNational && !isRegional;

  let tier: RoleTier = "individual";
  if (isNational) tier = "national";
  else if (isRegional) tier = "regional";

  return {
    tier,
    isNational,
    isRegional,
    isIndividual,
    staffId,
    staffName,
    staffEmail,
    roleKey,
    assignedRegions: isNational ? [] : rawRegions,
  };
}

/**
 * Filters Sales records based on role access rules:
 * - Admin, NSM, HR: all sales
 * - RSM, SE: sales by staff from their assigned regions or outlets in their regions
 * - BA, VSR: respective sales data only
 */
export function filterSalesByScope(sales: Sale[], scope: UserScope): Sale[] {
  if (scope.isNational) {
    return sales;
  }

  if (scope.isRegional) {
    // RSM & SE: see data of staff from their assigned regions
    if (scope.assignedRegions.length === 0) {
      // If no explicit region is configured, allow own sales
      return sales.filter((s) => s.staff_id === scope.staffId || normalize(s.staff) === normalize(scope.staffName));
    }

    return sales.filter((s) => {
      // Direct staff ownership
      if (s.staff_id && s.staff_id === scope.staffId) return true;
      if (s.staff && normalize(s.staff) === normalize(scope.staffName)) return true;

      // Staff member belongs to assigned region
      if (matchRegion(s.staff_region, scope.assignedRegions)) return true;

      // Or outlet is in assigned region
      if (matchRegion(s.outlet_region, scope.assignedRegions)) return true;
      if (matchRegion(s.outlet_state, scope.assignedRegions)) return true;

      return false;
    });
  }

  // BA, VSR: respective sales data only
  return sales.filter((s) => {
    if (s.staff_id && scope.staffId) {
      return s.staff_id === scope.staffId;
    }
    if (s.staff && scope.staffName) {
      return normalize(s.staff) === normalize(scope.staffName);
    }
    return false;
  });
}

/**
 * Filters Visit and Attendance records based on role access rules:
 * - Admin, NSM, HR: all visits
 * - RSM, SE: visits by staff from assigned regions
 * - BA, VSR: respective visits only
 */
export function filterVisitsByScope(visits: VisitRecord[], scope: UserScope): VisitRecord[] {
  if (scope.isNational) {
    return visits;
  }

  if (scope.isRegional) {
    if (scope.assignedRegions.length === 0) {
      return visits.filter((v) => v.staffId === scope.staffId || normalize(v.staff) === normalize(scope.staffName));
    }

    return visits.filter((v) => {
      // Direct staff ownership
      if (v.staffId && v.staffId === scope.staffId) return true;
      if (v.staff && normalize(v.staff) === normalize(scope.staffName)) return true;

      // Staff member assigned to this region
      if (matchRegion(v.staffRegion, scope.assignedRegions)) return true;
      if (
        Array.isArray(v.staffAssignedRegions) &&
        v.staffAssignedRegions.some((r) => matchRegion(r, scope.assignedRegions))
      ) {
        return true;
      }

      // Outlet located in this region
      if (matchRegion(v.outletRegion, scope.assignedRegions)) return true;
      if (matchRegion(v.outletState, scope.assignedRegions)) return true;

      return false;
    });
  }

  // BA, VSR: respective visits only
  return visits.filter((v) => {
    if (v.staffId && scope.staffId) {
      return v.staffId === scope.staffId;
    }
    if (v.staff && scope.staffName) {
      return normalize(v.staff) === normalize(scope.staffName);
    }
    return false;
  });
}

/**
 * Filters Outlets based on role access rules:
 * - Admin, NSM, HR: all outlets
 * - RSM, SE, BA, VSR: outlets assigned in their regions
 */
export function filterOutletsByScope(outlets: Outlet[], scope: UserScope): Outlet[] {
  if (scope.isNational) {
    return outlets;
  }

  if (scope.assignedRegions.length === 0) {
    return outlets;
  }

  return outlets.filter((o) => {
    if (scope.assignedRegions.some((reg) => doesOutletMatchRegion(o, reg))) return true;
    if (matchRegion(o.region_id, scope.assignedRegions)) return true;
    if (matchRegion(o.region, scope.assignedRegions)) return true;
    if (matchRegion(o.state, scope.assignedRegions)) return true;
    if (o.assigned_manager && (o.assigned_manager === scope.staffId || normalize(o.assigned_manager) === normalize(scope.staffName))) return true;
    return false;
  });
}

/**
 * Filters Targets based on role access rules:
 * - Admin, NSM, HR: all targets
 * - RSM, SE: targets for staff in assigned regions
 * - BA, VSR: respective targets only
 */
export function filterTargetsByScope(targets: TargetRecord[], scope: UserScope): TargetRecord[] {
  if (scope.isNational) {
    return targets;
  }

  if (scope.isRegional) {
    if (scope.assignedRegions.length === 0) {
      return targets.filter(
        (t) => t.salesRep.id === scope.staffId || normalize(t.salesRep.name) === normalize(scope.staffName)
      );
    }

    return targets.filter((t) => {
      if (t.salesRep.id === scope.staffId) return true;
      if (normalize(t.salesRep.name) === normalize(scope.staffName)) return true;
      if (matchRegion(t.salesRep.region, scope.assignedRegions)) return true;
      return false;
    });
  }

  // BA, VSR: respective targets only
  return targets.filter(
    (t) => t.salesRep.id === scope.staffId || normalize(t.salesRep.name) === normalize(scope.staffName)
  );
}

/**
 * Filters Staff / User accounts based on role access rules:
 * - Admin, NSM, HR, TMM, FIN: all staff
 * - RSM, SE: self + direct reports (matching User Management's reports_to_id hierarchy)
 * - BA, VSR: self only
 */
export function filterStaffByScope<
  T extends {
    id?: string;
    name?: string;
    region?: string | null;
    assigned_regions?: string[] | null;
    email?: string | null;
    reports_to_id?: string | null;
  }
>(staffList: T[], scope: UserScope): T[] {
  if (scope.isNational) {
    return staffList;
  }

  if (scope.isRegional) {
    return staffList.filter((s) => {
      if (s.id && scope.staffId && s.id === scope.staffId) return true;
      if (s.name && scope.staffName && normalize(s.name) === normalize(scope.staffName)) return true;
      if (s.reports_to_id && scope.staffId && s.reports_to_id === scope.staffId) return true;
      return false;
    });
  }

  // BA, VSR: self only
  return staffList.filter(
    (s) => (s.id && s.id === scope.staffId) || (s.name && normalize(s.name) === normalize(scope.staffName))
  );
}
