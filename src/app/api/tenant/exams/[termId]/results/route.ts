import { NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { DomainError } from "@/core/db/http-errors";
import { tenantRoute } from "@/core/http/tenant-route";
import { sections } from "@/db/schema/sis";
import { ExamsService } from "@/modules/exams/exams.service";
import { assertSectionInScope, teacherSectionScope } from "@/modules/timetable/teacher-scope";

type Ctx = { params: Promise<{ termId: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { termId } = await ctx.params;
  const classId = req.nextUrl.searchParams.get("classId");
  const sectionId = req.nextUrl.searchParams.get("sectionId");
  return tenantRoute("exams:results:view", "read", async ({ tx, actor, tenant }) => {
    const scope = await teacherSectionScope(tx, actor.tenantId, actor);
    const validClassId = z.string().uuid().parse(classId);
    const section = sectionId ? z.string().uuid().parse(sectionId) : null;
    if (section) {
      assertSectionInScope(scope, section);
    } else if (scope) {
      const classSecs = await tx
        .select({ id: sections.id })
        .from(sections)
        .where(and(eq(sections.tenantId, actor.tenantId), eq(sections.classId, validClassId)));
      if (!classSecs.some((s) => scope.has(s.id))) {
        throw new DomainError(
          "SECTION_NOT_ASSIGNED",
          403,
          "You are not assigned to any section in this class."
        );
      }
    }
    return ExamsService.getClassResults(
      tx,
      actor.tenantId,
      z.string().uuid().parse(termId),
      validClassId,
      section,
      tenant,
      scope
    );
  });
}
