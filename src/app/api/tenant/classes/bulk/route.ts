import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { toMinorUnits } from "@/core/money";
import { SisService } from "@/modules/sis/sis.service";

const BulkClassSchema = z.object({
  rows: z
    .array(
      z.object({
        name: z.string().min(1).max(60),
        sections: z.array(z.string().min(1).max(20)).max(30).default(["A"]),
        monthlyTuitionPkr: z.number().min(0).max(5_000_000).default(0),
        displayOrder: z.number().int().min(1).max(200).optional(),
      })
    )
    .min(1)
    .max(200),
});

export async function POST(req: NextRequest) {
  return tenantRoute(
    "sis:academics:manage",
    "write",
    async ({ tx, actor }) => {
      const parsed = BulkClassSchema.parse(await readJson(req));
      return SisService.bulkImportClasses(
        tx,
        actor.tenantId,
        parsed.rows.map((r) => ({
          name: r.name,
          sections: r.sections,
          monthlyTuitionMinor: toMinorUnits(r.monthlyTuitionPkr),
          displayOrder: r.displayOrder,
        })),
        actor
      );
    },
    201
  );
}
