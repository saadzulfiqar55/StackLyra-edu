import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantSession } from "@/core/auth/session";
import { DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { toMinorUnits } from "@/core/money";
import { FeesService } from "@/modules/fees/fees.service";

const CollectPaymentSchema = z.object({
  challanId: z.string().uuid(),
  amountPkr: z.number().positive().max(10_000_000),
  paymentMode: z
    .enum(["CASH", "BANK_TRANSFER", "IBFT", "CARD", "CHEQUE", "MOBILE_WALLET"])
    .default("CASH"),
  referenceNo: z.string().max(80).optional(),
  idempotencyKey: z.string().max(120).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const actor = await requireTenantSession("fees:payment:collect");
    const body = await req.json();
    const parsed = CollectPaymentSchema.parse(body);
    const idempotencyKey =
      parsed.idempotencyKey?.trim() || req.headers.get("idempotency-key")?.trim();
    if (!idempotencyKey || idempotencyKey.length > 120) {
      throw new DomainError(
        "IDEMPOTENCY_KEY_REQUIRED",
        400,
        "An Idempotency-Key (max 120 chars) is required for fee collection."
      );
    }

    const result = await withTenantDb(
      actor.tenantId,
      (tx) =>
        FeesService.collectFeePayment(
          tx,
          actor.tenantId,
          {
            challanId: parsed.challanId,
            amountMinor: toMinorUnits(parsed.amountPkr),
            paymentMode: parsed.paymentMode,
            referenceNo: parsed.referenceNo,
            idempotencyKey,
          },
          actor
        ),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
