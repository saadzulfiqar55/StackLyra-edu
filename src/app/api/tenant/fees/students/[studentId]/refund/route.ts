import { NextRequest } from "next/server";
import { z } from "zod";
import { resolveIdempotencyKey, runIdempotent } from "@/core/db/idempotency";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";

const pkr = z.number({ message: "Enter an amount." }).positive("Enter an amount.").max(10_000_000);
const toMinor = (n: number) => Math.round(n * 100);
const mode = z.enum(["CASH", "BANK_TRANSFER", "IBFT", "CARD", "CHEQUE", "MOBILE_WALLET"]).default("CASH");

type Ctx = { params: Promise<{ studentId: string }> };
const Body = z.object({
  kind: z.enum(["ADVANCE", "DEPOSIT"]),
  amountPkr: pkr,
  paymentMode: mode,
  note: z.string().max(200).optional(),
  idempotencyKey: z.string().max(120).optional(),
});

export async function POST(req: NextRequest, ctx: Ctx) {
  const { studentId } = await ctx.params;
  return tenantRoute("fees:payment:reverse", "write", async ({ tx, actor }) => {
    const b = Body.parse(await readJson(req));
    const key = resolveIdempotencyKey(req, b.idempotencyKey);
    const validStudentId = z.string().uuid().parse(studentId);
    return runIdempotent(tx, actor.tenantId, "STUDENT_REFUND", key, 200, () =>
      FeeExtrasService.refund(
        tx,
        actor.tenantId,
        { studentId: validStudentId, kind: b.kind, amountMinor: toMinor(b.amountPkr), paymentMode: b.paymentMode, note: b.note },
        actor
      )
    );
  });
}
