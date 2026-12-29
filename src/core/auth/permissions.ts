import type { TenantRole } from "@/db/schema/tenant";

export type EduPermission =
  | "sis:students:view"
  | "sis:students:write"
  | "sis:students:transfer"
  | "sis:academics:manage"
  | "fees:challan:view"
  | "fees:challan:generate"
  | "fees:payment:collect"
  | "fees:payment:reverse"
  | "fees:discount:manage"
  | "fees:structure:manage"
  | "attendance:view"
  | "exams:manage"
  | "exams:marks:enter"
  | "exams:results:view"
  | "staff:view"
  | "staff:manage"
  | "staff:attendance:mark"
  | "hr:approve"
  | "payroll:view"
  | "payroll:manage"
  | "payroll:pay"
  | "timetable:view"
  | "timetable:manage"
  | "admissions:manage"
  | "attendance:mark"
  | "accounting:ledger:view"
  | "accounting:journal:post"
  | "accounting:journal:reverse"
  | "accounting:period:close"
  | "users:manage"
  | "billing:manage"
  | "settings:manage";

export const ROLE_PERMISSION_MATRIX: Record<TenantRole, EduPermission[]> = {
  TENANT_OWNER: [
    "sis:students:view",
    "sis:students:write",
    "sis:students:transfer",
    "sis:academics:manage",
    "fees:challan:view",
    "fees:challan:generate",
    "fees:payment:collect",
    "fees:payment:reverse",
    "fees:discount:manage",
    "fees:structure:manage",
    "attendance:view",
    "attendance:mark",
    "accounting:ledger:view",
    "accounting:journal:post",
    "accounting:journal:reverse",
    "accounting:period:close",
    "users:manage",
    "billing:manage",
    "settings:manage",
    "exams:manage",
    "exams:marks:enter",
    "exams:results:view",
    "staff:view",
    "staff:manage",
    "staff:attendance:mark",
    "hr:approve",
    "payroll:view",
    "payroll:manage",
    "payroll:pay",
    "timetable:view",
    "timetable:manage",
    "admissions:manage",
  ],
  // Dedicated HR Manager role: manages staff profiles, hiring forms, attendance,
  // salary packages, advances & draft payroll runs. Sees ONLY HR-related views.
  // Final onboarding, advances & payroll runs require School Owner approval (hr:approve).
  HR: [
    "staff:view",
    "staff:manage",
    "staff:attendance:mark",
    "payroll:view",
    "payroll:manage",
  ],
  PRINCIPAL: [
    "sis:students:view",
    "sis:students:write",
    "sis:students:transfer",
    "sis:academics:manage",
    "fees:challan:view",
    "fees:challan:generate",
    "fees:discount:manage",
    "fees:structure:manage",
    "attendance:view",
    "attendance:mark",
    "accounting:ledger:view",
    "settings:manage",
    "exams:manage",
    "exams:marks:enter",
    "exams:results:view",
    "staff:view",
    "timetable:view",
    "timetable:manage",
    "admissions:manage",
  ],
  ACCOUNTANT: [
    "sis:students:view",
    "fees:challan:view",
    "fees:challan:generate",
    "fees:payment:collect",
    "fees:payment:reverse",
    "fees:structure:manage",
    "accounting:ledger:view",
    "accounting:journal:post",
    "accounting:journal:reverse",
    "accounting:period:close",
    "staff:view",
    "payroll:view",
    "payroll:manage",
    "payroll:pay",
    "admissions:manage",
  ],
  TEACHER: [
    "sis:students:view",
    "attendance:view",
    "attendance:mark",
    "exams:marks:enter",
    "exams:results:view",
    "timetable:view",
  ],
  // PARENT has no workspace permissions until a parent portal exists that
  // scopes every read to the parent's own children (guardians.portal_user_id).
  PARENT: [],
};

export function hasTenantPermission(
  role: TenantRole,
  permission: EduPermission
): boolean {
  return ROLE_PERMISSION_MATRIX[role]?.includes(permission) ?? false;
}

/**
 * Tenant role hierarchy used for user-management authorization (pure & client-safe).
 * Only TENANT_OWNER holds users:manage and may manage accounts across the school.
 */
export const ROLE_RANK: Record<TenantRole, number> = {
  TENANT_OWNER: 100,
  PRINCIPAL: 80,
  HR: 70,
  ACCOUNTANT: 60,
  TEACHER: 40,
  PARENT: 10,
};

export function canManageRole(actorRole: TenantRole, targetRole: TenantRole): boolean {
  if (actorRole === "TENANT_OWNER") return true;
  if (ROLE_RANK[targetRole] >= ROLE_RANK[actorRole]) return false;
  const actorPerms = new Set(ROLE_PERMISSION_MATRIX[actorRole] ?? []);
  const targetPerms = ROLE_PERMISSION_MATRIX[targetRole] ?? [];
  return targetPerms.every((p) => actorPerms.has(p));
}

export const ROLE_LABELS: Record<TenantRole, string> = {
  TENANT_OWNER: "School Owner",
  HR: "HR Manager",
  PRINCIPAL: "Principal",
  ACCOUNTANT: "Accountant",
  TEACHER: "Teacher",
  PARENT: "Parent",
};

/** Plain-language description of each permission, used in "access denied" messages. */
export const PERMISSION_LABELS: Record<EduPermission, string> = {
  "sis:students:view": "view student records",
  "sis:students:write": "add, edit or delete students",
  "sis:students:transfer": "transfer or withdraw students",
  "sis:academics:manage": "add or change classes and sections",
  "fees:challan:view": "view fee challans",
  "fees:challan:generate": "generate, edit or void fee challans",
  "fees:payment:collect": "collect fee payments",
  "fees:payment:reverse": "reverse fee receipts",
  "fees:discount:manage": "manage scholarships and discounts",
  "fees:structure:manage": "set class fee structures",
  "attendance:view": "view attendance",
  "attendance:mark": "mark attendance",
  "exams:manage": "set up exams, subjects and grading",
  "exams:marks:enter": "enter exam marks",
  "exams:results:view": "view exam results",
  "staff:view": "view the staff directory",
  "staff:manage": "add or edit staff profiles",
  "staff:attendance:mark": "mark staff attendance",
  "hr:approve": "approve or reject HR onboarding, advances, and payroll runs",
  "payroll:view": "view salaries and payroll",
  "payroll:manage": "set salaries, prepare advances and draft payroll",
  "payroll:pay": "disburse approved salaries from cash or bank",
  "timetable:view": "view the timetable",
  "timetable:manage": "build and change the timetable",
  "admissions:manage": "handle admission inquiries and the online admission form",
  "accounting:ledger:view": "view the accounting ledger",
  "accounting:journal:post": "post journal vouchers",
  "accounting:journal:reverse": "reverse journal vouchers",
  "accounting:period:close": "close or reopen accounting periods",
  "users:manage": "manage HR logins and access",
  "billing:manage": "manage the school's subscription",
  "settings:manage": "change school settings",
};

export function describeMissingPermission(role: TenantRole, permission: EduPermission): string {
  const allowed = (Object.keys(ROLE_PERMISSION_MATRIX) as TenantRole[])
    .filter((r) => ROLE_PERMISSION_MATRIX[r].includes(permission))
    .map((r) => ROLE_LABELS[r]);
  const who =
    allowed.length === 0
      ? "the school owner"
      : allowed.length === 1
      ? `your ${allowed[0]}`
      : `your ${allowed.slice(0, -1).join(", ")} or ${allowed[allowed.length - 1]}`;
  return `Your role (${ROLE_LABELS[role]}) can't ${PERMISSION_LABELS[permission]}. Ask ${who} to do this or to change your access.`;
}
