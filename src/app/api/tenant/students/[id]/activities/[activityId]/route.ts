import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { StudentPortfolioService } from "@/modules/sis/student-portfolio.service";
import { teacherSectionScope } from "@/modules/timetable/teacher-scope";
import { PatchActivitySchema } from "../../portfolio-schemas";

type Ctx = { params: Promise<{ id: string; activityId: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id, activityId } = await ctx.params;
  return tenantRoute("sis:students:view", "write", async ({ tx, actor }) => {
    const studentId = z.string().uuid().parse(id);
    const actId = z.string().uuid().parse(activityId);
    const parsed = PatchActivitySchema.parse(await readJson(req));
    const scope = await teacherSectionScope(tx, actor.tenantId, actor);
    const activity = await StudentPortfolioService.updateActivity(
      tx,
      actor.tenantId,
      studentId,
      actId,
      parsed,
      actor,
      scope
    );
    return { activity };
  });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { id, activityId } = await ctx.params;
  return tenantRoute("sis:students:view", "write", async ({ tx, actor }) => {
    const studentId = z.string().uuid().parse(id);
    const actId = z.string().uuid().parse(activityId);
    const scope = await teacherSectionScope(tx, actor.tenantId, actor);
    return StudentPortfolioService.deleteActivity(
      tx,
      actor.tenantId,
      studentId,
      actId,
      actor,
      scope
    );
  });
}
