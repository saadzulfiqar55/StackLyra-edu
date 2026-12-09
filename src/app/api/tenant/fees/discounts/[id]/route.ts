import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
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
  const { id } = await context.params;
  return tenantRoute("fees:discount:manage", "write", async ({ tx, actor }) => {
    const discountId = z.string().uuid().parse(id);
    const parsed = UpdateDiscountSchema.parse(await readJson(req));
    const discount = await FeesService.updateStudentDiscount(
      tx,
      actor.tenantId,
      discountId,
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
    );
    return { discount };
  });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return tenantRoute("fees:discount:manage", "write", ({ tx, actor }) =>
    FeesService.deleteStudentDiscount(tx, actor.tenantId, z.string().uuid().parse(id), actor)
  );
}
