import { NextRequest } from "next/server";
import { z } from "zod";
import { tenantRoute } from "@/core/http/tenant-route";
import { AcademicsService } from "@/modules/academics/academics.service";

type Ctx = { params: Promise<{ id: string }> };

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("exams:manage", "write", ({ tx, actor }) =>
    AcademicsService.deleteStudyGroup(tx, actor.tenantId, z.string().uuid().parse(id), actor)
  );
}
