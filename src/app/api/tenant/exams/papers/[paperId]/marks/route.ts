import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { ExamsService } from "@/modules/exams/exams.service";

const Body = z.object({
  entries: z
    .array(
      z.object({
        studentId: z.string().uuid(),
        obtained: z.number().finite().min(0).max(1000).nullable(),
        isAbsent: z.boolean().default(false),
        remarks: z.string().max(200).optional(),
      })
    )
    .min(1)
    .max(500),
});
type Ctx = { params: Promise<{ paperId: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { paperId } = await ctx.params;
  const sectionId = req.nextUrl.searchParams.get("sectionId");
  return tenantRoute("exams:marks:enter", "read", ({ tx, actor, tenant }) =>
    ExamsService.getMarksSheet(
      tx,
      actor.tenantId,
      z.string().uuid().parse(paperId),
      sectionId ? z.string().uuid().parse(sectionId) : null,
      actor,
      tenant
    )
  );
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { paperId } = await ctx.params;
  return tenantRoute("exams:marks:enter", "write", async ({ tx, actor }) => {
    const body = Body.parse(await readJson(req));
    return ExamsService.saveMarks(tx, actor.tenantId, z.string().uuid().parse(paperId), body.entries, actor);
  });
}
