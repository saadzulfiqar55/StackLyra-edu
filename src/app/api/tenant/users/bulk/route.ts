import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { users } from "@/db/schema/tenant";
import { hashPassword } from "@/core/auth/password";
import { assertCanAssignRole } from "@/core/auth/role-policy";
import { withAuthenticatedTenantDb } from "@/core/auth/session";
import { appendTenantAuditLog } from "@/core/db/audit";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { readJson } from "@/core/http/tenant-route";
import { assertStaffLoginQuota } from "@/core/saas/entitlements";
import { SisService } from "@/modules/sis/sis.service";

const BulkUsersSchema = z.object({
  rows: z
    .array(
      z.object({
        fullName: z.string().min(2).max(100),
        username: z
          .string()
          .min(2)
          .max(40)
          .regex(/^[a-zA-Z0-9._-]+$/),
        email: z.string().email().max(120),
        phone: z.string().max(30).optional(),
        role: z.enum(["PRINCIPAL", "ACCOUNTANT", "TEACHER", "PARENT"]).default("TEACHER"),
        password: z.string().min(8).max(128),
      })
    )
    .min(1)
    .max(100),
});

export async function POST(req: NextRequest) {
  try {
    // Verify auth, permission, and write-lock BEFORE running any scrypt work.
    const actor = await withAuthenticatedTenantDb(
      { requiredPermission: "users:manage", mode: "write" },
      async ({ actor: a }) => a
    );
    const body = await readJson(req, 512 * 1024);
    const parsed = BulkUsersSchema.parse(body);
    for (const r of parsed.rows) assertCanAssignRole(actor.role, r.role);

    // Bounded concurrency (4 at a time) so scrypt never spikes serverless memory/CPU.
    const hashedRows: Array<(typeof parsed.rows)[number] & { uname: string; passwordHash: string }> = [];
    const CONCURRENCY = 4;
    for (let i = 0; i < parsed.rows.length; i += CONCURRENCY) {
      const slice = parsed.rows.slice(i, i + CONCURRENCY);
      const batch = await Promise.all(
        slice.map(async (r) => ({
          ...r,
          uname: r.username.trim().toLowerCase(),
          passwordHash: await hashPassword(r.password),
        }))
      );
      hashedRows.push(...batch);
    }

    const result = await withTenantDb(
      actor.tenantId,
      async (tx) => {
        const campusId =
          actor.campusId || (await SisService.getPrimaryCampusId(tx, actor.tenantId));

        const existingUsers = await tx
          .select({ username: users.username })
          .from(users)
          .where(eq(users.tenantId, actor.tenantId));
        const existingSet = new Set(
          existingUsers.map((u) => u.username.toLowerCase())
        );

        let skipped = 0;
        const errors: string[] = [];
        const toInsert: Array<typeof users.$inferInsert> = [];
        let newStaffCount = 0;

        for (let i = 0; i < hashedRows.length; i++) {
          const r = hashedRows[i];
          const uname = r.uname;
          if (existingSet.has(uname)) {
            skipped += 1;
            errors.push(`Row ${i + 1}: Username "${uname}" already exists (skipped).`);
            continue;
          }

          toInsert.push({
            tenantId: actor.tenantId,
            campusId,
            username: uname,
            email: r.email.trim().toLowerCase(),
            fullName: r.fullName.trim(),
            phone: r.phone?.trim() || "",
            passwordHash: r.passwordHash,
            role: r.role,
            isActive: true,
          });
          if (r.role !== "PARENT") newStaffCount += 1;
          existingSet.add(uname);
        }

        if (newStaffCount > 0) {
          await assertStaffLoginQuota(tx, actor.tenantId, newStaffCount);
        }

        if (toInsert.length > 0) {
          await tx.insert(users).values(toInsert);
        }

        const imported = toInsert.length;

        await appendTenantAuditLog(tx, {
          tenantId: actor.tenantId,
          actorUserId: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          module: "USERS",
          action: "BULK_IMPORT_USERS",
          entityType: "User",
          summary: `Bulk imported ${imported} teachers/staff (${skipped} skipped).`,
        });

        return { imported, skipped, errors };
      },
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
