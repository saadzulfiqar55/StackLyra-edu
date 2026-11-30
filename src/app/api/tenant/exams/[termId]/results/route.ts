import { NextRequest } from "next/server";
import { z } from "zod";
import { tenantRoute } from "@/core/http/tenant-route";
import { ExamsService } from "@/modules/exams/exams.service";

type Ctx = { params: Promise<{ termId: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { termId } = await ctx.params;
  const classId = req.nextUrl.searchParams.get("classId");
  const sectionId = req.nextUrl.searchParams.get("sectionId");
  return tenantRoute("exams:results:view", "read", ({ tx, actor, tenant }) =>
    ExamsService.getClassResults(
      tx,
      actor.tenantId,
      z.string().uuid().parse(termId),
      z.string().uuid().parse(classId),
      sectionId ? z.string().uuid().parse(sectionId) : null,
      tenant
    )
  );
}
