import { NextRequest } from "next/server";
import { z } from "zod";
import { resolveIdempotencyKey, runIdempotent } from "@/core/db/idempotency";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { isValidIsoDate } from "@/core/time";
import { StaffService } from "@/modules/payroll/staff.service";

const Body = z.object({
  staffId: z.string().uuid(),
  amountMinor: z.number().int("Amounts must be whole paisa.").min(0).max(100_000_000_000).refine((n) => n > 0, "Enter the advance amount."),
  monthlyInstallmentMinor: z.number().int("Amounts must be whole paisa.").min(0).max(100_000_000_000).refine((n) => n > 0, "Enter the monthly instalment."),
  issuedOn: z.string().refine(isValidIsoDate, "Use a valid calendar date."),
  paymentMode: z.enum(["CASH", "BANK_TRANSFER"]),
  notes: z.string().trim().max(300).optional(),
  idempotencyKey: z.string().max(120).optional(),
});

export async function GET() {
  return tenantRoute("payroll:view", "read", async ({ tx, actor }) => ({
    advances: await StaffService.listAdvances(tx, actor.tenantId),
  }));
}

export async function POST(req: NextRequest) {
  return tenantRoute(
    "payroll:manage",
    "write",
    async ({ tx, actor }) => {
      const parsed = Body.parse(await readJson(req));
      const key = resolveIdempotencyKey(req, parsed.idempotencyKey);
      return runIdempotent(tx, actor.tenantId, "STAFF_ADVANCE", key, 201, async () => ({
        advance: await StaffService.issueAdvance(tx, actor.tenantId, parsed, actor),
      }));
    },
    201
  );
}
