import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { toMinorUnits } from "@/core/money";
import { SisService } from "@/modules/sis/sis.service";

const UpdateClassSchema = z.object({
  name: z.string().min(1).max(60).optional(),
  displayOrder: z.number().int().min(1).max(100).optional(),
  monthlyTuitionPkr: z.number().min(0).max(5_000_000).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireTenantSession("sis:academics:manage");
    const { id } = await context.params;
    const body = await req.json();
    const parsed = UpdateClassSchema.parse(body);

    const updated = await withTenantDb(
      actor.tenantId,
      (tx) =>
        SisService.updateClass(
          tx,
          actor.tenantId,
          id,
          {
            name: parsed.name,
            displayOrder: parsed.displayOrder,
            monthlyTuitionMinor:
              parsed.monthlyTuitionPkr !== undefined
                ? toMinorUnits(parsed.monthlyTuitionPkr)
                : undefined,
          },
          actor
        ),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json({ classRow: updated });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireTenantSession("sis:academics:manage");
    const { id } = await context.params;

    const result = await withTenantDb(
      actor.tenantId,
      (tx) => SisService.deleteClass(tx, actor.tenantId, id, actor),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json(result);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
