import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { readJson } from "@/core/http/tenant-route";
import { toMinorUnits } from "@/core/money";
import { SisService } from "@/modules/sis/sis.service";

const CreateClassSchema = z.object({
  name: z.string().trim().min(1).max(60),
  displayOrder: z.number().int().min(1).max(100).optional(),
  monthlyTuitionPkr: z.number().min(0).max(5_000_000).optional(),
  defaultSections: z.array(z.string().trim().min(1).max(20)).max(30).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const actor = await requireTenantSession("sis:academics:manage");
    const body = await readJson(req);
    const parsed = CreateClassSchema.parse(body);

    const result = await withTenantDb(
      actor.tenantId,
      (tx) =>
        SisService.createClass(
          tx,
          actor.tenantId,
          {
            name: parsed.name,
            displayOrder: parsed.displayOrder,
            monthlyTuitionMinor: toMinorUnits(parsed.monthlyTuitionPkr ?? 0),
            defaultSections: parsed.defaultSections,
          },
          actor
        ),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
