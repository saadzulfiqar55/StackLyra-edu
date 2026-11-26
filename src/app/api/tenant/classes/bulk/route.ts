import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { toMinorUnits } from "@/core/money";
import { SisService } from "@/modules/sis/sis.service";

const BulkClassSchema = z.object({
  rows: z
    .array(
      z.object({
        name: z.string().min(1).max(60),
        sections: z.array(z.string().min(1).max(20)).default(["A"]),
        monthlyTuitionPkr: z.number().min(0).max(5_000_000).default(0),
        displayOrder: z.number().int().min(1).max(200).optional(),
      })
    )
    .min(1)
    .max(200),
});

export async function POST(req: NextRequest) {
  try {
    const actor = await requireTenantSession("sis:academics:manage");
    const body = await req.json();
    const parsed = BulkClassSchema.parse(body);

    const result = await withTenantDb(
      actor.tenantId,
      (tx) =>
        SisService.bulkImportClasses(
          tx,
          actor.tenantId,
          parsed.rows.map((r) => ({
            name: r.name,
            sections: r.sections,
            monthlyTuitionMinor: toMinorUnits(r.monthlyTuitionPkr),
            displayOrder: r.displayOrder,
          })),
          actor
        ),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
