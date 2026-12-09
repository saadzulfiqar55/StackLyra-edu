import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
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
  return tenantRoute(
    "fees:discount:manage",
    "write",
    async ({ tx, actor }) => {
      const parsed = DiscountSchema.parse(await readJson(req));
      const discount = await FeesService.assignStudentDiscount(
        tx,
        actor.tenantId,
        {
          studentId: parsed.studentId,
          feeHeadId: parsed.feeHeadId ?? null,
          discountType: parsed.discountType === "PERCENT" ? "PERCENT" : "FIXED_MINOR",
          value:
            parsed.discountType === "PERCENT"
              ? Math.round(parsed.value)
              : toMinorUnits(parsed.value),
          reason: parsed.reason,
        },
        actor
      );
      return { discount };
    },
    201
  );
}
