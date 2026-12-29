import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword } from "@/core/auth/password";
import { hasTenantPermission } from "@/core/auth/permissions";
import { withAuthenticatedTenantDb } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { readJson } from "@/core/http/tenant-route";
import { resolveTenantEntitlements } from "@/core/saas/entitlements";
import { HrHiringService } from "@/modules/payroll/hr-hiring.service";
import { HireApplicationBody } from "../../schema";

type Ctx = { params: Promise<{ applicationId: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const actor = await withAuthenticatedTenantDb(
      { requiredPermission: "staff:manage", mode: "write" },
      async ({ actor: a }) => a
    );
    const applicationId = z.string().uuid().parse((await ctx.params).applicationId);
    const parsed = HireApplicationBody.parse(await readJson(req, 64 * 1024));
    const isOwner = hasTenantPermission(actor.role, "hr:approve");

    const passwordHash =
      isOwner && parsed.createLogin ? await hashPassword(parsed.createLogin.password) : null;

    const result = await withTenantDb(
      actor.tenantId,
      async (tx) => {
        const ent = await resolveTenantEntitlements(tx, actor.tenantId);
        const canSetSalary = hasTenantPermission(actor.role, "payroll:manage") && ent.features.payroll;
        const { createLogin, ...overrides } = parsed;
        return HrHiringService.hireApplication(tx, actor.tenantId, applicationId, overrides, actor, {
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

    return NextResponse.json(result);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
