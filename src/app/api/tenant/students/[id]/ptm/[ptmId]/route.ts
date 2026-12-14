import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { StudentPortfolioService } from "@/modules/sis/student-portfolio.service";
import { teacherSectionScope } from "@/modules/timetable/teacher-scope";
import { PatchPtmSchema } from "../../portfolio-schemas";

type Ctx = { params: Promise<{ id: string; ptmId: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id, ptmId } = await ctx.params;
  return tenantRoute("sis:students:view", "write", async ({ tx, actor }) => {
    const studentId = z.string().uuid().parse(id);
    const reportId = z.string().uuid().parse(ptmId);
    const parsed = PatchPtmSchema.parse(await readJson(req));
    const scope = await teacherSectionScope(tx, actor.tenantId, actor);
    const report = await StudentPortfolioService.updatePtmReport(
      tx,
      actor.tenantId,
      studentId,
      reportId,
      parsed,
      actor,
      scope
    );
    return { report };
  });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { id, ptmId } = await ctx.params;
  return tenantRoute("sis:students:view", "write", async ({ tx, actor }) => {
    const studentId = z.string().uuid().parse(id);
    const reportId = z.string().uuid().parse(ptmId);
    const scope = await teacherSectionScope(tx, actor.tenantId, actor);
    return StudentPortfolioService.deletePtmReport(
      tx,
      actor.tenantId,
      studentId,
      reportId,
      actor,
      scope
    );
  });
}
