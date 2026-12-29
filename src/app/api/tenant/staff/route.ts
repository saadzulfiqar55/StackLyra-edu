import { NextRequest, NextResponse } from "next/server";
import { hashPassword } from "@/core/auth/password";
import { hasTenantPermission } from "@/core/auth/permissions";
import { withAuthenticatedTenantDb } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { resolveTenantEntitlements } from "@/core/saas/entitlements";
import { StaffService } from "@/modules/payroll/staff.service";
import { StaffBody } from "./schema";

const MAX_STAFF_BODY_BYTES = 320 * 1024;

export async function GET() {
  return tenantRoute("staff:view", "read", async ({ tx, actor }) => {
    const ent = await resolveTenantEntitlements(tx, actor.tenantId);
    const includeSalary = hasTenantPermission(actor.role, "payroll:view") && ent.features.payroll;
    const includeLogins = hasTenantPermission(actor.role, "users:manage");
    const includePendingCounts =
      hasTenantPermission(actor.role, "hr:approve") || hasTenantPermission(actor.role, "staff:manage");
    return StaffService.listStaff(tx, actor.tenantId, {
      includeSalary,
      includeLogins,
      includePendingCounts,
    });
  });
}

export async function POST(req: NextRequest) {
  try {
    const actor = await withAuthenticatedTenantDb(
      { requiredPermission: "staff:manage", mode: "write" },
      async ({ actor: a }) => a
    );
    const parsed = StaffBody.parse(await readJson(req, MAX_STAFF_BODY_BYTES));
    const isOwner = hasTenantPermission(actor.role, "hr:approve");
    const passwordHash =
      isOwner && parsed.createLogin ? await hashPassword(parsed.createLogin.password) : null;

    const staff = await withTenantDb(
      actor.tenantId,
      async (tx) => {
        const ent = await resolveTenantEntitlements(tx, actor.tenantId);
        const canSetSalary = hasTenantPermission(actor.role, "payroll:manage") && ent.features.payroll;
        const { createLogin, ...staffInput } = parsed;
        return StaffService.createStaff(tx, actor.tenantId, staffInput, actor, {
          canSetSalary,
          createLogin:
            isOwner && createLogin && passwordHash
              ? {
                  username: createLogin.username,
                  email: createLogin.email,
                  role: createLogin.role,
                  passwordHash,
                }
              : undefined,
        });
      },
      { mode: "write", actorUserId: actor.id }
    );
    return NextResponse.json({ staff }, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
