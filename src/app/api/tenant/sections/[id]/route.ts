import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { SisService } from "@/modules/sis/sis.service";

const UpdateSectionSchema = z.object({
  name: z.string().min(1).max(30).optional(),
  capacity: z.number().int().min(1).max(500).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return tenantRoute("sis:academics:manage", "write", async ({ tx, actor }) => {
    const sectionId = z.string().uuid().parse(id);
    const parsed = UpdateSectionSchema.parse(await readJson(req));
    const section = await SisService.updateSection(tx, actor.tenantId, sectionId, parsed, actor);
    return { section };
  });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return tenantRoute("sis:academics:manage", "write", ({ tx, actor }) =>
    SisService.deleteSection(tx, actor.tenantId, z.string().uuid().parse(id), actor)
  );
}
