import { NextRequest, NextResponse } from "next/server";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { FeesService } from "@/modules/fees/fees.service";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireTenantSession("fees:structure:manage");
    const { id } = await context.params;

    const result = await withTenantDb(
      actor.tenantId,
      (tx) => FeesService.deleteClassFeeStructure(tx, actor.tenantId, id, actor),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json(result);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
