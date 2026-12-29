import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { PayrollService } from "@/modules/payroll/payroll.service";

const Body = z.object({ reason: z.string().trim().max(200).default("") });
type Ctx = { params: Promise<{ runId: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { runId } = await ctx.params;
  return tenantRoute(
    "hr:approve",
    "write",
    async ({ tx, actor }) => {
      const id = z.string().uuid().parse(runId);
      return PayrollService.reopenRun(tx, actor.tenantId, id, Body.parse(await readJson(req)).reason, actor);
    },
    { feature: { key: "payroll", requiredPlan: "Growth" } }
  );
}
