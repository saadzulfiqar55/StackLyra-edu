import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { users } from "@/db/schema/tenant";
import { hashPassword } from "@/core/auth/password";
import { withAuthenticatedTenantDb } from "@/core/auth/session";
import { assertCanAssignRole, assertCanManageUser } from "@/core/auth/role-policy";
import { sanitizeUserRow } from "@/core/auth/state-scoper";
import type { DbTransaction } from "@/db";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { assertStaffLoginQuota } from "@/core/saas/entitlements";

const UpdateUserSchema = z.object({
  fullName: z.string().min(2).max(100).optional(),
  email: z.string().email().max(120).optional(),
  phone: z.string().max(30).optional(),
  role: z.enum(["TENANT_OWNER", "HR", "PRINCIPAL", "ACCOUNTANT", "TEACHER"]).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(8).max(128).optional(),
});

async function countOtherActiveOwners(
  tx: DbTransaction,
  tenantId: string,
  excludeUserId: string
): Promise<number> {
  // Lock ALL active owners in deterministic id order to prevent deadlocks on concurrent demotions.
  const rows = await tx
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.tenantId, tenantId),
        eq(users.role, "TENANT_OWNER"),
        eq(users.isActive, true)
      )
    )
    .orderBy(asc(users.id))
    .for("update");
  return rows.filter((r) => r.id !== excludeUserId).length;
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    // Verify auth, permission, and write-lock BEFORE hashing password.
    const actor = await withAuthenticatedTenantDb(
      { requiredPermission: "users:manage", mode: "write" },
      async ({ actor: a }) => a
    );
    const id = z.string().uuid().parse((await context.params).id);
    const body = await readJson(req, 32 * 1024);
    const parsed = UpdateUserSchema.parse(body);

    // Hash password outside the DB transaction so we never hold a pool connection during scrypt.
    const nextPasswordHash = parsed.password
      ? await hashPassword(parsed.password)
      : null;

    const updated = await withTenantDb(
      actor.tenantId,
      async (tx) => {
        const [existing] = await tx
          .select()
          .from(users)
          .where(and(eq(users.tenantId, actor.tenantId), eq(users.id, id)))
          .for("update")
          .limit(1);

        if (!existing) {
          throw new DomainError("USER_NOT_FOUND", 404, "User profile not found.");
        }

        const isSelf = existing.id === actor.id;
        const nextRole = parsed.role ?? existing.role;
        const nextActive = parsed.isActive ?? existing.isActive;
        const roleChanged = nextRole !== existing.role;

        if (isSelf) {
          // Users may update their own profile/password, never their own role or status.
          if (roleChanged || nextActive !== existing.isActive) {
            throw new DomainError(
              "CANNOT_CHANGE_OWN_ACCESS",
              403,
              "You cannot change your own role or activation status."
            );
          }
        } else {
          assertCanManageUser(actor.role, existing.role);
          if (roleChanged) assertCanAssignRole(actor.role, nextRole);
        }

        const becomesActiveStaff =
          nextActive &&
          nextRole !== "PARENT" &&
          (!existing.isActive || existing.role === "PARENT");
        if (becomesActiveStaff) {
          await assertStaffLoginQuota(tx, actor.tenantId, 1);
        }

        const losesOwnerAccess =
          existing.role === "TENANT_OWNER" &&
          existing.isActive &&
          (nextRole !== "TENANT_OWNER" || !nextActive);
        if (
          losesOwnerAccess &&
          (await countOtherActiveOwners(tx, actor.tenantId, existing.id)) === 0
        ) {
          throw new DomainError(
            "LAST_OWNER",
            409,
            "Cannot demote or deactivate the last active School Owner."
          );
        }

        const shouldRevokeSessions =
          Boolean(nextPasswordHash) || roleChanged || nextActive !== existing.isActive;

        const [row] = await tx
          .update(users)
          .set({
            fullName: parsed.fullName?.trim() || existing.fullName,
            email: parsed.email?.trim().toLowerCase() || existing.email,
            phone: parsed.phone !== undefined ? parsed.phone.trim() : existing.phone,
            role: nextRole,
            isActive: nextActive,
            passwordHash: nextPasswordHash ?? existing.passwordHash,
            tokenVersion: shouldRevokeSessions
              ? existing.tokenVersion + 1
              : existing.tokenVersion,
            updatedAt: new Date(),
          })
          .where(and(eq(users.tenantId, actor.tenantId), eq(users.id, id)))
          .returning();

        await appendTenantAuditLog(tx, {
          tenantId: actor.tenantId,
          actorUserId: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          module: "USERS",
          action: "UPDATE_USER",
          entityType: "User",
          entityId: id,
          summary: `Updated user "${row.username}" (${row.role}).`,
          metadata: {
            roleChanged: roleChanged ? { from: existing.role, to: nextRole } : undefined,
            activeChanged:
              nextActive !== existing.isActive ? { to: nextActive } : undefined,
            passwordReset: Boolean(parsed.password),
          },
        });

        return sanitizeUserRow(row);
      },
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json({ user: updated });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: rawId } = await context.params;
  return tenantRoute("users:manage", "write", async ({ tx, actor }) => {
    const id = z.string().uuid().parse(rawId);

    if (id === actor.id) {
      throw new DomainError(
        "CANNOT_DELETE_SELF",
        400,
        "You cannot delete your own active account."
      );
    }

    const [existing] = await tx
      .select()
      .from(users)
      .where(and(eq(users.tenantId, actor.tenantId), eq(users.id, id)))
      .limit(1);

    if (!existing) {
      throw new DomainError("USER_NOT_FOUND", 404, "User profile not found.");
    }

    assertCanManageUser(actor.role, existing.role);

    if (existing.role === "TENANT_OWNER" && existing.isActive) {
      if ((await countOtherActiveOwners(tx, actor.tenantId, existing.id)) === 0) {
        throw new DomainError(
          "LAST_OWNER",
          409,
          "Cannot delete the last active School Owner."
        );
      }
    }

    await tx
      .delete(users)
      .where(and(eq(users.tenantId, actor.tenantId), eq(users.id, id)));

    await appendTenantAuditLog(tx, {
      tenantId: actor.tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "USERS",
      action: "DELETE_USER",
      entityType: "User",
      entityId: id,
      summary: `Deleted ${existing.role} account "${existing.username}".`,
    });

    return { ok: true };
  });
}
