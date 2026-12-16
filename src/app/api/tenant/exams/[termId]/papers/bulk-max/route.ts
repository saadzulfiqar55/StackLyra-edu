import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { ExamsService } from "@/modules/exams/exams.service";

const BulkMaxBody = z.object({
  classId: z.string().uuid(),
  updates: z
    .array(
      z.object({
        paperId: z.string().uuid(),
        totalMarks: z.number().finite().positive().max(1000),
        passMarks: z.number().finite().min(0).max(1000),
      })
    )
    .min(1)
    .max(50),
});

type Ctx = { params: Promise<{ termId: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { termId } = await ctx.params;
  return tenantRoute("exams:manage", "write", async ({ tx, actor }) => {
    const validTermId = z.string().uuid().parse(termId);
    const body = BulkMaxBody.parse(await readJson(req));
    return ExamsService.bulkUpdatePaperMaxMarks(
      tx,
      actor.tenantId,
      validTermId,
      body.classId,
      body.updates,
      actor
    );
  });
}
