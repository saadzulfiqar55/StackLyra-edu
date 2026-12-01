import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import { classSubjects, gradeBands, subjects } from "@/db/schema/academics";
import { classes, enrollments, studyGroups } from "@/db/schema/sis";
import { users } from "@/db/schema/tenant";
import type { AuthenticatedTenantActor } from "@/core/auth/session";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError } from "@/core/db/http-errors";
import { DEFAULT_GRADE_BANDS, type GradeBand } from "@/modules/exams/results";
import { SisService } from "@/modules/sis/sis.service";

/** Subjects most Pakistani schools teach; offered as a one-click starting list. */
export const COMMON_SUBJECTS = [
  "English",
  "Urdu",
  "Mathematics",
  "General Science",
  "Islamiat",
  "Social Studies",
  "Computer Science",
  "General Knowledge",
  "Nazra Quran",
  "Pakistan Studies",
  "Physics",
  "Chemistry",
  "Biology",
];

async function assertClass(tx: DbTransaction, tenantId: string, classId: string) {
  const [cls] = await tx
    .select()
    .from(classes)
    .where(and(eq(classes.tenantId, tenantId), eq(classes.id, classId)))
    .limit(1);
  if (!cls) throw new DomainError("CLASS_NOT_FOUND", 404, "Class not found.");
  return cls;
}

export const AcademicsService = {
  /** Everything the Exams → Setup screen needs, in a few round trips. */
  async getOverview(tx: DbTransaction, tenantId: string) {
    const [subjectRows, groupRows, classSubjectRows, teacherRows, bands] = [
      await tx
        .select()
        .from(subjects)
        .where(eq(subjects.tenantId, tenantId))
        .orderBy(asc(subjects.displayOrder), asc(subjects.name)),
      await tx
        .select()
        .from(studyGroups)
        .where(eq(studyGroups.tenantId, tenantId))
        .orderBy(asc(studyGroups.name)),
      await tx
        .select()
        .from(classSubjects)
        .where(eq(classSubjects.tenantId, tenantId))
        .orderBy(asc(classSubjects.displayOrder)),
      await tx
        .select({ id: users.id, fullName: users.fullName, role: users.role })
        .from(users)
        .where(
          and(
            eq(users.tenantId, tenantId),
            eq(users.isActive, true),
            inArray(users.role, ["TEACHER", "PRINCIPAL", "TENANT_OWNER"])
          )
        )
        .orderBy(asc(users.fullName)),
      await this.getGradeBands(tx, tenantId),
    ];
    return {
      subjects: subjectRows,
      studyGroups: groupRows,
      classSubjects: classSubjectRows,
      teachers: teacherRows,
      gradeBands: bands,
      commonSubjects: COMMON_SUBJECTS,
    };
  },

  // ---------------------------------------------------------------- subjects
  async createSubjects(
    tx: DbTransaction,
    tenantId: string,
    names: string[],
    actor: AuthenticatedTenantActor
  ) {
    // De-duplicate case-insensitively, keeping the first spelling the user typed.
    const firstByKey = new Map<string, string>();
    for (const raw of names) {
      const n = raw.trim();
      if (n && !firstByKey.has(n.toLowerCase())) firstByKey.set(n.toLowerCase(), n);
    }
    const cleaned = [...firstByKey.values()];
    if (cleaned.length === 0) {
      throw new DomainError("SUBJECT_NAME_REQUIRED", 400, "Enter at least one subject name.");
    }
    const existing = await tx
      .select({ name: subjects.name })
      .from(subjects)
      .where(eq(subjects.tenantId, tenantId));
    const taken = new Set(existing.map((e) => e.name.toLowerCase()));
    const toInsert = cleaned.filter((n) => !taken.has(n.toLowerCase()));
    if (toInsert.length === 0) return { created: [], skipped: cleaned.length };

    const created = await tx
      .insert(subjects)
      .values(
        toInsert.map((name, i) => ({
          tenantId,
          name,
          displayOrder: existing.length + i + 1,
        }))
      )
      .returning();

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "ACADEMICS",
      action: "CREATE_SUBJECTS",
      entityType: "Subject",
      summary: `Added ${created.length} subject(s): ${created.map((c) => c.name).join(", ")}.`,
    });
    return { created, skipped: cleaned.length - created.length };
  },

  async updateSubject(
    tx: DbTransaction,
    tenantId: string,
    subjectId: string,
    input: { name?: string; code?: string; displayOrder?: number; isActive?: boolean },
    actor: AuthenticatedTenantActor
  ) {
    const [row] = await tx
      .update(subjects)
      .set({
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.code !== undefined ? { code: input.code.trim() } : {}),
        ...(input.displayOrder !== undefined ? { displayOrder: input.displayOrder } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      })
      .where(and(eq(subjects.tenantId, tenantId), eq(subjects.id, subjectId)))
      .returning();
    if (!row) throw new DomainError("SUBJECT_NOT_FOUND", 404, "Subject not found.");
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "ACADEMICS",
      action: "UPDATE_SUBJECT",
      entityType: "Subject",
      entityId: subjectId,
      summary: `Updated subject "${row.name}".`,
    });
    return row;
  },

  async deleteSubject(
    tx: DbTransaction,
    tenantId: string,
    subjectId: string,
    actor: AuthenticatedTenantActor
  ) {
    const inUse = await tx.execute<{ n: number }>(sql`
      SELECT (SELECT count(*) FROM class_subjects WHERE tenant_id = ${tenantId} AND subject_id = ${subjectId})
           + (SELECT count(*) FROM exam_papers WHERE tenant_id = ${tenantId} AND subject_id = ${subjectId}) AS n
    `);
    if (Number(inUse.rows[0]?.n ?? 0) > 0) {
      throw new DomainError(
        "SUBJECT_IN_USE",
        409,
        "This subject is assigned to classes or exams. Remove it from those first, or mark it inactive."
      );
    }
    const [row] = await tx
      .delete(subjects)
      .where(and(eq(subjects.tenantId, tenantId), eq(subjects.id, subjectId)))
      .returning();
    if (!row) throw new DomainError("SUBJECT_NOT_FOUND", 404, "Subject not found.");
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "ACADEMICS",
      action: "DELETE_SUBJECT",
      entityType: "Subject",
      entityId: subjectId,
      summary: `Deleted subject "${row.name}".`,
    });
    return { ok: true };
  },

  // ------------------------------------------------------------ study groups
  async createStudyGroup(
    tx: DbTransaction,
    tenantId: string,
    input: { classId: string; name: string },
    actor: AuthenticatedTenantActor
  ) {
    const cls = await assertClass(tx, tenantId, input.classId);
    const [row] = await tx
      .insert(studyGroups)
      .values({ tenantId, classId: cls.id, name: input.name.trim() })
      .returning();
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "ACADEMICS",
      action: "CREATE_STUDY_GROUP",
      entityType: "StudyGroup",
      entityId: row.id,
      summary: `Added study group "${row.name}" to ${cls.name}.`,
    });
    return row;
  },

  async deleteStudyGroup(
    tx: DbTransaction,
    tenantId: string,
    groupId: string,
    actor: AuthenticatedTenantActor
  ) {
    const [existing] = await tx
      .select()
      .from(studyGroups)
      .where(and(eq(studyGroups.tenantId, tenantId), eq(studyGroups.id, groupId)))
      .limit(1);
    if (!existing) throw new DomainError("STUDY_GROUP_NOT_FOUND", 404, "Study group not found.");

    const [refs] = (
      await tx.execute<{ in_use: boolean }>(sql`
        SELECT (
          EXISTS (SELECT 1 FROM exam_papers WHERE tenant_id = ${tenantId} AND study_group_id = ${groupId})
          OR EXISTS (SELECT 1 FROM class_subjects WHERE tenant_id = ${tenantId} AND study_group_id = ${groupId})
          OR EXISTS (SELECT 1 FROM timetable_slots WHERE tenant_id = ${tenantId} AND study_group_id = ${groupId})
        ) AS in_use
      `)
    ).rows;

    if (refs?.in_use) {
      throw new DomainError(
        "STUDY_GROUP_IN_USE",
        409,
        `Cannot delete study group "${existing.name}" because it is linked to class subjects, exam papers, or timetable slots.`
      );
    }

    const [row] = await tx
      .delete(studyGroups)
      .where(and(eq(studyGroups.tenantId, tenantId), eq(studyGroups.id, groupId)))
      .returning();
    if (!row) throw new DomainError("STUDY_GROUP_NOT_FOUND", 404, "Study group not found.");
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "ACADEMICS",
      action: "DELETE_STUDY_GROUP",
      entityType: "StudyGroup",
      entityId: groupId,
      summary: `Deleted study group "${row.name}" (students moved to no group).`,
    });
    return { ok: true };
  },

  /** Puts students (current academic year enrollments) into a study group, or none. */
  async assignStudyGroup(
    tx: DbTransaction,
    tenantId: string,
    input: { studyGroupId: string | null; studentIds: string[] },
    actor: AuthenticatedTenantActor
  ) {
    const ay = await SisService.getCurrentAcademicYear(tx, tenantId);
    let classId: string | null = null;
    if (input.studyGroupId) {
      const [group] = await tx
        .select()
        .from(studyGroups)
        .where(and(eq(studyGroups.tenantId, tenantId), eq(studyGroups.id, input.studyGroupId)))
        .limit(1);
      if (!group) throw new DomainError("STUDY_GROUP_NOT_FOUND", 404, "Study group not found.");
      classId = group.classId;
    }
    const updated = await tx
      .update(enrollments)
      .set({ studyGroupId: input.studyGroupId })
      .where(
        and(
          eq(enrollments.tenantId, tenantId),
          eq(enrollments.academicYearId, ay.id),
          inArray(enrollments.studentId, input.studentIds),
          // A group belongs to one class: only that class's students can join it.
          classId ? eq(enrollments.classId, classId) : undefined
        )
      )
      .returning({ id: enrollments.id });
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "ACADEMICS",
      action: "ASSIGN_STUDY_GROUP",
      entityType: "Enrollment",
      summary: `Set study group for ${updated.length} student(s).`,
    });
    return { updated: updated.length, skipped: input.studentIds.length - updated.length };
  },

  // ---------------------------------------------------------- class subjects
  /** Replaces the full subject list for one class (and its study groups). */
  async setClassSubjects(
    tx: DbTransaction,
    tenantId: string,
    input: {
      classId: string;
      items: Array<{ subjectId: string; studyGroupId: string | null; teacherUserId: string | null }>;
    },
    actor: AuthenticatedTenantActor
  ) {
    const cls = await assertClass(tx, tenantId, input.classId);

    // Validate every referenced id belongs to this school (FKs ignore RLS).
    const subjectIds = [...new Set(input.items.map((i) => i.subjectId))];
    const groupIds = [...new Set(input.items.map((i) => i.studyGroupId).filter((g): g is string => !!g))];
    const teacherIds = [...new Set(input.items.map((i) => i.teacherUserId).filter((t): t is string => !!t))];
    if (subjectIds.length) {
      const ok = await tx
        .select({ id: subjects.id })
        .from(subjects)
        .where(and(eq(subjects.tenantId, tenantId), inArray(subjects.id, subjectIds)));
      if (ok.length !== subjectIds.length) throw new DomainError("SUBJECT_NOT_FOUND", 400, "Unknown subject.");
    }
    if (groupIds.length) {
      const ok = await tx
        .select({ id: studyGroups.id })
        .from(studyGroups)
        .where(
          and(eq(studyGroups.tenantId, tenantId), eq(studyGroups.classId, cls.id), inArray(studyGroups.id, groupIds))
        );
      if (ok.length !== groupIds.length) {
        throw new DomainError("STUDY_GROUP_NOT_FOUND", 400, "A study group doesn't belong to this class.");
      }
    }
    if (teacherIds.length) {
      const ok = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.tenantId, tenantId), inArray(users.id, teacherIds)));
      if (ok.length !== teacherIds.length) throw new DomainError("TEACHER_NOT_FOUND", 400, "Unknown teacher.");
    }

    await tx
      .delete(classSubjects)
      .where(and(eq(classSubjects.tenantId, tenantId), eq(classSubjects.classId, cls.id)));
    const rows = input.items.length
      ? await tx
          .insert(classSubjects)
          .values(
            input.items.map((item, i) => ({
              tenantId,
              classId: cls.id,
              subjectId: item.subjectId,
              studyGroupId: item.studyGroupId,
              teacherUserId: item.teacherUserId,
              displayOrder: i + 1,
            }))
          )
          .returning()
      : [];

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "ACADEMICS",
      action: "SET_CLASS_SUBJECTS",
      entityType: "Class",
      entityId: cls.id,
      summary: `Set ${rows.length} subject(s) for ${cls.name}.`,
    });
    return rows;
  },

  // ----------------------------------------------------------------- grading
  async getGradeBands(tx: DbTransaction, tenantId: string): Promise<GradeBand[]> {
    const rows = await tx
      .select()
      .from(gradeBands)
      .where(eq(gradeBands.tenantId, tenantId))
      .orderBy(asc(gradeBands.displayOrder));
    if (rows.length === 0) return DEFAULT_GRADE_BANDS;
    return rows.map((r) => ({
      label: r.label,
      minPercent: Number(r.minPercent),
      remark: r.remark,
      isFail: r.isFail,
    }));
  },

  async setGradeBands(
    tx: DbTransaction,
    tenantId: string,
    bands: GradeBand[],
    actor: AuthenticatedTenantActor
  ) {
    const sorted = [...bands].sort((a, b) => b.minPercent - a.minPercent);
    if (sorted.length === 0 || sorted[sorted.length - 1].minPercent !== 0) {
      throw new DomainError(
        "INVALID_GRADE_SCALE",
        400,
        "The lowest grade must start at 0% so every score gets a grade."
      );
    }
    const labels = new Set(sorted.map((b) => b.label.trim().toLowerCase()));
    if (labels.size !== sorted.length) {
      throw new DomainError("INVALID_GRADE_SCALE", 400, "Each grade label must be unique.");
    }
    await tx.delete(gradeBands).where(eq(gradeBands.tenantId, tenantId));
    await tx.insert(gradeBands).values(
      sorted.map((b, i) => ({
        tenantId,
        label: b.label.trim(),
        minPercent: String(b.minPercent),
        remark: b.remark.trim(),
        isFail: b.isFail,
        displayOrder: i + 1,
      }))
    );
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "ACADEMICS",
      action: "SET_GRADE_SCALE",
      entityType: "GradeBand",
      summary: `Saved grading scale: ${sorted.map((b) => `${b.label}≥${b.minPercent}%`).join(", ")}.`,
    });
    return this.getGradeBands(tx, tenantId);
  },
};

