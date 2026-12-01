import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hasTenantPermission } from "@/core/auth/permissions";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { readJson } from "@/core/http/tenant-route";
import { SisService } from "@/modules/sis/sis.service";

const BulkStudentsSchema = z.object({
  autoCreateMissingClasses: z.boolean().default(true),
  rows: z
    .array(
      z.object({
        firstName: z.string().trim().min(1).max(80),
        lastName: z.string().trim().min(1).max(80),
        className: z.string().trim().min(1).max(60),
        sectionName: z.string().trim().max(30).default("A"),
        rollNumber: z.string().max(20).optional(),
        gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
        bFormNo: z.string().max(40).optional(),
        guardianName: z.string().trim().min(1).max(100),
        guardianPhone: z.string().trim().min(3).max(30),
        guardianAddress: z.string().max(240).optional(),
      })
    )
    .min(1)
    .max(500),
});

export async function POST(req: NextRequest) {
  try {
    const actor = await requireTenantSession("sis:students:write");
    const body = await readJson(req);
    const parsed = BulkStudentsSchema.parse(body);
    // Only roles with sis:academics:manage may auto-create missing classes/sections during import.
    const allowCreateClasses =
      parsed.autoCreateMissingClasses &&
      hasTenantPermission(actor.role, "sis:academics:manage");

    const result = await withTenantDb(
      actor.tenantId,
      (tx) =>
        SisService.bulkImportStudents(
          tx,
          actor.tenantId,
          parsed.rows,
          allowCreateClasses,
          actor
        ),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
