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
import { HiringOwnerDecisionBody } from "../../schema";

type Ctx = { params: Promise<{ applicationId: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const actor = await withAuthenticatedTenantDb(
      { requiredPermission: "hr:approve", mode: "write" },
      async ({ actor: a }) => a
    );
    const applicationId = z.string().uuid().parse((await ctx.params).applicationId);
    const parsed = HiringOwnerDecisionBody.parse(await readJson(req, 64 * 1024));

    const passwordHash =
      parsed.decision === "APPROVE" && parsed.createLogin
        ? await hashPassword(parsed.createLogin.password)
        : null;

    const result = await withTenantDb(
      actor.tenantId,
      async (tx) => {
        if (parsed.decision === "REJECT") {
          return HrHiringService.rejectApplicationByOwner(
            tx,
            actor.tenantId,
            applicationId,
            parsed.reason ?? "",
            actor
          );
        }
        const ent = await resolveTenantEntitlements(tx, actor.tenantId);
        const canSetSalary = hasTenantPermission(actor.role, "payroll:manage") && ent.features.payroll;
        return HrHiringService.hireApplication(
          tx,
          actor.tenantId,
          applicationId,
          parsed.hireOverrides ?? {},
          actor,
          {
            canSetSalary,
            createLogin:
              parsed.createLogin && passwordHash
                ? {
                    username: parsed.createLogin.username,
                    email: parsed.createLogin.email,
                    role: parsed.createLogin.role,
                    passwordHash,
                  }
                : undefined,
          }
        );
      },
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json(result);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
