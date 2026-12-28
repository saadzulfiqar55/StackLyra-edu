import { and, asc, desc, eq, gt, inArray } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import {
  feeChallanLines,
  feeChallans,
  feeHeads,
  type ChallanStatus,
} from "@/db/schema/finance";
import {
  classes,
  enrollments,
  guardians,
  sections,
  studentGuardians,
  students,
} from "@/db/schema/sis";
import { schoolTodayIso } from "@/core/time";
import { formatStudentName } from "@/lib/student-name";

export type DefaulterCategoryKey =
  | "ALL"
  | "OVERDUE"
  | "UNPAID"
  | "PARTIAL"
  | "CHRONIC"
  | "AGING_1_30"
  | "AGING_31_60"
  | "AGING_60_PLUS";

export interface DefaulterLineBreakdown {
  headKey: string;
  headCode: string;
  headName: string;
  description: string;
  billedMinor: number;
  outstandingMinor: number;
}

export interface DefaulterChallanRow {
  id: string;
  challanNo: string;
  studentId: string;
  studentName: string;
  admissionNo: string;
  rollNumber: string;
  classId: string;
  className: string;
  sectionId: string;
  sectionName: string;
  guardianName: string;
  guardianPhone: string;
  familyCode: string;
  billingMonth: string;
  issueDate: string;
  dueDate: string;
  status: ChallanStatus;
  grossAmountMinor: number;
  discountMinor: number;
  lateFeeMinor: number;
  lateFeeWaivedMinor: number;
  netLateFeeMinor: number;
  netPayableMinor: number;
  paidMinor: number;
  balanceMinor: number;
  daysOverdue: number;
  isOverdue: boolean;
  studentOpenChallansCount: number;
  lines: DefaulterLineBreakdown[];
}

export interface DefaulterFeeHeadSummary {
  key: string;
  code: string;
  name: string;
  challanCount: number;
  studentCount: number;
  billedMinor: number;
  outstandingMinor: number;
}

export interface DefaulterCategorySummary {
  key: DefaulterCategoryKey;
  label: string;
  description: string;
  challanCount: number;
  studentCount: number;
  outstandingMinor: number;
}

export interface DefaultersReportPayload {
  asOfDate: string;
  truncated: boolean;
  totals: {
    challanCount: number;
    studentCount: number;
    billedMinor: number;
    paidMinor: number;
    outstandingMinor: number;
    overdueOutstandingMinor: number;
    overdueChallanCount: number;
  };
  feeHeads: DefaulterFeeHeadSummary[];
  categories: DefaulterCategorySummary[];
  billingMonths: string[];
  challans: DefaulterChallanRow[];
}

const HEAD_SORT_PRIORITY: Record<string, number> = {
  TUITION: 1,
  ADMISSION: 2,
  REGISTRATION: 3,
  ANNUAL_DUES: 4,
  AC_CHARGES: 5,
  SECURITY: 6,
  EXAM: 7,
  LAB: 8,
  TRANSPORT: 9,
  LATE_FINE: 98,
  GENERAL: 99,
};

function diffIsoDays(laterIso: string, earlierIso: string): number {
  const [y1, m1, d1] = laterIso.split("-").map(Number);
  const [y2, m2, d2] = earlierIso.split("-").map(Number);
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return 0;
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.max(0, Math.round((t1 - t2) / 86_400_000));
}

/**
 * Allocates a challan's remaining `balanceMinor` across its itemized fee lines
 * (plus any unwaived late fine) using the largest-remainder method so that:
 * - Fully unpaid challans match each line's exact billed amount.
 * - Partially paid challans allocate proportionally with exact paisa reconciliation
 *   (sum of line outstandingMinor === challan.balanceMinor).
 */
export function allocateLineOutstanding(
  rawLines: Array<{
    headKey: string;
    headCode: string;
    headName: string;
    description: string;
    billedMinor: number;
  }>,
  balanceMinor: number
): DefaulterLineBreakdown[] {
  const cleanBalance = Math.max(0, Math.round(balanceMinor));
  const positiveLines = rawLines.filter((l) => l.billedMinor > 0);
  if (positiveLines.length === 0) {
    return cleanBalance > 0
      ? [
          {
            headKey: "GENERAL",
            headCode: "GENERAL",
            headName: "General Fee",
            description: "Pending fee balance",
            billedMinor: cleanBalance,
            outstandingMinor: cleanBalance,
          },
        ]
      : [];
  }

  const totalBilled = positiveLines.reduce((s, l) => s + l.billedMinor, 0);
  if (totalBilled <= 0) {
    return positiveLines.map((l, idx) => ({
      ...l,
      outstandingMinor: idx === 0 ? cleanBalance : 0,
    }));
  }

  // Exact pro-rata allocation using largest remainder so sum === cleanBalance.
  const exactShares = positiveLines.map((l, idx) => {
    const exact = (l.billedMinor * cleanBalance) / totalBilled;
    const floored = Math.floor(exact);
    return { idx, floored, remainder: exact - floored };
  });

  let remainderPaisa =
    cleanBalance - exactShares.reduce((s, item) => s + item.floored, 0);
  const byRemainder = [...exactShares].sort(
    (a, b) => b.remainder - a.remainder || a.idx - b.idx
  );
  for (let i = 0; i < byRemainder.length && remainderPaisa > 0; i++) {
    byRemainder[i].floored += 1;
    remainderPaisa -= 1;
  }

  return positiveLines.map((l, idx) => ({
    ...l,
    outstandingMinor: exactShares[idx].floored,
  }));
}

function inferHeadFromDescription(description: string): {
  headKey: string;
  headCode: string;
  headName: string;
} {
  const d = description.toLowerCase();
  if (d.includes("tuition")) return { headKey: "TUITION", headCode: "TUITION", headName: "Monthly Tuition" };
  if (d.includes("admission")) return { headKey: "ADMISSION", headCode: "ADMISSION", headName: "Admission Fee" };
  if (d.includes("registration")) return { headKey: "REGISTRATION", headCode: "REGISTRATION", headName: "Registration Fee" };
  if (d.includes("annual")) return { headKey: "ANNUAL_DUES", headCode: "ANNUAL_DUES", headName: "Annual Dues" };
  if (d.includes("ac charge") || d.includes("a/c")) return { headKey: "AC_CHARGES", headCode: "AC_CHARGES", headName: "AC Charges" };
  if (d.includes("security")) return { headKey: "SECURITY", headCode: "SECURITY", headName: "Security Deposit" };
  if (d.includes("transport") || d.includes("bus") || d.includes("van")) {
    return { headKey: "TRANSPORT", headCode: "TRANSPORT", headName: "Transport Fee" };
  }
  if (d.includes("exam")) return { headKey: "EXAM", headCode: "EXAM", headName: "Examination Fee" };
  if (d.includes("lab")) return { headKey: "LAB", headCode: "LAB", headName: "Lab Charges" };
  if (d.includes("late") || d.includes("fine")) {
    return { headKey: "LATE_FINE", headCode: "LATE_FINE", headName: "Late Payment Fine" };
  }
  return { headKey: "GENERAL", headCode: "GENERAL", headName: "Other / General Charges" };
}

export const FeeDefaultersService = {
  async getReport(
    tx: DbTransaction,
    tenantId: string
  ): Promise<DefaultersReportPayload> {
    const asOfDate = schoolTodayIso();
    const LIMIT = 5000;

    // 1. Load all active fee heads for the school so every kind is selectable.
    const headRows = await tx
      .select({
        id: feeHeads.id,
        code: feeHeads.code,
        name: feeHeads.name,
        isActive: feeHeads.isActive,
      })
      .from(feeHeads)
      .where(eq(feeHeads.tenantId, tenantId))
      .orderBy(asc(feeHeads.name));

    const headById = new Map(headRows.map((h) => [h.id, h]));

    // 2. Load open challans (UNPAID or PARTIAL with positive balance).
    const rawChallans = await tx
      .select({
        id: feeChallans.id,
        challanNo: feeChallans.challanNo,
        studentId: feeChallans.studentId,
        enrollmentId: feeChallans.enrollmentId,
        billingMonth: feeChallans.billingMonth,
        issueDate: feeChallans.issueDate,
        dueDate: feeChallans.dueDate,
        status: feeChallans.status,
        grossAmountMinor: feeChallans.grossAmountMinor,
        discountMinor: feeChallans.discountMinor,
        lateFeeMinor: feeChallans.lateFeeMinor,
        lateFeeWaivedMinor: feeChallans.lateFeeWaivedMinor,
        netPayableMinor: feeChallans.netPayableMinor,
        paidMinor: feeChallans.paidMinor,
        balanceMinor: feeChallans.balanceMinor,
        firstName: students.firstName,
        lastName: students.lastName,
        admissionNo: students.admissionNo,
      })
      .from(feeChallans)
      .innerJoin(students, eq(feeChallans.studentId, students.id))
      .where(
        and(
          eq(feeChallans.tenantId, tenantId),
          inArray(feeChallans.status, ["UNPAID", "PARTIAL"]),
          gt(feeChallans.balanceMinor, 0)
        )
      )
      .orderBy(asc(feeChallans.dueDate), asc(feeChallans.challanNo))
      .limit(LIMIT + 1);

    const truncated = rawChallans.length > LIMIT;
    const challanRows = truncated ? rawChallans.slice(0, LIMIT) : rawChallans;

    const challanIds = challanRows.map((c) => c.id);
    const studentIds = [...new Set(challanRows.map((c) => c.studentId))];

    // 3. Batch-load challan lines, enrollments (class/section/roll), and primary guardians
    // sequentially on the same transaction client (pg transactions execute one query at a time).
    const lineRows =
      challanIds.length > 0
        ? await tx
            .select({
              challanId: feeChallanLines.challanId,
              feeHeadId: feeChallanLines.feeHeadId,
              description: feeChallanLines.description,
              netMinor: feeChallanLines.netMinor,
            })
            .from(feeChallanLines)
            .where(
              and(
                eq(feeChallanLines.tenantId, tenantId),
                inArray(feeChallanLines.challanId, challanIds)
              )
            )
        : [];

    const enrollmentRows =
      studentIds.length > 0
        ? await tx
            .select({
              id: enrollments.id,
              studentId: enrollments.studentId,
              classId: enrollments.classId,
              sectionId: enrollments.sectionId,
              rollNumber: enrollments.rollNumber,
              status: enrollments.status,
              className: classes.name,
              sectionName: sections.name,
            })
            .from(enrollments)
            .innerJoin(classes, eq(enrollments.classId, classes.id))
            .innerJoin(sections, eq(enrollments.sectionId, sections.id))
            .where(
              and(
                eq(enrollments.tenantId, tenantId),
                inArray(enrollments.studentId, studentIds)
              )
            )
            .orderBy(desc(enrollments.createdAt))
        : [];

    const guardianRows =
      studentIds.length > 0
        ? await tx
            .select({
              studentId: studentGuardians.studentId,
              isPrimary: studentGuardians.isPrimary,
              fullName: guardians.fullName,
              phone: guardians.phone,
              familyCode: guardians.familyCode,
            })
            .from(studentGuardians)
            .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
            .where(
              and(
                eq(studentGuardians.tenantId, tenantId),
                inArray(studentGuardians.studentId, studentIds)
              )
            )
        : [];

    const linesByChallan = new Map<string, typeof lineRows>();
    for (const l of lineRows) {
      const arr = linesByChallan.get(l.challanId) ?? [];
      arr.push(l);
      linesByChallan.set(l.challanId, arr);
    }

    const enrollmentById = new Map(enrollmentRows.map((e) => [e.id, e]));
    const activeEnrollmentByStudent = new Map<string, (typeof enrollmentRows)[number]>();
    for (const e of enrollmentRows) {
      const existing = activeEnrollmentByStudent.get(e.studentId);
      if (!existing || (existing.status !== "ENROLLED" && e.status === "ENROLLED")) {
        activeEnrollmentByStudent.set(e.studentId, e);
      }
    }

    const guardianByStudent = new Map<
      string,
      { fullName: string; phone: string; familyCode: string }
    >();
    for (const g of guardianRows) {
      if (!guardianByStudent.has(g.studentId) || g.isPrimary) {
        guardianByStudent.set(g.studentId, {
          fullName: g.fullName,
          phone: g.phone,
          familyCode: g.familyCode,
        });
      }
    }

    // Count open challans per student for Chronic (2+ unpaid months) classification.
    const openCountByStudent = new Map<string, number>();
    for (const c of challanRows) {
      openCountByStudent.set(
        c.studentId,
        (openCountByStudent.get(c.studentId) ?? 0) + 1
      );
    }

    // Build enriched rows & aggregate fee-head summaries.
    const headMap = new Map<
      string,
      {
        key: string;
        code: string;
        name: string;
        challanIds: Set<string>;
        studentIds: Set<string>;
        billedMinor: number;
        outstandingMinor: number;
      }
    >();

    // Seed active fee heads so schools always see their configured fee kinds even if 0 defaulters.
    for (const h of headRows) {
      if (!h.isActive) continue;
      const code = h.code.trim().toUpperCase();
      if (!headMap.has(code)) {
        headMap.set(code, {
          key: code,
          code,
          name: h.name,
          challanIds: new Set(),
          studentIds: new Set(),
          billedMinor: 0,
          outstandingMinor: 0,
        });
      }
    }

    const ensureHeadBucket = (key: string, code: string, name: string) => {
      let bucket = headMap.get(key);
      if (!bucket) {
        bucket = {
          key,
          code,
          name,
          challanIds: new Set(),
          studentIds: new Set(),
          billedMinor: 0,
          outstandingMinor: 0,
        };
        headMap.set(key, bucket);
      }
      return bucket;
    };

    const billingMonthSet = new Set<string>();
    const allStudentIds = new Set<string>();
    let totalBilledMinor = 0;
    let totalPaidMinor = 0;
    let totalOutstandingMinor = 0;
    let overdueOutstandingMinor = 0;
    let overdueChallanCount = 0;

    const enriched: DefaulterChallanRow[] = challanRows.map((c) => {
      billingMonthSet.add(c.billingMonth);
      allStudentIds.add(c.studentId);

      const enr =
        (c.enrollmentId ? enrollmentById.get(c.enrollmentId) : undefined) ??
        activeEnrollmentByStudent.get(c.studentId);
      const guard = guardianByStudent.get(c.studentId);

      const daysOverdue = c.dueDate < asOfDate ? diffIsoDays(asOfDate, c.dueDate) : 0;
      const isOverdue = daysOverdue > 0;
      // Note: waiveLateFine() already decrements fee_challans.late_fee_minor in place,
      // so lateFeeMinor is already the current unwaived fine amount.
      const netLateFeeMinor = Math.max(0, c.lateFeeMinor);

      const rawLineItems = (linesByChallan.get(c.id) ?? []).map((l) => {
        const head = l.feeHeadId ? headById.get(l.feeHeadId) : undefined;
        if (head) {
          const code = head.code.trim().toUpperCase();
          return {
            headKey: code,
            headCode: code,
            headName: head.name,
            description: l.description,
            billedMinor: Math.max(0, l.netMinor),
          };
        }
        const inferred = inferHeadFromDescription(l.description);
        return {
          ...inferred,
          description: l.description,
          billedMinor: Math.max(0, l.netMinor),
        };
      });

      // Only add a synthetic LATE_FINE line if syncFineLine() didn't already store one in fee_challan_lines.
      const hasExplicitFineLine = rawLineItems.some((l) => l.headKey === "LATE_FINE");
      if (netLateFeeMinor > 0 && !hasExplicitFineLine) {
        rawLineItems.push({
          headKey: "LATE_FINE",
          headCode: "LATE_FINE",
          headName: "Late Payment Fine",
          description: "Late payment fine",
          billedMinor: netLateFeeMinor,
        });
      }

      const allocatedLines = allocateLineOutstanding(rawLineItems, c.balanceMinor);

      for (const line of allocatedLines) {
        if (line.outstandingMinor <= 0) continue;
        const bucket = ensureHeadBucket(line.headKey, line.headCode, line.headName);
        bucket.challanIds.add(c.id);
        bucket.studentIds.add(c.studentId);
        bucket.billedMinor += line.billedMinor;
        bucket.outstandingMinor += line.outstandingMinor;
      }

      totalBilledMinor += c.netPayableMinor;
      totalPaidMinor += c.paidMinor;
      totalOutstandingMinor += c.balanceMinor;
      if (isOverdue) {
        overdueOutstandingMinor += c.balanceMinor;
        overdueChallanCount += 1;
      }

      return {
        id: c.id,
        challanNo: c.challanNo,
        studentId: c.studentId,
        studentName: formatStudentName(c.firstName, c.lastName),
        admissionNo: c.admissionNo,
        rollNumber: enr?.rollNumber ?? "",
        classId: enr?.classId ?? "",
        className: enr?.className ?? "",
        sectionId: enr?.sectionId ?? "",
        sectionName: enr?.sectionName ?? "",
        guardianName: guard?.fullName ?? "",
        guardianPhone: guard?.phone ?? "",
        familyCode: guard?.familyCode ?? "",
        billingMonth: c.billingMonth,
        issueDate: c.issueDate,
        dueDate: c.dueDate,
        status: c.status,
        grossAmountMinor: c.grossAmountMinor,
        discountMinor: c.discountMinor,
        lateFeeMinor: c.lateFeeMinor,
        lateFeeWaivedMinor: c.lateFeeWaivedMinor,
        netLateFeeMinor,
        netPayableMinor: c.netPayableMinor,
        paidMinor: c.paidMinor,
        balanceMinor: c.balanceMinor,
        daysOverdue,
        isOverdue,
        studentOpenChallansCount: openCountByStudent.get(c.studentId) ?? 1,
        lines: allocatedLines,
      };
    });

    // Always surface Late Payment Fine in the head list so schools can run a Late Fine Defaulters report.
    ensureHeadBucket("LATE_FINE", "LATE_FINE", "Late Payment Fine");

    const feeHeadSummaries: DefaulterFeeHeadSummary[] = Array.from(headMap.values())
      .map((b) => ({
        key: b.key,
        code: b.code,
        name: b.name,
        challanCount: b.challanIds.size,
        studentCount: b.studentIds.size,
        billedMinor: b.billedMinor,
        outstandingMinor: b.outstandingMinor,
      }))
      .sort((a, b) => {
        const pa = HEAD_SORT_PRIORITY[a.code] ?? 50;
        const pb = HEAD_SORT_PRIORITY[b.code] ?? 50;
        if (pa !== pb) return pa - pb;
        return a.name.localeCompare(b.name);
      });

    const summarizeCategory = (
      key: DefaulterCategoryKey,
      label: string,
      description: string,
      predicate: (row: DefaulterChallanRow) => boolean
    ): DefaulterCategorySummary => {
      const matched = enriched.filter(predicate);
      return {
        key,
        label,
        description,
        challanCount: matched.length,
        studentCount: new Set(matched.map((r) => r.studentId)).size,
        outstandingMinor: matched.reduce((s, r) => s + r.balanceMinor, 0),
      };
    };

    const categories: DefaulterCategorySummary[] = [
      summarizeCategory(
        "ALL",
        "All Pending Defaulters",
        "Every unpaid and partially paid fee challan",
        () => true
      ),
      summarizeCategory(
        "OVERDUE",
        "Overdue (Past Due Date)",
        "Challans whose due date has already passed",
        (r) => r.isOverdue
      ),
      summarizeCategory(
        "UNPAID",
        "Fully Unpaid",
        "Challans with Rs 0 collected so far",
        (r) => r.status === "UNPAID" && r.paidMinor === 0
      ),
      summarizeCategory(
        "PARTIAL",
        "Partially Paid",
        "Students who paid part of their challan and owe a balance",
        (r) => r.status === "PARTIAL" || (r.paidMinor > 0 && r.balanceMinor > 0)
      ),
      summarizeCategory(
        "CHRONIC",
        "Multi-Month (2+ Challans)",
        "Students with 2 or more open unpaid fee challans",
        (r) => r.studentOpenChallansCount >= 2
      ),
      summarizeCategory(
        "AGING_1_30",
        "1–30 Days Overdue",
        "Recently overdue challans within 30 days",
        (r) => r.daysOverdue >= 1 && r.daysOverdue <= 30
      ),
      summarizeCategory(
        "AGING_31_60",
        "31–60 Days Overdue",
        "Overdue between 31 and 60 days",
        (r) => r.daysOverdue >= 31 && r.daysOverdue <= 60
      ),
      summarizeCategory(
        "AGING_60_PLUS",
        "60+ Days Overdue",
        "Severely overdue arrears older than 60 days",
        (r) => r.daysOverdue > 60
      ),
    ];

    return {
      asOfDate,
      truncated,
      totals: {
        challanCount: enriched.length,
        studentCount: allStudentIds.size,
        billedMinor: totalBilledMinor,
        paidMinor: totalPaidMinor,
        outstandingMinor: totalOutstandingMinor,
        overdueOutstandingMinor,
        overdueChallanCount,
      },
      feeHeads: feeHeadSummaries,
      categories,
      billingMonths: Array.from(billingMonthSet).sort().reverse(),
      challans: enriched,
    };
  },
};
