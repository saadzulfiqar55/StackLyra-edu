import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { isValidIsoDate } from "@/core/time";
import { ExamsService } from "@/modules/exams/exams.service";

const Body = z.object({
  totalMarks: z.number().finite().min(1).max(1000).optional(),
  passMarks: z.number().finite().min(0).max(1000).optional(),
  examDate: z.string().refine(isValidIsoDate, "Use a valid calendar date.").nullable().optional(),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM time.").nullable().optional(),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM time.").nullable().optional(),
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
