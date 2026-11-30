import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { ExamsService } from "@/modules/exams/exams.service";

const Body = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.").nullable().optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.").nullable().optional(),
  status: z.enum(["DRAFT", "PUBLISHED"]).optional(),
  marksLocked: z.boolean().optional(),
});
type Ctx = { params: Promise<{ termId: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { termId } = await ctx.params;
  return tenantRoute("exams:manage", "write", async ({ tx, actor }) => {
    const body = Body.parse(await readJson(req));
    return { term: await ExamsService.updateTerm(tx, actor.tenantId, z.string().uuid().parse(termId), body, actor) };
  });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { termId } = await ctx.params;
  return tenantRoute("exams:manage", "write", ({ tx, actor }) =>
    ExamsService.deleteTerm(tx, actor.tenantId, z.string().uuid().parse(termId), actor)
  );
}
