import { NextRequest } from "next/server";
import { z } from "zod";
import { resolveIdempotencyKey } from "@/core/db/idempotency";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { toMinorUnits } from "@/core/money";
import {
  isValidBankReceiptDataUrl,
  MAX_BANK_RECEIPT_DATA_URL_LEN,
} from "@/lib/bank-receipt";
import { FeesService } from "@/modules/fees/fees.service";

const CollectPaymentSchema = z.object({
  challanId: z.string().uuid(),
  amountPkr: z.number().positive().max(10_000_000),
  paymentMode: z
    .enum(["CASH", "BANK_TRANSFER", "IBFT", "CARD", "CHEQUE", "MOBILE_WALLET"])
    .default("CASH"),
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
  idempotencyKey: z.string().max(120).optional(),
});

export async function POST(req: NextRequest) {
  return tenantRoute(
    "fees:payment:collect",
    "write",
    async ({ tx, actor }) => {
      const parsed = CollectPaymentSchema.parse(
        await readJson(req, 3 * 1024 * 1024)
      );
      const idempotencyKey = resolveIdempotencyKey(req, parsed.idempotencyKey);
      return FeesService.collectFeePayment(
        tx,
        actor.tenantId,
        {
          challanId: parsed.challanId,
          amountMinor: toMinorUnits(parsed.amountPkr),
          paymentMode: parsed.paymentMode,
          referenceNo: parsed.referenceNo,
          bankReceiptUrl: parsed.bankReceiptUrl,
          bankReceiptName: parsed.bankReceiptName,
          idempotencyKey,
        },
        actor
      );
    },
    201
  );
}
