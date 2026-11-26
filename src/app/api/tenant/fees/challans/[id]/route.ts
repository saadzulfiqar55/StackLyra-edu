import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { FeesService } from "@/modules/fees/fees.service";

const PatchChallanSchema = z.object({
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireTenantSession("fees:challan:generate");
    const { id } = await context.params;
    const body = await req.json();
    const parsed = PatchChallanSchema.parse(body);

    const challan = await withTenantDb(
      actor.tenantId,
      (tx) =>
        FeesService.updateChallanDueDate(
          tx,
          actor.tenantId,
          id,
          parsed.dueDate,
          actor
        ),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json({ challan });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireTenantSession("fees:challan:generate");
    const { id } = await context.params;
    const reason =
      req.nextUrl.searchParams.get("reason") || "Voided from Fee Center";

    const result = await withTenantDb(
      actor.tenantId,
      (tx) =>
        FeesService.voidAndDeleteChallan(tx, actor.tenantId, id, reason, actor),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json(result);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
