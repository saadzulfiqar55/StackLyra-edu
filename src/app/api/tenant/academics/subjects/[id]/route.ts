import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { AcademicsService } from "@/modules/academics/academics.service";

const Body = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  code: z.string().trim().max(20).optional(),
  displayOrder: z.number().int().min(1).max(500).optional(),
  isActive: z.boolean().optional(),
});
type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("exams:manage", "write", async ({ tx, actor }) => {
    const body = Body.parse(await readJson(req));
    return { subject: await AcademicsService.updateSubject(tx, actor.tenantId, UUID.parse(id), body, actor) };
  });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("exams:manage", "write", ({ tx, actor }) =>
    AcademicsService.deleteSubject(tx, actor.tenantId, UUID.parse(id), actor)
  );
}
const UUID = z.string().uuid();
