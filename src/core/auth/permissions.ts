import type { TenantRole } from "@/db/schema/tenant";

export type EduPermission =
  | "sis:students:view"
  | "sis:students:write"
  | "sis:students:transfer"
  | "sis:academics:manage"
  | "fees:challan:view"
  | "fees:challan:generate"
  | "fees:payment:collect"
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
  PARENT: [
    "sis:students:view",
    "fees:challan:view",
    "attendance:view",
  ],
};

export function hasTenantPermission(
  role: TenantRole,
  permission: EduPermission
): boolean {
  return ROLE_PERMISSION_MATRIX[role]?.includes(permission) ?? false;
}
