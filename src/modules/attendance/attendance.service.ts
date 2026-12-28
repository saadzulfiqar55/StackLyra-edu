import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import {
  attendanceRecords,
  attendanceSessions,
  type AttendanceStatus,
} from "@/db/schema/attendance";
import { schoolPreferences } from "@/db/schema/admissions";
import { academicYears, classes, enrollments, guardians, sections, studentGuardians, students } from "@/db/schema/sis";
import type { AuthenticatedTenantActor } from "@/core/auth/session";
import type { TenantRow } from "@/core/db/tenant-db";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError } from "@/core/db/http-errors";
import { isValidBillingMonth, isValidIsoDate, schoolTodayIso } from "@/core/time";
import { formatStudentName } from "@/lib/student-name";

export type AttendanceReportPeriod = "DAILY" | "WEEKLY" | "MONTHLY";

export interface AttendanceReportStudentRow {
  studentId: string;
  admissionNo: string;
  guardianPhone: string;
  rollNumber: string;
  name: string;
  classId: string;
  className: string;
  sectionId: string;
  sectionName: string;
  present: number;
  absent: number;
  late: number;
  excused: number;
  held: number;
  unmarked: number;
  percent: number | null;
  dailyStatus: AttendanceStatus | null;
  dailyRemarks: string;
  dailyMap: Record<string, AttendanceStatus>;
}

export interface AttendanceReportSectionBreakdown {
  sectionId: string;
  className: string;
  sectionName: string;
  totalStudents: number;
  sessionsHeld: number;
  present: number;
  absent: number;
  late: number;
  excused: number;
  ratePercent: number | null;
}

export interface AttendanceReportPayload {
  school: {
    name: string;
    logoUrl: string;
    address: string;
    phone: string;
  };
  period: AttendanceReportPeriod;
  fromDate: string;
  toDate: string;
  periodLabel: string;
  scopeLabel: string;
  calendarDates: string[];
  sessionDates: string[];
  summary: {
    totalStudents: number;
    sessionsHeld: number;
    present: number;
    absent: number;
    late: number;
    excused: number;
    unmarked: number;
    attendanceRatePercent: number | null;
    lowAttendanceCount: number;
  };
  sectionBreakdown: AttendanceReportSectionBreakdown[];
  students: AttendanceReportStudentRow[];
}

function addDaysIso(iso: string, delta: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

function listDatesInclusive(from: string, to: string): string[] {
  const out: string[] = [];
  let cur = from;
  for (let i = 0; i < 62 && cur <= to; i++) {
    out.push(cur);
    cur = addDaysIso(cur, 1);
  }
  return out;
}

function formatReadableDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatMonthTitle(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function computeDateRange(
  period: AttendanceReportPeriod,
  date?: string,
  month?: string
): { fromDate: string; toDate: string; periodLabel: string } {
  if (period === "MONTHLY") {
    const ym = month && isValidBillingMonth(month) ? month : schoolTodayIso().slice(0, 7);
    const [y, m] = ym.split("-").map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const fromDate = `${ym}-01`;
    const toDate = `${ym}-${String(lastDay).padStart(2, "0")}`;
    return {
      fromDate,
      toDate,
      periodLabel: `Monthly Attendance Register · ${formatMonthTitle(ym)}`,
    };
  }

  const anchor = date && isValidIsoDate(date) ? date : schoolTodayIso();

  if (period === "WEEKLY") {
    const [y, m, d] = anchor.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dow = dt.getUTCDay(); // 0=Sun..6=Sat
    const mondayOffset = dow === 0 ? -6 : 1 - dow;
    const fromDate = addDaysIso(anchor, mondayOffset);
    const toDate = addDaysIso(fromDate, 6);
    return {
      fromDate,
      toDate,
      periodLabel: `Weekly Attendance Report · ${formatReadableDate(fromDate)} – ${formatReadableDate(toDate)}`,
    };
  }

  return {
    fromDate: anchor,
    toDate: anchor,
    periodLabel: `Daily Attendance Report · ${formatReadableDate(anchor)}`,
  };
}

export const AttendanceService = {
  async getSectionAttendance(
    tx: DbTransaction,
    tenantId: string,
    sectionId: string,
    attendanceDate: string
  ) {
    const [session] = await tx
      .select()
      .from(attendanceSessions)
      .where(
        and(
          eq(attendanceSessions.tenantId, tenantId),
          eq(attendanceSessions.sectionId, sectionId),
          eq(attendanceSessions.attendanceDate, attendanceDate)
        )
      )
      .limit(1);

    if (!session) {
      return { session: null, records: [] };
    }

    const records = await tx
      .select()
      .from(attendanceRecords)
      .where(
        and(
          eq(attendanceRecords.tenantId, tenantId),
          eq(attendanceRecords.sessionId, session.id)
        )
      );

    return { session, records };
  },

  async submitSectionAttendance(
    tx: DbTransaction,
    tenantId: string,
    input: {
      sectionId: string;
      attendanceDate: string;
      records: Array<{
        studentId: string;
        status: AttendanceStatus;
        remarks?: string;
      }>;
    },
    actor: AuthenticatedTenantActor
  ) {
    const [section] = await tx
      .select()
      .from(sections)
      .where(
        and(eq(sections.tenantId, tenantId), eq(sections.id, input.sectionId))
      )
      .limit(1);

    if (!section) {
      throw new DomainError("SECTION_NOT_FOUND", 404, "Section not found.");
    }

    // Every student in the roll call must be enrolled in this section of this tenant.
    const requestedIds = Array.from(new Set(input.records.map((r) => r.studentId)));
    const enrolled = await tx
      .select({ studentId: enrollments.studentId })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.tenantId, tenantId),
          eq(enrollments.sectionId, section.id),
          eq(enrollments.status, "ENROLLED"),
          inArray(enrollments.studentId, requestedIds)
        )
      );
    const enrolledSet = new Set(enrolled.map((e) => e.studentId));
    const notEnrolled = requestedIds.filter((id) => !enrolledSet.has(id));
    if (notEnrolled.length > 0) {
      throw new DomainError(
        "STUDENT_NOT_IN_SECTION",
        400,
        `${notEnrolled.length} student(s) in this roll call are not enrolled in the selected section.`
      );
    }

    const sessionRes = await tx.execute<{ id: string }>(sql`
      INSERT INTO attendance_sessions (tenant_id, campus_id, section_id, attendance_date, taken_by_user_id)
      VALUES (${tenantId}, ${section.campusId}, ${section.id}, ${input.attendanceDate}, ${actor.id})
      ON CONFLICT (tenant_id, section_id, attendance_date)
      DO UPDATE SET taken_by_user_id = EXCLUDED.taken_by_user_id, updated_at = now()
      RETURNING id
    `);

    const sessionId = sessionRes.rows[0]?.id;
    if (!sessionId) {
      throw new Error("Failed to upsert attendance session.");
    }

    // Deduplicate by studentId before multi-row upsert (PostgreSQL rejects duplicate keys in one ON CONFLICT statement).
    const dedupedRecords = Array.from(
      new Map(input.records.map((r) => [r.studentId, r])).values()
    );

    await tx
      .insert(attendanceRecords)
      .values(
        dedupedRecords.map((rec) => ({
          tenantId,
          sessionId,
          studentId: rec.studentId,
          status: rec.status,
          remarks: rec.remarks?.trim() || "",
          clientUpdatedAt: new Date(),
        }))
      )
      .onConflictDoUpdate({
        target: [
          attendanceRecords.tenantId,
          attendanceRecords.sessionId,
          attendanceRecords.studentId,
        ],
        set: {
          status: sql`excluded.status`,
          remarks: sql`excluded.remarks`,
          clientUpdatedAt: sql`now()`,
        },
      });

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "ATTENDANCE",
      action: "SUBMIT_ROLL_CALL",
      entityType: "AttendanceSession",
      entityId: sessionId,
      summary: `Marked attendance for ${input.records.length} students on ${input.attendanceDate}.`,
    });

    return {
      sessionId,
      sectionId: section.id,
      attendanceDate: input.attendanceDate,
      count: input.records.length,
    };
  },

  /**
   * Generates a complete Daily, Weekly, or Monthly attendance report for a section
   * or across all permitted sections (respecting teacher section scope).
   */
  async getAttendanceReport(
    tx: DbTransaction,
    tenant: TenantRow,
    input: {
      period: AttendanceReportPeriod;
      date?: string;
      month?: string;
      sectionId?: string | null;
      sectionScope: Set<string> | null;
      includeSensitive?: boolean;
    }
  ): Promise<AttendanceReportPayload> {
    const tenantId = tenant.id;
    const { fromDate, toDate, periodLabel } = computeDateRange(
      input.period,
      input.date,
      input.month
    );
    const calendarDates = listDatesInclusive(fromDate, toDate);

    // School branding for PDF header
    const [pref] = await tx
      .select({
        useCustomBranding: schoolPreferences.useCustomBranding,
        brandName: schoolPreferences.brandName,
        brandLogoUrl: schoolPreferences.brandLogoUrl,
      })
      .from(schoolPreferences)
      .where(eq(schoolPreferences.tenantId, tenantId))
      .limit(1);

    const school = {
      name:
        pref?.useCustomBranding && pref.brandName?.trim()
          ? pref.brandName.trim()
          : tenant.name,
      logoUrl:
        pref?.useCustomBranding && pref.brandLogoUrl?.trim()
          ? pref.brandLogoUrl.trim()
          : "",
      address: tenant.settings?.address || "",
      phone: tenant.settings?.phone || "",
    };

    // Load classes & sections
    const classRows = await tx
      .select()
      .from(classes)
      .where(eq(classes.tenantId, tenantId))
      .orderBy(asc(classes.displayOrder), asc(classes.name));
    const classMap = new Map(classRows.map((c) => [c.id, c]));

    const allSections = await tx
      .select()
      .from(sections)
      .where(eq(sections.tenantId, tenantId))
      .orderBy(asc(sections.name));

    const permittedSections = allSections
      .filter((sec) => {
        if (input.sectionScope && !input.sectionScope.has(sec.id)) return false;
        if (input.sectionId && sec.id !== input.sectionId) return false;
        return true;
      })
      .sort((a, b) => {
        const ca = classMap.get(a.classId);
        const cb = classMap.get(b.classId);
        const orderDiff = (ca?.displayOrder ?? 999) - (cb?.displayOrder ?? 999);
        if (orderDiff !== 0) return orderDiff;
        const nameDiff = (ca?.name ?? "").localeCompare(cb?.name ?? "");
        if (nameDiff !== 0) return nameDiff;
        return a.name.localeCompare(b.name);
      });

    if (input.sectionId && permittedSections.length === 0) {
      throw new DomainError("SECTION_NOT_FOUND", 404, "Section not found.");
    }

    const scopeLabel =
      input.sectionId && permittedSections[0]
        ? `${classMap.get(permittedSections[0].classId)?.name ?? "Class"} · Section ${permittedSections[0].name}`
        : input.sectionScope
        ? `Assigned Sections (${permittedSections.length})`
        : `All Classes & Sections (${permittedSections.length})`;

    const targetSectionIds = permittedSections.map((s) => s.id);
    if (targetSectionIds.length === 0) {
      return {
        school,
        period: input.period,
        fromDate,
        toDate,
        periodLabel,
        scopeLabel,
        calendarDates,
        sessionDates: [],
        summary: {
          totalStudents: 0,
          sessionsHeld: 0,
          present: 0,
          absent: 0,
          late: 0,
          excused: 0,
          unmarked: 0,
          attendanceRatePercent: null,
          lowAttendanceCount: 0,
        },
        sectionBreakdown: [],
        students: [],
      };
    }

    // Resolve current academic year so multi-year schools always report active-year sections
    const [currentYear] = await tx
      .select({ id: academicYears.id })
      .from(academicYears)
      .where(eq(academicYears.tenantId, tenantId))
      .orderBy(desc(academicYears.isCurrent), desc(academicYears.startDate))
      .limit(1);

    // Load active enrolled students in the target sections
    const enrollmentFilters = [
      eq(enrollments.tenantId, tenantId),
      eq(students.tenantId, tenantId),
      eq(students.status, "ACTIVE"),
      eq(enrollments.status, "ENROLLED"),
      inArray(enrollments.sectionId, targetSectionIds),
    ];
    if (currentYear) {
      enrollmentFilters.push(eq(enrollments.academicYearId, currentYear.id));
    }

    const enrolledRows = await tx
      .select({
        studentId: students.id,
        admissionNo: students.admissionNo,
        firstName: students.firstName,
        lastName: students.lastName,
        rollNumber: enrollments.rollNumber,
        classId: enrollments.classId,
        sectionId: enrollments.sectionId,
      })
      .from(enrollments)
      .innerJoin(students, eq(enrollments.studentId, students.id))
      .where(and(...enrollmentFilters))
      .orderBy(desc(enrollments.createdAt));

    // Deduplicate in case a student has multiple enrollment rows across academic years
    const studentByKey = new Map<string, (typeof enrolledRows)[number]>();
    for (const r of enrolledRows) {
      if (!studentByKey.has(r.studentId)) {
        studentByKey.set(r.studentId, r);
      }
    }

    const sectionOrder = new Map(permittedSections.map((s, idx) => [s.id, idx]));
    const sectionMap = new Map(permittedSections.map((s) => [s.id, s]));

    const sortedStudents = Array.from(studentByKey.values()).sort((a, b) => {
      const sDiff = (sectionOrder.get(a.sectionId) ?? 999) - (sectionOrder.get(b.sectionId) ?? 999);
      if (sDiff !== 0) return sDiff;
      return a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true });
    });

    // Load primary guardian contact number only for roles permitted to view parent PII.
    const studentIds = sortedStudents.map((s) => s.studentId);
    const guardianPhoneByStudent = new Map<string, string>();
    if (input.includeSensitive && studentIds.length > 0) {
      const guardianLinks = await tx
        .select({
          studentId: studentGuardians.studentId,
          phone: guardians.phone,
          whatsappPhone: guardians.whatsappPhone,
        })
        .from(studentGuardians)
        .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
        .where(
          and(
            eq(studentGuardians.tenantId, tenantId),
            eq(guardians.tenantId, tenantId),
            inArray(studentGuardians.studentId, studentIds)
          )
        )
        .orderBy(desc(studentGuardians.isPrimary));

      for (const link of guardianLinks) {
        if (!guardianPhoneByStudent.has(link.studentId)) {
          const phone = link.phone?.trim() || link.whatsappPhone?.trim() || "";
          if (phone) guardianPhoneByStudent.set(link.studentId, phone);
        }
      }
    }

    // Load sessions & records in [fromDate, toDate]
    const sessionRows = await tx
      .select()
      .from(attendanceSessions)
      .where(
        and(
          eq(attendanceSessions.tenantId, tenantId),
          inArray(attendanceSessions.sectionId, targetSectionIds),
          gte(attendanceSessions.attendanceDate, fromDate),
          lte(attendanceSessions.attendanceDate, toDate)
        )
      )
      .orderBy(asc(attendanceSessions.attendanceDate));

    const sessionIds = sessionRows.map((s) => s.id);
    const recordRows = sessionIds.length
      ? await tx
          .select()
          .from(attendanceRecords)
          .where(
            and(
              eq(attendanceRecords.tenantId, tenantId),
              inArray(attendanceRecords.sessionId, sessionIds)
            )
          )
      : [];

    const sessionById = new Map(sessionRows.map((s) => [s.id, s]));
    const sessionDatesBySection = new Map<string, Set<string>>();
    const allSessionDatesSet = new Set<string>();
    for (const sess of sessionRows) {
      allSessionDatesSet.add(sess.attendanceDate);
      const set = sessionDatesBySection.get(sess.sectionId) ?? new Set<string>();
      set.add(sess.attendanceDate);
      sessionDatesBySection.set(sess.sectionId, set);
    }

    // Index records by studentId -> date -> { status, remarks }
    const recByStudent = new Map<
      string,
      Map<string, { status: AttendanceStatus; remarks: string }>
    >();
    for (const rec of recordRows) {
      const sess = sessionById.get(rec.sessionId);
      if (!sess) continue;
      let byDate = recByStudent.get(rec.studentId);
      if (!byDate) {
        byDate = new Map();
        recByStudent.set(rec.studentId, byDate);
      }
      byDate.set(sess.attendanceDate, {
        status: rec.status,
        remarks: rec.remarks || "",
      });
    }

    // Build student rows & section aggregates
    const secAgg = new Map<string, AttendanceReportSectionBreakdown>();
    for (const sec of permittedSections) {
      secAgg.set(sec.id, {
        sectionId: sec.id,
        className: classMap.get(sec.classId)?.name ?? "Class",
        sectionName: sec.name,
        totalStudents: 0,
        sessionsHeld: sessionDatesBySection.get(sec.id)?.size ?? 0,
        present: 0,
        absent: 0,
        late: 0,
        excused: 0,
        ratePercent: null,
      });
    }

    let totalPresent = 0;
    let totalAbsent = 0;
    let totalLate = 0;
    let totalExcused = 0;
    let totalUnmarked = 0;
    let lowAttendanceCount = 0;

    const studentRows: AttendanceReportStudentRow[] = sortedStudents.map((st) => {
      const sec = sectionMap.get(st.sectionId);
      const clsName = classMap.get(st.classId)?.name ?? "Class";
      const secName = sec?.name ?? "";
      const byDate = recByStudent.get(st.studentId);
      const secDates = sessionDatesBySection.get(st.sectionId);
      const heldForSection = secDates?.size ?? 0;

      let present = 0;
      let absent = 0;
      let late = 0;
      let excused = 0;
      const dailyMap: Record<string, AttendanceStatus> = {};

      if (byDate) {
        for (const [d, entry] of byDate.entries()) {
          dailyMap[d] = entry.status;
          if (entry.status === "PRESENT") present++;
          else if (entry.status === "ABSENT") absent++;
          else if (entry.status === "LATE") late++;
          else if (entry.status === "EXCUSED") excused++;
        }
      }

      const marked = present + absent + late + excused;
      const unmarked = Math.max(0, heldForSection - marked);
      const countable = present + absent + late;
      const percent = countable > 0 ? Math.round(((present + late) / countable) * 100) : null;
      if (percent !== null && percent < 75) lowAttendanceCount++;

      totalPresent += present;
      totalAbsent += absent;
      totalLate += late;
      totalExcused += excused;
      totalUnmarked += unmarked;

      const agg = secAgg.get(st.sectionId);
      if (agg) {
        agg.totalStudents += 1;
        agg.present += present;
        agg.absent += absent;
        agg.late += late;
        agg.excused += excused;
      }

      const singleDayEntry = input.period === "DAILY" ? byDate?.get(fromDate) : undefined;

      return {
        studentId: st.studentId,
        admissionNo: st.admissionNo,
        guardianPhone: guardianPhoneByStudent.get(st.studentId) ?? "",
        rollNumber: st.rollNumber,
        name: formatStudentName(st.firstName, st.lastName),
        classId: st.classId,
        className: clsName,
        sectionId: st.sectionId,
        sectionName: secName,
        present,
        absent,
        late,
        excused,
        held: heldForSection,
        unmarked,
        percent,
        dailyStatus: singleDayEntry?.status ?? null,
        dailyRemarks: singleDayEntry?.remarks ?? "",
        dailyMap,
      };
    });

    const sectionBreakdown = Array.from(secAgg.values()).map((s) => {
      const countable = s.present + s.absent + s.late;
      return {
        ...s,
        ratePercent: countable > 0 ? Math.round(((s.present + s.late) / countable) * 100) : null,
      };
    });

    const overallCountable = totalPresent + totalAbsent + totalLate;
    const attendanceRatePercent =
      overallCountable > 0
        ? Math.round(((totalPresent + totalLate) / overallCountable) * 100)
        : null;

    return {
      school,
      period: input.period,
      fromDate,
      toDate,
      periodLabel,
      scopeLabel,
      calendarDates,
      sessionDates: Array.from(allSessionDatesSet).sort(),
      summary: {
        totalStudents: studentRows.length,
        sessionsHeld: sessionRows.length,
        present: totalPresent,
        absent: totalAbsent,
        late: totalLate,
        excused: totalExcused,
        unmarked: totalUnmarked,
        attendanceRatePercent,
        lowAttendanceCount,
      },
      sectionBreakdown,
      students: studentRows,
    };
  },
};
