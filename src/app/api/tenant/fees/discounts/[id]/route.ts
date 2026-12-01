import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { readJson } from "@/core/http/tenant-route";
import { FeesService } from "@/modules/fees/fees.service";

const UpdateDiscountSchema = z.object({
  discountType: z.enum(["PERCENT", "FIXED_PKR"]).optional(),
  value: z.number().min(0).max(5_000_000).optional(),
  reason: z.string().trim().min(2).max(200).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireTenantSession("fees:discount:manage");
    const id = z.string().uuid().parse((await context.params).id);
    const body = await readJson(req);
    const parsed = UpdateDiscountSchema.parse(body);

    const discount = await withTenantDb(
      actor.tenantId,
      (tx) =>
        FeesService.updateStudentDiscount(
          tx,
          actor.tenantId,
          id,
          {
            discountType:
              parsed.discountType === undefined
                ? undefined
                : parsed.discountType === "PERCENT"
                ? "PERCENT"
                : "FIXED_MINOR",
            rawValue: parsed.value,
            reason: parsed.reason,
          },
          actor
        ),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json({ discount });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireTenantSession("fees:discount:manage");
    const id = z.string().uuid().parse((await context.params).id);

    const result = await withTenantDb(
      actor.tenantId,
      (tx) => FeesService.deleteStudentDiscount(tx, actor.tenantId, id, actor),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json(result);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
