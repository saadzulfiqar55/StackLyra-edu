import type { TenantRole } from "@/db/schema/tenant";
import { DomainError } from "@/core/db/http-errors";

/**
 * Tenant role hierarchy used for user-management authorization.
 * An actor may only create, edit, or delete users whose role ranks strictly
 * below their own, and may only assign roles strictly below their own.
 * TENANT_OWNER is the exception: owners may manage anyone, including other owners.
 */
export const ROLE_RANK: Record<TenantRole, number> = {
  TENANT_OWNER: 100,
  PRINCIPAL: 80,
  ACCOUNTANT: 60,
  TEACHER: 40,
  PARENT: 10,
};

export function canManageRole(actorRole: TenantRole, targetRole: TenantRole): boolean {
  if (actorRole === "TENANT_OWNER") return true;
  return ROLE_RANK[targetRole] < ROLE_RANK[actorRole];
}

/** Throws 403 unless `actorRole` may manage an existing user holding `targetRole`. */
export function assertCanManageUser(actorRole: TenantRole, targetRole: TenantRole): void {
  if (!canManageRole(actorRole, targetRole)) {
    throw new DomainError(
      "ROLE_HIERARCHY_FORBIDDEN",
      403,
      `Your role (${actorRole}) cannot manage ${targetRole} accounts.`
    );
  }
}

/** Throws 403 unless `actorRole` may grant `newRole` to someone. */
export function assertCanAssignRole(actorRole: TenantRole, newRole: TenantRole): void {
  if (!canManageRole(actorRole, newRole)) {
    throw new DomainError(
      "ROLE_ASSIGNMENT_FORBIDDEN",
      403,
      `Your role (${actorRole}) cannot assign the ${newRole} role.`
    );
  }
}
