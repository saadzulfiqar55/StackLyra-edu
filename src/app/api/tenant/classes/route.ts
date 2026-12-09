import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { toMinorUnits } from "@/core/money";
import { SisService } from "@/modules/sis/sis.service";

const CreateClassSchema = z.object({
  name: z.string().trim().min(1).max(60),
  displayOrder: z.number().int().min(1).max(100).optional(),
  monthlyTuitionPkr: z.number().min(0).max(5_000_000).optional(),
  defaultSections: z.array(z.string().trim().min(1).max(20)).max(30).optional(),
});

export async function POST(req: NextRequest) {
  return tenantRoute(
    "sis:academics:manage",
    "write",
    async ({ tx, actor }) => {
      const parsed = CreateClassSchema.parse(await readJson(req));
      return SisService.createClass(
        tx,
        actor.tenantId,
        {
          name: parsed.name,
          displayOrder: parsed.displayOrder,
          monthlyTuitionMinor: toMinorUnits(parsed.monthlyTuitionPkr ?? 0),
          defaultSections: parsed.defaultSections,
        },
        actor
      );
    },
    201
  );
}
