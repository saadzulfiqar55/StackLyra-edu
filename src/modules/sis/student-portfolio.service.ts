import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import type { AuthenticatedTenantActor } from "@/core/auth/session";
import { hasTenantPermission } from "@/core/auth/permissions";
import type { TenantRow } from "@/core/db/tenant-db";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError } from "@/core/db/http-errors";
import { formatStudentName } from "@/lib/student-name";
import {
  academicYears,
  classes,
  enrollments,
  guardians,
  sections,
  studentGuardians,
  students,
  studyGroups,
} from "@/db/schema/sis";
import {
  examMarks,
  examPapers,
  examResultRemarks,
  examTerms,
  gradeBands,
  subjects,
} from "@/db/schema/academics";
import {
  attendanceRecords,
  attendanceSessions,
  type AttendanceStatus,
} from "@/db/schema/attendance";
import {
  lectureAttendanceRecords,
  lectureAttendanceSessions,
} from "@/db/schema/timetable";
import {
  certificatesIssued,
  customFieldDefs,
  schoolPreferences,
  studentWalletEntries,
} from "@/db/schema/admissions";
import { feeChallanLines, feeChallans, feeHeads } from "@/db/schema/finance";
import {
  studentActivities,
  studentPtmReports,
  type StudentActivityCategory,
  type StudentActivityLevel,
} from "@/db/schema/portfolio";

export interface StudentPtmRecord {
  id: string;
  meetingDate: string;
  termLabel: string;
  attendedBy: string;
  teacherName: string;
  academicSummary: string;
  strengths: string;
  areasOfImprovement: string;
  actionItems: string;
  parentFeedback: string;
  followUpDate: string | null;
  createdAt: string;
}

export interface StudentActivityRecord {
  id: string;
  category: StudentActivityCategory;
  title: string;
  roleOrPosition: string;
  level: StudentActivityLevel;
  performanceRating: string;
  activityDate: string | null;
  seasonOrTerm: string;
  coachOrMentor: string;
  remarks: string;
  createdAt: string;
}

export interface StudentExamTermSummary {
  termId: string;
  termName: string;
  startDate: string | null;
  endDate: string | null;
  status: string;
  obtainedMarks: number;
  totalMarks: number;
  percent: number;
  grade: string;
  gradeRemark: string;
  resultStatus: "PASS" | "FAIL" | "INCOMPLETE";
  teacherRemarks: string;
  principalRemarks: string;
  subjects: Array<{
    paperId: string;
    subjectName: string;
    obtained: number | null;
    totalMarks: number;
    passMarks: number;
    isAbsent: boolean;
    percent: number | null;
    grade: string | null;
    passed: boolean | null;
    remarks: string;
  }>;
}

export interface Student360Profile {
  school: {
    name: string;
    logoUrl: string;
    address: string;
    phone: string;
  };
  student: {
    id: string;
    admissionNo: string;
    firstName: string;
    lastName: string;
    fullName: string;
    dateOfBirth: string | null;
    gender: "MALE" | "FEMALE" | "OTHER" | null;
    bloodGroup: string;
    bFormNo: string;
    photoUrl: string;
    status: string;
    admissionDate: string;
    leavingDate: string | null;
    leavingReason: string | null;
    classId: string | null;
    className: string;
    sectionId: string | null;
    sectionName: string;
    rollNumber: string;
    studyGroupName: string;
    academicYearName: string;
    customFields: Array<{ id: string; label: string; value: string }>;
  };
  guardians: Array<{
    id: string;
    fullName: string;
    relationship: string;
    phone: string;
    whatsappPhone: string;
    email: string;
    address: string;
    familyCode: string;
    isPrimary: boolean;
  }>;
  academics: {
    overallAveragePercent: number | null;
    bestPercent: number | null;
    latestGrade: string | null;
    totalTerms: number;
    passedTerms: number;
    terms: StudentExamTermSummary[];
  };
  attendance: {
    daily: {
      totalHeld: number;
      present: number;
      absent: number;
      late: number;
      excused: number;
      ratePercent: number | null;
      monthlyTrend: Array<{
        month: string;
        present: number;
        absent: number;
        late: number;
        excused: number;
        held: number;
        percent: number | null;
      }>;
      recentRecords: Array<{
        date: string;
        status: AttendanceStatus;
        remarks: string;
      }>;
    };
    subjects: Array<{
      subjectId: string;
      subjectName: string;
      held: number;
      present: number;
      late: number;
      absent: number;
      excused: number;
      percent: number | null;
    }>;
  };
  ptmReports: StudentPtmRecord[];
  activities: {
    sports: StudentActivityRecord[];
    extracurricular: StudentActivityRecord[];
    achievements: StudentActivityRecord[];
    conduct: StudentActivityRecord[];
  };
  certificates: Array<{
    id: string;
    certificateNo: string;
    title: string;
    issuedAt: string;
  }>;
  fees: {
    totalBilledMinor: number;
    totalPaidMinor: number;
    totalBalanceMinor: number;
    advanceMinor: number;
    depositHeldMinor: number;
    openChallansCount: number;
    recentChallans: Array<{
      id: string;
      challanNo: string;
      billingMonth: string;
      dueDate: string;
      netPayableMinor: number;
      paidMinor: number;
      balanceMinor: number;
      status: string;
    }>;
  } | null;
  permissions: {
    canManagePortfolio: boolean;
    canViewFees: boolean;
  };
}

interface Band {
  label: string;
  minPercent: number;
  remark: string;
  isFail: boolean;
}

const FALLBACK_BANDS: Band[] = [
  { label: "A+", minPercent: 90, remark: "Outstanding", isFail: false },
  { label: "A", minPercent: 80, remark: "Excellent", isFail: false },
  { label: "B", minPercent: 70, remark: "Very Good", isFail: false },
  { label: "C", minPercent: 60, remark: "Good", isFail: false },
  { label: "D", minPercent: 50, remark: "Fair", isFail: false },
  { label: "E", minPercent: 33, remark: "Needs Improvement", isFail: false },
  { label: "F", minPercent: 0, remark: "Fail", isFail: true },
];

function matchGrade(percent: number, bands: Band[]): Band {
  const sorted = [...bands].sort((a, b) => b.minPercent - a.minPercent);
  return (
    sorted.find((b) => percent >= b.minPercent) ??
    sorted[sorted.length - 1] ?? { label: "-", minPercent: 0, remark: "", isFail: false }
  );
}

export function canManageStudentPortfolio(role: AuthenticatedTenantActor["role"]): boolean {
  return role === "TENANT_OWNER" || role === "PRINCIPAL" || role === "TEACHER";
}

async function loadStudentAndVerifyScope(
  tx: DbTransaction,
  tenantId: string,
  studentId: string,
  sectionScope: Set<string> | null
) {
  const [student] = await tx
    .select()
    .from(students)
    .where(and(eq(students.tenantId, tenantId), eq(students.id, studentId)))
    .limit(1);

  if (!student) {
    throw new DomainError("STUDENT_NOT_FOUND", 404, "Student not found.");
  }

  const enrollmentRows = await tx
    .select({
      id: enrollments.id,
      academicYearId: enrollments.academicYearId,
      classId: enrollments.classId,
      sectionId: enrollments.sectionId,
      rollNumber: enrollments.rollNumber,
      studyGroupId: enrollments.studyGroupId,
      status: enrollments.status,
      createdAt: enrollments.createdAt,
      isCurrentYear: academicYears.isCurrent,
      academicYearName: academicYears.name,
    })
    .from(enrollments)
    .leftJoin(academicYears, eq(enrollments.academicYearId, academicYears.id))
    .where(and(eq(enrollments.tenantId, tenantId), eq(enrollments.studentId, studentId)))
    .orderBy(desc(academicYears.isCurrent), desc(enrollments.createdAt));

  const activeEnrollment =
    enrollmentRows.find((e) => e.status === "ENROLLED" && e.isCurrentYear) ??
    enrollmentRows.find((e) => e.status === "ENROLLED") ??
    enrollmentRows[0] ??
    null;

  if (sectionScope) {
    if (!activeEnrollment || !sectionScope.has(activeEnrollment.sectionId)) {
      throw new DomainError(
        "SECTION_NOT_ASSIGNED",
        403,
        "You can only view or update students in sections assigned to you."
      );
    }
  }

  return { student, activeEnrollment };
}

export interface UpsertPtmInput {
  meetingDate: string;
  termLabel?: string;
  attendedBy: string;
  teacherName?: string;
  academicSummary?: string;
  strengths?: string;
  areasOfImprovement?: string;
  actionItems?: string;
  parentFeedback?: string;
  followUpDate?: string | null;
}

export interface UpsertActivityInput {
  category: StudentActivityCategory;
  title: string;
  roleOrPosition?: string;
  level?: StudentActivityLevel;
  performanceRating?: string;
  activityDate?: string | null;
  seasonOrTerm?: string;
  coachOrMentor?: string;
  remarks?: string;
}

export const StudentPortfolioService = {
  /**
   * Returns one canonical, complete Student 360° Portfolio object aggregating
   * profile, guardians, multi-term grades, daily & subject attendance, PTM reports,
   * sports, extracurriculars, achievements, conduct, certificates, and permission-gated fees.
   */
  async getStudent360Profile(
    tx: DbTransaction,
    tenant: TenantRow,
    studentId: string,
    actor: AuthenticatedTenantActor,
    sectionScope: Set<string> | null
  ): Promise<Student360Profile> {
    const tenantId = tenant.id;
    const { student, activeEnrollment } = await loadStudentAndVerifyScope(
      tx,
      tenantId,
      studentId,
      sectionScope
    );

    const includeSensitive = hasTenantPermission(actor.role, "sis:students:write");
    const canViewFees = hasTenantPermission(actor.role, "fees:challan:view");
    const canManage = canManageStudentPortfolio(actor.role);

    const prefRows = await tx
      .select({
        useCustomBranding: schoolPreferences.useCustomBranding,
        brandName: schoolPreferences.brandName,
        brandLogoUrl: schoolPreferences.brandLogoUrl,
      })
      .from(schoolPreferences)
      .where(eq(schoolPreferences.tenantId, tenantId))
      .limit(1);

    const enrollmentMetaRows = activeEnrollment
      ? await tx
          .select({
            className: classes.name,
            sectionName: sections.name,
            studyGroupName: studyGroups.name,
          })
          .from(enrollments)
          .leftJoin(classes, eq(enrollments.classId, classes.id))
          .leftJoin(sections, eq(enrollments.sectionId, sections.id))
          .leftJoin(studyGroups, eq(enrollments.studyGroupId, studyGroups.id))
          .where(
            and(
              eq(enrollments.tenantId, tenantId),
              eq(enrollments.id, activeEnrollment.id)
            )
          )
          .limit(1)
      : [];

    const guardianRows = await tx
      .select({
        id: guardians.id,
        fullName: guardians.fullName,
        phone: guardians.phone,
        whatsappPhone: guardians.whatsappPhone,
        email: guardians.email,
        address: guardians.address,
        familyCode: guardians.familyCode,
        relationship: studentGuardians.relationship,
        isPrimary: studentGuardians.isPrimary,
      })
      .from(studentGuardians)
      .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
      .where(
        and(
          eq(studentGuardians.tenantId, tenantId),
          eq(studentGuardians.studentId, studentId)
        )
      )
      .orderBy(desc(studentGuardians.isPrimary));

    const customDefs = await tx
      .select({ id: customFieldDefs.id, label: customFieldDefs.label })
      .from(customFieldDefs)
      .where(and(eq(customFieldDefs.tenantId, tenantId), eq(customFieldDefs.isActive, true)))
      .orderBy(asc(customFieldDefs.displayOrder));

    const termRows = await tx
      .select()
      .from(examTerms)
      .where(eq(examTerms.tenantId, tenantId))
      .orderBy(desc(examTerms.startDate), desc(examTerms.createdAt));

    const markRows = await tx
      .select({
        paperId: examMarks.paperId,
        obtainedMarks: examMarks.obtainedMarks,
        isAbsent: examMarks.isAbsent,
        remarks: examMarks.remarks,
        termId: examPapers.termId,
        totalMarks: examPapers.totalMarks,
        passMarks: examPapers.passMarks,
        subjectName: subjects.name,
      })
      .from(examMarks)
      .innerJoin(examPapers, eq(examMarks.paperId, examPapers.id))
      .innerJoin(subjects, eq(examPapers.subjectId, subjects.id))
      .where(and(eq(examMarks.tenantId, tenantId), eq(examMarks.studentId, studentId)));

    const remarkRows = await tx
      .select()
      .from(examResultRemarks)
      .where(
        and(eq(examResultRemarks.tenantId, tenantId), eq(examResultRemarks.studentId, studentId))
      );

    const bandRows = await tx
      .select()
      .from(gradeBands)
      .where(eq(gradeBands.tenantId, tenantId))
      .orderBy(desc(gradeBands.minPercent));

    const dailyAttRows = await tx
      .select({
        date: attendanceSessions.attendanceDate,
        status: attendanceRecords.status,
        remarks: attendanceRecords.remarks,
      })
      .from(attendanceRecords)
      .innerJoin(attendanceSessions, eq(attendanceRecords.sessionId, attendanceSessions.id))
      .where(
        and(eq(attendanceRecords.tenantId, tenantId), eq(attendanceRecords.studentId, studentId))
      )
      .orderBy(desc(attendanceSessions.attendanceDate));

    const lectureAttRows = await tx
      .select({
        subjectId: lectureAttendanceSessions.subjectId,
        subjectName: subjects.name,
        status: lectureAttendanceRecords.status,
      })
      .from(lectureAttendanceRecords)
      .innerJoin(
        lectureAttendanceSessions,
        eq(lectureAttendanceRecords.sessionId, lectureAttendanceSessions.id)
      )
      .innerJoin(subjects, eq(lectureAttendanceSessions.subjectId, subjects.id))
      .where(
        and(
          eq(lectureAttendanceRecords.tenantId, tenantId),
          eq(lectureAttendanceRecords.studentId, studentId)
        )
      );

    const ptmRows = await tx
      .select()
      .from(studentPtmReports)
      .where(
        and(eq(studentPtmReports.tenantId, tenantId), eq(studentPtmReports.studentId, studentId))
      )
      .orderBy(desc(studentPtmReports.meetingDate), desc(studentPtmReports.createdAt));

    const activityRows = await tx
      .select()
      .from(studentActivities)
      .where(
        and(eq(studentActivities.tenantId, tenantId), eq(studentActivities.studentId, studentId))
      )
      .orderBy(desc(studentActivities.activityDate), desc(studentActivities.createdAt));

    const certRows = await tx
      .select({
        id: certificatesIssued.id,
        certificateNo: certificatesIssued.certificateNo,
        title: certificatesIssued.title,
        issuedAt: certificatesIssued.issuedAt,
      })
      .from(certificatesIssued)
      .where(
        and(
          eq(certificatesIssued.tenantId, tenantId),
          eq(certificatesIssued.studentId, studentId)
        )
      )
      .orderBy(desc(certificatesIssued.issuedAt));

    const challanRows = canViewFees
      ? await tx
          .select()
          .from(feeChallans)
          .where(and(eq(feeChallans.tenantId, tenantId), eq(feeChallans.studentId, studentId)))
          .orderBy(desc(feeChallans.billingMonth), desc(feeChallans.createdAt))
      : [];

    const walletRows = canViewFees
      ? await tx
          .select()
          .from(studentWalletEntries)
          .where(
            and(
              eq(studentWalletEntries.tenantId, tenantId),
              eq(studentWalletEntries.studentId, studentId)
            )
          )
      : [];

    const depositPaidRows = canViewFees
      ? await tx
          .select({
            total: sql<number>`COALESCE(SUM(${feeChallanLines.netMinor}), 0)::bigint`,
          })
          .from(feeChallanLines)
          .innerJoin(feeChallans, eq(feeChallanLines.challanId, feeChallans.id))
          .innerJoin(feeHeads, eq(feeChallanLines.feeHeadId, feeHeads.id))
          .where(
            and(
              eq(feeChallanLines.tenantId, tenantId),
              eq(feeChallans.studentId, studentId),
              eq(feeChallans.status, "PAID"),
              eq(feeHeads.code, "SECURITY")
            )
          )
      : [];

    const enrollmentMeta = enrollmentMetaRows[0];

    const pref = prefRows[0];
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

    // Grade bands
    const bands: Band[] =
      bandRows.length > 0
        ? bandRows.map((b) => ({
            label: b.label,
            minPercent: Number(b.minPercent),
            remark: b.remark,
            isFail: b.isFail,
          }))
        : FALLBACK_BANDS;

    // Group marks by termId
    const marksByTerm = new Map<string, typeof markRows>();
    for (const m of markRows) {
      const arr = marksByTerm.get(m.termId) ?? [];
      arr.push(m);
      marksByTerm.set(m.termId, arr);
    }
    const remarkByTerm = new Map(remarkRows.map((r) => [r.termId, r]));

    // Also fetch total papers configured for the student's class in terms where marks exist
    const termsWithActivity = termRows.filter(
      (t) => marksByTerm.has(t.id) || remarkByTerm.has(t.id)
    );
    const termIds = termsWithActivity.map((t) => t.id);
    const classPaperCounts = new Map<string, number>();
    if (termIds.length > 0 && activeEnrollment) {
      const allPapers = await tx
        .select({
          termId: examPapers.termId,
          studyGroupId: examPapers.studyGroupId,
        })
        .from(examPapers)
        .where(
          and(
            eq(examPapers.tenantId, tenantId),
            eq(examPapers.classId, activeEnrollment.classId),
            inArray(examPapers.termId, termIds)
          )
        );
      for (const p of allPapers) {
        if (!p.studyGroupId || p.studyGroupId === activeEnrollment.studyGroupId) {
          classPaperCounts.set(p.termId, (classPaperCounts.get(p.termId) ?? 0) + 1);
        }
      }
    }

    const examTermSummaries: StudentExamTermSummary[] = termsWithActivity.map((t) => {
      const tMarks = marksByTerm.get(t.id) ?? [];
      const rem = remarkByTerm.get(t.id);
      let obtainedMarks = 0;
      let totalMarks = 0;
      let failedCount = 0;

      const subjectList = tMarks
        .sort((a, b) => a.subjectName.localeCompare(b.subjectName))
        .map((m) => {
          const tot = Number(m.totalMarks);
          const pass = Number(m.passMarks);
          const obt = m.isAbsent || m.obtainedMarks === null ? null : Number(m.obtainedMarks);
          totalMarks += tot;
          if (obt !== null) obtainedMarks += obt;
          const pct = tot > 0 && obt !== null ? Math.round((obt / tot) * 1000) / 10 : m.isAbsent ? 0 : null;
          const passed = m.isAbsent ? false : obt !== null ? obt >= pass : null;
          if (passed === false) failedCount++;
          const gb = pct !== null ? matchGrade(pct, bands) : null;
          return {
            paperId: m.paperId,
            subjectName: m.subjectName,
            obtained: obt,
            totalMarks: tot,
            passMarks: pass,
            isAbsent: m.isAbsent,
            percent: pct,
            grade: m.isAbsent ? "ABS" : gb?.label ?? null,
            passed,
            remarks: m.remarks || "",
          };
        });

      const pct = totalMarks > 0 ? Math.round((obtainedMarks / totalMarks) * 1000) / 10 : 0;
      const gb = matchGrade(pct, bands);
      const expectedPapers = classPaperCounts.get(t.id) ?? subjectList.length;
      const complete = subjectList.length > 0 && subjectList.length >= expectedPapers;
      const resultStatus: "PASS" | "FAIL" | "INCOMPLETE" = !complete
        ? "INCOMPLETE"
        : failedCount > 0 || gb.isFail
        ? "FAIL"
        : "PASS";

      return {
        termId: t.id,
        termName: t.name,
        startDate: t.startDate,
        endDate: t.endDate,
        status: t.status,
        obtainedMarks,
        totalMarks,
        percent: pct,
        grade: gb.label,
        gradeRemark: gb.remark,
        resultStatus,
        teacherRemarks: rem?.teacherRemarks ?? "",
        principalRemarks: rem?.principalRemarks ?? "",
        subjects: subjectList,
      };
    });

    const scoredTerms = examTermSummaries.filter((t) => t.totalMarks > 0);
    const overallAveragePercent =
      scoredTerms.length > 0
        ? Math.round(
            (scoredTerms.reduce((s, t) => s + t.percent, 0) / scoredTerms.length) * 10
          ) / 10
        : null;
    const bestPercent =
      scoredTerms.length > 0 ? Math.max(...scoredTerms.map((t) => t.percent)) : null;

    // Daily attendance aggregation + monthly trend
    let dPresent = 0;
    let dAbsent = 0;
    let dLate = 0;
    let dExcused = 0;
    const monthBuckets = new Map<
      string,
      { present: number; absent: number; late: number; excused: number }
    >();

    for (const r of dailyAttRows) {
      if (r.status === "PRESENT") dPresent++;
      else if (r.status === "ABSENT") dAbsent++;
      else if (r.status === "LATE") dLate++;
      else if (r.status === "EXCUSED") dExcused++;

      const ym = r.date.slice(0, 7);
      const b = monthBuckets.get(ym) ?? { present: 0, absent: 0, late: 0, excused: 0 };
      if (r.status === "PRESENT") b.present++;
      else if (r.status === "ABSENT") b.absent++;
      else if (r.status === "LATE") b.late++;
      else if (r.status === "EXCUSED") b.excused++;
      monthBuckets.set(ym, b);
    }

    const dailyCountable = dPresent + dAbsent + dLate;
    const dailyRatePercent =
      dailyCountable > 0 ? Math.round(((dPresent + dLate) / dailyCountable) * 100) : null;

    const monthlyTrend = Array.from(monthBuckets.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .slice(0, 12)
      .map(([month, b]) => {
        const held = b.present + b.absent + b.late + b.excused;
        const c = b.present + b.absent + b.late;
        return {
          month,
          ...b,
          held,
          percent: c > 0 ? Math.round(((b.present + b.late) / c) * 100) : null,
        };
      });

    // Subject-wise lecture attendance aggregation
    const subjAttMap = new Map<
      string,
      { subjectId: string; subjectName: string; present: number; late: number; absent: number; excused: number }
    >();
    for (const lr of lectureAttRows) {
      const cur = subjAttMap.get(lr.subjectId) ?? {
        subjectId: lr.subjectId,
        subjectName: lr.subjectName,
        present: 0,
        late: 0,
        absent: 0,
        excused: 0,
      };
      if (lr.status === "PRESENT") cur.present++;
      else if (lr.status === "LATE") cur.late++;
      else if (lr.status === "ABSENT") cur.absent++;
      else if (lr.status === "EXCUSED") cur.excused++;
      subjAttMap.set(lr.subjectId, cur);
    }
    const subjectAttendance = Array.from(subjAttMap.values())
      .sort((a, b) => a.subjectName.localeCompare(b.subjectName))
      .map((s) => {
        const held = s.present + s.late + s.absent + s.excused;
        const countable = s.present + s.late + s.absent;
        return {
          ...s,
          held,
          percent: countable > 0 ? Math.round(((s.present + s.late) / countable) * 100) : null,
        };
      });

    // Categorize activities
    const mapActivity = (a: (typeof activityRows)[number]): StudentActivityRecord => ({
      id: a.id,
      category: a.category,
      title: a.title,
      roleOrPosition: a.roleOrPosition,
      level: a.level,
      performanceRating: a.performanceRating,
      activityDate: a.activityDate,
      seasonOrTerm: a.seasonOrTerm,
      coachOrMentor: a.coachOrMentor,
      remarks: a.remarks,
      createdAt: a.createdAt.toISOString(),
    });

    const mappedActivities = activityRows.map(mapActivity);

    // Fee standing (only when permitted)
    let feesSummary: Student360Profile["fees"] = null;
    if (canViewFees) {
      const nonVoid = challanRows.filter((c) => c.status !== "VOID");
      let advanceMinor = 0;
      let depositRefundedMinor = 0;
      for (const w of walletRows) {
        if (w.kind === "ADVANCE_IN" || w.kind === "ADVANCE_RESTORED") advanceMinor += w.amountMinor;
        else if (w.kind === "ADVANCE_APPLIED" || w.kind === "ADVANCE_REFUND") advanceMinor -= w.amountMinor;
        else if (w.kind === "DEPOSIT_REFUND") depositRefundedMinor += w.amountMinor;
      }
      const depositPaidMinor = Number(depositPaidRows[0]?.total ?? 0);
      feesSummary = {
        totalBilledMinor: nonVoid.reduce((s, c) => s + c.netPayableMinor, 0),
        totalPaidMinor: nonVoid.reduce((s, c) => s + c.paidMinor, 0),
        totalBalanceMinor: nonVoid.reduce((s, c) => s + c.balanceMinor, 0),
        advanceMinor: Math.max(0, advanceMinor),
        depositHeldMinor: Math.max(0, depositPaidMinor - depositRefundedMinor),
        openChallansCount: nonVoid.filter((c) => c.status === "UNPAID" || c.status === "PARTIAL").length,
        recentChallans: nonVoid.slice(0, 12).map((c) => ({
          id: c.id,
          challanNo: c.challanNo,
          billingMonth: c.billingMonth,
          dueDate: c.dueDate,
          netPayableMinor: c.netPayableMinor,
          paidMinor: c.paidMinor,
          balanceMinor: c.balanceMinor,
          status: c.status,
        })),
      };
    }

    const rawCustom = (student.customFields ?? {}) as Record<string, string>;
    const customFieldsList = customDefs
      .map((def) => ({ id: def.id, label: def.label, value: (rawCustom[def.id] ?? "").trim() }))
      .filter((f) => f.value.length > 0);

    return {
      school,
      student: {
        id: student.id,
        admissionNo: student.admissionNo,
        firstName: student.firstName,
        lastName: student.lastName,
        fullName: formatStudentName(student.firstName, student.lastName),
        dateOfBirth: includeSensitive ? student.dateOfBirth : null,
        gender: student.gender,
        bloodGroup: student.bloodGroup,
        bFormNo: includeSensitive ? student.bFormNo : "",
        photoUrl: student.photoUrl,
        status: student.status,
        admissionDate: student.admissionDate,
        leavingDate: student.leavingDate,
        leavingReason: student.leavingReason,
        classId: activeEnrollment?.classId ?? null,
        className: enrollmentMeta?.className ?? "",
        sectionId: activeEnrollment?.sectionId ?? null,
        sectionName: enrollmentMeta?.sectionName ?? "",
        rollNumber: activeEnrollment?.rollNumber ?? "",
        studyGroupName: enrollmentMeta?.studyGroupName ?? "",
        academicYearName: activeEnrollment?.academicYearName ?? "",
        customFields: customFieldsList,
      },
      guardians: includeSensitive
        ? guardianRows
        : guardianRows.map((g) => ({
            ...g,
            phone: "",
            whatsappPhone: "",
            email: "",
            address: "",
          })),
      academics: {
        overallAveragePercent,
        bestPercent,
        latestGrade: scoredTerms[0]?.grade ?? null,
        totalTerms: examTermSummaries.length,
        passedTerms: examTermSummaries.filter((t) => t.resultStatus === "PASS").length,
        terms: examTermSummaries,
      },
      attendance: {
        daily: {
          totalHeld: dailyAttRows.length,
          present: dPresent,
          absent: dAbsent,
          late: dLate,
          excused: dExcused,
          ratePercent: dailyRatePercent,
          monthlyTrend,
          recentRecords: dailyAttRows.slice(0, 30).map((r) => ({
            date: r.date,
            status: r.status,
            remarks: r.remarks || "",
          })),
        },
        subjects: subjectAttendance,
      },
      ptmReports: ptmRows.map((p) => ({
        id: p.id,
        meetingDate: p.meetingDate,
        termLabel: p.termLabel,
        attendedBy: p.attendedBy,
        teacherName: p.teacherName,
        academicSummary: p.academicSummary,
        strengths: p.strengths,
        areasOfImprovement: p.areasOfImprovement,
        actionItems: p.actionItems,
        parentFeedback: p.parentFeedback,
        followUpDate: p.followUpDate,
        createdAt: p.createdAt.toISOString(),
      })),
      activities: {
        sports: mappedActivities.filter((a) => a.category === "SPORTS"),
        extracurricular: mappedActivities.filter((a) => a.category === "EXTRACURRICULAR"),
        achievements: mappedActivities.filter((a) => a.category === "ACHIEVEMENT"),
        conduct: mappedActivities.filter((a) => a.category === "CONDUCT"),
      },
      certificates: certRows.map((c) => ({
        id: c.id,
        certificateNo: c.certificateNo,
        title: c.title,
        issuedAt: c.issuedAt.toISOString(),
      })),
      fees: feesSummary,
      permissions: {
        canManagePortfolio: canManage,
        canViewFees,
      },
    };
  },

  async createPtmReport(
    tx: DbTransaction,
    tenantId: string,
    studentId: string,
    input: UpsertPtmInput,
    actor: AuthenticatedTenantActor,
    sectionScope: Set<string> | null
  ) {
    if (!canManageStudentPortfolio(actor.role)) {
      throw new DomainError("FORBIDDEN", 403, "Your role cannot record PTM reports.");
    }
    const { student, activeEnrollment } = await loadStudentAndVerifyScope(
      tx,
      tenantId,
      studentId,
      sectionScope
    );

    const [created] = await tx
      .insert(studentPtmReports)
      .values({
        tenantId,
        studentId,
        academicYearId: activeEnrollment?.academicYearId ?? null,
        meetingDate: input.meetingDate,
        termLabel: input.termLabel?.trim() || "",
        attendedBy: input.attendedBy.trim(),
        teacherUserId: actor.id,
        teacherName: input.teacherName?.trim() || actor.fullName,
        academicSummary: input.academicSummary?.trim() || "",
        strengths: input.strengths?.trim() || "",
        areasOfImprovement: input.areasOfImprovement?.trim() || "",
        actionItems: input.actionItems?.trim() || "",
        parentFeedback: input.parentFeedback?.trim() || "",
        followUpDate: input.followUpDate || null,
        createdByUserId: actor.id,
      })
      .returning();

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "STUDENT_PORTFOLIO",
      action: "CREATE_PTM_REPORT",
      entityType: "StudentPtmReport",
      entityId: created.id,
      summary: `Logged PTM report (${input.meetingDate}) for ${formatStudentName(student.firstName, student.lastName)}.`,
    });

    return created;
  },

  async updatePtmReport(
    tx: DbTransaction,
    tenantId: string,
    studentId: string,
    ptmId: string,
    input: Partial<UpsertPtmInput>,
    actor: AuthenticatedTenantActor,
    sectionScope: Set<string> | null
  ) {
    if (!canManageStudentPortfolio(actor.role)) {
      throw new DomainError("FORBIDDEN", 403, "Your role cannot edit PTM reports.");
    }
    await loadStudentAndVerifyScope(tx, tenantId, studentId, sectionScope);

    const [existing] = await tx
      .select()
      .from(studentPtmReports)
      .where(
        and(
          eq(studentPtmReports.tenantId, tenantId),
          eq(studentPtmReports.studentId, studentId),
          eq(studentPtmReports.id, ptmId)
        )
      )
      .limit(1);
    if (!existing) throw new DomainError("PTM_NOT_FOUND", 404, "PTM report not found.");
    if (actor.role === "TEACHER" && existing.createdByUserId !== actor.id) {
      throw new DomainError(
        "FORBIDDEN",
        403,
        "Teachers can only edit PTM reports they created."
      );
    }

    const [updated] = await tx
      .update(studentPtmReports)
      .set({
        meetingDate: input.meetingDate ?? existing.meetingDate,
        termLabel: input.termLabel !== undefined ? input.termLabel.trim() : existing.termLabel,
        attendedBy: input.attendedBy !== undefined ? input.attendedBy.trim() : existing.attendedBy,
        teacherName: input.teacherName !== undefined ? input.teacherName.trim() : existing.teacherName,
        academicSummary:
          input.academicSummary !== undefined ? input.academicSummary.trim() : existing.academicSummary,
        strengths: input.strengths !== undefined ? input.strengths.trim() : existing.strengths,
        areasOfImprovement:
          input.areasOfImprovement !== undefined
            ? input.areasOfImprovement.trim()
            : existing.areasOfImprovement,
        actionItems: input.actionItems !== undefined ? input.actionItems.trim() : existing.actionItems,
        parentFeedback:
          input.parentFeedback !== undefined ? input.parentFeedback.trim() : existing.parentFeedback,
        followUpDate: input.followUpDate !== undefined ? input.followUpDate : existing.followUpDate,
        updatedAt: new Date(),
      })
      .where(and(eq(studentPtmReports.tenantId, tenantId), eq(studentPtmReports.id, ptmId)))
      .returning();

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "STUDENT_PORTFOLIO",
      action: "UPDATE_PTM_REPORT",
      entityType: "StudentPtmReport",
      entityId: updated.id,
      summary: `Updated PTM report (${updated.meetingDate}).`,
    });

    return updated;
  },

  async deletePtmReport(
    tx: DbTransaction,
    tenantId: string,
    studentId: string,
    ptmId: string,
    actor: AuthenticatedTenantActor,
    sectionScope: Set<string> | null
  ) {
    if (!canManageStudentPortfolio(actor.role)) {
      throw new DomainError("FORBIDDEN", 403, "Your role cannot delete PTM reports.");
    }
    await loadStudentAndVerifyScope(tx, tenantId, studentId, sectionScope);

    const [existing] = await tx
      .select({
        id: studentPtmReports.id,
        meetingDate: studentPtmReports.meetingDate,
        createdByUserId: studentPtmReports.createdByUserId,
      })
      .from(studentPtmReports)
      .where(
        and(
          eq(studentPtmReports.tenantId, tenantId),
          eq(studentPtmReports.studentId, studentId),
          eq(studentPtmReports.id, ptmId)
        )
      )
      .limit(1);
    if (!existing) {
      throw new DomainError("PTM_NOT_FOUND", 404, "PTM report not found.");
    }
    if (actor.role === "TEACHER" && existing.createdByUserId !== actor.id) {
      throw new DomainError(
        "FORBIDDEN",
        403,
        "Teachers can only delete PTM reports they created."
      );
    }

    const deleted = await tx
      .delete(studentPtmReports)
      .where(
        and(
          eq(studentPtmReports.tenantId, tenantId),
          eq(studentPtmReports.studentId, studentId),
          eq(studentPtmReports.id, ptmId)
        )
      )
      .returning({ id: studentPtmReports.id, meetingDate: studentPtmReports.meetingDate });

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "STUDENT_PORTFOLIO",
      action: "DELETE_PTM_REPORT",
      entityType: "StudentPtmReport",
      entityId: ptmId,
      summary: `Deleted PTM report (${deleted[0].meetingDate}).`,
    });

    return { ok: true };
  },

  async createActivity(
    tx: DbTransaction,
    tenantId: string,
    studentId: string,
    input: UpsertActivityInput,
    actor: AuthenticatedTenantActor,
    sectionScope: Set<string> | null
  ) {
    if (!canManageStudentPortfolio(actor.role)) {
      throw new DomainError("FORBIDDEN", 403, "Your role cannot add student activity records.");
    }
    const { student, activeEnrollment } = await loadStudentAndVerifyScope(
      tx,
      tenantId,
      studentId,
      sectionScope
    );

    const [created] = await tx
      .insert(studentActivities)
      .values({
        tenantId,
        studentId,
        academicYearId: activeEnrollment?.academicYearId ?? null,
        category: input.category,
        title: input.title.trim(),
        roleOrPosition: input.roleOrPosition?.trim() || "",
        level: input.level ?? "SCHOOL",
        performanceRating: input.performanceRating?.trim() || "",
        activityDate: input.activityDate || null,
        seasonOrTerm: input.seasonOrTerm?.trim() || "",
        coachOrMentor: input.coachOrMentor?.trim() || "",
        remarks: input.remarks?.trim() || "",
        recordedByUserId: actor.id,
      })
      .returning();

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "STUDENT_PORTFOLIO",
      action: "CREATE_ACTIVITY",
      entityType: "StudentActivity",
      entityId: created.id,
      summary: `Recorded ${input.category} "${created.title}" for ${formatStudentName(student.firstName, student.lastName)}.`,
    });

    return created;
  },

  async updateActivity(
    tx: DbTransaction,
    tenantId: string,
    studentId: string,
    activityId: string,
    input: Partial<UpsertActivityInput>,
    actor: AuthenticatedTenantActor,
    sectionScope: Set<string> | null
  ) {
    if (!canManageStudentPortfolio(actor.role)) {
      throw new DomainError("FORBIDDEN", 403, "Your role cannot edit student activity records.");
    }
    await loadStudentAndVerifyScope(tx, tenantId, studentId, sectionScope);

    const [existing] = await tx
      .select()
      .from(studentActivities)
      .where(
        and(
          eq(studentActivities.tenantId, tenantId),
          eq(studentActivities.studentId, studentId),
          eq(studentActivities.id, activityId)
        )
      )
      .limit(1);
    if (!existing) throw new DomainError("ACTIVITY_NOT_FOUND", 404, "Activity record not found.");
    if (actor.role === "TEACHER" && existing.recordedByUserId !== actor.id) {
      throw new DomainError(
        "FORBIDDEN",
        403,
        "Teachers can only edit activity or conduct records they created."
      );
    }

    const [updated] = await tx
      .update(studentActivities)
      .set({
        category: input.category ?? existing.category,
        title: input.title !== undefined ? input.title.trim() : existing.title,
        roleOrPosition:
          input.roleOrPosition !== undefined ? input.roleOrPosition.trim() : existing.roleOrPosition,
        level: input.level ?? existing.level,
        performanceRating:
          input.performanceRating !== undefined
            ? input.performanceRating.trim()
            : existing.performanceRating,
        activityDate: input.activityDate !== undefined ? input.activityDate : existing.activityDate,
        seasonOrTerm:
          input.seasonOrTerm !== undefined ? input.seasonOrTerm.trim() : existing.seasonOrTerm,
        coachOrMentor:
          input.coachOrMentor !== undefined ? input.coachOrMentor.trim() : existing.coachOrMentor,
        remarks: input.remarks !== undefined ? input.remarks.trim() : existing.remarks,
        updatedAt: new Date(),
      })
      .where(and(eq(studentActivities.tenantId, tenantId), eq(studentActivities.id, activityId)))
      .returning();

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "STUDENT_PORTFOLIO",
      action: "UPDATE_ACTIVITY",
      entityType: "StudentActivity",
      entityId: updated.id,
      summary: `Updated ${updated.category} "${updated.title}".`,
    });

    return updated;
  },

  async deleteActivity(
    tx: DbTransaction,
    tenantId: string,
    studentId: string,
    activityId: string,
    actor: AuthenticatedTenantActor,
    sectionScope: Set<string> | null
  ) {
    if (!canManageStudentPortfolio(actor.role)) {
      throw new DomainError("FORBIDDEN", 403, "Your role cannot delete student activity records.");
    }
    await loadStudentAndVerifyScope(tx, tenantId, studentId, sectionScope);

    const [existing] = await tx
      .select({
        id: studentActivities.id,
        title: studentActivities.title,
        recordedByUserId: studentActivities.recordedByUserId,
      })
      .from(studentActivities)
      .where(
        and(
          eq(studentActivities.tenantId, tenantId),
          eq(studentActivities.studentId, studentId),
          eq(studentActivities.id, activityId)
        )
      )
      .limit(1);
    if (!existing) {
      throw new DomainError("ACTIVITY_NOT_FOUND", 404, "Activity record not found.");
    }
    if (actor.role === "TEACHER" && existing.recordedByUserId !== actor.id) {
      throw new DomainError(
        "FORBIDDEN",
        403,
        "Teachers can only delete activity or conduct records they created."
      );
    }

    const deleted = await tx
      .delete(studentActivities)
      .where(
        and(
          eq(studentActivities.tenantId, tenantId),
          eq(studentActivities.studentId, studentId),
          eq(studentActivities.id, activityId)
        )
      )
      .returning({ id: studentActivities.id, title: studentActivities.title });

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "STUDENT_PORTFOLIO",
      action: "DELETE_ACTIVITY",
      entityType: "StudentActivity",
      entityId: activityId,
      summary: `Deleted activity "${deleted[0].title}".`,
    });

    return { ok: true };
  },
};
