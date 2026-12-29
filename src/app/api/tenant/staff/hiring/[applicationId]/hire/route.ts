import { NextRequest } from "next/server";
import { z } from "zod";
import { hasTenantPermission } from "@/core/auth/permissions";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { resolveTenantEntitlements } from "@/core/saas/entitlements";
import { HrHiringService } from "@/modules/payroll/hr-hiring.service";
import { HireApplicationBody } from "../../schema";

type Ctx = { params: Promise<{ applicationId: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { applicationId } = await ctx.params;
  return tenantRoute("staff:manage", "write", async ({ tx, actor }) => {
    const ent = await resolveTenantEntitlements(tx, actor.tenantId);
    const canSetSalary = hasTenantPermission(actor.role, "payroll:manage") && ent.features.payroll;
    const overrides = HireApplicationBody.parse(await readJson(req));
    return HrHiringService.hireApplication(
      tx,
      actor.tenantId,
      z.string().uuid().parse(applicationId),
      overrides,
      actor,
      { canSetSalary }
    );
  });
}
