import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { FeesService } from "@/modules/fees/fees.service";

const GenerateChallanSchema = z.object({
  billingMonth: z.string().regex(/^\d{4}-\d{2}$/, "Use YYYY-MM format"),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format"),
  classId: z.string().uuid().optional(),
  studentId: z.string().uuid().optional(),
  includeAnnual: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const actor = await requireTenantSession("fees:challan:generate");
    const body = await req.json();
    const parsed = GenerateChallanSchema.parse(body);

    const result = await withTenantDb(
      actor.tenantId,
      (tx) => FeesService.generateChallans(tx, actor.tenantId, parsed, actor),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
