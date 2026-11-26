import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { toMinorUnits } from "@/core/money";
import { FeesService } from "@/modules/fees/fees.service";

const DiscountSchema = z.object({
  studentId: z.string().uuid(),
  feeHeadId: z.string().uuid().nullable().optional(),
  discountType: z.enum(["PERCENT", "FIXED_PKR"]),
  value: z.number().min(0).max(5_000_000),
  reason: z.string().min(2).max(200),
});

export async function POST(req: NextRequest) {
  try {
    const actor = await requireTenantSession("fees:discount:manage");
    const body = await req.json();
    const parsed = DiscountSchema.parse(body);

    const discount = await withTenantDb(
      actor.tenantId,
      (tx) =>
        FeesService.assignStudentDiscount(
          tx,
          actor.tenantId,
          {
            studentId: parsed.studentId,
            feeHeadId: parsed.feeHeadId ?? null,
            discountType:
              parsed.discountType === "PERCENT" ? "PERCENT" : "FIXED_MINOR",
            value:
              parsed.discountType === "PERCENT"
                ? Math.round(parsed.value)
                : toMinorUnits(parsed.value),
            reason: parsed.reason,
          },
          actor
        ),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json({ discount }, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
