import { NextRequest } from "next/server";
import { z } from "zod";
import { resolveIdempotencyKey } from "@/core/db/idempotency";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { toMinorUnits } from "@/core/money";
import {
  isValidBankReceiptDataUrl,
  MAX_BANK_RECEIPT_DATA_URL_LEN,
} from "@/lib/bank-receipt";
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";

type Ctx = { params: Promise<{ guardianId: string }> };

const pkr = z
  .number({ message: "Enter an amount." })
  .positive("Enter an amount.")
  .max(10_000_000);
const mode = z
  .enum(["CASH", "BANK_TRANSFER", "IBFT", "CARD", "CHEQUE", "MOBILE_WALLET"])
  .default("CASH");

const Body = z.object({
  amountPkr: pkr,
  paymentMode: mode,
  referenceNo: z.string().max(80).optional(),
  bankReceiptUrl: z
    .string()
    .max(MAX_BANK_RECEIPT_DATA_URL_LEN, "Bank receipt exceeds the 2 MB limit.")
    .refine(
      (v) => isValidBankReceiptDataUrl(v),
      "Bank receipt must be a JPG, PNG, WebP image or PDF up to 2 MB."
    )
    .optional(),
  bankReceiptName: z.string().max(120).optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export async function POST(req: NextRequest, ctx: Ctx) {
  const { guardianId } = await ctx.params;
  return tenantRoute(
    "fees:payment:collect",
    "write",
    async ({ tx, actor }) => {
      const b = Body.parse(await readJson(req, 3 * 1024 * 1024));
      const idempotencyKey = resolveIdempotencyKey(req, b.idempotencyKey);
      return FeeExtrasService.collectFamilyPayment(
        tx,
        actor.tenantId,
        {
          guardianId: z.string().uuid().parse(guardianId),
          amountMinor: toMinorUnits(b.amountPkr),
          paymentMode: b.paymentMode,
          referenceNo: b.referenceNo,
          bankReceiptUrl: b.bankReceiptUrl,
          bankReceiptName: b.bankReceiptName,
          idempotencyKey,
        },
        actor
      );
    },
    201
  );
}
