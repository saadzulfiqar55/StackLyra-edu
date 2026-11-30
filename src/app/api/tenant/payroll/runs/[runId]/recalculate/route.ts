import { NextRequest } from "next/server";
import { z } from "zod";
import { tenantRoute } from "@/core/http/tenant-route";
import { PayrollService } from "@/modules/payroll/payroll.service";

type Ctx = { params: Promise<{ runId: string }> };

export async function POST(_req: NextRequest, ctx: Ctx) {
  const { runId } = await ctx.params;
  return tenantRoute("payroll:manage", "write", async ({ tx, actor }) => {
    const id = z.string().uuid().parse(runId);
    return PayrollService.recalculateRun(tx, actor.tenantId, id, actor);
  });
}
