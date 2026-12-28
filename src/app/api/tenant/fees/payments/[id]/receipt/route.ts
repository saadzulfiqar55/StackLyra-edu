import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import {
  isValidBankReceiptDataUrl,
  MAX_BANK_RECEIPT_DATA_URL_LEN,
} from "@/lib/bank-receipt";
import { FeesService } from "@/modules/fees/fees.service";

type Ctx = { params: Promise<{ id: string }> };

const AttachReceiptSchema = z.object({
  bankReceiptUrl: z
    .string()
    .max(MAX_BANK_RECEIPT_DATA_URL_LEN, "Bank receipt exceeds the 2 MB limit.")
    .refine(
      (v) => isValidBankReceiptDataUrl(v),
      "Bank receipt must be a JPG, PNG, WebP image or PDF up to 2 MB."
    ),
  bankReceiptName: z.string().max(120).optional(),
});

/** Fetch a single fee payment's attached bank receipt image/PDF (RLS-scoped). */
export async function GET(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const res = await tenantRoute("fees:challan:view", "read", ({ tx, actor }) =>
    FeesService.getPaymentBankReceipt(tx, actor.tenantId, z.string().uuid().parse(id))
  );
  res.headers.set("Cache-Control", "private, no-store, max-age=0");
  res.headers.set("Pragma", "no-cache");
  return res;
}

/** Attach, replace, or remove a bank receipt slip on an existing fee payment. */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("fees:payment:collect", "write", async ({ tx, actor }) => {
    const parsed = AttachReceiptSchema.parse(
      await readJson(req, 3 * 1024 * 1024)
    );
    return FeesService.attachPaymentBankReceipt(
      tx,
      actor.tenantId,
      z.string().uuid().parse(id),
      parsed,
      actor
    );
  });
}
