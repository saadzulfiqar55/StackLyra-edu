import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import {
  classSubjects,
  examMarks,
  examPapers,
  examResultRemarks,
  examTerms,
  subjects,
  type ExamTermStatus,
} from "@/db/schema/academics";
import { schoolPreferences } from "@/db/schema/admissions";
import { classes, enrollments, sections, students, studyGroups } from "@/db/schema/sis";
import { campuses, users } from "@/db/schema/tenant";
import type { AuthenticatedTenantActor } from "@/core/auth/session";
import { hasTenantPermission } from "@/core/auth/permissions";
import { isValidBrandLogoDataUri } from "@/core/branding";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError } from "@/core/db/http-errors";
import { AcademicsService } from "@/modules/academics/academics.service";
import { formatStudentName } from "@/lib/student-name";
import { SisService } from "@/modules/sis/sis.service";
import {
  computeClassResults,
  computeCombinedResults,
  type CombinedStudentResult,
  type StudentResult,
} from "./results";

const num = (v: string | number | null | undefined) => (v === null || v === undefined ? null : Number(v));

async function getTerm(tx: DbTransaction, tenantId: string, termId: string, opts: { forUpdate?: boolean } = {}) {
  const q = tx
    .select()
    .from(examTerms)
    .where(and(eq(examTerms.tenantId, tenantId), eq(examTerms.id, termId)))
    .limit(1);
  const [term] = opts.forUpdate ? await q.for("update") : await q;
  if (!term) throw new DomainError("EXAM_TERM_NOT_FOUND", 404, "Exam term not found.");
  return term;
}

async function getPaper(tx: DbTransaction, tenantId: string, paperId: string) {
  const [paper] = await tx
    .select()
    .from(examPapers)
    .where(and(eq(examPapers.tenantId, tenantId), eq(examPapers.id, paperId)))
    .limit(1);
  if (!paper) throw new DomainError("EXAM_PAPER_NOT_FOUND", 404, "Exam paper not found.");
  return paper;
}

/** Teachers may only touch papers assigned to them; exam managers may touch any. */
function assertCanEnterMarks(actor: AuthenticatedTenantActor, paper: { teacherUserId: string | null }) {
  if (hasTenantPermission(actor.role, "exams:manage")) return;
  if (paper.teacherUserId && paper.teacherUserId === actor.id) return;
  throw new DomainError(
    "NOT_YOUR_PAPER",
    403,
    "You can only enter marks for papers assigned to you. Ask the principal to assign this paper to you."
  );
}

/** Students currently enrolled in a class for the term's academic year. */
async function classRoster(
  tx: DbTransaction,
  tenantId: string,
  academicYearId: string,
  classId: string,
  filters: { sectionId?: string | null; studyGroupId?: string | null } = {}
) {
  const rows = await tx
    .select({
      studentId: students.id,
      firstName: students.firstName,
      lastName: students.lastName,
      admissionNo: students.admissionNo,
      rollNumber: enrollments.rollNumber,
      sectionId: enrollments.sectionId,
      sectionName: sections.name,
      studyGroupId: enrollments.studyGroupId,
    })
    .from(enrollments)
    .innerJoin(students, eq(enrollments.studentId, students.id))
    .innerJoin(sections, eq(enrollments.sectionId, sections.id))
    .where(
      and(
        eq(enrollments.tenantId, tenantId),
        eq(enrollments.academicYearId, academicYearId),
        eq(enrollments.classId, classId),
        filters.sectionId ? eq(enrollments.sectionId, filters.sectionId) : undefined,
        filters.studyGroupId ? eq(enrollments.studyGroupId, filters.studyGroupId) : undefined
      )
    );
  return rows
    .map((r) => ({
      studentId: r.studentId,
      name: formatStudentName(r.firstName, r.lastName),
      admissionNo: r.admissionNo,
      rollNumber: r.rollNumber,
      sectionId: r.sectionId,
      sectionName: r.sectionName,
      studyGroupId: r.studyGroupId,
    }))
    .sort(
      (a, b) =>
        a.sectionName.localeCompare(b.sectionName) ||
        a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true })
    );
}

async function resolveSchoolHeader(
  tx: DbTransaction,
  tenantId: string,
  tenant: { name: string; settings: unknown }
) {
  const s = (tenant.settings ?? {}) as { address?: string; phone?: string; principalName?: string };
  const [prefs] = await tx
    .select({
      useCustomBranding: schoolPreferences.useCustomBranding,
      brandName: schoolPreferences.brandName,
      brandLogoUrl: schoolPreferences.brandLogoUrl,
    })
    .from(schoolPreferences)
    .where(eq(schoolPreferences.tenantId, tenantId))
    .limit(1);
  const [campus] = await tx
    .select({ address: campuses.address, phone: campuses.phone })
    .from(campuses)
    .where(eq(campuses.tenantId, tenantId))
    .orderBy(desc(campuses.isPrimary), asc(campuses.createdAt))
    .limit(1);
  const useCustom = Boolean(prefs?.useCustomBranding);
  const name = useCustom && prefs?.brandName?.trim() ? prefs.brandName.trim() : tenant.name;
  const rawLogo = useCustom ? prefs?.brandLogoUrl?.trim() ?? "" : "";
  const logoUrl = rawLogo && isValidBrandLogoDataUri(rawLogo) ? rawLogo : "";
  return {
    name,
    address: campus?.address || s.address || "",
    phone: campus?.phone || s.phone || "",
    principalName: s.principalName ?? "",
    logoUrl,
  };
}

export const ExamsService = {
  // ------------------------------------------------------------------- terms
  async listTerms(tx: DbTransaction, tenantId: string) {
    const ay = await SisService.getCurrentAcademicYear(tx, tenantId);
    const rows = await tx.execute<{
      id: string;
      name: string;
      start_date: string | null;
      end_date: string | null;
      status: ExamTermStatus;
      marks_locked: boolean;
      paper_count: number;
      marks_count: number;
    }>(sql`
      SELECT t.id, t.name, t.start_date::text, t.end_date::text, t.status, t.marks_locked,
             (SELECT count(*)::int FROM exam_papers p WHERE p.term_id = t.id) AS paper_count,
             (SELECT count(*)::int FROM exam_marks m JOIN exam_papers p ON p.id = m.paper_id WHERE p.term_id = t.id) AS marks_count
        FROM exam_terms t
       WHERE t.tenant_id = ${tenantId} AND t.academic_year_id = ${ay.id}
       ORDER BY t.display_order, t.created_at
    `);
    return {
      academicYear: { id: ay.id, name: ay.name },
      terms: rows.rows.map((r) => ({
        id: r.id,
        name: r.name,
        startDate: r.start_date,
        endDate: r.end_date,
        status: r.status,
        marksLocked: r.marks_locked,
        paperCount: Number(r.paper_count),
        marksCount: Number(r.marks_count),
      })),
    };
  },

  async createTerm(
    tx: DbTransaction,
    tenantId: string,
    input: { name: string; startDate?: string | null; endDate?: string | null },
    actor: AuthenticatedTenantActor
  ) {
    const ay = await SisService.getCurrentAcademicYear(tx, tenantId);
    const [{ n }] = (
      await tx.execute<{ n: number }>(
        sql`SELECT count(*)::int AS n FROM exam_terms WHERE tenant_id = ${tenantId} AND academic_year_id = ${ay.id}`
      )
    ).rows;
    const [term] = await tx
      .insert(examTerms)
      .values({
        tenantId,
        academicYearId: ay.id,
        name: input.name.trim(),
        startDate: input.startDate || null,
        endDate: input.endDate || null,
        displayOrder: Number(n) + 1,
      })
      .returning();
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "EXAMS",
      action: "CREATE_TERM",
      entityType: "ExamTerm",
      entityId: term.id,
      summary: `Created exam term "${term.name}" (${ay.name}).`,
    });
    return term;
  },

  async updateTerm(
    tx: DbTransaction,
    tenantId: string,
    termId: string,
    input: {
      name?: string;
      startDate?: string | null;
      endDate?: string | null;
      status?: ExamTermStatus;
      marksLocked?: boolean;
    },
    actor: AuthenticatedTenantActor
  ) {
    const term = await getTerm(tx, tenantId, termId, { forUpdate: true });
    const [row] = await tx
      .update(examTerms)
      .set({
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.startDate !== undefined ? { startDate: input.startDate || null } : {}),
        ...(input.endDate !== undefined ? { endDate: input.endDate || null } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.marksLocked !== undefined ? { marksLocked: input.marksLocked } : {}),
        updatedAt: new Date(),
      })
      .where(eq(examTerms.id, term.id))
      .returning();
    const changes = [
      input.status && input.status !== term.status ? `status ${term.status} → ${input.status}` : "",
      input.marksLocked !== undefined && input.marksLocked !== term.marksLocked
        ? input.marksLocked ? "marks locked" : "marks unlocked"
        : "",
    ].filter(Boolean);
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "EXAMS",
      action: "UPDATE_TERM",
      entityType: "ExamTerm",
      entityId: term.id,
      summary: `Updated exam term "${row.name}"${changes.length ? ` (${changes.join(", ")})` : ""}.`,
    });
    return row;
  },

  async deleteTerm(tx: DbTransaction, tenantId: string, termId: string, actor: AuthenticatedTenantActor) {
    const term = await getTerm(tx, tenantId, termId, { forUpdate: true });
    const marks = await tx.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM exam_marks m JOIN exam_papers p ON p.id = m.paper_id
       WHERE p.tenant_id = ${tenantId} AND p.term_id = ${term.id}
    `);
    if (Number(marks.rows[0]?.n ?? 0) > 0) {
      throw new DomainError(
        "TERM_HAS_MARKS",
        409,
        `"${term.name}" already has marks entered and can't be deleted.`
      );
    }
    await tx.delete(examTerms).where(eq(examTerms.id, term.id));
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "EXAMS",
      action: "DELETE_TERM",
      entityType: "ExamTerm",
      entityId: term.id,
      summary: `Deleted exam term "${term.name}".`,
    });
    return { ok: true };
  },

  // ------------------------------------------------------------------ papers
  async listPapers(
    tx: DbTransaction,
    tenantId: string,
    termId: string,
    filters: { classId?: string; teacherUserId?: string } = {}
  ) {
    await getTerm(tx, tenantId, termId);
    const rows = await tx
      .select({
        paper: examPapers,
        subjectName: subjects.name,
        className: classes.name,
        classOrder: classes.displayOrder,
        studyGroupName: studyGroups.name,
        teacherName: users.fullName,
        marksEntered: sql<number>`(SELECT count(*)::int FROM exam_marks m WHERE m.paper_id = ${examPapers.id})`,
      })
      .from(examPapers)
      .innerJoin(subjects, eq(examPapers.subjectId, subjects.id))
      .innerJoin(classes, eq(examPapers.classId, classes.id))
      .leftJoin(studyGroups, eq(examPapers.studyGroupId, studyGroups.id))
      .leftJoin(users, eq(examPapers.teacherUserId, users.id))
      .where(
        and(
          eq(examPapers.tenantId, tenantId),
          eq(examPapers.termId, termId),
          filters.classId ? eq(examPapers.classId, filters.classId) : undefined,
          filters.teacherUserId ? eq(examPapers.teacherUserId, filters.teacherUserId) : undefined
        )
      )
      .orderBy(asc(classes.displayOrder), asc(examPapers.examDate), asc(subjects.displayOrder));
    return rows.map((r) => ({
      ...r.paper,
      totalMarks: Number(r.paper.totalMarks),
      passMarks: Number(r.paper.passMarks),
      subjectName: r.subjectName,
      className: r.className,
      studyGroupName: r.studyGroupName,
      teacherName: r.teacherName,
      marksEntered: Number(r.marksEntered),
    }));
  },

  /** Creates papers for a class from its subject list (skips ones that already exist). */
  async generatePapers(
    tx: DbTransaction,
    tenantId: string,
    termId: string,
    input: { classId: string; totalMarks: number; passPercent: number },
    actor: AuthenticatedTenantActor
  ) {
    const term = await getTerm(tx, tenantId, termId);
    const [cls] = await tx
      .select()
      .from(classes)
      .where(and(eq(classes.tenantId, tenantId), eq(classes.id, input.classId)))
      .limit(1);
    if (!cls) throw new DomainError("CLASS_NOT_FOUND", 404, "Class not found.");

    const subjectRows = await tx
      .select()
      .from(classSubjects)
      .where(and(eq(classSubjects.tenantId, tenantId), eq(classSubjects.classId, cls.id)))
      .orderBy(asc(classSubjects.displayOrder));
    if (subjectRows.length === 0) {
      throw new DomainError(
        "CLASS_HAS_NO_SUBJECTS",
        400,
        `${cls.name} has no subjects yet. Add them under Exams → Setup → Class subjects first.`
      );
    }
    const passMarks = Math.round(input.totalMarks * input.passPercent) / 100;
    const inserted = await tx
      .insert(examPapers)
      .values(
        subjectRows.map((cs) => ({
          tenantId,
          termId: term.id,
          classId: cls.id,
          subjectId: cs.subjectId,
          studyGroupId: cs.studyGroupId,
          teacherUserId: cs.teacherUserId,
          totalMarks: String(input.totalMarks),
          passMarks: String(passMarks),
        }))
      )
      .onConflictDoNothing()
      .returning({ id: examPapers.id });

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "EXAMS",
      action: "GENERATE_PAPERS",
      entityType: "ExamTerm",
      entityId: term.id,
      summary: `Created ${inserted.length} paper(s) for ${cls.name} in "${term.name}".`,
    });
    return { created: inserted.length, skipped: subjectRows.length - inserted.length };
  },

  async updatePaper(
    tx: DbTransaction,
    tenantId: string,
    paperId: string,
    input: {
      totalMarks?: number;
      passMarks?: number;
      examDate?: string | null;
      startTime?: string | null;
      endTime?: string | null;
      teacherUserId?: string | null;
      syllabus?: string;
    },
    actor: AuthenticatedTenantActor
  ) {
    // Consistent lock hierarchy: exam_terms (FOR SHARE) -> exam_papers (FOR UPDATE)
    const prePaper = await getPaper(tx, tenantId, paperId);
    const [term] = await tx
      .select()
      .from(examTerms)
      .where(and(eq(examTerms.tenantId, tenantId), eq(examTerms.id, prePaper.termId)))
      .limit(1)
      .for("share");
    if (!term) throw new DomainError("TERM_NOT_FOUND", 404, "Exam term not found.");
    const [paper] = await tx
      .select()
      .from(examPapers)
      .where(and(eq(examPapers.tenantId, tenantId), eq(examPapers.id, paperId)))
      .limit(1)
      .for("update");
    if (!paper) throw new DomainError("PAPER_NOT_FOUND", 404, "Exam paper not found.");
    if (term.marksLocked) {
      throw new DomainError("MARKS_LOCKED", 409, `Marks for "${term.name}" are locked. Unlock the term before modifying papers.`);
    }
    const nextTotal = input.totalMarks ?? Number(paper.totalMarks);
    const nextPass = input.passMarks ?? Number(paper.passMarks);
    if (nextPass > nextTotal) {
      throw new DomainError("INVALID_MARKS", 400, "Pass marks can't be more than total marks.");
    }
    if (input.totalMarks !== undefined) {
      const over = await tx.execute<{ n: number }>(sql`
        SELECT count(*)::int AS n FROM exam_marks
         WHERE tenant_id = ${tenantId} AND paper_id = ${paper.id} AND obtained_marks > ${nextTotal}
      `);
      if (Number(over.rows[0]?.n ?? 0) > 0) {
        throw new DomainError(
          "MARKS_EXCEED_TOTAL",
          409,
          `Some students already have more than ${nextTotal} marks on this paper. Correct those marks first.`
        );
      }
    }
    if (input.teacherUserId) {
      const [t] = await tx
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            eq(users.tenantId, tenantId),
            eq(users.id, input.teacherUserId),
            eq(users.isActive, true),
            inArray(users.role, ["TEACHER", "PRINCIPAL", "TENANT_OWNER"])
          )
        )
        .limit(1);
      if (!t) throw new DomainError("TEACHER_NOT_FOUND", 400, "Selected teacher must be an active teaching/admin user.");
    }
    const [row] = await tx
      .update(examPapers)
      .set({
        totalMarks: String(nextTotal),
        passMarks: String(nextPass),
        ...(input.examDate !== undefined ? { examDate: input.examDate || null } : {}),
        ...(input.startTime !== undefined ? { startTime: input.startTime || null } : {}),
        ...(input.endTime !== undefined ? { endTime: input.endTime || null } : {}),
        ...(input.teacherUserId !== undefined ? { teacherUserId: input.teacherUserId } : {}),
        ...(input.syllabus !== undefined ? { syllabus: input.syllabus } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(examPapers.tenantId, tenantId), eq(examPapers.id, paper.id)))
      .returning();
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "EXAMS",
      action: "UPDATE_PAPER",
      entityType: "ExamPaper",
      entityId: paper.id,
      summary: `Updated exam paper (${nextTotal} marks, pass ${nextPass}).`,
    });
    return row;
  },

  async deletePaper(tx: DbTransaction, tenantId: string, paperId: string, actor: AuthenticatedTenantActor) {
    const prePaper = await getPaper(tx, tenantId, paperId);
    const [term] = await tx
      .select()
      .from(examTerms)
      .where(and(eq(examTerms.tenantId, tenantId), eq(examTerms.id, prePaper.termId)))
      .limit(1)
      .for("share");
    if (!term) throw new DomainError("TERM_NOT_FOUND", 404, "Exam term not found.");
    const [paper] = await tx
      .select()
      .from(examPapers)
      .where(and(eq(examPapers.tenantId, tenantId), eq(examPapers.id, paperId)))
      .limit(1)
      .for("update");
    if (!paper) throw new DomainError("PAPER_NOT_FOUND", 404, "Exam paper not found.");
    if (term.marksLocked) {
      throw new DomainError("MARKS_LOCKED", 409, `Marks for "${term.name}" are locked. Unlock the term before deleting papers.`);
    }
    const marks = await tx.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM exam_marks WHERE tenant_id = ${tenantId} AND paper_id = ${paper.id}`
    );
    if (Number(marks.rows[0]?.n ?? 0) > 0) {
      throw new DomainError("PAPER_HAS_MARKS", 409, "This paper already has marks and can't be deleted.");
    }
    await tx.delete(examPapers).where(and(eq(examPapers.tenantId, tenantId), eq(examPapers.id, paper.id)));
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "EXAMS",
      action: "DELETE_PAPER",
      entityType: "ExamPaper",
      entityId: paper.id,
      summary: "Deleted an exam paper.",
    });
    return { ok: true };
  },

  // ------------------------------------------------------------------- marks
  async getMarksSheet(
    tx: DbTransaction,
    tenantId: string,
    paperId: string,
    sectionId: string | null,
    actor: AuthenticatedTenantActor,
    tenant?: { name: string; settings: unknown }
  ) {
    const paper = await getPaper(tx, tenantId, paperId);
    assertCanEnterMarks(actor, paper);
    const term = await getTerm(tx, tenantId, paper.termId);
    const [meta] = await tx
      .select({ subjectName: subjects.name, className: classes.name, teacherName: users.fullName })
      .from(examPapers)
      .innerJoin(subjects, eq(examPapers.subjectId, subjects.id))
      .innerJoin(classes, eq(examPapers.classId, classes.id))
      .leftJoin(users, eq(examPapers.teacherUserId, users.id))
      .where(eq(examPapers.id, paper.id))
      .limit(1);
    const roster = await classRoster(tx, tenantId, term.academicYearId, paper.classId, {
      sectionId,
      studyGroupId: paper.studyGroupId,
    });
    const markRows = await tx
      .select()
      .from(examMarks)
      .where(and(eq(examMarks.tenantId, tenantId), eq(examMarks.paperId, paper.id)));
    const byStudent = new Map(markRows.map((m) => [m.studentId, m]));
    const sectionRows = await tx
      .select({ id: sections.id, name: sections.name })
      .from(sections)
      .where(and(eq(sections.tenantId, tenantId), eq(sections.classId, paper.classId)))
      .orderBy(asc(sections.name));

    return {
      school: tenant ? await resolveSchoolHeader(tx, tenantId, tenant) : null,
      term: { id: term.id, name: term.name, marksLocked: term.marksLocked, status: term.status },
      paper: {
        id: paper.id,
        subjectName: meta.subjectName,
        className: meta.className,
        teacherName: meta.teacherName,
        totalMarks: Number(paper.totalMarks),
        passMarks: Number(paper.passMarks),
        examDate: paper.examDate,
      },
      sections: sectionRows,
      roster: roster.map((r) => {
        const m = byStudent.get(r.studentId);
        return {
          ...r,
          obtained: num(m?.obtainedMarks),
          isAbsent: m?.isAbsent ?? false,
          remarks: m?.remarks ?? "",
        };
      }),
    };
  },

  async saveMarks(
    tx: DbTransaction,
    tenantId: string,
    paperId: string,
    entries: Array<{ studentId: string; obtained: number | null; isAbsent: boolean; remarks?: string }>,
    actor: AuthenticatedTenantActor
  ) {
    // Consistent lock order: exam_terms (FOR SHARE) -> exam_papers (FOR SHARE)
    const prePaper = await getPaper(tx, tenantId, paperId);
    const [term] = await tx
      .select()
      .from(examTerms)
      .where(and(eq(examTerms.tenantId, tenantId), eq(examTerms.id, prePaper.termId)))
      .limit(1)
      .for("share");
    if (!term) throw new DomainError("TERM_NOT_FOUND", 404, "Exam term not found.");
    const [paper] = await tx
      .select()
      .from(examPapers)
      .where(and(eq(examPapers.tenantId, tenantId), eq(examPapers.id, paperId)))
      .limit(1)
      .for("share");
    if (!paper) throw new DomainError("PAPER_NOT_FOUND", 404, "Exam paper not found.");
    assertCanEnterMarks(actor, paper);
    if (term.marksLocked) {
      throw new DomainError(
        "MARKS_LOCKED",
        409,
        `Marks for "${term.name}" are locked. Ask the principal to unlock them to make changes.`
      );
    }
    const dedupedEntries = [...new Map(entries.map((e) => [e.studentId, e])).values()];
    const total = Number(paper.totalMarks);
    for (const e of dedupedEntries) {
      if (!e.isAbsent && e.obtained !== null && (e.obtained < 0 || e.obtained > total)) {
        throw new DomainError("INVALID_MARKS", 400, `Marks must be between 0 and ${total}.`);
      }
    }
    // Only students actually on this paper's roster can receive marks.
    const roster = await classRoster(tx, tenantId, term.academicYearId, paper.classId, {
      studyGroupId: paper.studyGroupId,
    });
    const allowed = new Set(roster.map((r) => r.studentId));
    const stray = dedupedEntries.filter((e) => !allowed.has(e.studentId));
    if (stray.length > 0) {
      throw new DomainError(
        "STUDENT_NOT_ON_PAPER",
        400,
        `${stray.length} student(s) aren't enrolled for this paper.`
      );
    }

    const toClear: typeof dedupedEntries = [];
    const toSave: typeof dedupedEntries = [];
    for (const e of dedupedEntries) {
      if (!e.isAbsent && e.obtained === null && !(e.remarks ?? "").trim()) {
        toClear.push(e);
      } else {
        toSave.push(e);
      }
    }
    if (toClear.length) {
      await tx.delete(examMarks).where(
        and(
          eq(examMarks.tenantId, tenantId),
          eq(examMarks.paperId, paper.id),
          inArray(examMarks.studentId, toClear.map((e) => e.studentId))
        )
      );
    }
    if (toSave.length) {
      await tx
        .insert(examMarks)
        .values(
          toSave.map((e) => ({
            tenantId,
            paperId: paper.id,
            studentId: e.studentId,
            obtainedMarks: e.isAbsent || e.obtained === null ? null : String(e.obtained),
            isAbsent: e.isAbsent,
            remarks: (e.remarks ?? "").trim(),
            enteredByUserId: actor.id,
          }))
        )
        .onConflictDoUpdate({
          target: [examMarks.tenantId, examMarks.paperId, examMarks.studentId],
          set: {
            obtainedMarks: sql`excluded.obtained_marks`,
            isAbsent: sql`excluded.is_absent`,
            remarks: sql`excluded.remarks`,
            enteredByUserId: sql`excluded.entered_by_user_id`,
            updatedAt: new Date(),
          },
        });
    }
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "EXAMS",
      action: "SAVE_MARKS",
      entityType: "ExamPaper",
      entityId: paper.id,
      summary: `Saved marks for ${toSave.length} student(s)${toClear.length ? `, cleared ${toClear.length}` : ""} in "${term.name}".`,
    });
    return { saved: toSave.length, cleared: toClear.length };
  },

  // ----------------------------------------------------------------- results
  async getClassResults(
    tx: DbTransaction,
    tenantId: string,
    termId: string,
    classId: string,
    sectionId: string | null,
    tenant: { name: string; settings: unknown },
    /** Teachers: only results of students in these sections. null = whole class. */
    sectionScope: Set<string> | null = null
  ) {
    const term = await getTerm(tx, tenantId, termId);
    const [cls] = await tx
      .select()
      .from(classes)
      .where(and(eq(classes.tenantId, tenantId), eq(classes.id, classId)))
      .limit(1);
    if (!cls) throw new DomainError("CLASS_NOT_FOUND", 404, "Class not found.");

    const paperRows = await this.listPapers(tx, tenantId, termId, { classId });
    // Positions are class-wide, so compute over the whole class, then filter by section.
    const roster = await classRoster(tx, tenantId, term.academicYearId, classId);
    const paperIds = paperRows.map((p) => p.id);
    const markRows = paperIds.length
      ? await tx
          .select()
          .from(examMarks)
          .where(and(eq(examMarks.tenantId, tenantId), inArray(examMarks.paperId, paperIds)))
      : [];
    const bands = await AcademicsService.getGradeBands(tx, tenantId);
    const rosterStudentIds = roster.map((r) => r.studentId);
    const remarkRows = rosterStudentIds.length
      ? await tx
          .select()
          .from(examResultRemarks)
          .where(
            and(
              eq(examResultRemarks.tenantId, tenantId),
              eq(examResultRemarks.termId, term.id),
              inArray(examResultRemarks.studentId, rosterStudentIds)
            )
          )
      : [];
    const remarksByStudent = new Map(remarkRows.map((r) => [r.studentId, r]));
    const subjectOrder = new Map(paperRows.map((p, i) => [p.id, i]));

    const all = computeClassResults(
      paperRows.map((p) => ({
        paperId: p.id,
        subjectId: p.subjectId,
        subjectName: p.studyGroupName ? `${p.subjectName} (${p.studyGroupName})` : p.subjectName,
        totalMarks: p.totalMarks,
        passMarks: p.passMarks,
        studyGroupId: p.studyGroupId,
        displayOrder: subjectOrder.get(p.id) ?? 0,
      })),
      roster,
      markRows.map((m) => ({
        paperId: m.paperId,
        studentId: m.studentId,
        obtained: num(m.obtainedMarks),
        isAbsent: m.isAbsent,
        remarks: m.remarks,
      })),
      bands
    );
    const results: Array<StudentResult & { teacherRemarks: string; principalRemarks: string }> = all
      .filter((r) => (!sectionId || r.sectionId === sectionId) && (!sectionScope || sectionScope.has(r.sectionId)))
      .map((r) => ({
        ...r,
        teacherRemarks: remarksByStudent.get(r.studentId)?.teacherRemarks ?? "",
        principalRemarks: remarksByStudent.get(r.studentId)?.principalRemarks ?? "",
      }));

    const complete = results.filter((r) => r.complete);
    const school = await resolveSchoolHeader(tx, tenantId, tenant);
    return {
      school,
      term: { id: term.id, name: term.name, status: term.status, marksLocked: term.marksLocked },
      className: cls.name,
      classSize: all.length,
      gradeBands: bands,
      papers: paperRows.map((p) => ({
        id: p.id,
        subjectName: p.studyGroupName ? `${p.subjectName} (${p.studyGroupName})` : p.subjectName,
        totalMarks: p.totalMarks,
        marksEntered: p.marksEntered,
      })),
      summary: {
        students: results.length,
        complete: complete.length,
        passed: complete.filter((r) => r.status === "PASS").length,
        failed: complete.filter((r) => r.status === "FAIL").length,
        averagePercent: complete.length
          ? Math.round((complete.reduce((s, r) => s + r.percent, 0) / complete.length) * 100) / 100
          : null,
      },
      results,
    };
  },

  async saveResultRemarks(
    tx: DbTransaction,
    tenantId: string,
    termId: string,
    input: { studentId: string; teacherRemarks: string; principalRemarks?: string },
    actor: AuthenticatedTenantActor,
    sectionScope: Set<string> | null = null
  ) {
    const term = await getTerm(tx, tenantId, termId);
    const [stu] = await tx
      .select({ id: students.id })
      .from(students)
      .where(and(eq(students.tenantId, tenantId), eq(students.id, input.studentId)))
      .limit(1);
    if (!stu) throw new DomainError("STUDENT_NOT_FOUND", 404, "Student not found.");
    if (sectionScope) {
      const [enr] = await tx
        .select({ sectionId: enrollments.sectionId })
        .from(enrollments)
        .where(
          and(
            eq(enrollments.tenantId, tenantId),
            eq(enrollments.academicYearId, term.academicYearId),
            eq(enrollments.studentId, stu.id)
          )
        )
        .limit(1);
      if (!enr || !sectionScope.has(enr.sectionId)) {
        throw new DomainError("SECTION_NOT_ASSIGNED", 403, "You can only write remarks for students in the sections you teach.");
      }
    }
    await tx
      .insert(examResultRemarks)
      .values({
        tenantId,
        termId: term.id,
        studentId: stu.id,
        teacherRemarks: input.teacherRemarks.trim(),
        principalRemarks: (input.principalRemarks ?? "").trim(),
      })
      .onConflictDoUpdate({
        target: [examResultRemarks.tenantId, examResultRemarks.termId, examResultRemarks.studentId],
        set: {
          teacherRemarks: input.teacherRemarks.trim(),
          // undefined = caller may not change the principal's remarks: keep them.
          ...(input.principalRemarks !== undefined
            ? { principalRemarks: input.principalRemarks.trim() }
            : {}),
          updatedAt: new Date(),
        },
      });
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "EXAMS",
      action: "SAVE_RESULT_REMARKS",
      entityType: "Student",
      entityId: stu.id,
      summary: `Updated result card remarks for "${term.name}".`,
    });
    return { ok: true };
  },

  // -------------------------------------------------------------- date sheet
  async getDateSheet(
    tx: DbTransaction,
    tenantId: string,
    termId: string,
    classId: string | null,
    tenant: { name: string; settings: unknown }
  ) {
    const term = await getTerm(tx, tenantId, termId);
    const papers = await this.listPapers(tx, tenantId, termId, classId ? { classId } : {});
    const school = await resolveSchoolHeader(tx, tenantId, tenant);
    return {
      school,
      term: { id: term.id, name: term.name, startDate: term.startDate, endDate: term.endDate },
      papers: papers.map((p) => ({
        id: p.id,
        className: p.className,
        subjectName: p.studyGroupName ? `${p.subjectName} (${p.studyGroupName})` : p.subjectName,
        examDate: p.examDate,
        startTime: p.startTime,
        endTime: p.endTime,
        totalMarks: p.totalMarks,
        syllabus: p.syllabus,
      })),
    };
  },

  // ----------------------------------------- bulk subject max/pass marks
  async bulkUpdatePaperMaxMarks(
    tx: DbTransaction,
    tenantId: string,
    termId: string,
    classId: string,
    updates: Array<{ paperId: string; totalMarks: number; passMarks: number }>,
    actor: AuthenticatedTenantActor
  ) {
    const term = await getTerm(tx, tenantId, termId, { forUpdate: true });
    if (term.marksLocked) {
      throw new DomainError(
        "MARKS_LOCKED",
        409,
        `Marks for "${term.name}" are locked. Unlock the term before updating max marks.`
      );
    }
    const [cls] = await tx
      .select({ id: classes.id, name: classes.name })
      .from(classes)
      .where(and(eq(classes.tenantId, tenantId), eq(classes.id, classId)))
      .limit(1);
    if (!cls) throw new DomainError("CLASS_NOT_FOUND", 404, "Class not found.");

    const deduped = [...new Map(updates.map((u) => [u.paperId, u])).values()];
    const targetIds = deduped.map((u) => u.paperId);
    const existingPapers = await tx
      .select({
        id: examPapers.id,
        subjectName: subjects.name,
        totalMarks: examPapers.totalMarks,
      })
      .from(examPapers)
      .innerJoin(subjects, eq(examPapers.subjectId, subjects.id))
      .where(
        and(
          eq(examPapers.tenantId, tenantId),
          eq(examPapers.termId, term.id),
          eq(examPapers.classId, cls.id),
          inArray(examPapers.id, targetIds)
        )
      );
    if (existingPapers.length !== targetIds.length) {
      throw new DomainError(
        "EXAM_PAPER_NOT_FOUND",
        404,
        "One or more papers do not belong to this class and exam term."
      );
    }
    const paperMeta = new Map(existingPapers.map((p) => [p.id, p]));

    for (const u of deduped) {
      if (u.totalMarks <= 0 || u.totalMarks > 1000) {
        throw new DomainError("INVALID_MARKS", 400, "Total marks must be between 1 and 1000.");
      }
      if (u.passMarks < 0 || u.passMarks > u.totalMarks) {
        throw new DomainError("INVALID_MARKS", 400, "Pass marks cannot exceed total marks.");
      }
    }

    // Prevent lowering max marks below any already-entered student mark.
    const maxEnteredRows = await tx
      .select({
        paperId: examMarks.paperId,
        maxObtained: sql<string>`max(${examMarks.obtainedMarks})`,
      })
      .from(examMarks)
      .where(
        and(
          eq(examMarks.tenantId, tenantId),
          inArray(examMarks.paperId, targetIds),
          sql`${examMarks.obtainedMarks} IS NOT NULL`
        )
      )
      .groupBy(examMarks.paperId);
    const maxByPaper = new Map(maxEnteredRows.map((r) => [r.paperId, Number(r.maxObtained)]));

    for (const u of deduped) {
      const highest = maxByPaper.get(u.paperId);
      if (highest !== undefined && highest > u.totalMarks) {
        const subjectLabel = paperMeta.get(u.paperId)?.subjectName ?? "a subject";
        throw new DomainError(
          "MARKS_EXCEED_TOTAL",
          409,
          `Cannot set ${subjectLabel} max marks to ${u.totalMarks} — a student already has ${highest} marks entered.`
        );
      }
    }

    for (const u of deduped) {
      await tx
        .update(examPapers)
        .set({
          totalMarks: String(u.totalMarks),
          passMarks: String(u.passMarks),
          updatedAt: new Date(),
        })
        .where(and(eq(examPapers.tenantId, tenantId), eq(examPapers.id, u.paperId)));
    }

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "EXAMS",
      action: "BULK_UPDATE_MAX_MARKS",
      entityType: "ExamTerm",
      entityId: term.id,
      summary: `Updated max/pass marks for ${deduped.length} paper(s) in ${cls.name} (${term.name}).`,
    });

    return { updated: deduped.length };
  },

  // ----------------------------------------- class-wide spreadsheet marks
  async getClassMarksSheet(
    tx: DbTransaction,
    tenantId: string,
    termId: string,
    classId: string,
    sectionId: string | null,
    actor: AuthenticatedTenantActor,
    sectionScope: Set<string> | null = null
  ) {
    const term = await getTerm(tx, tenantId, termId);
    const [cls] = await tx
      .select({ id: classes.id, name: classes.name })
      .from(classes)
      .where(and(eq(classes.tenantId, tenantId), eq(classes.id, classId)))
      .limit(1);
    if (!cls) throw new DomainError("CLASS_NOT_FOUND", 404, "Class not found.");

    const canManage = hasTenantPermission(actor.role, "exams:manage");
    const allPaperRows = await this.listPapers(tx, tenantId, termId, { classId });
    // Strict RBAC isolation: teachers without exams:manage only see their own assigned subject papers.
    const paperRows = canManage
      ? allPaperRows
      : allPaperRows.filter((p) => p.teacherUserId !== null && p.teacherUserId === actor.id);
    const allSections = await tx
      .select({ id: sections.id, name: sections.name })
      .from(sections)
      .where(and(eq(sections.tenantId, tenantId), eq(sections.classId, classId)))
      .orderBy(asc(sections.name));
    const visibleSections = sectionScope
      ? allSections.filter((s) => sectionScope.has(s.id))
      : allSections;

    const fullRoster = await classRoster(tx, tenantId, term.academicYearId, classId, {
      sectionId,
    });
    const roster = sectionScope
      ? fullRoster.filter((r) => sectionScope.has(r.sectionId))
      : fullRoster;

    const paperIds = paperRows.map((p) => p.id);
    const markRows = paperIds.length
      ? await tx
          .select({
            paperId: examMarks.paperId,
            studentId: examMarks.studentId,
            obtainedMarks: examMarks.obtainedMarks,
            isAbsent: examMarks.isAbsent,
          })
          .from(examMarks)
          .where(and(eq(examMarks.tenantId, tenantId), inArray(examMarks.paperId, paperIds)))
      : [];
    const rosterIds = new Set(roster.map((r) => r.studentId));
    const bands = await AcademicsService.getGradeBands(tx, tenantId);

    return {
      term: { id: term.id, name: term.name, status: term.status, marksLocked: term.marksLocked },
      classId: cls.id,
      className: cls.name,
      sections: visibleSections,
      gradeBands: bands,
      papers: paperRows.map((p) => ({
        id: p.id,
        subjectId: p.subjectId,
        subjectName: p.studyGroupName ? `${p.subjectName} (${p.studyGroupName})` : p.subjectName,
        studyGroupId: p.studyGroupId,
        totalMarks: p.totalMarks,
        passMarks: p.passMarks,
        teacherName: p.teacherName,
        canEdit: canManage || (p.teacherUserId !== null && p.teacherUserId === actor.id),
      })),
      roster,
      marks: markRows
        .filter((m) => rosterIds.has(m.studentId))
        .map((m) => ({
          paperId: m.paperId,
          studentId: m.studentId,
          obtained: num(m.obtainedMarks),
          isAbsent: m.isAbsent,
        })),
    };
  },

  async saveClassMarksBulk(
    tx: DbTransaction,
    tenantId: string,
    termId: string,
    classId: string,
    entries: Array<{ paperId: string; studentId: string; obtained: number | null; isAbsent: boolean }>,
    actor: AuthenticatedTenantActor,
    sectionScope: Set<string> | null = null
  ) {
    const [term] = await tx
      .select()
      .from(examTerms)
      .where(and(eq(examTerms.tenantId, tenantId), eq(examTerms.id, termId)))
      .limit(1)
      .for("share");
    if (!term) throw new DomainError("EXAM_TERM_NOT_FOUND", 404, "Exam term not found.");
    if (term.marksLocked) {
      throw new DomainError(
        "MARKS_LOCKED",
        409,
        `Marks for "${term.name}" are locked. Ask the principal to unlock them to make changes.`
      );
    }

    const deduped = [
      ...new Map(entries.map((e) => [`${e.paperId}:${e.studentId}`, e])).values(),
    ];
    const touchedPaperIds = [...new Set(deduped.map((e) => e.paperId))];

    const paperRows = await tx
      .select()
      .from(examPapers)
      .where(
        and(
          eq(examPapers.tenantId, tenantId),
          eq(examPapers.termId, term.id),
          eq(examPapers.classId, classId),
          inArray(examPapers.id, touchedPaperIds)
        )
      )
      .for("share");
    if (paperRows.length !== touchedPaperIds.length) {
      throw new DomainError(
        "EXAM_PAPER_NOT_FOUND",
        404,
        "One or more papers do not belong to this class and exam term."
      );
    }
    const paperMap = new Map(paperRows.map((p) => [p.id, p]));
    for (const p of paperRows) {
      assertCanEnterMarks(actor, p);
    }

    const roster = await classRoster(tx, tenantId, term.academicYearId, classId);
    const studentMap = new Map(roster.map((r) => [r.studentId, r]));

    for (const e of deduped) {
      const paper = paperMap.get(e.paperId)!;
      const stu = studentMap.get(e.studentId);
      if (!stu) {
        throw new DomainError(
          "STUDENT_NOT_ON_PAPER",
          400,
          "One or more students are not enrolled in this class."
        );
      }
      if (sectionScope && !sectionScope.has(stu.sectionId)) {
        throw new DomainError(
          "SECTION_NOT_ASSIGNED",
          403,
          "You can only enter marks for students in sections assigned to you."
        );
      }
      if (paper.studyGroupId && stu.studyGroupId !== paper.studyGroupId) {
        throw new DomainError(
          "STUDENT_NOT_ON_PAPER",
          400,
          `${stu.name} is not enrolled in this paper's study group.`
        );
      }
      const max = Number(paper.totalMarks);
      if (!e.isAbsent && e.obtained !== null && (e.obtained < 0 || e.obtained > max)) {
        throw new DomainError(
          "INVALID_MARKS",
          400,
          `Marks for ${stu.name} must be between 0 and ${max}.`
        );
      }
    }

    const toClearByPaper = new Map<string, string[]>();
    const toSave: typeof deduped = [];
    for (const e of deduped) {
      if (!e.isAbsent && e.obtained === null) {
        const list = toClearByPaper.get(e.paperId) ?? [];
        list.push(e.studentId);
        toClearByPaper.set(e.paperId, list);
      } else {
        toSave.push(e);
      }
    }

    let cleared = 0;
    for (const [paperId, studentIds] of toClearByPaper.entries()) {
      await tx.delete(examMarks).where(
        and(
          eq(examMarks.tenantId, tenantId),
          eq(examMarks.paperId, paperId),
          inArray(examMarks.studentId, studentIds)
        )
      );
      cleared += studentIds.length;
    }

    // Batch upserts in chunks of 400 to stay well within PostgreSQL bind parameter limits.
    const CHUNK = 400;
    for (let i = 0; i < toSave.length; i += CHUNK) {
      const slice = toSave.slice(i, i + CHUNK);
      await tx
        .insert(examMarks)
        .values(
          slice.map((e) => ({
            tenantId,
            paperId: e.paperId,
            studentId: e.studentId,
            obtainedMarks: e.isAbsent || e.obtained === null ? null : String(e.obtained),
            isAbsent: e.isAbsent,
            remarks: "",
            enteredByUserId: actor.id,
          }))
        )
        .onConflictDoUpdate({
          target: [examMarks.tenantId, examMarks.paperId, examMarks.studentId],
          set: {
            obtainedMarks: sql`excluded.obtained_marks`,
            isAbsent: sql`excluded.is_absent`,
            enteredByUserId: sql`excluded.entered_by_user_id`,
            updatedAt: new Date(),
          },
        });
    }

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "EXAMS",
      action: "BULK_SAVE_MARKS",
      entityType: "ExamTerm",
      entityId: term.id,
      summary: `Saved ${toSave.length} mark cell(s)${cleared ? `, cleared ${cleared}` : ""} across ${touchedPaperIds.length} subject(s) in "${term.name}".`,
    });

    return { saved: toSave.length, cleared, papersTouched: touchedPaperIds.length };
  },

  // ----------------------------------------- multi-term combined results
  async getCombinedResults(
    tx: DbTransaction,
    tenantId: string,
    termIds: string[],
    classId: string,
    sectionId: string | null,
    tenant: { name: string; settings: unknown },
    sectionScope: Set<string> | null = null
  ) {
    const uniqueTermIds = [...new Set(termIds)];
    if (uniqueTermIds.length < 2 || uniqueTermIds.length > 6) {
      throw new DomainError(
        "INVALID_TERM_SELECTION",
        400,
        "Select between 2 and 6 exam terms to build a combined result."
      );
    }

    const termRows = await tx
      .select()
      .from(examTerms)
      .where(and(eq(examTerms.tenantId, tenantId), inArray(examTerms.id, uniqueTermIds)));
    if (termRows.length !== uniqueTermIds.length) {
      throw new DomainError("EXAM_TERM_NOT_FOUND", 404, "One or more selected exam terms were not found.");
    }
    const termById = new Map(termRows.map((t) => [t.id, t]));
    const orderedTerms = uniqueTermIds.map((id) => termById.get(id)!);
    const academicYearId = orderedTerms[0].academicYearId;
    if (orderedTerms.some((t) => t.academicYearId !== academicYearId)) {
      throw new DomainError(
        "MIXED_ACADEMIC_YEARS",
        400,
        "All selected exam terms must belong to the same academic session."
      );
    }

    const [cls] = await tx
      .select({ id: classes.id, name: classes.name })
      .from(classes)
      .where(and(eq(classes.tenantId, tenantId), eq(classes.id, classId)))
      .limit(1);
    if (!cls) throw new DomainError("CLASS_NOT_FOUND", 404, "Class not found.");

    const paperRows = await tx
      .select({
        id: examPapers.id,
        termId: examPapers.termId,
        subjectId: examPapers.subjectId,
        studyGroupId: examPapers.studyGroupId,
        totalMarks: examPapers.totalMarks,
        passMarks: examPapers.passMarks,
        subjectName: subjects.name,
        subjectOrder: subjects.displayOrder,
        studyGroupName: studyGroups.name,
      })
      .from(examPapers)
      .innerJoin(subjects, eq(examPapers.subjectId, subjects.id))
      .leftJoin(studyGroups, eq(examPapers.studyGroupId, studyGroups.id))
      .where(
        and(
          eq(examPapers.tenantId, tenantId),
          inArray(examPapers.termId, uniqueTermIds),
          eq(examPapers.classId, classId)
        )
      )
      .orderBy(asc(subjects.displayOrder), asc(subjects.name));

    const roster = await classRoster(tx, tenantId, academicYearId, classId);
    const paperIds = paperRows.map((p) => p.id);
    const markRows = paperIds.length
      ? await tx
          .select()
          .from(examMarks)
          .where(and(eq(examMarks.tenantId, tenantId), inArray(examMarks.paperId, paperIds)))
      : [];
    const bands = await AcademicsService.getGradeBands(tx, tenantId);

    // Pull latest remarks from the final selected term as default card remarks (roster-scoped).
    const primaryTermId = orderedTerms[orderedTerms.length - 1].id;
    const rosterStudentIds = roster.map((r) => r.studentId);
    const remarkRows = rosterStudentIds.length
      ? await tx
          .select()
          .from(examResultRemarks)
          .where(
            and(
              eq(examResultRemarks.tenantId, tenantId),
              eq(examResultRemarks.termId, primaryTermId),
              inArray(examResultRemarks.studentId, rosterStudentIds)
            )
          )
      : [];
    const remarksByStudent = new Map(remarkRows.map((r) => [r.studentId, r]));

    const computed = computeCombinedResults(
      orderedTerms.map((t) => ({ id: t.id, name: t.name })),
      paperRows.map((p) => ({
        termId: p.termId,
        paperId: p.id,
        subjectId: p.subjectId,
        subjectName: p.studyGroupName ? `${p.subjectName} (${p.studyGroupName})` : p.subjectName,
        totalMarks: Number(p.totalMarks),
        passMarks: Number(p.passMarks),
        studyGroupId: p.studyGroupId,
        displayOrder: p.subjectOrder,
      })),
      roster,
      markRows.map((m) => ({
        paperId: m.paperId,
        studentId: m.studentId,
        obtained: num(m.obtainedMarks),
        isAbsent: m.isAbsent,
        remarks: m.remarks,
      })),
      bands
    );

    const results: Array<
      CombinedStudentResult & { teacherRemarks: string; principalRemarks: string }
    > = computed.results
      .filter(
        (r) =>
          (!sectionId || r.sectionId === sectionId) &&
          (!sectionScope || sectionScope.has(r.sectionId))
      )
      .map((r) => ({
        ...r,
        teacherRemarks: remarksByStudent.get(r.studentId)?.teacherRemarks ?? "",
        principalRemarks: remarksByStudent.get(r.studentId)?.principalRemarks ?? "",
      }));

    const complete = results.filter((r) => r.complete);
    const school = await resolveSchoolHeader(tx, tenantId, tenant);

    return {
      school,
      terms: orderedTerms.map((t) => ({
        id: t.id,
        name: t.name,
        status: t.status,
        marksLocked: t.marksLocked,
      })),
      combinedTitle: orderedTerms.map((t) => t.name).join(" + "),
      className: cls.name,
      classSize: computed.results.length,
      gradeBands: bands,
      subjects: computed.subjects,
      summary: {
        students: results.length,
        complete: complete.length,
        passed: complete.filter((r) => r.status === "PASS").length,
        failed: complete.filter((r) => r.status === "FAIL").length,
        averagePercent: complete.length
          ? Math.round(
              (complete.reduce((s, r) => s + r.percent, 0) / complete.length) * 100
            ) / 100
          : null,
      },
      results,
    };
  },
};

