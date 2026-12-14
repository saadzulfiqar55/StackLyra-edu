import { NextRequest } from "next/server";
import { z } from "zod";
import { tenantRoute } from "@/core/http/tenant-route";
import { StudentPortfolioService } from "@/modules/sis/student-portfolio.service";
import { teacherSectionScope } from "@/modules/timetable/teacher-scope";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("sis:students:view", "read", async ({ tx, actor, tenant }) => {
    const studentId = z.string().uuid().parse(id);
    const scope = await teacherSectionScope(tx, actor.tenantId, actor);
    return StudentPortfolioService.getStudent360Profile(tx, tenant, studentId, actor, scope);
  });
}
