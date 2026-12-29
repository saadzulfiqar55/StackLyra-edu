import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { users } from "@/db/schema/tenant";
import { hashPassword } from "@/core/auth/password";
import { withAuthenticatedTenantDb } from "@/core/auth/session";
import { assertCanAssignRole } from "@/core/auth/role-policy";
import { sanitizeUserRow } from "@/core/auth/state-scoper";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { assertStaffLoginQuota } from "@/core/saas/entitlements";
import { SisService } from "@/modules/sis/sis.service";

const CreateUserSchema = z.object({
  username: z
    .string()
    .min(3)
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/),
  email: z.string().email().max(120),
  fullName: z.string().min(2).max(100),
  phone: z.string().max(30).optional(),
  // Logins & Access is strictly scoped to School Owner provisioning HR Manager logins.
  // Teachers, Principals, and Accountants are onboarded via Staff & HR and provisioned on Owner approval.
  role: z.literal("HR").default("HR"),
  password: z.string().min(8).max(128),
});

export async function GET() {
  return tenantRoute("users:manage", "read", async ({ tx, actor }) => {
    const rows = await tx
      .select()
      .from(users)
      .where(eq(users.tenantId, actor.tenantId))
      .orderBy(desc(users.createdAt));
    return { users: rows.map(sanitizeUserRow) };
  });
}

export async function POST(req: NextRequest) {
  try {
    // Verify auth, permission, and write-lock BEFORE hashing password.
    const actor = await withAuthenticatedTenantDb(
      { requiredPermission: "users:manage", mode: "write" },
      async ({ actor: a }) => a
    );
    const body = await readJson(req, 32 * 1024);
    const parsed = CreateUserSchema.parse(body);
    assertCanAssignRole(actor.role, parsed.role);

    // Hash password outside the DB transaction so scrypt never holds a pool connection.
    const passwordHash = await hashPassword(parsed.password);

    const created = await withTenantDb(
      actor.tenantId,
      async (tx) => {
        await assertStaffLoginQuota(tx, actor.tenantId, 1);
        const normalizedUsername = parsed.username.trim().toLowerCase();
        const [dup] = await tx
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              eq(users.tenantId, actor.tenantId),
              eq(users.username, normalizedUsername)
            )
          )
          .limit(1);

        if (dup) {
          throw new DomainError(
            "USERNAME_TAKEN",
            409,
            `Username "${normalizedUsername}" already exists in this school.`
          );
        }

        const campusId =
          actor.campusId || (await SisService.getPrimaryCampusId(tx, actor.tenantId));

        let user: typeof users.$inferSelect;
        try {
          const [inserted] = await tx
            .insert(users)
            .values({
              tenantId: actor.tenantId,
              campusId,
              username: normalizedUsername,
              email: parsed.email.trim().toLowerCase(),
              fullName: parsed.fullName.trim(),
              phone: parsed.phone?.trim() || "",
              passwordHash,
              role: parsed.role,
              isActive: true,
            })
            .returning();
          user = inserted;
        } catch (err) {
          const pg =
            (err as { code?: string; cause?: { code?: string } })?.code ??
            (err as { cause?: { code?: string } })?.cause?.code;
          if (pg === "23505") {
            throw new DomainError(
              "USERNAME_TAKEN",
              409,
              `Username "${normalizedUsername}" already exists in this school.`
            );
          }
          throw err;
        }

        await appendTenantAuditLog(tx, {
          tenantId: actor.tenantId,
          actorUserId: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          module: "USERS",
          action: "CREATE_USER",
          entityType: "User",
          entityId: user.id,
          summary: `Created ${user.role} profile "${user.username}" (${user.fullName}).`,
        });

        return sanitizeUserRow(user);
      },
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json({ user: created }, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
