import { NextRequest } from "next/server";
import { z } from "zod";
import { hasTenantPermission } from "@/core/auth/permissions";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { ExamsService } from "@/modules/exams/exams.service";

const Generate = z.object({
  classId: z.string().uuid(),
  totalMarks: z.number().min(1).max(1000).default(100),
  passPercent: z.number().min(0).max(100).default(33),
});
type Ctx = { params: Promise<{ termId: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { termId } = await ctx.params;
  const classId = req.nextUrl.searchParams.get("classId");
  const mine = req.nextUrl.searchParams.get("mine") === "1";
  return tenantRoute("exams:results:view", "read", async ({ tx, actor }) => ({
    papers: await ExamsService.listPapers(tx, actor.tenantId, z.string().uuid().parse(termId), {
      classId: classId ? z.string().uuid().parse(classId) : undefined,
      // Teachers without exam management only ever see their own papers when asking for "mine".
      teacherUserId: mine && !hasTenantPermission(actor.role, "exams:manage") ? actor.id : undefined,
    }),
  }));
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { termId } = await ctx.params;
  return tenantRoute("exams:manage", "write", async ({ tx, actor }) => {
    const body = Generate.parse(await readJson(req));
    return ExamsService.generatePapers(tx, actor.tenantId, z.string().uuid().parse(termId), body, actor);
  }, 201);
}
