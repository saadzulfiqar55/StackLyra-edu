import { NextRequest } from "next/server";
import { z } from "zod";
import { hasTenantPermission } from "@/core/auth/permissions";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { resolveTenantEntitlements } from "@/core/saas/entitlements";
import { HrHiringService } from "@/modules/payroll/hr-hiring.service";
import { HiringApplicationPatch } from "../schema";

type Ctx = { params: Promise<{ applicationId: string }> };
const MAX_BODY_BYTES = 320 * 1024;

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { applicationId } = await ctx.params;
  return tenantRoute("staff:manage", "write", async ({ tx, actor }) => {
    const ent = await resolveTenantEntitlements(tx, actor.tenantId);
    const canSetSalary = hasTenantPermission(actor.role, "payroll:manage") && ent.features.payroll;
    return {
      application: await HrHiringService.updateApplication(
        tx,
        actor.tenantId,
        z.string().uuid().parse(applicationId),
        HiringApplicationPatch.parse(await readJson(req, MAX_BODY_BYTES)),
        actor,
        { canSetSalary }
      ),
    };
  });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { applicationId } = await ctx.params;
  return tenantRoute("staff:manage", "write", ({ tx, actor }) =>
    HrHiringService.deleteApplication(tx, actor.tenantId, z.string().uuid().parse(applicationId), actor)
  );
}
