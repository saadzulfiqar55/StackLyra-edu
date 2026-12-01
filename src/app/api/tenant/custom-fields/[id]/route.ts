import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { AdmissionsService } from "@/modules/admissions/admissions.service";
import { FieldBody } from "../schema";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("settings:manage", "write", async ({ tx, actor }) =>
    AdmissionsService.saveCustomField(tx, actor.tenantId, { ...FieldBody.parse(await readJson(req)), id: z.string().uuid().parse(id) }, actor)
  );
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("settings:manage", "write", ({ tx, actor }) =>
    AdmissionsService.deleteCustomField(tx, actor.tenantId, z.string().uuid().parse(id), actor)
  );
}
