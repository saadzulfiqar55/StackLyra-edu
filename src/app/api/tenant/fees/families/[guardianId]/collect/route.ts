import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
const pkr = z.number({ message: "Enter an amount." }).positive("Enter an amount.").max(10_000_000);
const toMinor = (n: number) => Math.round(n * 100);
const mode = z.enum(["CASH", "BANK_TRANSFER", "IBFT", "CARD", "CHEQUE", "MOBILE_WALLET"]).default("CASH");
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";

type Ctx = { params: Promise<{ guardianId: string }> };
const Body = z.object({ amountPkr: pkr, paymentMode: mode, referenceNo: z.string().max(80).optional(), idempotencyKey: z.string().min(8).max(100) });

export async function POST(req: NextRequest, ctx: Ctx) {
  const { guardianId } = await ctx.params;
  return tenantRoute(
    "fees:payment:collect",
    "write",
    async ({ tx, actor }) => {
      const b = Body.parse(await readJson(req));
      return FeeExtrasService.collectFamilyPayment(
        tx,
        actor.tenantId,
        { guardianId: z.string().uuid().parse(guardianId), amountMinor: toMinor(b.amountPkr), paymentMode: b.paymentMode, referenceNo: b.referenceNo, idempotencyKey: b.idempotencyKey },
        actor
      );
    },
    201
  );
}
