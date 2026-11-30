import { NextRequest } from "next/server";
import { z } from "zod";
import { tenantRoute } from "@/core/http/tenant-route";
import { PayrollService } from "@/modules/payroll/payroll.service";

type Ctx = { params: Promise<{ runId: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { runId } = await ctx.params;
  return tenantRoute("payroll:view", "read", async ({ tx, actor, tenant }) => {
    const id = z.string().uuid().parse(runId);
    const data = await PayrollService.getRun(tx, actor.tenantId, id, tenant);
    return { ...data, payments: await PayrollService.listPayments(tx, actor.tenantId, id) };
  });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { runId } = await ctx.params;
  return tenantRoute("payroll:manage", "write", ({ tx, actor }) =>
    PayrollService.deleteRun(tx, actor.tenantId, z.string().uuid().parse(runId), actor)
  );
}
