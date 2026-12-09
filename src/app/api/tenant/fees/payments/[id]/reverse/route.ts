import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { FeesService } from "@/modules/fees/fees.service";

const ReversePaymentSchema = z.object({
  reason: z.string().trim().min(3).max(200),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return tenantRoute(
    "fees:payment:reverse",
    "write",
    async ({ tx, actor }) => {
      const paymentId = z.string().uuid().parse(id);
      const parsed = ReversePaymentSchema.parse(await readJson(req));
      return FeesService.reverseFeePayment(tx, actor.tenantId, paymentId, parsed.reason, actor);
    },
    201
  );
}
