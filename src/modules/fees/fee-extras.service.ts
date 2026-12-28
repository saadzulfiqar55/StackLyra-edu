import { and, asc, desc, eq, gt, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import { feeChallanLines, feeChallans, feeHeads, feePayments, type FeePaymentMode } from "@/db/schema/finance";
import {
  schoolPreferences,
  studentFeeItems,
  studentWalletEntries,
  type LateFineMode,
} from "@/db/schema/admissions";
import { classes, enrollments, guardians, sections, studentGuardians, students } from "@/db/schema/sis";
import type { AuthenticatedTenantActor } from "@/core/auth/session";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError } from "@/core/db/http-errors";
import { claimIdempotencyKey, completeIdempotencyKey } from "@/core/db/idempotency";
import { nextDocumentNumber, nextFamilyCode } from "@/core/db/sequences";
import { formatStudentName } from "@/lib/student-name";
import { AccountingService } from "@/modules/accounting/accounting.service";
import { schoolTodayIso } from "@/core/time";
import { FeesService } from "./fees.service";

export { nextFamilyCode };

export const FEE_ACCOUNT_CODES = {
  cash: "1010",
  bank: "1020",
  receivable: "1200",
  deposits: "2030",
  advances: "2040",
  fines: "4040",
} as const;

export const LATE_FINE_LINE = "Late payment fine";
const today = () => schoolTodayIso();

// ------------------------------------------------------------------ pure helpers

export interface LateFineRule {
  mode: LateFineMode;
  amountMinor: number;
  graceDays: number;
  maxMinor: number;
}

/** Whole days from `fromIso` to `toIso` (both YYYY-MM-DD). */
export function daysBetween(fromIso: string, toIso: string) {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

/**
 * The total fine a challan should carry on `asOf`.
 * FIXED: one amount once the grace days after the due date have passed.
 * PER_DAY: the amount for every day late beyond the grace days, capped at maxMinor (0 = no cap).
 */
export function computeLateFine(rule: LateFineRule, dueDate: string, asOf: string): number {
  if (rule.mode === "NONE" || rule.amountMinor <= 0) return 0;
  const late = daysBetween(dueDate, asOf) - rule.graceDays;
  if (late <= 0) return 0;
  const fine = rule.mode === "FIXED" ? rule.amountMinor : rule.amountMinor * late;
  return rule.maxMinor > 0 ? Math.min(fine, rule.maxMinor) : fine;
}

/** Splits a total into `n` monthly amounts in whole rupees; the last instalment takes the remainder. */
export function splitInstalments(totalMinor: number, n: number): number[] {
  const each = Math.floor(totalMinor / n / 100) * 100;
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? totalMinor - each * (n - 1) : each));
}

/** YYYY-MM plus `k` months. */
export function addMonths(month: string, k: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + k, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

// ------------------------------------------------------------------ internals

async function accountIds(tx: DbTransaction, tenantId: string) {
  const map = await AccountingService.getAccountMap(tx, tenantId);
  const get = (code: string) => {
    const a = map.get(code);
    if (!a) throw new DomainError("MISSING_COA", 500, `Ledger account ${code} is missing for this school.`);
    return a.id;
  };
  return {
    cash: get(FEE_ACCOUNT_CODES.cash),
    bank: get(FEE_ACCOUNT_CODES.bank),
    receivable: get(FEE_ACCOUNT_CODES.receivable),
    deposits: get(FEE_ACCOUNT_CODES.deposits),
    advances: get(FEE_ACCOUNT_CODES.advances),
    fines: get(FEE_ACCOUNT_CODES.fines),
  };
}

const cashOrBank = (acc: { cash: string; bank: string }, mode: string) => (mode === "CASH" ? acc.cash : acc.bank);

/** Locks the student row so wallet operations for one student run one at a time. */
async function lockStudent(tx: DbTransaction, tenantId: string, studentId: string) {
  const [s] = await tx
    .select({ id: students.id, campusId: students.campusId, firstName: students.firstName, lastName: students.lastName, admissionNo: students.admissionNo })
    .from(students)
    .where(and(eq(students.tenantId, tenantId), eq(students.id, studentId)))
    .limit(1)
    .for("update");
  if (!s) throw new DomainError("STUDENT_NOT_FOUND", 404, "Student not found.");
  return s;
}

async function advanceBalance(tx: DbTransaction, tenantId: string, studentId: string) {
  const [r] = await tx
    .select({
      bal: sql<number>`COALESCE(SUM(CASE WHEN ${studentWalletEntries.kind} IN ('ADVANCE_IN','ADVANCE_RESTORED') THEN ${studentWalletEntries.amountMinor}
                                        WHEN ${studentWalletEntries.kind} IN ('ADVANCE_APPLIED','ADVANCE_REFUND') THEN -${studentWalletEntries.amountMinor}
                                        ELSE 0 END), 0)::bigint`,
      depositRefunded: sql<number>`COALESCE(SUM(CASE WHEN ${studentWalletEntries.kind} = 'DEPOSIT_REFUND' THEN ${studentWalletEntries.amountMinor} ELSE 0 END), 0)::bigint`,
    })
    .from(studentWalletEntries)
    .where(and(eq(studentWalletEntries.tenantId, tenantId), eq(studentWalletEntries.studentId, studentId)));
  return { advance: Number(r?.bal ?? 0), depositRefunded: Number(r?.depositRefunded ?? 0) };
}

/** Security deposits the student has paid: deposit lines on fully paid challans. */
async function depositPaid(tx: DbTransaction, tenantId: string, studentId: string) {
  const [r] = await tx
    .select({ total: sql<number>`COALESCE(SUM(${feeChallanLines.netMinor}), 0)::bigint` })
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
    );
  return Number(r?.total ?? 0);
}

/** Keeps the challan's single "Late payment fine" line equal to its current fine. */
async function syncFineLine(tx: DbTransaction, tenantId: string, challanId: string, fineMinor: number) {
  const [line] = await tx
    .select({ id: feeChallanLines.id })
    .from(feeChallanLines)
    .where(
      and(
        eq(feeChallanLines.tenantId, tenantId),
        eq(feeChallanLines.challanId, challanId),
        isNull(feeChallanLines.feeHeadId),
        eq(feeChallanLines.description, LATE_FINE_LINE)
      )
    )
    .limit(1);
  if (fineMinor <= 0) {
    if (line) await tx.delete(feeChallanLines).where(eq(feeChallanLines.id, line.id));
  } else if (line) {
    await tx.update(feeChallanLines).set({ grossMinor: fineMinor, netMinor: fineMinor, discountMinor: 0 }).where(eq(feeChallanLines.id, line.id));
  } else {
    await tx.insert(feeChallanLines).values({ tenantId, challanId, feeHeadId: null, description: LATE_FINE_LINE, grossMinor: fineMinor, discountMinor: 0, netMinor: fineMinor });
  }
}

export const FeeExtrasService = {
  // ---------------------------------------------------------------- preferences
  async getPreferences(tx: DbTransaction, tenantId: string) {
    const [row] = await tx.select().from(schoolPreferences).where(eq(schoolPreferences.tenantId, tenantId)).limit(1);
    return (
      row ?? {
        tenantId,
        lateFineMode: "NONE" as LateFineMode,
        lateFineAmountMinor: 0,
        lateFineGraceDays: 0,
        lateFineMaxMinor: 0,
        onlineAdmissionEnabled: false,
        onlineAdmissionNote: "",
        useCustomBranding: false,
        brandName: "",
        brandLogoUrl: "",
        updatedAt: new Date(),
      }
    );
  },

  async updatePreferences(
    tx: DbTransaction,
    tenantId: string,
    input: Partial<{
      lateFineMode: LateFineMode;
      lateFineAmountMinor: number;
      lateFineGraceDays: number;
      lateFineMaxMinor: number;
      onlineAdmissionEnabled: boolean;
      onlineAdmissionNote: string;
    }>,
    actor: AuthenticatedTenantActor
  ) {
    const current = await this.getPreferences(tx, tenantId);
    const next = { ...current, ...input, tenantId, updatedAt: new Date() };
    const [row] = await tx
      .insert(schoolPreferences)
      .values(next)
      .onConflictDoUpdate({ target: schoolPreferences.tenantId, set: { ...input, updatedAt: new Date() } })
      .returning();
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "SETTINGS",
      action: "UPDATE_PREFERENCES",
      entityType: "SchoolPreferences",
      entityId: tenantId,
      summary: `Updated school preferences (${Object.keys(input).join(", ")}).`,
    });
    return row;
  },

  // ---------------------------------------------------------------- late fines
  /** Unpaid challans past their due date, with the fine they carry and the fine due now. */
  async listOverdue(tx: DbTransaction, tenantId: string, asOf: string) {
    const prefs = await this.getPreferences(tx, tenantId);
    const rule: LateFineRule = {
      mode: prefs.lateFineMode,
      amountMinor: prefs.lateFineAmountMinor,
      graceDays: prefs.lateFineGraceDays,
      maxMinor: prefs.lateFineMaxMinor,
    };
    const rows = await tx
      .select({
        id: feeChallans.id,
        challanNo: feeChallans.challanNo,
        billingMonth: feeChallans.billingMonth,
        dueDate: feeChallans.dueDate,
        balanceMinor: feeChallans.balanceMinor,
        lateFeeMinor: feeChallans.lateFeeMinor,
        lateFeeWaivedMinor: feeChallans.lateFeeWaivedMinor,
        studentId: students.id,
        studentName: sql<string>`btrim(concat_ws(' ', ${students.firstName}, nullif(nullif(trim(${students.lastName}), ''), '-')))`,
        admissionNo: students.admissionNo,
      })
      .from(feeChallans)
      .innerJoin(students, eq(feeChallans.studentId, students.id))
      .where(
        and(
          eq(feeChallans.tenantId, tenantId),
          inArray(feeChallans.status, ["UNPAID", "PARTIAL"]),
          gt(feeChallans.balanceMinor, 0),
          lt(feeChallans.dueDate, asOf)
        )
      )
      .orderBy(asc(feeChallans.dueDate), asc(feeChallans.challanNo));
    return {
      rule,
      asOf,
      challans: rows.map((r) => {
        const target = computeLateFine(rule, r.dueDate, asOf);
        return {
          ...r,
          daysLate: daysBetween(r.dueDate, asOf),
          fineDueMinor: Math.max(0, target - r.lateFeeMinor - r.lateFeeWaivedMinor),
        };
      }),
    };
  },

  /**
   * Adds the late fine each overdue challan should carry on `asOf`, posting
   * Dr Fee Receivable / Cr Late Fee Fines. Running it twice charges nothing extra,
   * and fines already waived are never charged again.
   */
  async applyLateFines(
    tx: DbTransaction,
    tenantId: string,
    input: { asOf: string; challanIds?: string[] },
    actor: AuthenticatedTenantActor
  ) {
    if (input.asOf > today()) throw new DomainError("FUTURE_DATE", 400, "Fines can't be applied for a future date.");
    const { rule, challans } = await this.listOverdue(tx, tenantId, input.asOf);
    if (rule.mode === "NONE" || rule.amountMinor <= 0) {
      throw new DomainError("FINES_OFF", 400, "Late fines are switched off. Set the fine rule first.");
    }
    const due = challans.filter((c) => c.fineDueMinor > 0 && (!input.challanIds || input.challanIds.includes(c.id)));
    if (due.length === 0) return { applied: 0, totalMinor: 0 };
    const acc = await accountIds(tx, tenantId);
    const entryDate = today();
    let total = 0;
    let appliedCount = 0;

    for (const c of due) {
      // Lock and re-read so two cashiers can't fine the same challan twice.
      const [locked] = await tx
        .select()
        .from(feeChallans)
        .where(and(eq(feeChallans.tenantId, tenantId), eq(feeChallans.id, c.id)))
        .limit(1)
        .for("update");
      if (!locked || locked.balanceMinor <= 0 || locked.status === "VOID" || locked.status === "PAID") continue;
      const inc = computeLateFine(rule, locked.dueDate, input.asOf) - locked.lateFeeMinor - locked.lateFeeWaivedMinor;
      if (inc <= 0) continue;
      await AccountingService.postJournalEntry(
        tx,
        {
          tenantId,
          campusId: locked.campusId,
          entryDate,
          description: `Late fine on ${locked.challanNo} (${c.daysLate} days late)`,
          sourceType: "LATE_FEE",
          sourceId: locked.id,
          lines: [
            { accountId: acc.receivable, debitMinor: inc, creditMinor: 0, memo: `Late fine ${locked.challanNo}` },
            { accountId: acc.fines, debitMinor: 0, creditMinor: inc, memo: `Late fine ${locked.challanNo}` },
          ],
        },
        actor
      );
      const fine = locked.lateFeeMinor + inc;
      await tx
        .update(feeChallans)
        .set({
          lateFeeMinor: fine,
          netPayableMinor: sql`${feeChallans.netPayableMinor} + ${inc}`,
          balanceMinor: sql`${feeChallans.balanceMinor} + ${inc}`,
          updatedAt: new Date(),
        })
        .where(and(eq(feeChallans.tenantId, tenantId), eq(feeChallans.id, locked.id)));
      await syncFineLine(tx, tenantId, locked.id, fine);
      total += inc;
      appliedCount += 1;
    }

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "FEES",
      action: "APPLY_LATE_FINES",
      entityType: "FeeChallan",
      summary: `Applied late fines on ${appliedCount} challan${appliedCount === 1 ? "" : "s"} as of ${input.asOf} (${total} paisa).`,
    });
    return { applied: appliedCount, totalMinor: total };
  },

  /** Removes the unpaid part of a challan's fine (Dr Late Fee Fines / Cr Fee Receivable). */
  async waiveLateFine(tx: DbTransaction, tenantId: string, challanId: string, reason: string, actor: AuthenticatedTenantActor) {
    const [c] = await tx
      .select()
      .from(feeChallans)
      .where(and(eq(feeChallans.tenantId, tenantId), eq(feeChallans.id, challanId)))
      .limit(1)
      .for("update");
    if (!c) throw new DomainError("CHALLAN_NOT_FOUND", 404, "Fee challan not found.");
    const amount = Math.min(c.lateFeeMinor, c.balanceMinor);
    if (c.status === "VOID" || amount <= 0) throw new DomainError("NO_FINE_TO_WAIVE", 400, `${c.challanNo} has no unpaid fine.`);
    const acc = await accountIds(tx, tenantId);
    await AccountingService.postJournalEntry(
      tx,
      {
        tenantId,
        campusId: c.campusId,
        entryDate: today(),
        description: `Late fine waived on ${c.challanNo}${reason ? `: ${reason}` : ""}`,
        sourceType: "LATE_FEE",
        sourceId: c.id,
        lines: [
          { accountId: acc.fines, debitMinor: amount, creditMinor: 0, memo: `Fine waived ${c.challanNo}` },
          { accountId: acc.receivable, debitMinor: 0, creditMinor: amount, memo: `Fine waived ${c.challanNo}` },
        ],
      },
      actor
    );
    const fine = c.lateFeeMinor - amount;
    const balance = c.balanceMinor - amount;
    await tx
      .update(feeChallans)
      .set({
        lateFeeMinor: fine,
        lateFeeWaivedMinor: c.lateFeeWaivedMinor + amount,
        netPayableMinor: c.netPayableMinor - amount,
        balanceMinor: balance,
        status: balance <= 0 ? "PAID" : c.paidMinor > 0 ? "PARTIAL" : "UNPAID",
        updatedAt: new Date(),
      })
      .where(eq(feeChallans.id, c.id));
    await syncFineLine(tx, tenantId, c.id, fine);
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "FEES",
      action: "WAIVE_LATE_FINE",
      entityType: "FeeChallan",
      entityId: c.id,
      summary: `Waived ${amount} paisa late fine on ${c.challanNo}${reason ? `: ${reason}` : ""}.`,
    });
    return { waivedMinor: amount };
  },

  // ---------------------------------------------------------------- scheduled charges
  async listStudentItems(tx: DbTransaction, tenantId: string, studentId: string) {
    return tx
      .select({
        id: studentFeeItems.id,
        feeHeadId: studentFeeItems.feeHeadId,
        feeHeadName: feeHeads.name,
        billingMonth: studentFeeItems.billingMonth,
        amountMinor: studentFeeItems.amountMinor,
        description: studentFeeItems.description,
        challanId: studentFeeItems.challanId,
        challanNo: feeChallans.challanNo,
      })
      .from(studentFeeItems)
      .innerJoin(feeHeads, eq(studentFeeItems.feeHeadId, feeHeads.id))
      .leftJoin(feeChallans, eq(studentFeeItems.challanId, feeChallans.id))
      .where(and(eq(studentFeeItems.tenantId, tenantId), eq(studentFeeItems.studentId, studentId)))
      .orderBy(asc(studentFeeItems.billingMonth), asc(studentFeeItems.createdAt));
  },

  /** Schedules a charge for a student, optionally split into monthly instalments. */
  async addStudentItems(
    tx: DbTransaction,
    tenantId: string,
    input: { studentId: string; feeHeadId: string; totalMinor: number; startMonth: string; instalments: number; description?: string },
    actor: AuthenticatedTenantActor
  ) {
    const [stu] = await tx.select({ id: students.id, name: sql<string>`btrim(concat_ws(' ', ${students.firstName}, nullif(nullif(trim(${students.lastName}), ''), '-')))` }).from(students).where(and(eq(students.tenantId, tenantId), eq(students.id, input.studentId))).limit(1);
    if (!stu) throw new DomainError("STUDENT_NOT_FOUND", 404, "Student not found.");
    const [head] = await tx.select().from(feeHeads).where(and(eq(feeHeads.tenantId, tenantId), eq(feeHeads.id, input.feeHeadId))).limit(1);
    if (!head) throw new DomainError("FEE_HEAD_NOT_FOUND", 404, "Fee head not found.");
    const n = Math.round(input.instalments);
    if (n < 1 || n > 12) throw new DomainError("INVALID_INSTALMENTS", 400, "Instalments must be between 1 and 12.");
    if (input.totalMinor < n * 100) throw new DomainError("INVALID_AMOUNT", 400, "The amount is too small for that many instalments.");
    const parts = splitInstalments(input.totalMinor, n);
    const label = input.description?.trim() || head.name;
    const rows = await tx
      .insert(studentFeeItems)
      .values(
        parts.map((amountMinor, i) => ({
          tenantId,
          studentId: stu.id,
          feeHeadId: head.id,
          billingMonth: addMonths(input.startMonth, i),
          amountMinor,
          description: n > 1 ? `${label} (instalment ${i + 1} of ${n})` : label,
          createdByUserId: actor.id,
        }))
      )
      .returning();
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "FEES",
      action: "SCHEDULE_CHARGE",
      entityType: "Student",
      entityId: stu.id,
      summary: `Scheduled ${label} for ${stu.name}: ${input.totalMinor} paisa in ${n} instalment(s) from ${input.startMonth}.`,
    });
    return rows;
  },

  /**
   * Schedules a structured Admission Fee Package (Monthly Tuition, Admission Fee,
   * Registration Fee, Annual Dues, AC Charges, Refundable Security Fee).
   * Only Annual Dues can be split into 1, 2, or 3 monthly instalments; all other
   * charges are billed in full in `startMonth` (Voucher #1).
   */
  async createAdmissionFeePackage(
    tx: DbTransaction,
    tenantId: string,
    input: {
      studentId: string;
      tuitionFeeMinor?: number;
      admissionFeeMinor?: number;
      registrationFeeMinor?: number;
      annualDuesMinor?: number;
      acChargesMinor?: number;
      securityFeeMinor?: number;
      installments: number; // 1, 2, or 3
      startMonth: string; // YYYY-MM
      dueDate?: string; // YYYY-MM-DD (required when issueFirstVoucherNow is true)
      issueFirstVoucherNow?: boolean;
      includeMonthlyTuition?: boolean;
    },
    actor: AuthenticatedTenantActor
  ) {
    const [stu] = await tx
      .select({
        id: students.id,
        name: sql<string>`btrim(concat_ws(' ', ${students.firstName}, nullif(nullif(trim(${students.lastName}), ''), '-')))`,
      })
      .from(students)
      .where(and(eq(students.tenantId, tenantId), eq(students.id, input.studentId)))
      .limit(1)
      .for("update");
    if (!stu) throw new DomainError("STUDENT_NOT_FOUND", 404, "Student not found.");

    const n = Math.round(input.installments);
    if (n < 1 || n > 3) {
      throw new DomainError(
        "INVALID_INSTALMENTS",
        400,
        "Admission fee package instalments must be 1, 2, or 3."
      );
    }

    const tuitionMinor = Math.max(0, Math.round(input.tuitionFeeMinor ?? 0));
    const headSpecs = [
      { code: "ADMISSION", name: "Admission Fee", accountCode: "4020", minor: Math.max(0, Math.round(input.admissionFeeMinor ?? 0)), splitAllowed: false },
      { code: "REGISTRATION", name: "Registration Fee", accountCode: "4020", minor: Math.max(0, Math.round(input.registrationFeeMinor ?? 0)), splitAllowed: false },
      { code: "ANNUAL_DUES", name: "Annual Dues", accountCode: "4030", minor: Math.max(0, Math.round(input.annualDuesMinor ?? 0)), splitAllowed: true },
      { code: "AC_CHARGES", name: "AC Charges", accountCode: "4030", minor: Math.max(0, Math.round(input.acChargesMinor ?? 0)), splitAllowed: false },
      { code: "SECURITY", name: "Security Deposit (refundable)", accountCode: "2030", minor: Math.max(0, Math.round(input.securityFeeMinor ?? 0)), splitAllowed: false },
    ].filter((h) => h.minor > 0);

    if (headSpecs.length === 0 && tuitionMinor === 0) {
      throw new DomainError(
        "EMPTY_ADMISSION_PACKAGE",
        400,
        "Enter at least one non-zero admission or tuition fee component."
      );
    }

    for (const spec of headSpecs) {
      if (spec.splitAllowed && n > 1 && spec.minor < n * 100) {
        throw new DomainError(
          "INVALID_AMOUNT",
          400,
          `${spec.name} is too small to split into ${n} instalments.`
        );
      }
    }

    const existingHeads = await tx
      .select()
      .from(feeHeads)
      .where(and(eq(feeHeads.tenantId, tenantId), eq(feeHeads.isActive, true)));
    const headByCode = new Map(existingHeads.map((h) => [h.code, h]));

    // Ensure all needed standard fee heads exist even on older tenants
    const neededSpecs = [
      ...(tuitionMinor > 0
        ? [{ code: "TUITION", name: "Monthly Tuition Fee", accountCode: "4010", isRecurring: true }]
        : []),
      ...headSpecs.map((s) => ({
        code: s.code,
        name: s.name,
        accountCode: s.accountCode,
        isRecurring: false,
      })),
    ];
    const missingSpecs = neededSpecs.filter((s) => !headByCode.has(s.code));
    if (missingSpecs.length > 0) {
      const accMap = await AccountingService.getAccountMap(tx, tenantId);
      const fallbackAcc = accMap.get("4030") ?? accMap.get("4020") ?? accMap.get("4010");
      if (!fallbackAcc) {
        throw new DomainError("MISSING_COA", 500, "School chart of accounts is missing revenue accounts.");
      }
      for (const spec of missingSpecs) {
        const revAcc = accMap.get(spec.accountCode) ?? fallbackAcc;
        const [inserted] = await tx
          .insert(feeHeads)
          .values({
            tenantId,
            code: spec.code,
            name: spec.name,
            revenueAccountId: revAcc.id,
            isRecurring: spec.isRecurring,
            defaultAmountMinor: 0,
          })
          .onConflictDoNothing()
          .returning();
        if (inserted) {
          headByCode.set(spec.code, inserted);
        } else {
          const [refetched] = await tx
            .select()
            .from(feeHeads)
            .where(and(eq(feeHeads.tenantId, tenantId), eq(feeHeads.code, spec.code)))
            .limit(1);
          if (refetched) headByCode.set(spec.code, refetched);
        }
      }
    }

    const toInsert: Array<{
      tenantId: string;
      studentId: string;
      feeHeadId: string;
      billingMonth: string;
      amountMinor: number;
      description: string;
      createdByUserId: string;
    }> = [];

    let totalMinor = 0;
    // Editable Month-1 Tuition Fee is billed in full in startMonth (not split across instalments).
    if (tuitionMinor > 0) {
      const tuitionHead = headByCode.get("TUITION");
      if (!tuitionHead) {
        throw new DomainError("FEE_HEAD_NOT_FOUND", 500, "Fee head TUITION is unavailable.");
      }
      totalMinor += tuitionMinor;
      toInsert.push({
        tenantId,
        studentId: stu.id,
        feeHeadId: tuitionHead.id,
        billingMonth: input.startMonth,
        amountMinor: tuitionMinor,
        description: `Monthly Tuition Fee (${input.startMonth})`,
        createdByUserId: actor.id,
      });
    }

    for (const spec of headSpecs) {
      const head = headByCode.get(spec.code);
      if (!head) {
        throw new DomainError("FEE_HEAD_NOT_FOUND", 500, `Fee head ${spec.code} is unavailable.`);
      }
      totalMinor += spec.minor;
      const effectivePartsCount = spec.splitAllowed ? n : 1;
      const parts = splitInstalments(spec.minor, effectivePartsCount);
      for (let i = 0; i < parts.length; i++) {
        toInsert.push({
          tenantId,
          studentId: stu.id,
          feeHeadId: head.id,
          billingMonth: addMonths(input.startMonth, i),
          amountMinor: parts[i],
          description:
            effectivePartsCount > 1
              ? `${spec.name} (instalment ${i + 1} of ${effectivePartsCount})`
              : spec.name,
          createdByUserId: actor.id,
        });
      }
    }

    const createdItems = await tx.insert(studentFeeItems).values(toInsert).returning();

    let challan: typeof feeChallans.$inferSelect | null = null;
    let skippedExisting = false;

    if (input.issueFirstVoucherNow) {
      const dueDate = input.dueDate || `${input.startMonth}-10`;
      // When an explicit editable tuitionFeeMinor was supplied, bill only the scheduled
      // items so Month-1 tuition isn't double-charged from class_fee_structures.
      const onlyScheduledItems = tuitionMinor > 0 ? true : !input.includeMonthlyTuition;
      const gen = await FeesService.generateChallans(
        tx,
        tenantId,
        {
          billingMonth: input.startMonth,
          dueDate,
          studentId: stu.id,
          onlyScheduledItems,
        },
        actor
      );
      challan = gen.generated[0] ?? null;
      skippedExisting = gen.skippedExisting > 0 && !challan;
    }

      const annualDuesSplit = headSpecs.some((s) => s.splitAllowed) && n > 1;
      await appendTenantAuditLog(tx, {
        tenantId,
        actorUserId: actor.id,
        actorName: actor.fullName,
        actorRole: actor.role,
        module: "FEES",
        action: "CREATE_ADMISSION_PACKAGE",
        entityType: "Student",
        entityId: stu.id,
        summary: `Created admission fee package for ${stu.name}: ${totalMinor} paisa${
          annualDuesSplit ? ` (Annual Dues in ${n} instalments from ${input.startMonth})` : ` for ${input.startMonth}`
        }${challan ? ` · issued ${challan.challanNo} (due ${challan.dueDate})` : ""}.`,
      });

    return {
      scheduledCount: createdItems.length,
      totalMinor,
      installments: n,
      startMonth: input.startMonth,
      challan,
      skippedExisting,
    };
  },

  async deleteStudentItem(tx: DbTransaction, tenantId: string, itemId: string) {
    // Atomic guarded delete: never deletes an item that was concurrently attached to a challan.
    const deleted = await tx
      .delete(studentFeeItems)
      .where(
        and(
          eq(studentFeeItems.tenantId, tenantId),
          eq(studentFeeItems.id, itemId),
          isNull(studentFeeItems.challanId)
        )
      )
      .returning({ id: studentFeeItems.id });
    if (deleted.length === 0) {
      const [exists] = await tx
        .select({ id: studentFeeItems.id, challanId: studentFeeItems.challanId })
        .from(studentFeeItems)
        .where(and(eq(studentFeeItems.tenantId, tenantId), eq(studentFeeItems.id, itemId)))
        .limit(1);
      if (!exists) throw new DomainError("ITEM_NOT_FOUND", 404, "Charge not found.");
      throw new DomainError("ITEM_BILLED", 409, "This charge is already on a challan. Void the challan first.");
    }
    return { ok: true };
  },

  // ---------------------------------------------------------------- advances & deposits
  async walletSummary(tx: DbTransaction, tenantId: string, studentId: string) {
    const { advance, depositRefunded } = await advanceBalance(tx, tenantId, studentId);
    const paid = await depositPaid(tx, tenantId, studentId);
    const entries = await tx
      .select({
        id: studentWalletEntries.id,
        kind: studentWalletEntries.kind,
        amountMinor: studentWalletEntries.amountMinor,
        paymentMode: studentWalletEntries.paymentMode,
        note: studentWalletEntries.note,
        createdAt: studentWalletEntries.createdAt,
        challanNo: feeChallans.challanNo,
      })
      .from(studentWalletEntries)
      .leftJoin(feeChallans, eq(studentWalletEntries.challanId, feeChallans.id))
      .where(and(eq(studentWalletEntries.tenantId, tenantId), eq(studentWalletEntries.studentId, studentId)))
      .orderBy(desc(studentWalletEntries.createdAt))
      .limit(50);
    return { advanceMinor: advance, depositHeldMinor: Math.max(0, paid - depositRefunded), depositPaidMinor: paid, entries };
  },

  /**
   * Uses a student's advance to pay their open challans, oldest first.
   * Each use is a normal fee receipt (mode ADVANCE): Dr Advance Fees Received / Cr Fee Receivable.
   */
  async applyAdvance(tx: DbTransaction, tenantId: string, studentId: string, actor: AuthenticatedTenantActor, onlyChallanId?: string) {
    const stu = await lockStudent(tx, tenantId, studentId);
    let { advance } = await advanceBalance(tx, tenantId, studentId);
    if (advance <= 0) return { appliedMinor: 0, receipts: [] as string[] };
    const open = await tx
      .select()
      .from(feeChallans)
      .where(
        and(
          eq(feeChallans.tenantId, tenantId),
          eq(feeChallans.studentId, stu.id),
          inArray(feeChallans.status, ["UNPAID", "PARTIAL"]),
          gt(feeChallans.balanceMinor, 0),
          onlyChallanId ? eq(feeChallans.id, onlyChallanId) : undefined
        )
      )
      .orderBy(asc(feeChallans.dueDate), asc(feeChallans.challanNo))
      .for("update");
    const acc = await accountIds(tx, tenantId);
    const receipts: string[] = [];
    let applied = 0;
    for (const c of open) {
      if (advance <= 0) break;
      const amount = Math.min(advance, c.balanceMinor);
      const receiptNo = await nextDocumentNumber(tx, tenantId, "RCP", "RCP");
      const je = await AccountingService.postJournalEntry(
        tx,
        {
          tenantId,
          campusId: c.campusId,
          entryDate: today(),
          description: `Fee Receipt ${receiptNo} for ${c.challanNo} (paid from advance)`,
          sourceType: "FEE_PAYMENT",
          sourceId: c.id,
          lines: [
            { accountId: acc.advances, debitMinor: amount, creditMinor: 0, memo: `Advance used, ${receiptNo}` },
            { accountId: acc.receivable, debitMinor: 0, creditMinor: amount, memo: `Settlement against ${c.challanNo}` },
          ],
        },
        actor
      );
      const [payment] = await tx
        .insert(feePayments)
        .values({
          tenantId,
          campusId: c.campusId,
          challanId: c.id,
          studentId: stu.id,
          receiptNo,
          amountMinor: amount,
          paymentMode: "ADVANCE",
          referenceNo: "Advance balance",
          collectedByUserId: actor.id,
          journalEntryId: je.id,
        })
        .returning();
      await tx
        .update(feeChallans)
        .set({
          paidMinor: c.paidMinor + amount,
          balanceMinor: c.balanceMinor - amount,
          status: c.balanceMinor - amount <= 0 ? "PAID" : "PARTIAL",
          updatedAt: new Date(),
        })
        .where(eq(feeChallans.id, c.id));
      await tx.insert(studentWalletEntries).values({
        tenantId,
        studentId: stu.id,
        kind: "ADVANCE_APPLIED",
        amountMinor: amount,
        paymentMode: "ADVANCE",
        challanId: c.id,
        feePaymentId: payment.id,
        journalEntryId: je.id,
        note: `Paid ${c.challanNo}`,
        createdByUserId: actor.id,
      });
      advance -= amount;
      applied += amount;
      receipts.push(receiptNo);
    }
    return { appliedMinor: applied, receipts };
  },

  /** Money received ahead of any challan: Dr Cash/Bank / Cr Advance Fees Received. Used on open challans straight away. */
  async receiveAdvance(
    tx: DbTransaction,
    tenantId: string,
    input: { studentId: string; amountMinor: number; paymentMode: FeePaymentMode; note?: string },
    actor: AuthenticatedTenantActor
  ) {
    const amountMinor = Math.round(input.amountMinor);
    if (!Number.isFinite(amountMinor) || amountMinor <= 0) throw new DomainError("INVALID_AMOUNT", 400, "Enter the amount received.");
    if (input.paymentMode === "ADVANCE") throw new DomainError("INVALID_MODE", 400, "Choose how the money was paid.");
    const stu = await lockStudent(tx, tenantId, input.studentId);
    const acc = await accountIds(tx, tenantId);
    const receiptNo = await nextDocumentNumber(tx, tenantId, "ADV", "ADV");
    const je = await AccountingService.postJournalEntry(
      tx,
      {
        tenantId,
        campusId: stu.campusId,
        entryDate: today(),
        description: `Advance fee ${receiptNo} from ${formatStudentName(stu.firstName, stu.lastName)} (${stu.admissionNo})`,
        sourceType: "FEE_ADVANCE",
        sourceId: stu.id,
        lines: [
          { accountId: cashOrBank(acc, input.paymentMode), debitMinor: amountMinor, creditMinor: 0, memo: `Advance ${receiptNo} (${input.paymentMode})` },
          { accountId: acc.advances, debitMinor: 0, creditMinor: amountMinor, memo: `Advance held for ${stu.admissionNo}` },
        ],
      },
      actor
    );
    await tx.insert(studentWalletEntries).values({
      tenantId,
      studentId: stu.id,
      kind: "ADVANCE_IN",
      amountMinor,
      paymentMode: input.paymentMode,
      journalEntryId: je.id,
      note: input.note?.trim() || receiptNo,
      createdByUserId: actor.id,
    });
    const used = await this.applyAdvance(tx, tenantId, stu.id, actor);
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "FEES",
      action: "RECEIVE_ADVANCE",
      entityType: "Student",
      entityId: stu.id,
      summary: `Received advance ${receiptNo} of ${amountMinor} paisa; ${used.appliedMinor} used on open challans.`,
    });
    return { receiptNo, appliedMinor: used.appliedMinor, receipts: used.receipts };
  },

  /** Pays back unused advance (Dr Advance Fees Received) or a security deposit (Dr Security Deposits) in cash or bank. */
  async refund(
    tx: DbTransaction,
    tenantId: string,
    input: { studentId: string; kind: "ADVANCE" | "DEPOSIT"; amountMinor: number; paymentMode: FeePaymentMode; note?: string },
    actor: AuthenticatedTenantActor
  ) {
    if (input.amountMinor <= 0) throw new DomainError("INVALID_AMOUNT", 400, "Enter the amount to refund.");
    if (input.paymentMode === "ADVANCE") throw new DomainError("INVALID_MODE", 400, "Choose how the refund is paid.");
    const stu = await lockStudent(tx, tenantId, input.studentId);
    const summary = await this.walletSummary(tx, tenantId, stu.id);
    const available = input.kind === "ADVANCE" ? summary.advanceMinor : summary.depositHeldMinor;
    if (input.amountMinor > available) {
      throw new DomainError(
        "REFUND_TOO_LARGE",
        400,
        input.kind === "ADVANCE"
          ? `Only ${available / 100} rupees of advance is unused.`
          : `Only ${available / 100} rupees of paid security deposit is held for this student.`
      );
    }
    const acc = await accountIds(tx, tenantId);
    const je = await AccountingService.postJournalEntry(
      tx,
      {
        tenantId,
        campusId: stu.campusId,
        entryDate: today(),
        description: `${input.kind === "ADVANCE" ? "Advance" : "Security deposit"} refunded to ${formatStudentName(stu.firstName, stu.lastName)} (${stu.admissionNo})`,
        sourceType: input.kind === "ADVANCE" ? "FEE_ADVANCE" : "DEPOSIT_REFUND",
        sourceId: stu.id,
        lines: [
          { accountId: input.kind === "ADVANCE" ? acc.advances : acc.deposits, debitMinor: input.amountMinor, creditMinor: 0, memo: "Refund" },
          { accountId: cashOrBank(acc, input.paymentMode), debitMinor: 0, creditMinor: input.amountMinor, memo: `Refund (${input.paymentMode})` },
        ],
      },
      actor
    );
    await tx.insert(studentWalletEntries).values({
      tenantId,
      studentId: stu.id,
      kind: input.kind === "ADVANCE" ? "ADVANCE_REFUND" : "DEPOSIT_REFUND",
      amountMinor: input.amountMinor,
      paymentMode: input.paymentMode,
      journalEntryId: je.id,
      note: input.note?.trim() || "",
      createdByUserId: actor.id,
    });
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "FEES",
      action: input.kind === "ADVANCE" ? "REFUND_ADVANCE" : "REFUND_DEPOSIT",
      entityType: "Student",
      entityId: stu.id,
      summary: `Refunded ${input.amountMinor} paisa ${input.kind === "ADVANCE" ? "advance" : "security deposit"} (${je.voucherNo}).`,
    });
    return { voucherNo: je.voucherNo };
  },

  // ---------------------------------------------------------------- families
  /** Families (guardians with at least one student), with children and what they owe. */
  async listFamilies(tx: DbTransaction, tenantId: string) {
    const rows = await tx
      .select({
        guardianId: guardians.id,
        familyCode: guardians.familyCode,
        guardianName: guardians.fullName,
        phone: guardians.phone,
        studentId: students.id,
        studentName: sql<string>`btrim(concat_ws(' ', ${students.firstName}, nullif(nullif(trim(${students.lastName}), ''), '-')))`,
        admissionNo: students.admissionNo,
        status: students.status,
      })
      .from(guardians)
      .innerJoin(studentGuardians, eq(studentGuardians.guardianId, guardians.id))
      .innerJoin(students, eq(studentGuardians.studentId, students.id))
      .where(eq(guardians.tenantId, tenantId))
      .orderBy(asc(guardians.familyCode), asc(students.admissionNo));
    const dues = await tx
      .select({ studentId: feeChallans.studentId, due: sql<number>`SUM(${feeChallans.balanceMinor})::bigint` })
      .from(feeChallans)
      .where(and(eq(feeChallans.tenantId, tenantId), inArray(feeChallans.status, ["UNPAID", "PARTIAL"])))
      .groupBy(feeChallans.studentId);
    const dueBy = new Map(dues.map((d) => [d.studentId, Number(d.due)]));

    const families = new Map<string, { guardianId: string; familyCode: string; guardianName: string; phone: string; dueMinor: number; children: Array<{ studentId: string; name: string; admissionNo: string; status: string; dueMinor: number }> }>();
    for (const r of rows) {
      const f = families.get(r.guardianId) ?? { guardianId: r.guardianId, familyCode: r.familyCode, guardianName: r.guardianName, phone: r.phone, dueMinor: 0, children: [] };
      const due = dueBy.get(r.studentId) ?? 0;
      f.children.push({ studentId: r.studentId, name: r.studentName, admissionNo: r.admissionNo, status: r.status, dueMinor: due });
      f.dueMinor += due;
      families.set(r.guardianId, f);
    }
    const list = Array.from(families.values());

    // Guardians entered twice for siblings (same phone, different family): offer to merge.
    const byPhone = new Map<string, string[]>();
    for (const f of list) {
      const key = f.phone.replace(/\D/g, "").slice(-10);
      if (key.length < 7) continue;
      byPhone.set(key, [...(byPhone.get(key) ?? []), f.guardianId]);
    }
    const possibleDuplicates = Array.from(byPhone.values()).filter((ids) => ids.length > 1);
    return { families: list, possibleDuplicates };
  },

  async familyDetail(tx: DbTransaction, tenantId: string, guardianId: string) {
    const [g] = await tx.select().from(guardians).where(and(eq(guardians.tenantId, tenantId), eq(guardians.id, guardianId))).limit(1);
    if (!g) throw new DomainError("FAMILY_NOT_FOUND", 404, "Family not found.");
    const rawChildren = await tx
      .select({
        studentId: students.id,
        name: sql<string>`btrim(concat_ws(' ', ${students.firstName}, nullif(nullif(trim(${students.lastName}), ''), '-')))`,
        admissionNo: students.admissionNo,
        status: students.status,
        className: classes.name,
        sectionName: sections.name,
      })
      .from(studentGuardians)
      .innerJoin(students, eq(studentGuardians.studentId, students.id))
      .leftJoin(enrollments, and(eq(enrollments.tenantId, tenantId), eq(enrollments.studentId, students.id), eq(enrollments.status, "ENROLLED")))
      .leftJoin(classes, eq(enrollments.classId, classes.id))
      .leftJoin(sections, eq(enrollments.sectionId, sections.id))
      .where(and(eq(studentGuardians.tenantId, tenantId), eq(studentGuardians.guardianId, g.id)))
      .orderBy(asc(students.admissionNo));
    // Deduplicate children if a student has multiple ENROLLED rows across academic years.
    const children = [...new Map(rawChildren.map((c) => [c.studentId, c])).values()];
    const ids = children.map((c) => c.studentId);
    const challans = ids.length
      ? await tx
          .select({
            id: feeChallans.id,
            studentId: feeChallans.studentId,
            challanNo: feeChallans.challanNo,
            billingMonth: feeChallans.billingMonth,
            dueDate: feeChallans.dueDate,
            netPayableMinor: feeChallans.netPayableMinor,
            lateFeeMinor: feeChallans.lateFeeMinor,
            paidMinor: feeChallans.paidMinor,
            balanceMinor: feeChallans.balanceMinor,
            status: feeChallans.status,
          })
          .from(feeChallans)
          .where(and(eq(feeChallans.tenantId, tenantId), inArray(feeChallans.studentId, ids), inArray(feeChallans.status, ["UNPAID", "PARTIAL"]), gt(feeChallans.balanceMinor, 0)))
          .orderBy(asc(feeChallans.dueDate), asc(feeChallans.challanNo))
      : [];
    // Single GROUP BY query instead of N+1 per-child wallet queries.
    const walletRows = ids.length
      ? await tx
          .select({
            studentId: studentWalletEntries.studentId,
            bal: sql<number>`COALESCE(SUM(CASE WHEN ${studentWalletEntries.kind} IN ('ADVANCE_IN','ADVANCE_RESTORED') THEN ${studentWalletEntries.amountMinor}
                                              WHEN ${studentWalletEntries.kind} IN ('ADVANCE_APPLIED','ADVANCE_REFUND') THEN -${studentWalletEntries.amountMinor}
                                              ELSE 0 END), 0)::bigint`,
          })
          .from(studentWalletEntries)
          .where(and(eq(studentWalletEntries.tenantId, tenantId), inArray(studentWalletEntries.studentId, ids)))
          .groupBy(studentWalletEntries.studentId)
      : [];
    const walletByStudent = new Map(walletRows.map((w) => [w.studentId, Number(w.bal)]));
    return {
      guardian: { id: g.id, familyCode: g.familyCode, fullName: g.fullName, phone: g.phone, cnic: g.cnic, address: g.address },
      children: children.map((c) => ({ ...c, advanceMinor: walletByStudent.get(c.studentId) ?? 0 })),
      challans,
      totalDueMinor: challans.reduce((t, c) => t + c.balanceMinor, 0),
    };
  },

  /**
   * One payment for several siblings: split over the family's open challans, oldest due first.
   * Each share is a normal receipt (idempotent per challan), so a retry never double-charges.
   */
  async collectFamilyPayment(
    tx: DbTransaction,
    tenantId: string,
    input: {
      guardianId: string;
      amountMinor: number;
      paymentMode: FeePaymentMode;
      referenceNo?: string;
      bankReceiptUrl?: string;
      bankReceiptName?: string;
      idempotencyKey: string;
    },
    actor: AuthenticatedTenantActor
  ) {
    if (input.paymentMode === "ADVANCE") throw new DomainError("INVALID_MODE", 400, "Choose how the money was paid.");
    // A retry of a payment that already went through returns the original receipts.
    const claim = await claimIdempotencyKey(tx, tenantId, "FAMILY_PAYMENT", input.idempotencyKey);
    if (claim.kind === "replay") return { ...(claim.body as { receipts: Array<{ challanNo: string; receiptNo: string; amountMinor: number }>; totalMinor: number }), replayed: true };
    const detail = await this.familyDetail(tx, tenantId, input.guardianId);
    if (input.amountMinor <= 0) throw new DomainError("INVALID_AMOUNT", 400, "Enter the amount received.");
    if (input.amountMinor > detail.totalDueMinor) {
      throw new DomainError(
        "OVERPAYMENT_REJECTED",
        400,
        `The family owes ${detail.totalDueMinor / 100} rupees. Record anything extra as an advance for one child.`
      );
    }
    let left = input.amountMinor;
    const receipts: Array<{ challanNo: string; receiptNo: string; amountMinor: number }> = [];
    let attachedReceipt = false;
    for (const c of detail.challans) {
      if (left <= 0) break;
      const amount = Math.min(left, c.balanceMinor);
      // Store the bank slip attachment once on the first receipt of the family batch
      // to avoid duplicating up to 2.85 MB of base64 across every sibling challan row.
      const attachNow = !attachedReceipt && Boolean(input.bankReceiptUrl);
      const res = (await FeesService.collectFeePayment(
        tx,
        tenantId,
        {
          challanId: c.id,
          amountMinor: amount,
          paymentMode: input.paymentMode,
          referenceNo: input.referenceNo || `Family ${detail.guardian.familyCode}`,
          bankReceiptUrl: attachNow ? input.bankReceiptUrl : undefined,
          bankReceiptName: attachNow ? input.bankReceiptName : undefined,
          idempotencyKey: `${input.idempotencyKey}:${c.id}`,
        },
        actor
      )) as { payment?: { receiptNo: string } };
      if (attachNow) attachedReceipt = true;
      receipts.push({ challanNo: c.challanNo, receiptNo: res.payment?.receiptNo ?? "", amountMinor: amount });
      left -= amount;
    }
    const result = { receipts, totalMinor: input.amountMinor, replayed: false };
    await completeIdempotencyKey(tx, tenantId, "FAMILY_PAYMENT", claim.key, 201, result);
    return result;
  },

  /** Merges guardians entered separately for siblings into one family. */
  async mergeFamilies(tx: DbTransaction, tenantId: string, input: { keepGuardianId: string; mergeGuardianIds: string[] }, actor: AuthenticatedTenantActor) {
    const ids = [...new Set(input.mergeGuardianIds.filter((id) => id !== input.keepGuardianId))];
    if (ids.length === 0) throw new DomainError("NOTHING_TO_MERGE", 400, "Choose at least one other family to merge.");
    const allIds = [input.keepGuardianId, ...ids].sort();
    const all = await tx
      .select()
      .from(guardians)
      .where(and(eq(guardians.tenantId, tenantId), inArray(guardians.id, allIds)))
      .orderBy(asc(guardians.id))
      .for("update");
    if (all.length !== ids.length + 1) throw new DomainError("FAMILY_NOT_FOUND", 404, "Family not found.");
    const links = await tx.select().from(studentGuardians).where(and(eq(studentGuardians.tenantId, tenantId), inArray(studentGuardians.guardianId, ids)));
    const kept = new Set(
      (await tx.select({ s: studentGuardians.studentId }).from(studentGuardians).where(and(eq(studentGuardians.tenantId, tenantId), eq(studentGuardians.guardianId, input.keepGuardianId)))).map((r) => r.s)
    );
    const toInsertLinks: Array<typeof studentGuardians.$inferInsert> = [];
    for (const l of links) {
      if (!kept.has(l.studentId)) {
        toInsertLinks.push({ ...l, guardianId: input.keepGuardianId });
        kept.add(l.studentId);
      }
    }
    if (toInsertLinks.length > 0) {
      await tx.insert(studentGuardians).values(toInsertLinks).onConflictDoNothing();
    }
    await tx.delete(studentGuardians).where(and(eq(studentGuardians.tenantId, tenantId), inArray(studentGuardians.guardianId, ids)));
    // Guardians with a parent-portal login are kept (unlinked) so the login isn't orphaned.
    await tx.delete(guardians).where(and(eq(guardians.tenantId, tenantId), inArray(guardians.id, ids), isNull(guardians.portalUserId)));
    const keep = all.find((g) => g.id === input.keepGuardianId)!;
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "SIS",
      action: "MERGE_FAMILIES",
      entityType: "Guardian",
      entityId: keep.id,
      summary: `Merged ${ids.length} family record(s) into ${keep.familyCode} (${keep.fullName}).`,
    });
    return { familyCode: keep.familyCode, moved: links.length };
  },

  /** Existing families with this phone number, for the sibling check on admission and inquiries. */
  async findFamiliesByPhone(tx: DbTransaction, tenantId: string, phone: string) {
    const digits = phone.replace(/\D/g, "").slice(-10);
    if (digits.length < 7) return [];
    const rows = await tx
      .select({ guardianId: guardians.id, familyCode: guardians.familyCode, fullName: guardians.fullName, phone: guardians.phone })
      .from(guardians)
      .where(and(eq(guardians.tenantId, tenantId), sql`right(regexp_replace(${guardians.phone}, '[^0-9]', '', 'g'), 10) = ${digits}`))
      .limit(5);
    const out = [];
    for (const r of rows) {
      const kids = await tx
        .select({ name: sql<string>`btrim(concat_ws(' ', ${students.firstName}, nullif(nullif(trim(${students.lastName}), ''), '-')))` })
        .from(studentGuardians)
        .innerJoin(students, eq(studentGuardians.studentId, students.id))
        .where(and(eq(studentGuardians.tenantId, tenantId), eq(studentGuardians.guardianId, r.guardianId), ne(students.status, "WITHDRAWN")));
      out.push({ ...r, children: kids.map((k) => k.name) });
    }
    return out;
  },
};
