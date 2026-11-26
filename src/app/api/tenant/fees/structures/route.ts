import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { toMinorUnits } from "@/core/money";
import { FeesService } from "@/modules/fees/fees.service";

const StructureSchema = z.object({
  classId: z.string().uuid(),
  feeHeadId: z.string().uuid(),
  amountPkr: z.number().min(0).max(5_000_000),
  frequency: z.enum(["MONTHLY", "ANNUAL", "ONE_TIME"]).default("MONTHLY"),
});

export async function POST(req: NextRequest) {
  try {
    const actor = await requireTenantSession("fees:structure:manage");
    const body = await req.json();
    const parsed = StructureSchema.parse(body);

    const structure = await withTenantDb(
      actor.tenantId,
      (tx) =>
        FeesService.upsertClassFeeStructure(
          tx,
          actor.tenantId,
          {
            classId: parsed.classId,
            feeHeadId: parsed.feeHeadId,
            amountMinor: toMinorUnits(parsed.amountPkr),
            frequency: parsed.frequency,
          },
          actor
        ),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json({ structure }, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
