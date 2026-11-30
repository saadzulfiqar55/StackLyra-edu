import { NextRequest } from "next/server";
import { z } from "zod";
import { tenantRoute } from "@/core/http/tenant-route";
import { ExamsService } from "@/modules/exams/exams.service";

type Ctx = { params: Promise<{ termId: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { termId } = await ctx.params;
  const classId = req.nextUrl.searchParams.get("classId");
  return tenantRoute("exams:results:view", "read", ({ tx, actor, tenant }) =>
    ExamsService.getDateSheet(
      tx,
      actor.tenantId,
      z.string().uuid().parse(termId),
      classId ? z.string().uuid().parse(classId) : null,
      tenant
    )
  );
}
