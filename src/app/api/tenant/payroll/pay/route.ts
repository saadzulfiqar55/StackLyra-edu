import { NextRequest } from "next/server";
import { z } from "zod";
import { resolveIdempotencyKey, runIdempotent } from "@/core/db/idempotency";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { isValidIsoDate } from "@/core/time";
import { PayrollService } from "@/modules/payroll/payroll.service";

const Body = z.object({
  payments: z
    .array(z.object({ payslipId: z.string().uuid(), amountMinor: z.number().int("Amounts must be whole paisa.").min(0).max(100_000_000_000).optional() }))
    .min(1, "Choose at least one payslip.")
    .max(1000),
  paymentMode: z.enum(["CASH", "BANK_TRANSFER"]),
  paidOn: z.string().refine(isValidIsoDate, "Use a valid calendar date."),
  referenceNo: z.string().trim().max(60).optional(),
  idempotencyKey: z.string().max(120).optional(),
});

export async function POST(req: NextRequest) {
  return tenantRoute("payroll:manage", "write", async ({ tx, actor }) => {
    const parsed = Body.parse(await readJson(req));
    const key = resolveIdempotencyKey(req, parsed.idempotencyKey);
    return runIdempotent(tx, actor.tenantId, "SALARY_PAY", key, 200, () =>
      PayrollService.paySalaries(tx, actor.tenantId, parsed, actor)
    );
  });
}
