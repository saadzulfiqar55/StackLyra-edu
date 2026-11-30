import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { ExamsService } from "@/modules/exams/exams.service";

const Body = z.object({
  totalMarks: z.number().min(1).max(1000).optional(),
  passMarks: z.number().min(0).max(1000).optional(),
  examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.").nullable().optional(),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM time.").nullable().optional(),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM time.").nullable().optional(),
  teacherUserId: z.string().uuid().nullable().optional(),
  syllabus: z.string().max(4000).optional(),
});
type Ctx = { params: Promise<{ paperId: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { paperId } = await ctx.params;
  return tenantRoute("exams:manage", "write", async ({ tx, actor }) => {
    const body = Body.parse(await readJson(req));
    return { paper: await ExamsService.updatePaper(tx, actor.tenantId, z.string().uuid().parse(paperId), body, actor) };
  });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { paperId } = await ctx.params;
  return tenantRoute("exams:manage", "write", ({ tx, actor }) =>
    ExamsService.deletePaper(tx, actor.tenantId, z.string().uuid().parse(paperId), actor)
  );
}
