import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { PayrollService } from "@/modules/payroll/payroll.service";

const Body = z.object({
  payments: z
    .array(z.object({ payslipId: z.string().uuid(), amountMinor: z.number().int("Amounts must be whole paisa.").min(0).max(100_000_000_000).optional() }))
    .min(1, "Choose at least one payslip.")
    .max(1000),
  paymentMode: z.enum(["CASH", "BANK_TRANSFER"]),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date."),
  referenceNo: z.string().trim().max(60).optional(),
});

export async function POST(req: NextRequest) {
  return tenantRoute("payroll:manage", "write", async ({ tx, actor }) =>
    PayrollService.paySalaries(tx, actor.tenantId, Body.parse(await readJson(req)), actor)
  );
}
