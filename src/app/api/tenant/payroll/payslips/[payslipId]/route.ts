import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { PayrollService } from "@/modules/payroll/payroll.service";

const Body = z.object({
  bonusMinor: z.number().int("Amounts must be whole paisa.").min(0).max(100_000_000_000).optional(),
  otherDeductionMinor: z.number().int("Amounts must be whole paisa.").min(0).max(100_000_000_000).optional(),
  advanceRecoveryMinor: z.number().int("Amounts must be whole paisa.").min(0).max(100_000_000_000).optional(),
  absenceDeductionMinor: z.number().int("Amounts must be whole paisa.").min(0).max(100_000_000_000).optional(),
  remarks: z.string().trim().max(300).optional(),
});
type Ctx = { params: Promise<{ payslipId: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { payslipId } = await ctx.params;
  return tenantRoute("payroll:manage", "write", async ({ tx, actor }) =>
    PayrollService.updatePayslip(tx, actor.tenantId, z.string().uuid().parse(payslipId), Body.parse(await readJson(req)), actor)
  );
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { payslipId } = await ctx.params;
  return tenantRoute("payroll:manage", "write", ({ tx, actor }) =>
    PayrollService.removePayslip(tx, actor.tenantId, z.string().uuid().parse(payslipId), actor)
  );
}
