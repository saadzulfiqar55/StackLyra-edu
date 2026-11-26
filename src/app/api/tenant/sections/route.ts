import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { SisService } from "@/modules/sis/sis.service";

const CreateSectionSchema = z.object({
  classId: z.string().uuid(),
  name: z.string().min(1).max(30),
  capacity: z.number().int().min(1).max(500).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const actor = await requireTenantSession("sis:academics:manage");
    const body = await req.json();
    const parsed = CreateSectionSchema.parse(body);

    const section = await withTenantDb(
      actor.tenantId,
      (tx) => SisService.createSection(tx, actor.tenantId, parsed, actor),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json({ section }, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
