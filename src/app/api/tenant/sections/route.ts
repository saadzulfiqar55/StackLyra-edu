import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { SisService } from "@/modules/sis/sis.service";

const CreateSectionSchema = z.object({
  classId: z.string().uuid(),
  name: z.string().min(1).max(30),
  capacity: z.number().int().min(1).max(500).optional(),
});

export async function POST(req: NextRequest) {
  return tenantRoute(
    "sis:academics:manage",
    "write",
    async ({ tx, actor }) => {
      const parsed = CreateSectionSchema.parse(await readJson(req));
      const section = await SisService.createSection(tx, actor.tenantId, parsed, actor);
      return { section };
    },
    201
  );
}
