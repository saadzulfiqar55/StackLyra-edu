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
    "users:manage",
    "settings:manage",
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
  ],
  TEACHER: [
    "sis:students:view",
    "attendance:view",
    "attendance:mark",
  ],
  // PARENT has no workspace permissions until a parent portal exists that
  // scopes every read to the parent's own children (guardians.portal_user_id).
  // Granting school-wide view permissions here would expose every student.
  PARENT: [],
};

export function hasTenantPermission(
  role: TenantRole,
  permission: EduPermission
): boolean {
  return ROLE_PERMISSION_MATRIX[role]?.includes(permission) ?? false;
}
