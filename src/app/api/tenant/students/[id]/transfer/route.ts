import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { SisService } from "@/modules/sis/sis.service";

const TransferSchema = z.object({
  status: z.enum(["TRANSFERRED", "GRADUATED", "WITHDRAWN"]),
  leavingDate: z.string().optional(),
  leavingReason: z.string().max(240).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireTenantSession("sis:students:transfer");
    const { id } = await context.params;
    const body = await req.json();
    const parsed = TransferSchema.parse(body);

    const updated = await withTenantDb(
      actor.tenantId,
      (tx) =>
        SisService.transferOrWithdrawStudent(
          tx,
          actor.tenantId,
          id,
          parsed,
          actor
        ),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json({ student: updated });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
