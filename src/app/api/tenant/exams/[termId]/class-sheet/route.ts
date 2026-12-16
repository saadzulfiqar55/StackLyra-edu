import { NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { DomainError } from "@/core/db/http-errors";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { examPapers } from "@/db/schema/academics";
import { sections } from "@/db/schema/sis";
import { ExamsService } from "@/modules/exams/exams.service";
import { assertSectionInScope, teacherSectionScope } from "@/modules/timetable/teacher-scope";

const BulkMarksBody = z.object({
  classId: z.string().uuid(),
  entries: z
    .array(
      z.object({
        paperId: z.string().uuid(),
        studentId: z.string().uuid(),
        obtained: z.number().finite().min(0).max(1000).nullable(),
        isAbsent: z.boolean().default(false),
      })
    )
    .min(1)
    .max(5000),
});

type Ctx = { params: Promise<{ termId: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { termId } = await ctx.params;
  const classId = req.nextUrl.searchParams.get("classId");
  const sectionId = req.nextUrl.searchParams.get("sectionId");

  return tenantRoute("exams:marks:enter", "read", async ({ tx, actor }) => {
    let scope = await teacherSectionScope(tx, actor.tenantId, actor);
    const validTermId = z.string().uuid().parse(termId);
    const validClassId = z.string().uuid().parse(classId);
    const section = sectionId ? z.string().uuid().parse(sectionId) : null;

    if (scope) {
      const classSecs = await tx
        .select({ id: sections.id })
        .from(sections)
        .where(and(eq(sections.tenantId, actor.tenantId), eq(sections.classId, validClassId)));
      const hasSectionInClass = classSecs.some((s) => scope!.has(s.id));

      if (!hasSectionInClass) {
        // Also allow a teacher who is explicitly assigned to at least one exam paper in this class.
        const [assignedPaper] = await tx
          .select({ id: examPapers.id })
          .from(examPapers)
          .where(
            and(
              eq(examPapers.tenantId, actor.tenantId),
              eq(examPapers.termId, validTermId),
              eq(examPapers.classId, validClassId),
              eq(examPapers.teacherUserId, actor.id)
            )
          )
          .limit(1);
        if (!assignedPaper) {
          throw new DomainError(
            "SECTION_NOT_ASSIGNED",
            403,
            "You are not assigned to any section or paper in this class."
          );
        }
        // Assigned directly to a paper for this class (all sections of the paper).
        scope = null;
      } else if (section) {
        assertSectionInScope(scope, section);
      }
    }

    return ExamsService.getClassMarksSheet(
      tx,
      actor.tenantId,
      validTermId,
      validClassId,
      section,
      actor,
      scope
    );
  });
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { termId } = await ctx.params;
  return tenantRoute("exams:marks:enter", "write", async ({ tx, actor }) => {
    let scope = await teacherSectionScope(tx, actor.tenantId, actor);
    const validTermId = z.string().uuid().parse(termId);
    const body = BulkMarksBody.parse(await readJson(req));

    if (scope) {
      const classSecs = await tx
        .select({ id: sections.id })
        .from(sections)
        .where(and(eq(sections.tenantId, actor.tenantId), eq(sections.classId, body.classId)));
      const hasSectionInClass = classSecs.some((s) => scope!.has(s.id));
      if (!hasSectionInClass) {
        // If assigned directly to exam_papers for this class (not yet in timetable),
        // saveClassMarksBulk still strictly enforces assertCanEnterMarks(actor, paper).
        scope = null;
      }
    }

    return ExamsService.saveClassMarksBulk(
      tx,
      actor.tenantId,
      validTermId,
      body.classId,
      body.entries,
      actor,
      scope
    );
  });
}
