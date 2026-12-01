import type { TenantRole } from "@/db/schema/tenant";
import { DomainError } from "@/core/db/http-errors";
import { canManageRole, ROLE_RANK } from "./permissions";

export { canManageRole, ROLE_RANK };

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
