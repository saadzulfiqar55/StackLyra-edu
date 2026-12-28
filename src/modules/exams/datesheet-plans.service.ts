import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import {
  dateSheetPlans,
  examMarks,
  examPapers,
  examTerms,
  subjects,
} from "@/db/schema/academics";
import { schoolPreferences } from "@/db/schema/admissions";
import { classes, studyGroups } from "@/db/schema/sis";
import { campuses, users } from "@/db/schema/tenant";
import type { AuthenticatedTenantActor } from "@/core/auth/session";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError } from "@/core/db/http-errors";
import { SisService } from "@/modules/sis/sis.service";
import type { DateSheetConfig, DateSheetMode, ScheduledRow } from "./datesheet-scheduler";

export const DateSheetPlansService = {
  async listPlans(tx: DbTransaction, tenantId: string) {
    const ay = await SisService.getCurrentAcademicYear(tx, tenantId);
    const rows = await tx
      .select({
        plan: dateSheetPlans,
        className: classes.name,
        termName: examTerms.name,
      })
      .from(dateSheetPlans)
      .leftJoin(classes, eq(dateSheetPlans.classId, classes.id))
      .leftJoin(examTerms, eq(dateSheetPlans.termId, examTerms.id))
      .where(
        and(
          eq(dateSheetPlans.tenantId, tenantId),
          eq(dateSheetPlans.academicYearId, ay.id)
        )
      )
      .orderBy(desc(dateSheetPlans.updatedAt));

    return {
      academicYear: { id: ay.id, name: ay.name },
      plans: rows.map((r) => ({
        ...r.plan,
        className: r.className ?? null,
        termName: r.termName ?? null,
      })),
    };
  },

  async getPlan(
    tx: DbTransaction,
    tenantId: string,
    planId: string,
    tenant: { name: string; settings: unknown }
  ) {
    const [row] = await tx
      .select({
        plan: dateSheetPlans,
        className: classes.name,
        termName: examTerms.name,
      })
      .from(dateSheetPlans)
      .leftJoin(classes, eq(dateSheetPlans.classId, classes.id))
      .leftJoin(examTerms, eq(dateSheetPlans.termId, examTerms.id))
      .where(and(eq(dateSheetPlans.tenantId, tenantId), eq(dateSheetPlans.id, planId)))
      .limit(1);

    if (!row) throw new DomainError("PLAN_NOT_FOUND", 404, "Date sheet plan not found.");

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

    const settings = (tenant.settings ?? {}) as { address?: string; phone?: string };
    const schoolName =
      prefs?.useCustomBranding && prefs.brandName.trim()
        ? prefs.brandName.trim()
        : tenant.name;

    return {
      plan: {
        ...row.plan,
        className: row.className ?? null,
        termName: row.termName ?? null,
      },
      school: {
        name: schoolName,
        logoUrl: prefs?.useCustomBranding ? prefs.brandLogoUrl : "",
        address: campus?.address || settings.address || "",
        phone: campus?.phone || settings.phone || "",
      },
    };
  },

  async savePlan(
    tx: DbTransaction,
    tenantId: string,
    input: {
      id?: string;
      name: string;
      classId?: string | null;
      termId?: string | null;
      mode: DateSheetMode;
      config: DateSheetConfig;
      rows: ScheduledRow[];
    },
    actor: AuthenticatedTenantActor
  ) {
    const ay = await SisService.getCurrentAcademicYear(tx, tenantId);

    if (input.classId) {
      const [cls] = await tx
        .select({ id: classes.id })
        .from(classes)
        .where(and(eq(classes.tenantId, tenantId), eq(classes.id, input.classId)))
        .limit(1);
      if (!cls) throw new DomainError("CLASS_NOT_FOUND", 400, "Selected class not found.");
    }

    if (input.termId) {
      const [term] = await tx
        .select({ id: examTerms.id })
        .from(examTerms)
        .where(and(eq(examTerms.tenantId, tenantId), eq(examTerms.id, input.termId)))
        .limit(1);
      if (!term) throw new DomainError("EXAM_TERM_NOT_FOUND", 400, "Selected exam term not found.");
    }

    const now = new Date();
    let saved;
    if (input.id) {
      [saved] = await tx
        .update(dateSheetPlans)
        .set({
          name: input.name.trim(),
          classId: input.classId ?? null,
          termId: input.termId ?? null,
          mode: input.mode,
          config: input.config,
          rows: input.rows,
          updatedAt: now,
        })
        .where(and(eq(dateSheetPlans.tenantId, tenantId), eq(dateSheetPlans.id, input.id)))
        .returning();
      if (!saved) throw new DomainError("PLAN_NOT_FOUND", 404, "Date sheet plan not found.");
    } else {
      [saved] = await tx
        .insert(dateSheetPlans)
        .values({
          tenantId,
          academicYearId: ay.id,
          classId: input.classId ?? null,
          termId: input.termId ?? null,
          name: input.name.trim(),
          mode: input.mode,
          config: input.config,
          rows: input.rows,
          createdByUserId: actor.id,
          updatedAt: now,
        })
        .returning();
    }

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "EXAMS",
      action: input.id ? "UPDATE_DATESHEET_PLAN" : "CREATE_DATESHEET_PLAN",
      entityType: "DateSheetPlan",
      entityId: saved.id,
      summary: `${input.id ? "Updated" : "Saved"} date-sheet plan "${saved.name}" (${input.rows.length} paper(s)).`,
    });

    return saved;
  },

  async deletePlan(
    tx: DbTransaction,
    tenantId: string,
    planId: string,
    actor: AuthenticatedTenantActor
  ) {
    const [deleted] = await tx
      .delete(dateSheetPlans)
      .where(and(eq(dateSheetPlans.tenantId, tenantId), eq(dateSheetPlans.id, planId)))
      .returning({ id: dateSheetPlans.id, name: dateSheetPlans.name });

    if (!deleted) throw new DomainError("PLAN_NOT_FOUND", 404, "Date sheet plan not found.");

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "EXAMS",
      action: "DELETE_DATESHEET_PLAN",
      entityType: "DateSheetPlan",
      entityId: deleted.id,
      summary: `Deleted date-sheet plan "${deleted.name}".`,
    });
    return { ok: true };
  },

  /**
   * Syncs a saved Date Sheet Studio plan into real `exam_papers` for a class & exam term,
   * so Marks Entry, Award Lists, Result Cards, and the Term Date Sheet immediately pick up
   * the auto-generated dates, timings, marks, and syllabi.
   */
  async applyToExamTerm(
    tx: DbTransaction,
    tenantId: string,
    planId: string,
    input: { classId: string; termId?: string | null; newTermName?: string },
    actor: AuthenticatedTenantActor
  ) {
    const [plan] = await tx
      .select()
      .from(dateSheetPlans)
      .where(and(eq(dateSheetPlans.tenantId, tenantId), eq(dateSheetPlans.id, planId)))
      .limit(1);
    if (!plan) throw new DomainError("PLAN_NOT_FOUND", 404, "Date sheet plan not found.");

    const [cls] = await tx
      .select({ id: classes.id, name: classes.name })
      .from(classes)
      .where(and(eq(classes.tenantId, tenantId), eq(classes.id, input.classId)))
      .limit(1);
    if (!cls) throw new DomainError("CLASS_NOT_FOUND", 404, "Selected class not found.");

    const ay = await SisService.getCurrentAcademicYear(tx, tenantId);

    // Resolve or create target exam term
    let term: typeof examTerms.$inferSelect;
    if (input.termId) {
      const [found] = await tx
        .select()
        .from(examTerms)
        .where(and(eq(examTerms.tenantId, tenantId), eq(examTerms.id, input.termId)))
        .limit(1)
        .for("update");
      if (!found) throw new DomainError("EXAM_TERM_NOT_FOUND", 404, "Exam term not found.");
      if (found.marksLocked) {
        throw new DomainError(
          "TERM_LOCKED",
          409,
          "Marks are locked for this exam term. Unlock marks before applying a new date sheet."
        );
      }
      term = found;
    } else {
      const termName = (input.newTermName?.trim() || plan.name).slice(0, 120);
      const [{ n }] = (
        await tx.execute<{ n: number }>(
          sql`SELECT count(*)::int AS n FROM exam_terms WHERE tenant_id = ${tenantId} AND academic_year_id = ${ay.id}`
        )
      ).rows;
      const [createdTerm] = await tx
        .insert(examTerms)
        .values({
          tenantId,
          academicYearId: ay.id,
          name: termName,
          startDate: plan.config?.startDate || null,
          endDate: plan.config?.endDate || null,
          status: "DRAFT",
          displayOrder: Number(n ?? 0) + 1,
        })
        .returning();
      term = createdTerm;
    }

    const schedulableRows = (plan.rows ?? []).filter((r) => !r.isGrand && r.subjectName.trim());
    if (schedulableRows.length === 0) {
      throw new DomainError(
        "NO_ROWS",
        400,
        "This plan has no subject papers to apply. Generate a schedule first."
      );
    }

    // Load tenant subjects & class study groups so preset subjects auto-match or get created cleanly
    const existingSubjects = await tx
      .select()
      .from(subjects)
      .where(eq(subjects.tenantId, tenantId));
    const subjectById = new Map(existingSubjects.map((s) => [s.id, s]));
    const subjectByLowerName = new Map(
      existingSubjects.map((s) => [s.name.trim().toLowerCase(), s])
    );

    const validGroupIds = new Set(
      (
        await tx
          .select({ id: studyGroups.id })
          .from(studyGroups)
          .where(and(eq(studyGroups.tenantId, tenantId), eq(studyGroups.classId, cls.id)))
      ).map((g) => g.id)
    );

    const validTeacherIds = new Set(
      (
        await tx
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              eq(users.tenantId, tenantId),
              eq(users.isActive, true),
              inArray(users.role, ["TEACHER", "PRINCIPAL", "TENANT_OWNER"])
            )
          )
      ).map((u) => u.id)
    );

    // One exam_paper per unique (subjectId, studyGroupId) in the term+class;
    // if a Test Series has multiple rows for the same subject, merge their syllabus notes cleanly
    // and use the earliest date for the term paper.
    const mergedByKey = new Map<
      string,
      {
        subjectId: string;
        studyGroupId: string | null;
        examDate: string;
        startTime: string | null;
        endTime: string | null;
        totalMarks: number;
        passMarks: number;
        teacherUserId: string | null;
        syllabi: string[];
      }
    >();

    for (const r of schedulableRows) {
      let subject = r.subjectId ? subjectById.get(r.subjectId) : undefined;
      if (!subject) {
        subject = subjectByLowerName.get(r.subjectName.trim().toLowerCase());
      }
      if (!subject) {
        const [createdSub] = await tx
          .insert(subjects)
          .values({
            tenantId,
            name: r.subjectName.trim(),
            code: r.subjectName
              .trim()
              .replace(/[^A-Za-z0-9]/g, "")
              .slice(0, 6)
              .toUpperCase(),
            displayOrder: subjectById.size + 1,
          })
          .returning();
        subject = createdSub;
        subjectById.set(subject.id, subject);
        subjectByLowerName.set(subject.name.trim().toLowerCase(), subject);
      }

      const studyGroupId = r.studyGroupId && validGroupIds.has(r.studyGroupId) ? r.studyGroupId : null;
      const teacherUserId = r.teacherUserId && validTeacherIds.has(r.teacherUserId) ? r.teacherUserId : null;
      const key = `${subject.id}:${studyGroupId ?? "all"}`;
      const existing = mergedByKey.get(key);
      if (!existing) {
        mergedByKey.set(key, {
          subjectId: subject.id,
          studyGroupId,
          examDate: r.date,
          startTime: r.startTime || null,
          endTime: r.endTime || null,
          totalMarks: Math.max(1, Number(r.marks) || 100),
          passMarks: Math.max(0, Math.min(Number(r.marks) || 100, Number(r.passMarks) || 33)),
          teacherUserId,
          syllabi: r.syllabus.trim() ? [r.syllabus.trim()] : [],
        });
      } else {
        if (r.date < existing.examDate) existing.examDate = r.date;
        if (r.syllabus.trim() && !existing.syllabi.includes(r.syllabus.trim())) {
          existing.syllabi.push(r.syllabus.trim());
        }
      }
    }

    let created = 0;
    let updated = 0;
    const allDates: string[] = [];

    for (const item of mergedByKey.values()) {
      allDates.push(item.examDate);
      const combinedSyllabus = item.syllabi.join("\n").slice(0, 2000);
      const [existingPaper] = await tx
        .select()
        .from(examPapers)
        .where(
          and(
            eq(examPapers.tenantId, tenantId),
            eq(examPapers.termId, term.id),
            eq(examPapers.classId, cls.id),
            eq(examPapers.subjectId, item.subjectId),
            item.studyGroupId
              ? eq(examPapers.studyGroupId, item.studyGroupId)
              : isNull(examPapers.studyGroupId)
          )
        )
        .limit(1);

      if (existingPaper) {
        // Guard against shrinking totalMarks below already-entered marks
        const [{ maxObtained }] = await tx
          .select({ maxObtained: sql<number | null>`MAX(${examMarks.obtainedMarks})::float8` })
          .from(examMarks)
          .where(and(eq(examMarks.tenantId, tenantId), eq(examMarks.paperId, existingPaper.id)));
        const safeTotal =
          maxObtained != null && item.totalMarks < maxObtained
            ? Number(existingPaper.totalMarks)
            : item.totalMarks;
        const safePass = Math.min(safeTotal, item.passMarks);

        await tx
          .update(examPapers)
          .set({
            examDate: item.examDate,
            startTime: item.startTime,
            endTime: item.endTime,
            totalMarks: String(safeTotal),
            passMarks: String(safePass),
            syllabus: combinedSyllabus,
            ...(item.teacherUserId ? { teacherUserId: item.teacherUserId } : {}),
            updatedAt: new Date(),
          })
          .where(eq(examPapers.id, existingPaper.id));
        updated += 1;
      } else {
        await tx.insert(examPapers).values({
          tenantId,
          termId: term.id,
          classId: cls.id,
          subjectId: item.subjectId,
          studyGroupId: item.studyGroupId,
          totalMarks: String(item.totalMarks),
          passMarks: String(item.passMarks),
          examDate: item.examDate,
          startTime: item.startTime,
          endTime: item.endTime,
          teacherUserId: item.teacherUserId,
          syllabus: combinedSyllabus,
        });
        created += 1;
      }
    }

    // Update term date window and link plan to term
    allDates.sort();
    const minDate = allDates[0] ?? term.startDate;
    const maxDate = allDates[allDates.length - 1] ?? term.endDate;
    await tx
      .update(examTerms)
      .set({
        startDate: term.startDate && minDate && term.startDate < minDate ? term.startDate : minDate,
        endDate: term.endDate && maxDate && term.endDate > maxDate ? term.endDate : maxDate,
        updatedAt: new Date(),
      })
      .where(eq(examTerms.id, term.id));

    await tx
      .update(dateSheetPlans)
      .set({ termId: term.id, classId: cls.id, updatedAt: new Date() })
      .where(eq(dateSheetPlans.id, plan.id));

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "EXAMS",
      action: "APPLY_DATESHEET_TO_TERM",
      entityType: "ExamTerm",
      entityId: term.id,
      summary: `Applied date-sheet plan "${plan.name}" to "${term.name}" for ${cls.name} (${created} created, ${updated} updated).`,
    });

    return { termId: term.id, termName: term.name, created, updated };
  },
};
