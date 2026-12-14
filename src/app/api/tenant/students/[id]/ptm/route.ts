import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { StudentPortfolioService } from "@/modules/sis/student-portfolio.service";
import { teacherSectionScope } from "@/modules/timetable/teacher-scope";
import { PtmSchema } from "../portfolio-schemas";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute(
    "sis:students:view",
    "write",
    async ({ tx, actor }) => {
      const studentId = z.string().uuid().parse(id);
      const parsed = PtmSchema.parse(await readJson(req));
      const scope = await teacherSectionScope(tx, actor.tenantId, actor);
      const report = await StudentPortfolioService.createPtmReport(
        tx,
        actor.tenantId,
        studentId,
        parsed,
        actor,
        scope
      );
      return { report };
    },
    201
  );
}
