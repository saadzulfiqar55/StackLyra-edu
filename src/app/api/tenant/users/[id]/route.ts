import { NextRequest, NextResponse } from "next/server";
import { and, count, eq } from "drizzle-orm";
import { z } from "zod";
import { users } from "@/db/schema/tenant";
import { hashPassword } from "@/core/auth/password";
import { requireTenantSession } from "@/core/auth/session";
import { sanitizeUserRow } from "@/core/auth/state-scoper";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";

const UpdateUserSchema = z.object({
  fullName: z.string().min(2).max(100).optional(),
  email: z.string().email().optional(),
  phone: z.string().max(30).optional(),
  role: z.enum(["TENANT_OWNER", "PRINCIPAL", "ACCOUNTANT", "TEACHER", "PARENT"]).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(8).max(128).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireTenantSession("users:manage");
    const { id } = await context.params;
    const body = await req.json();
    const parsed = UpdateUserSchema.parse(body);

    const updated = await withTenantDb(
      actor.tenantId,
      async (tx) => {
        const [existing] = await tx
          .select()
          .from(users)
          .where(and(eq(users.tenantId, actor.tenantId), eq(users.id, id)))
          .limit(1);

        if (!existing) {
          throw new DomainError("USER_NOT_FOUND", 404, "User profile not found.");
        }

        const [row] = await tx
          .update(users)
          .set({
            fullName: parsed.fullName?.trim() || existing.fullName,
            email: parsed.email?.trim().toLowerCase() || existing.email,
            phone: parsed.phone !== undefined ? parsed.phone.trim() : existing.phone,
            role: parsed.role ?? existing.role,
            isActive: parsed.isActive ?? existing.isActive,
            passwordHash: parsed.password
              ? hashPassword(parsed.password)
              : existing.passwordHash,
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
  try {
    const actor = await requireTenantSession("users:manage");
    const { id } = await context.params;

    if (id === actor.id) {
      throw new DomainError(
        "CANNOT_DELETE_SELF",
        400,
        "You cannot delete your own active account."
      );
    }

    const result = await withTenantDb(
      actor.tenantId,
      async (tx) => {
        const [existing] = await tx
          .select()
          .from(users)
          .where(and(eq(users.tenantId, actor.tenantId), eq(users.id, id)))
          .limit(1);

        if (!existing) {
          throw new DomainError("USER_NOT_FOUND", 404, "User profile not found.");
        }

        if (existing.role === "TENANT_OWNER") {
          const [ownerCount] = await tx
            .select({ total: count() })
            .from(users)
            .where(
              and(
                eq(users.tenantId, actor.tenantId),
                eq(users.role, "TENANT_OWNER"),
                eq(users.isActive, true)
              )
            );
          if (Number(ownerCount?.total ?? 0) <= 1) {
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
      },
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json(result);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
