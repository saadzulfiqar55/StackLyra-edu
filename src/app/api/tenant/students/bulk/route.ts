import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { SisService } from "@/modules/sis/sis.service";

const BulkStudentsSchema = z.object({
  autoCreateMissingClasses: z.boolean().default(true),
  rows: z
    .array(
      z.object({
        firstName: z.string().min(1).max(80),
        lastName: z.string().min(1).max(80),
        className: z.string().min(1).max(60),
        sectionName: z.string().max(30).default("A"),
        rollNumber: z.string().max(20).optional(),
        gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
        bFormNo: z.string().max(40).optional(),
        guardianName: z.string().min(1).max(100),
        guardianPhone: z.string().min(3).max(30),
        guardianAddress: z.string().max(240).optional(),
      })
    )
    .min(1)
    .max(500),
});

export async function POST(req: NextRequest) {
  try {
    const actor = await requireTenantSession("sis:students:write");
    const body = await req.json();
    const parsed = BulkStudentsSchema.parse(body);

    const result = await withTenantDb(
      actor.tenantId,
      (tx) =>
        SisService.bulkImportStudents(
          tx,
          actor.tenantId,
          parsed.rows,
          parsed.autoCreateMissingClasses,
          actor
        ),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
