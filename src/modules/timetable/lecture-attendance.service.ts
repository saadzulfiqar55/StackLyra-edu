import { and, asc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import {
  lectureAttendanceRecords,
  lectureAttendanceSessions,
  timetablePeriods,
  timetables,
  timetableSlots,
  type LectureAttendanceStatus,
} from "@/db/schema/timetable";
import { classes, enrollments, sections, students, studyGroups } from "@/db/schema/sis";
import { subjects } from "@/db/schema/academics";
import { users } from "@/db/schema/tenant";
import type { AuthenticatedTenantActor } from "@/core/auth/session";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError } from "@/core/db/http-errors";
import { schoolTodayIso } from "@/core/time";
import { SisService } from "@/modules/sis/sis.service";
import { assertSectionInScope, teacherSectionScope } from "./teacher-scope";
import { formatStudentName } from "@/lib/student-name";
import { DAY_NAMES, isoWeekday } from "./timetable.service";

/** Students currently in a section (and study group, when the class is group-wise). */
async function sectionRoster(tx: DbTransaction, tenantId: string, sectionId: string, studyGroupId: string | null) {
  const ay = await SisService.getCurrentAcademicYear(tx, tenantId);
  const rows = await tx
    .select({
      studentId: students.id,
      firstName: students.firstName,
      lastName: students.lastName,
      admissionNo: students.admissionNo,
      rollNumber: enrollments.rollNumber,
    })
    .from(enrollments)
    .innerJoin(students, eq(enrollments.studentId, students.id))
    .where(
      and(
        eq(enrollments.tenantId, tenantId),
        eq(enrollments.academicYearId, ay.id),
        eq(enrollments.sectionId, sectionId),
        eq(enrollments.status, "ENROLLED"),
        eq(students.status, "ACTIVE"),
        studyGroupId ? eq(enrollments.studyGroupId, studyGroupId) : undefined
      )
    );
  return rows
    .map((r) => ({
      studentId: r.studentId,
      name: formatStudentName(r.firstName, r.lastName),
      admissionNo: r.admissionNo,
      rollNumber: r.rollNumber,
    }))
    .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }) || a.name.localeCompare(b.name));
}

async function loadSlot(tx: DbTransaction, tenantId: string, slotId: string) {
  const [slot] = await tx
    .select({
      id: timetableSlots.id,
      dayOfWeek: timetableSlots.dayOfWeek,
      sectionId: timetableSlots.sectionId,
      studyGroupId: timetableSlots.studyGroupId,
      subjectId: timetableSlots.subjectId,
      teacherUserId: timetableSlots.teacherUserId,
      periodId: timetablePeriods.id,
      periodLabel: timetablePeriods.label,
      startTime: timetablePeriods.startTime,
      endTime: timetablePeriods.endTime,
      isActiveTimetable: timetables.isActive,
      subjectName: subjects.name,
      sectionName: sections.name,
      className: classes.name,
      studyGroupName: studyGroups.name,
    })
    .from(timetableSlots)
    .innerJoin(timetablePeriods, eq(timetableSlots.periodId, timetablePeriods.id))
    .innerJoin(timetables, eq(timetableSlots.timetableId, timetables.id))
    .innerJoin(subjects, eq(timetableSlots.subjectId, subjects.id))
    .innerJoin(sections, eq(timetableSlots.sectionId, sections.id))
    .innerJoin(classes, eq(sections.classId, classes.id))
    .leftJoin(studyGroups, eq(timetableSlots.studyGroupId, studyGroups.id))
    .where(and(eq(timetableSlots.tenantId, tenantId), eq(timetableSlots.id, slotId)))
    .limit(1);
  if (!slot) throw new DomainError("SLOT_NOT_FOUND", 404, "That class is no longer in the timetable.");
  return slot;
}

/** Teachers may only take the roll call of classes they teach; principals and owners may take any. */
function assertCanTakeLecture(actor: AuthenticatedTenantActor, slot: { teacherUserId: string | null }) {
  if (actor.role !== "TEACHER") return;
  if (slot.teacherUserId !== actor.id) {
    throw new DomainError("NOT_YOUR_CLASS", 403, "This class is assigned to another teacher in the timetable.");
  }
}

function assertDateMatchesSlot(date: string, slot: { dayOfWeek: number }) {
  if (date > schoolTodayIso()) {
    throw new DomainError("FUTURE_DATE", 400, "Attendance can't be marked for a future date.");
  }
  if (isoWeekday(date) !== slot.dayOfWeek) {
    throw new DomainError("WRONG_DAY", 400, `This class is held on ${DAY_NAMES[slot.dayOfWeek]}s, but ${date} is a ${DAY_NAMES[isoWeekday(date)]}.`);
  }
}

async function findSession(
  tx: DbTransaction,
  tenantId: string,
  key: { sectionId: string; date: string; periodId: string; studyGroupId: string | null }
) {
  const [session] = await tx
    .select()
    .from(lectureAttendanceSessions)
    .where(
      and(
        eq(lectureAttendanceSessions.tenantId, tenantId),
        eq(lectureAttendanceSessions.sectionId, key.sectionId),
        eq(lectureAttendanceSessions.attendanceDate, key.date),
        eq(lectureAttendanceSessions.periodId, key.periodId),
        key.studyGroupId ? eq(lectureAttendanceSessions.studyGroupId, key.studyGroupId) : isNull(lectureAttendanceSessions.studyGroupId)
      )
    )
    .limit(1);
  return session ?? null;
}

export const LectureAttendanceService = {
  /**
   * Classes held on a date in the active timetable: a teacher sees their own,
   * principals and owners see every class (optionally one section).
   */
  async listLectures(
    tx: DbTransaction,
    tenantId: string,
    actor: AuthenticatedTenantActor,
    date: string,
    sectionId: string | null
  ) {
    const day = isoWeekday(date);
    const rows = await tx
      .select({
        slotId: timetableSlots.id,
        sectionId: timetableSlots.sectionId,
        studyGroupId: timetableSlots.studyGroupId,
        teacherUserId: timetableSlots.teacherUserId,
        periodId: timetablePeriods.id,
        periodLabel: timetablePeriods.label,
        startTime: timetablePeriods.startTime,
        endTime: timetablePeriods.endTime,
        subjectName: subjects.name,
        sectionName: sections.name,
        className: classes.name,
        studyGroupName: studyGroups.name,
        teacherName: users.fullName,
        room: timetableSlots.room,
      })
      .from(timetableSlots)
      .innerJoin(timetables, eq(timetableSlots.timetableId, timetables.id))
      .innerJoin(timetablePeriods, eq(timetableSlots.periodId, timetablePeriods.id))
      .innerJoin(subjects, eq(timetableSlots.subjectId, subjects.id))
      .innerJoin(sections, eq(timetableSlots.sectionId, sections.id))
      .innerJoin(classes, eq(sections.classId, classes.id))
      .leftJoin(studyGroups, eq(timetableSlots.studyGroupId, studyGroups.id))
      .leftJoin(users, eq(timetableSlots.teacherUserId, users.id))
      .where(
        and(
          eq(timetableSlots.tenantId, tenantId),
          eq(timetables.isActive, true),
          eq(timetableSlots.dayOfWeek, day),
          actor.role === "TEACHER" ? eq(timetableSlots.teacherUserId, actor.id) : undefined,
          sectionId ? eq(timetableSlots.sectionId, sectionId) : undefined
        )
      )
      .orderBy(asc(timetablePeriods.startTime), asc(classes.displayOrder), asc(sections.name));

    const sessions = rows.length
      ? await tx
          .select({
            id: lectureAttendanceSessions.id,
            sectionId: lectureAttendanceSessions.sectionId,
            periodId: lectureAttendanceSessions.periodId,
            studyGroupId: lectureAttendanceSessions.studyGroupId,
            present: sql<number>`count(*) FILTER (WHERE ${lectureAttendanceRecords.status} IN ('PRESENT','LATE'))::int`,
            total: sql<number>`count(${lectureAttendanceRecords.id})::int`,
          })
          .from(lectureAttendanceSessions)
          .leftJoin(lectureAttendanceRecords, eq(lectureAttendanceRecords.sessionId, lectureAttendanceSessions.id))
          .where(
            and(
              eq(lectureAttendanceSessions.tenantId, tenantId),
              eq(lectureAttendanceSessions.attendanceDate, date),
              inArray(lectureAttendanceSessions.sectionId, Array.from(new Set(rows.map((r) => r.sectionId))))
            )
          )
          .groupBy(lectureAttendanceSessions.id)
      : [];
    const key = (s: { sectionId: string; periodId: string | null; studyGroupId: string | null }) =>
      `${s.sectionId}|${s.periodId}|${s.studyGroupId ?? ""}`;
    const sessionBy = new Map(sessions.map((s) => [key(s), s]));

    return {
      date,
      dayOfWeek: day,
      dayName: DAY_NAMES[day],
      lectures: rows.map((r) => {
        const s = sessionBy.get(key(r));
        return { ...r, marked: !!s, presentCount: s?.present ?? 0, totalCount: s?.total ?? 0 };
      }),
    };
  },

  /** The roll call sheet for one class on one date. */
  async getLecture(tx: DbTransaction, tenantId: string, actor: AuthenticatedTenantActor, slotId: string, date: string) {
    const slot = await loadSlot(tx, tenantId, slotId);
    assertCanTakeLecture(actor, slot);
    if (!slot.isActiveTimetable) {
      throw new DomainError("TIMETABLE_NOT_ACTIVE", 400, "Roll call can only be opened for classes in the active timetable.");
    }
    assertDateMatchesSlot(date, slot);
    const roster = await sectionRoster(tx, tenantId, slot.sectionId, slot.studyGroupId);
    const session = await findSession(tx, tenantId, {
      sectionId: slot.sectionId,
      date,
      periodId: slot.periodId,
      studyGroupId: slot.studyGroupId,
    });
    const records = session
      ? await tx
          .select({ studentId: lectureAttendanceRecords.studentId, status: lectureAttendanceRecords.status })
          .from(lectureAttendanceRecords)
          .where(and(eq(lectureAttendanceRecords.tenantId, tenantId), eq(lectureAttendanceRecords.sessionId, session.id)))
      : [];
    return { slot, date, roster, marked: !!session, records };
  },

  async saveLecture(
    tx: DbTransaction,
    tenantId: string,
    actor: AuthenticatedTenantActor,
    slotId: string,
    input: { date: string; records: Array<{ studentId: string; status: LectureAttendanceStatus }> }
  ) {
    const slot = await loadSlot(tx, tenantId, slotId);
    assertCanTakeLecture(actor, slot);
    if (!slot.isActiveTimetable) {
      throw new DomainError("TIMETABLE_NOT_ACTIVE", 400, "Attendance can only be taken for classes in the active timetable.");
    }
    assertDateMatchesSlot(input.date, slot);

    const roster = await sectionRoster(tx, tenantId, slot.sectionId, slot.studyGroupId);
    const rosterIds = new Set(roster.map((r) => r.studentId));
    const outside = input.records.filter((r) => !rosterIds.has(r.studentId));
    if (outside.length) {
      throw new DomainError("STUDENT_NOT_IN_CLASS", 400, `${outside.length} student(s) in this roll call are not in this class.`);
    }

    const existing = await findSession(tx, tenantId, {
      sectionId: slot.sectionId,
      date: input.date,
      periodId: slot.periodId,
      studyGroupId: slot.studyGroupId,
    });
    const [session] = existing
      ? await tx
          .update(lectureAttendanceSessions)
          .set({ takenByUserId: actor.id, subjectId: slot.subjectId, teacherUserId: slot.teacherUserId, updatedAt: new Date() })
          .where(and(eq(lectureAttendanceSessions.tenantId, tenantId), eq(lectureAttendanceSessions.id, existing.id)))
          .returning()
      : await tx
          .insert(lectureAttendanceSessions)
          .values({
            tenantId,
            attendanceDate: input.date,
            sectionId: slot.sectionId,
            studyGroupId: slot.studyGroupId,
            subjectId: slot.subjectId,
            periodId: slot.periodId,
            periodLabel: slot.periodLabel,
            startTime: slot.startTime,
            teacherUserId: slot.teacherUserId,
            takenByUserId: actor.id,
          })
          .returning();

    const dedupedRecords = [...new Map(input.records.map((r) => [r.studentId, r])).values()];
    if (dedupedRecords.length) {
      await tx
        .insert(lectureAttendanceRecords)
        .values(dedupedRecords.map((r) => ({ tenantId, sessionId: session.id, studentId: r.studentId, status: r.status })))
        .onConflictDoUpdate({
          target: [lectureAttendanceRecords.tenantId, lectureAttendanceRecords.sessionId, lectureAttendanceRecords.studentId],
          set: { status: sql`excluded.status`, updatedAt: new Date() },
        });
    }

    const absent = dedupedRecords.filter((r) => r.status === "ABSENT").length;
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "ATTENDANCE",
      action: "SUBMIT_LECTURE_ROLL_CALL",
      entityType: "LectureAttendanceSession",
      entityId: session.id,
      summary: `Marked ${slot.subjectName} attendance for ${slot.className}-${slot.sectionName} (${slot.periodLabel}, ${input.date}): ${absent} absent of ${input.records.length}.`,
    });
    return { sessionId: session.id, count: input.records.length, absent };
  },

  /** Subject-wise attendance for a section over a date range: per student, per subject. */
  async subjectReport(
    tx: DbTransaction,
    tenantId: string,
    actor: AuthenticatedTenantActor,
    input: { sectionId: string; from: string; to: string }
  ) {
    assertSectionInScope(await teacherSectionScope(tx, tenantId, actor), input.sectionId);
    const fromMs = Date.parse(`${input.from}T00:00:00Z`);
    const toMs = Date.parse(`${input.to}T00:00:00Z`);
    if (Number.isNaN(fromMs) || Number.isNaN(toMs) || fromMs > toMs) {
      throw new DomainError("INVALID_DATE_RANGE", 400, "Start date must be on or before end date.");
    }
    if ((toMs - fromMs) / 86_400_000 > 366) {
      throw new DomainError("DATE_RANGE_TOO_LARGE", 400, "Subject attendance report spans at most 366 days.");
    }
    const [section] = await tx
      .select({ id: sections.id, name: sections.name, className: classes.name })
      .from(sections)
      .innerJoin(classes, eq(sections.classId, classes.id))
      .where(and(eq(sections.tenantId, tenantId), eq(sections.id, input.sectionId)))
      .limit(1);
    if (!section) throw new DomainError("SECTION_NOT_FOUND", 404, "Section not found.");

    const rows = await tx
      .select({
        studentId: lectureAttendanceRecords.studentId,
        subjectId: lectureAttendanceSessions.subjectId,
        subjectName: subjects.name,
        status: lectureAttendanceRecords.status,
        n: sql<number>`count(*)::int`,
      })
      .from(lectureAttendanceRecords)
      .innerJoin(lectureAttendanceSessions, eq(lectureAttendanceRecords.sessionId, lectureAttendanceSessions.id))
      .innerJoin(subjects, eq(lectureAttendanceSessions.subjectId, subjects.id))
      .where(
        and(
          eq(lectureAttendanceRecords.tenantId, tenantId),
          eq(lectureAttendanceSessions.sectionId, section.id),
          gte(lectureAttendanceSessions.attendanceDate, input.from),
          lte(lectureAttendanceSessions.attendanceDate, input.to)
        )
      )
      .groupBy(lectureAttendanceRecords.studentId, lectureAttendanceSessions.subjectId, subjects.name, lectureAttendanceRecords.status);

    const lectureCounts = await tx
      .select({ subjectId: lectureAttendanceSessions.subjectId, n: sql<number>`count(*)::int` })
      .from(lectureAttendanceSessions)
      .where(
        and(
          eq(lectureAttendanceSessions.tenantId, tenantId),
          eq(lectureAttendanceSessions.sectionId, section.id),
          gte(lectureAttendanceSessions.attendanceDate, input.from),
          lte(lectureAttendanceSessions.attendanceDate, input.to)
        )
      )
      .groupBy(lectureAttendanceSessions.subjectId);

    const subjectsSeen = new Map<string, string>();
    const cells = new Map<string, { present: number; late: number; absent: number; excused: number }>();
    for (const r of rows) {
      subjectsSeen.set(r.subjectId, r.subjectName);
      const k = `${r.studentId}|${r.subjectId}`;
      const c = cells.get(k) ?? { present: 0, late: 0, absent: 0, excused: 0 };
      if (r.status === "PRESENT") c.present += r.n;
      else if (r.status === "LATE") c.late += r.n;
      else if (r.status === "ABSENT") c.absent += r.n;
      else c.excused += r.n;
      cells.set(k, c);
    }

    const roster = await sectionRoster(tx, tenantId, section.id, null);
    const subjectList = Array.from(subjectsSeen, ([id, name]) => ({
      id,
      name,
      lectures: lectureCounts.find((l) => l.subjectId === id)?.n ?? 0,
    })).sort((a, b) => a.name.localeCompare(b.name));

    return {
      section,
      from: input.from,
      to: input.to,
      subjects: subjectList,
      students: roster.map((s) => ({
        ...s,
        subjects: Object.fromEntries(
          subjectList.map((sub) => {
            const c = cells.get(`${s.studentId}|${sub.id}`) ?? { present: 0, late: 0, absent: 0, excused: 0 };
            const held = c.present + c.late + c.absent; // excused lectures don't count against the student
            return [sub.id, { ...c, held, percent: held ? Math.round(((c.present + c.late) / held) * 1000) / 10 : null }];
          })
        ),
      })),
    };
  },
};
