import { and, eq } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import { sections } from "@/db/schema/sis";
import { classSubjects } from "@/db/schema/academics";
import { timetables, timetableSlots } from "@/db/schema/timetable";
import type { TenantRole } from "@/db/schema/tenant";
import { DomainError } from "@/core/db/http-errors";

/**
 * Teachers only see and act on the sections they teach. A teacher's sections are:
 *  - sections where they are the class teacher,
 *  - sections they teach in the active timetable,
 *  - every section of a class where they are the subject teacher (Exams → Setup).
 * Other roles are not restricted (returns null).
 */
export async function teacherSectionScope(
  tx: DbTransaction,
  tenantId: string,
  actor: { id: string; role: TenantRole }
): Promise<Set<string> | null> {
  if (actor.role !== "TEACHER") return null;

  const classTeacherRows = await tx
    .select({ id: sections.id })
    .from(sections)
    .where(and(eq(sections.tenantId, tenantId), eq(sections.classTeacherUserId, actor.id)));

  const [activeTimetable] = await tx
    .select({ id: timetables.id })
    .from(timetables)
    .where(and(eq(timetables.tenantId, tenantId), eq(timetables.isActive, true)))
    .limit(1);

  if (activeTimetable) {
    const slotRows = await tx
      .selectDistinct({ id: timetableSlots.sectionId })
      .from(timetableSlots)
      .where(
        and(
          eq(timetableSlots.tenantId, tenantId),
          eq(timetableSlots.timetableId, activeTimetable.id),
          eq(timetableSlots.teacherUserId, actor.id)
        )
      );
    return new Set([...classTeacherRows, ...slotRows].map((r) => r.id));
  }

  // Fallback only when the school has no active timetable yet.
  const subjectClassRows = await tx
    .selectDistinct({ id: sections.id })
    .from(classSubjects)
    .innerJoin(
      sections,
      and(eq(sections.tenantId, tenantId), eq(sections.classId, classSubjects.classId))
    )
    .where(and(eq(classSubjects.tenantId, tenantId), eq(classSubjects.teacherUserId, actor.id)));

  return new Set([...classTeacherRows, ...subjectClassRows].map((r) => r.id));
}

/** Throws 403 when a teacher tries to use a section they don't teach. */
export function assertSectionInScope(scope: Set<string> | null, sectionId: string) {
  if (scope && !scope.has(sectionId)) {
    throw new DomainError(
      "SECTION_NOT_ASSIGNED",
      403,
      "You are not assigned to this section. Ask your Principal to make you its class teacher or add you to its timetable."
    );
  }
}
