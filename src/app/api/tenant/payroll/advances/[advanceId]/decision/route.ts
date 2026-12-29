import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { StaffService } from "@/modules/payroll/staff.service";

const Body = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  reason: z.string().trim().max(400).optional(),
});
type Ctx = { params: Promise<{ advanceId: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { advanceId } = await ctx.params;
  return tenantRoute(
    "hr:approve",
    "write",
    async ({ tx, actor }) => {
      const id = z.string().uuid().parse(advanceId);
      return StaffService.decideAdvance(tx, actor.tenantId, id, Body.parse(await readJson(req)), actor);
    },
    { feature: { key: "payroll", requiredPlan: "Growth" } }
  );
}
