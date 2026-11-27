import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { FeesService } from "@/modules/fees/fees.service";

const ReversePaymentSchema = z.object({
  reason: z.string().trim().min(3).max(200),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireTenantSession("fees:payment:reverse");
    const { id } = await context.params;
    const parsed = ReversePaymentSchema.parse(await req.json());
    z.string().uuid().parse(id);

    const result = await withTenantDb(
      actor.tenantId,
      (tx) => FeesService.reverseFeePayment(tx, actor.tenantId, id, parsed.reason, actor),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
