/**
 * Pure payslip arithmetic (integer paisa). No database access, so it is easy to test.
 *
 *   gross       = basic + allowances + bonus
 *   deductions  = absence deduction + other deduction + withholdings + advance recovery
 *   net         = gross - deductions            (never negative)
 *
 * Ledger effect when the run is finalised (see PayrollService.finalizeRun):
 *   Dr Staff Salary Expense        gross - absence deduction - other deduction
 *   Cr Salaries & Wages Payable    net
 *   Cr Payroll Withholdings        withholdings
 *   Cr Staff Advances & Loans      advance recovery
 */

import type { PayslipAttendance, PayslipLine, StaffAttendanceStatus } from "@/db/schema/payroll";

export interface PayslipInput {
  basicMinor: number;
  items: PayslipLine[];
  attendance: PayslipAttendance;
  daysInPeriod: number;
  deductAbsences: boolean;
  bonusMinor?: number;
  otherDeductionMinor?: number;
  /** Requested advance recovery; it is capped at what net pay can cover. */
  advanceRecoveryMinor?: number;
  /** Override the computed absence deduction (manual adjustment in a draft run). */
  absenceDeductionOverrideMinor?: number | null;
}

export interface PayslipAmounts {
  basicMinor: number;
  allowancesMinor: number;
  withholdingsMinor: number;
  unpaidDays: number;
  absenceDeductionMinor: number;
  bonusMinor: number;
  otherDeductionMinor: number;
  advanceRecoveryMinor: number;
  grossMinor: number;
  netMinor: number;
  /** Amount charged to salary expense (gross less absence and other deductions). */
  expenseMinor: number;
}

export class PayslipCalcError extends Error {}

const nonNeg = (n: number | undefined | null) => Math.max(0, Math.round(n ?? 0));

/** Absent days count in full and half days count as 0.5. Leave, late and unmarked days are paid. */
export function unpaidDaysFor(att: PayslipAttendance): number {
  return att.absent + att.halfDay * 0.5;
}

export function summariseAttendance(
  statuses: StaffAttendanceStatus[],
  workingDays: number
): PayslipAttendance {
  const att: PayslipAttendance = { present: 0, absent: 0, late: 0, halfDay: 0, leave: 0, unmarked: 0 };
  for (const s of statuses) {
    if (s === "PRESENT") att.present++;
    else if (s === "ABSENT") att.absent++;
    else if (s === "LATE") att.late++;
    else if (s === "HALF_DAY") att.halfDay++;
    else if (s === "LEAVE") att.leave++;
  }
  att.unmarked = Math.max(0, workingDays - statuses.length);
  return att;
}

export function computePayslip(input: PayslipInput): PayslipAmounts {
  const basicMinor = nonNeg(input.basicMinor);
  const allowancesMinor = input.items
    .filter((i) => i.kind === "EARNING")
    .reduce((s, i) => s + nonNeg(i.amountMinor), 0);
  const withholdingsMinor = input.items
    .filter((i) => i.kind === "DEDUCTION")
    .reduce((s, i) => s + nonNeg(i.amountMinor), 0);
  const bonusMinor = nonNeg(input.bonusMinor);
  const otherDeductionMinor = nonNeg(input.otherDeductionMinor);

  const monthlyPay = basicMinor + allowancesMinor;
  const unpaidDays = input.deductAbsences ? unpaidDaysFor(input.attendance) : 0;
  const days = Math.max(1, input.daysInPeriod);
  const computedAbsence = Math.min(monthlyPay, Math.round((monthlyPay * unpaidDays) / days));
  const absenceDeductionMinor =
    input.absenceDeductionOverrideMinor != null
      ? Math.min(monthlyPay, nonNeg(input.absenceDeductionOverrideMinor))
      : computedAbsence;

  const grossMinor = monthlyPay + bonusMinor;
  const beforeAdvance = grossMinor - absenceDeductionMinor - otherDeductionMinor - withholdingsMinor;
  if (beforeAdvance < 0) {
    throw new PayslipCalcError(
      "Deductions are larger than the salary. Reduce the other deduction or the withholdings."
    );
  }
  const advanceRecoveryMinor = Math.min(nonNeg(input.advanceRecoveryMinor), beforeAdvance);
  const netMinor = beforeAdvance - advanceRecoveryMinor;

  return {
    basicMinor,
    allowancesMinor,
    withholdingsMinor,
    unpaidDays,
    absenceDeductionMinor,
    bonusMinor,
    otherDeductionMinor,
    advanceRecoveryMinor,
    grossMinor,
    netMinor,
    expenseMinor: grossMinor - absenceDeductionMinor - otherDeductionMinor,
  };
}

/** Number of days in a YYYY-MM month. */
export function daysInMonth(periodKey: string): number {
  const [y, m] = periodKey.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Spreads a recovery amount over open advances, oldest first. */
export function allocateRecovery(
  amountMinor: number,
  advances: Array<{ id: string; outstandingMinor: number }>
): Array<{ advanceId: string; amountMinor: number }> {
  let left = nonNeg(amountMinor);
  const out: Array<{ advanceId: string; amountMinor: number }> = [];
  for (const a of advances) {
    if (left <= 0) break;
    const take = Math.min(left, nonNeg(a.outstandingMinor));
    if (take > 0) {
      out.push({ advanceId: a.id, amountMinor: take });
      left -= take;
    }
  }
  return out;
}
