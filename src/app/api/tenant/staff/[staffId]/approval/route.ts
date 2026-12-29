import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword } from "@/core/auth/password";
import { withAuthenticatedTenantDb } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { readJson } from "@/core/http/tenant-route";
import { StaffService } from "@/modules/payroll/staff.service";
import { StaffApprovalDecisionBody } from "../../schema";

type Ctx = { params: Promise<{ staffId: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const actor = await withAuthenticatedTenantDb(
      { requiredPermission: "hr:approve", mode: "write" },
      async ({ actor: a }) => a
    );
    const staffId = z.string().uuid().parse((await ctx.params).staffId);
    const parsed = StaffApprovalDecisionBody.parse(await readJson(req, 32 * 1024));

    const passwordHash =
      parsed.decision === "APPROVE" && parsed.createLogin
        ? await hashPassword(parsed.createLogin.password)
        : null;

    const result = await withTenantDb(
      actor.tenantId,
      (tx) =>
        StaffService.decideStaffApproval(
          tx,
          actor.tenantId,
          staffId,
          {
            decision: parsed.decision,
            reason: parsed.reason,
            createLogin:
              parsed.decision === "APPROVE" && parsed.createLogin && passwordHash
                ? {
                    username: parsed.createLogin.username,
                    email: parsed.createLogin.email,
                    role: parsed.createLogin.role,
                    passwordHash,
                  }
                : undefined,
          },
          actor
        ),
      { mode: "write", actorUserId: actor.id }
    );
    return NextResponse.json(result);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
