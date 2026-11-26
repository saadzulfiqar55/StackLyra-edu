import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { SisService } from "@/modules/sis/sis.service";

const UpdateSectionSchema = z.object({
  name: z.string().min(1).max(30).optional(),
  capacity: z.number().int().min(1).max(500).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireTenantSession("sis:academics:manage");
    const { id } = await context.params;
    const body = await req.json();
    const parsed = UpdateSectionSchema.parse(body);

    const section = await withTenantDb(
      actor.tenantId,
      (tx) => SisService.updateSection(tx, actor.tenantId, id, parsed, actor),
      { mode: "write", actorUserId: actor.id }
    );
    return NextResponse.json({ section });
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
      (tx) => SisService.deleteSection(tx, actor.tenantId, id, actor),
      { mode: "write", actorUserId: actor.id }
    );
    return NextResponse.json(result);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
