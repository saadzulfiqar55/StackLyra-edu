import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { AdmissionsService } from "@/modules/admissions/admissions.service";
import { TemplateBody } from "../../schema";

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("sis:students:write", "write", async ({ tx, actor }) =>
    AdmissionsService.saveTemplate(tx, actor.tenantId, { ...TemplateBody.parse(await readJson(req)), id: z.string().uuid().parse(id) }, actor)
  );
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("sis:students:write", "write", ({ tx, actor }) =>
    AdmissionsService.deleteTemplate(tx, actor.tenantId, z.string().uuid().parse(id), actor)
  );
}
