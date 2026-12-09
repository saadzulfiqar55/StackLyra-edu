import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { toMinorUnits } from "@/core/money";
import { FeesService } from "@/modules/fees/fees.service";

const StructureSchema = z.object({
  classId: z.string().uuid(),
  feeHeadId: z.string().uuid(),
  amountPkr: z.number().min(0).max(5_000_000),
  frequency: z.enum(["MONTHLY", "ANNUAL", "ONE_TIME"]).default("MONTHLY"),
});

export async function POST(req: NextRequest) {
  return tenantRoute(
    "fees:structure:manage",
    "write",
    async ({ tx, actor }) => {
      const parsed = StructureSchema.parse(await readJson(req));
      const structure = await FeesService.upsertClassFeeStructure(
        tx,
        actor.tenantId,
        {
          classId: parsed.classId,
          feeHeadId: parsed.feeHeadId,
          amountMinor: toMinorUnits(parsed.amountPkr),
          frequency: parsed.frequency,
        },
        actor
      );
      return { structure };
    },
    201
  );
}
