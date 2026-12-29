import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import {
  payrollRuns,
  payslips,
  salaryComponents,
  salaryPayments,
  staffAdvances,
  staffAttendance,
  staffMembers,
  staffSalaryItems,
  type AdvanceAllocation,
  type PayslipLine,
  type SalaryPaymentMode,
  type StaffAttendanceStatus,
} from "@/db/schema/payroll";
import type { AuthenticatedTenantActor } from "@/core/auth/session";
import type { TenantRow } from "@/core/db/tenant-db";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError } from "@/core/db/http-errors";
import { AccountingService } from "@/modules/accounting/accounting.service";
import {
  PayslipCalcError,
  allocateRecovery,
  computePayslip,
  daysInMonth,
  summariseAttendance,
} from "./payslip-calc";
import { getPayrollAccountIds } from "./staff.service";

function audit(
  tx: DbTransaction,
  actor: AuthenticatedTenantActor,
  action: string,
  entityType: string,
  entityId: string | null,
  summary: string,
  metadata?: Record<string, unknown>
) {
  return appendTenantAuditLog(tx, {
    tenantId: actor.tenantId,
    actorUserId: actor.id,
    actorName: actor.fullName,
    actorRole: actor.role,
    module: "PAYROLL",
    action,
    entityType,
    entityId,
    summary,
    metadata,
  });
}

function schoolHeader(tenant: TenantRow) {
  const s = (tenant.settings ?? {}) as { address?: string; phone?: string };
  return { name: tenant.name, address: s.address ?? "", phone: s.phone ?? "" };
}

export function periodLabel(periodKey: string) {
  const [y, m] = periodKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function calc(input: Parameters<typeof computePayslip>[0]) {
  try {
    return computePayslip(input);
  } catch (err) {
    if (err instanceof PayslipCalcError) throw new DomainError("INVALID_PAYSLIP", 400, err.message);
    throw err;
  }
}

async function loadRun(tx: DbTransaction, tenantId: string, runId: string, lock = false) {
  const q = tx
    .select()
    .from(payrollRuns)
    .where(and(eq(payrollRuns.tenantId, tenantId), eq(payrollRuns.id, runId)))
    .limit(1);
  const [run] = lock ? await q.for("update") : await q;
  if (!run) throw new DomainError("PAYROLL_RUN_NOT_FOUND", 404, "Payroll run not found.");
  return run;
}

function assertDraft(run: typeof payrollRuns.$inferSelect) {
  if (run.status === "FINALIZED") {
    throw new DomainError(
      "PAYROLL_FINALIZED",
      409,
      `Payroll for ${periodLabel(run.periodKey)} is finalised. Reopen it to make changes.`
    );
  }
  if (run.status === "PENDING_APPROVAL") {
    throw new DomainError(
      "PAYROLL_PENDING_APPROVAL",
      409,
      `Payroll for ${periodLabel(run.periodKey)} is awaiting School Owner approval and cannot be edited.`
    );
  }
}

function slipStatus(paid: number, net: number) {
  return paid <= 0 ? "UNPAID" : paid >= net ? "PAID" : "PARTIAL";
}

/** Builds fresh payslip rows for every staff member employed during the month. */
async function buildPayslips(
  tx: DbTransaction,
  tenantId: string,
  run: typeof payrollRuns.$inferSelect,
  onlyStaffIds?: string[]
) {
  const from = `${run.periodKey}-01`;
  const to = `${run.periodKey}-${String(run.daysInPeriod).padStart(2, "0")}`;

  const staff = await tx
    .select()
    .from(staffMembers)
    .where(
      and(
        eq(staffMembers.tenantId, tenantId),
        eq(staffMembers.approvalStatus, "APPROVED"),
        sql`(${staffMembers.joinDate} IS NULL OR ${staffMembers.joinDate} <= ${to})`,
        sql`(${staffMembers.status} = 'ACTIVE' OR ${staffMembers.leaveDate} >= ${from})`,
        onlyStaffIds ? inArray(staffMembers.id, onlyStaffIds) : undefined
      )
    )
    .orderBy(asc(staffMembers.fullName));
  if (!staff.length) return [];
  const staffIds = staff.map((s) => s.id);

  const [items, att, advances] = [
    await tx
      .select({
        staffId: staffSalaryItems.staffId,
        amountMinor: staffSalaryItems.amountMinor,
        name: salaryComponents.name,
        kind: salaryComponents.kind,
      })
      .from(staffSalaryItems)
      .innerJoin(salaryComponents, eq(salaryComponents.id, staffSalaryItems.componentId))
      .where(and(eq(staffSalaryItems.tenantId, tenantId), inArray(staffSalaryItems.staffId, staffIds))),
    await tx
      .select({ staffId: staffAttendance.staffId, status: staffAttendance.status })
      .from(staffAttendance)
      .where(
        and(
          eq(staffAttendance.tenantId, tenantId),
          inArray(staffAttendance.staffId, staffIds),
          gte(staffAttendance.attendanceDate, from),
          lte(staffAttendance.attendanceDate, to)
        )
      ),
    await tx
      .select()
      .from(staffAdvances)
      .where(
        and(
          eq(staffAdvances.tenantId, tenantId),
          eq(staffAdvances.approvalStatus, "APPROVED"),
          inArray(staffAdvances.staffId, staffIds),
          lte(staffAdvances.issuedOn, to),
          sql`${staffAdvances.recoveredMinor} < ${staffAdvances.amountMinor}`
        )
      )
      .orderBy(asc(staffAdvances.issuedOn)),
  ];

  const itemsBy = new Map<string, PayslipLine[]>();
  for (const it of items) {
    const list = itemsBy.get(it.staffId) ?? [];
    list.push({ name: it.name, kind: it.kind, amountMinor: it.amountMinor });
    itemsBy.set(it.staffId, list);
  }
  const attBy = new Map<string, StaffAttendanceStatus[]>();
  for (const a of att) {
    const list = attBy.get(a.staffId) ?? [];
    list.push(a.status);
    attBy.set(a.staffId, list);
  }
  const advBy = new Map<string, typeof advances>();
  for (const a of advances) {
    const list = advBy.get(a.staffId) ?? [];
    list.push(a);
    advBy.set(a.staffId, list);
  }

  // Staff without any salary set (e.g. an owner who isn't on payroll) are left out.
  const paid = staff.filter(
    (s) => s.basicSalaryMinor > 0 || (itemsBy.get(s.id) ?? []).some((l) => l.kind === "EARNING" && l.amountMinor > 0)
  );
  return paid.map((s) => {
    const lines = itemsBy.get(s.id) ?? [];
    const attendance = summariseAttendance(attBy.get(s.id) ?? [], run.daysInPeriod);
    const openAdv = advBy.get(s.id) ?? [];
    const requestedRecovery = openAdv.reduce(
      (sum, a) => sum + Math.min(a.monthlyInstallmentMinor, a.amountMinor - a.recoveredMinor),
      0
    );
    const amounts = calc({
      basicMinor: s.basicSalaryMinor,
      items: lines,
      attendance,
      daysInPeriod: run.daysInPeriod,
      deductAbsences: run.deductAbsences,
      advanceRecoveryMinor: requestedRecovery,
    });
    return {
      tenantId,
      runId: run.id,
      staffId: s.id,
      employeeCode: s.employeeCode,
      staffName: s.fullName,
      designation: s.designation,
      basicMinor: amounts.basicMinor,
      allowancesMinor: amounts.allowancesMinor,
      unpaidDays: String(amounts.unpaidDays),
      absenceDeductionMinor: amounts.absenceDeductionMinor,
      bonusMinor: 0,
      withholdingsMinor: amounts.withholdingsMinor,
      otherDeductionMinor: 0,
      advanceRecoveryMinor: amounts.advanceRecoveryMinor,
      grossMinor: amounts.grossMinor,
      netMinor: amounts.netMinor,
      attendance,
      lines,
      advanceAllocations: [] as AdvanceAllocation[],
      remarks: "",
    };
  });
}

export const PayrollService = {
  async listRuns(tx: DbTransaction, tenantId: string) {
    const res = await tx.execute<{
      id: string;
      period_key: string;
      status: string;
      posting_date: string;
      finalized_at: string | null;
      submitted_at: string | null;
      rejection_reason: string;
      staff_count: number;
      gross: number;
      net: number;
      paid: number;
    }>(sql`
      SELECT r.id, r.period_key, r.status, r.posting_date::text, r.finalized_at,
             r.submitted_at, r.rejection_reason,
             COUNT(p.id)::int AS staff_count,
             COALESCE(SUM(p.gross_minor), 0)::bigint AS gross,
             COALESCE(SUM(p.net_minor), 0)::bigint AS net,
             COALESCE(SUM(p.paid_minor), 0)::bigint AS paid
      FROM payroll_runs r
      LEFT JOIN payslips p ON p.run_id = r.id AND p.tenant_id = r.tenant_id
      WHERE r.tenant_id = ${tenantId}
      GROUP BY r.id
      ORDER BY r.period_key DESC
    `);
    return res.rows.map((r) => ({
      id: r.id,
      periodKey: r.period_key,
      label: periodLabel(r.period_key),
      status: r.status,
      postingDate: r.posting_date,
      finalizedAt: r.finalized_at,
      submittedAt: r.submitted_at,
      rejectionReason: r.rejection_reason ?? "",
      staffCount: Number(r.staff_count),
      grossMinor: Number(r.gross),
      netMinor: Number(r.net),
      paidMinor: Number(r.paid),
    }));
  },

  async createRun(
    tx: DbTransaction,
    tenantId: string,
    input: { periodKey: string; deductAbsences: boolean; postingDate?: string },
    actor: AuthenticatedTenantActor
  ) {
    const days = daysInMonth(input.periodKey);
    const postingDate = input.postingDate || `${input.periodKey}-${String(days).padStart(2, "0")}`;
    const [existing] = await tx
      .select({ id: payrollRuns.id })
      .from(payrollRuns)
      .where(and(eq(payrollRuns.tenantId, tenantId), eq(payrollRuns.periodKey, input.periodKey)))
      .limit(1);
    if (existing) {
      throw new DomainError("PAYROLL_RUN_EXISTS", 409, `Payroll for ${periodLabel(input.periodKey)} already exists.`);
    }
    let run: typeof payrollRuns.$inferSelect;
    try {
      const [inserted] = await tx
        .insert(payrollRuns)
        .values({
          tenantId,
          periodKey: input.periodKey,
          daysInPeriod: days,
          deductAbsences: input.deductAbsences,
          postingDate,
          createdByUserId: actor.id,
        })
        .returning();
      run = inserted;
    } catch (err) {
      const pg =
        (err as { code?: string; cause?: { code?: string } })?.code ??
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pg === "23505") {
        throw new DomainError("PAYROLL_RUN_EXISTS", 409, `Payroll for ${periodLabel(input.periodKey)} already exists.`);
      }
      throw err;
    }
    const rows = await buildPayslips(tx, tenantId, run);
    if (!rows.length) {
      throw new DomainError(
        "NO_STAFF",
        409,
        "No staff have a salary set for that month. Set salaries from the Staff tab first."
      );
    }
    await tx.insert(payslips).values(rows);
    await audit(tx, actor, "CREATE_PAYROLL_RUN", "PayrollRun", run.id, `Generated payroll for ${periodLabel(run.periodKey)} (${rows.length} staff)`);
    return { run, payslipCount: rows.length };
  },

  /**
   * Rebuilds a draft run from current salaries and attendance. Manual bonus, other
   * deduction and remarks are kept; advance recovery is recalculated.
   */
  async recalculateRun(tx: DbTransaction, tenantId: string, runId: string, actor: AuthenticatedTenantActor) {
    const run = await loadRun(tx, tenantId, runId, true);
    assertDraft(run);
    const old = await tx
      .select()
      .from(payslips)
      .where(and(eq(payslips.tenantId, tenantId), eq(payslips.runId, runId)));
    const keep = new Map(old.map((p) => [p.staffId, p]));
    const rows = await buildPayslips(tx, tenantId, run);
    const merged = rows.map((r) => {
      const prev = keep.get(r.staffId);
      if (!prev || (prev.bonusMinor === 0 && prev.otherDeductionMinor === 0 && !prev.remarks)) return r;
      const amounts = calc({
        basicMinor: r.basicMinor,
        items: r.lines,
        attendance: r.attendance,
        daysInPeriod: run.daysInPeriod,
        deductAbsences: run.deductAbsences,
        bonusMinor: prev.bonusMinor,
        otherDeductionMinor: prev.otherDeductionMinor,
        advanceRecoveryMinor: r.advanceRecoveryMinor,
      });
      return {
        ...r,
        bonusMinor: amounts.bonusMinor,
        otherDeductionMinor: amounts.otherDeductionMinor,
        advanceRecoveryMinor: amounts.advanceRecoveryMinor,
        grossMinor: amounts.grossMinor,
        netMinor: amounts.netMinor,
        remarks: prev.remarks,
      };
    });
    // Update in place so payslip ids stay stable; drop staff no longer on the payroll.
    const keepStaff = new Set(merged.map((m) => m.staffId));
    const dropIds = old.filter((p) => !keepStaff.has(p.staffId)).map((p) => p.id);
    if (dropIds.length) {
      await tx.delete(payslips).where(and(eq(payslips.tenantId, tenantId), inArray(payslips.id, dropIds)));
    }
    if (merged.length > 0) {
      await tx
        .insert(payslips)
        .values(merged)
        .onConflictDoUpdate({
          target: [payslips.tenantId, payslips.runId, payslips.staffId],
          set: {
            employeeCode: sql`excluded.employee_code`,
            staffName: sql`excluded.staff_name`,
            designation: sql`excluded.designation`,
            basicMinor: sql`excluded.basic_minor`,
            allowancesMinor: sql`excluded.allowances_minor`,
            unpaidDays: sql`excluded.unpaid_days`,
            absenceDeductionMinor: sql`excluded.absence_deduction_minor`,
            bonusMinor: sql`excluded.bonus_minor`,
            withholdingsMinor: sql`excluded.withholdings_minor`,
            otherDeductionMinor: sql`excluded.other_deduction_minor`,
            advanceRecoveryMinor: sql`excluded.advance_recovery_minor`,
            grossMinor: sql`excluded.gross_minor`,
            netMinor: sql`excluded.net_minor`,
            attendance: sql`excluded.attendance`,
            lines: sql`excluded.lines`,
            advanceAllocations: sql`excluded.advance_allocations`,
            remarks: sql`excluded.remarks`,
            updatedAt: sql`now()`,
          },
        });
    }
    await tx.update(payrollRuns).set({ updatedAt: new Date() }).where(eq(payrollRuns.id, runId));
    await audit(tx, actor, "RECALCULATE_PAYROLL", "PayrollRun", runId, `Recalculated payroll for ${periodLabel(run.periodKey)}`);
    return { payslipCount: merged.length };
  },

  async getRun(tx: DbTransaction, tenantId: string, runId: string, tenant?: TenantRow) {
    const run = await loadRun(tx, tenantId, runId);
    const slips = await tx
      .select()
      .from(payslips)
      .where(and(eq(payslips.tenantId, tenantId), eq(payslips.runId, runId)))
      .orderBy(asc(payslips.staffName));
    const staffRows = slips.length
      ? await tx
          .select({
            id: staffMembers.id,
            department: staffMembers.department,
            paymentMode: staffMembers.salaryPaymentMode,
            bankName: staffMembers.bankName,
            bankAccount: staffMembers.bankAccount,
            cnic: staffMembers.cnic,
          })
          .from(staffMembers)
          .where(and(eq(staffMembers.tenantId, tenantId), inArray(staffMembers.id, slips.map((s) => s.staffId))))
      : [];
    const staffBy = new Map(staffRows.map((s) => [s.id, s]));
    const totals = slips.reduce(
      (t, p) => ({
        grossMinor: t.grossMinor + p.grossMinor,
        deductionsMinor:
          t.deductionsMinor + p.absenceDeductionMinor + p.otherDeductionMinor + p.withholdingsMinor + p.advanceRecoveryMinor,
        netMinor: t.netMinor + p.netMinor,
        paidMinor: t.paidMinor + p.paidMinor,
      }),
      { grossMinor: 0, deductionsMinor: 0, netMinor: 0, paidMinor: 0 }
    );
    return {
      school: tenant ? schoolHeader(tenant) : null,
      run: { ...run, label: periodLabel(run.periodKey) },
      totals,
      payslips: slips.map((p) => ({
        ...p,
        unpaidDays: Number(p.unpaidDays),
        department: staffBy.get(p.staffId)?.department ?? "",
        paymentMode: staffBy.get(p.staffId)?.paymentMode ?? "CASH",
        bankName: staffBy.get(p.staffId)?.bankName ?? "",
        bankAccount: staffBy.get(p.staffId)?.bankAccount ?? "",
        cnic: staffBy.get(p.staffId)?.cnic ?? "",
      })),
    };
  },

  async updatePayslip(
    tx: DbTransaction,
    tenantId: string,
    payslipId: string,
    input: {
      bonusMinor?: number;
      otherDeductionMinor?: number;
      advanceRecoveryMinor?: number;
      absenceDeductionMinor?: number;
      remarks?: string;
    },
    actor: AuthenticatedTenantActor
  ) {
    const [initialSlip] = await tx
      .select({ id: payslips.id, runId: payslips.runId })
      .from(payslips)
      .where(and(eq(payslips.tenantId, tenantId), eq(payslips.id, payslipId)))
      .limit(1);
    if (!initialSlip) throw new DomainError("PAYSLIP_NOT_FOUND", 404, "Payslip not found.");
    const run = await loadRun(tx, tenantId, initialSlip.runId, true);
    assertDraft(run);
    // Re-read after locking the parent run so concurrent recalculation cannot drop the slip mid-edit.
    const [slip] = await tx
      .select()
      .from(payslips)
      .where(and(eq(payslips.tenantId, tenantId), eq(payslips.id, payslipId)))
      .limit(1);
    if (!slip) throw new DomainError("PAYSLIP_NOT_FOUND", 404, "Payslip not found.");

    if (input.advanceRecoveryMinor !== undefined && input.advanceRecoveryMinor > 0) {
      const periodEnd = `${run.periodKey}-${String(daysInMonth(run.periodKey)).padStart(2, "0")}`;
      const [o] = await tx
        .select({
          outstanding: sql<number>`COALESCE(SUM(${staffAdvances.amountMinor} - ${staffAdvances.recoveredMinor}), 0)::bigint`,
        })
        .from(staffAdvances)
        .where(
          and(
            eq(staffAdvances.tenantId, tenantId),
            eq(staffAdvances.approvalStatus, "APPROVED"),
            eq(staffAdvances.staffId, slip.staffId),
            lte(staffAdvances.issuedOn, periodEnd)
          )
        );
      const outstanding = Number(o?.outstanding ?? 0);
      if (input.advanceRecoveryMinor > outstanding) {
        throw new DomainError(
          "RECOVERY_TOO_LARGE",
          400,
          `Advance recovery can't be more than the outstanding advance (PKR ${(outstanding / 100).toLocaleString("en-PK")}).`
        );
      }
    }

    const amounts = calc({
      basicMinor: slip.basicMinor,
      items: slip.lines,
      attendance: slip.attendance,
      daysInPeriod: run.daysInPeriod,
      deductAbsences: run.deductAbsences,
      bonusMinor: input.bonusMinor ?? slip.bonusMinor,
      otherDeductionMinor: input.otherDeductionMinor ?? slip.otherDeductionMinor,
      advanceRecoveryMinor: input.advanceRecoveryMinor ?? slip.advanceRecoveryMinor,
      absenceDeductionOverrideMinor: input.absenceDeductionMinor ?? slip.absenceDeductionMinor,
    });
    const requestedRecovery = input.advanceRecoveryMinor ?? slip.advanceRecoveryMinor;
    if (amounts.advanceRecoveryMinor < requestedRecovery && input.advanceRecoveryMinor !== undefined) {
      throw new DomainError(
        "RECOVERY_EXCEEDS_PAY",
        400,
        "Advance recovery is larger than the pay left after other deductions."
      );
    }
    const [row] = await tx
      .update(payslips)
      .set({
        bonusMinor: amounts.bonusMinor,
        otherDeductionMinor: amounts.otherDeductionMinor,
        advanceRecoveryMinor: amounts.advanceRecoveryMinor,
        absenceDeductionMinor: amounts.absenceDeductionMinor,
        grossMinor: amounts.grossMinor,
        netMinor: amounts.netMinor,
        remarks: input.remarks !== undefined ? input.remarks.trim() : slip.remarks,
        updatedAt: new Date(),
      })
      .where(and(eq(payslips.tenantId, tenantId), eq(payslips.id, payslipId)))
      .returning();
    await audit(tx, actor, "ADJUST_PAYSLIP", "Payslip", payslipId, `Adjusted payslip for ${slip.staffName}`, input);
    return { payslip: { ...row, unpaidDays: Number(row.unpaidDays) } };
  },

  async removePayslip(tx: DbTransaction, tenantId: string, payslipId: string, actor: AuthenticatedTenantActor) {
    const [initialSlip] = await tx
      .select({ id: payslips.id, runId: payslips.runId })
      .from(payslips)
      .where(and(eq(payslips.tenantId, tenantId), eq(payslips.id, payslipId)))
      .limit(1);
    if (!initialSlip) throw new DomainError("PAYSLIP_NOT_FOUND", 404, "Payslip not found.");
    const run = await loadRun(tx, tenantId, initialSlip.runId, true);
    assertDraft(run);
    // Re-read after locking the parent run so concurrent recalculation cannot drop the slip mid-edit.
    const [slip] = await tx
      .select()
      .from(payslips)
      .where(and(eq(payslips.tenantId, tenantId), eq(payslips.id, payslipId)))
      .limit(1);
    if (!slip) throw new DomainError("PAYSLIP_NOT_FOUND", 404, "Payslip not found.");
    await tx.delete(payslips).where(and(eq(payslips.tenantId, tenantId), eq(payslips.id, payslipId)));
    await audit(tx, actor, "REMOVE_PAYSLIP", "Payslip", payslipId, `Removed ${slip.staffName} from ${periodLabel(run.periodKey)} payroll`);
    return { deleted: true };
  },

  async deleteRun(tx: DbTransaction, tenantId: string, runId: string, actor: AuthenticatedTenantActor) {
    const run = await loadRun(tx, tenantId, runId, true);
    assertDraft(run);
    await tx.delete(payrollRuns).where(and(eq(payrollRuns.tenantId, tenantId), eq(payrollRuns.id, runId)));
    await audit(tx, actor, "DELETE_PAYROLL_RUN", "PayrollRun", runId, `Deleted draft payroll for ${periodLabel(run.periodKey)}`);
    return { deleted: true };
  },

  /** HR submits a Draft/Rejected payroll run for School Owner approval. */
  async submitRun(tx: DbTransaction, tenantId: string, runId: string, actor: AuthenticatedTenantActor) {
    const run = await loadRun(tx, tenantId, runId, true);
    assertDraft(run);
    const [slip] = await tx
      .select({ id: payslips.id })
      .from(payslips)
      .where(and(eq(payslips.tenantId, tenantId), eq(payslips.runId, runId)))
      .limit(1);
    if (!slip) throw new DomainError("EMPTY_PAYROLL", 409, "This payroll run has no payslips.");
    const [updated] = await tx
      .update(payrollRuns)
      .set({
        status: "PENDING_APPROVAL",
        submittedAt: new Date(),
        submittedByUserId: actor.id,
        rejectionReason: "",
        updatedAt: new Date(),
      })
      .where(and(eq(payrollRuns.tenantId, tenantId), eq(payrollRuns.id, runId)))
      .returning();
    await audit(tx, actor, "SUBMIT_PAYROLL_RUN", "PayrollRun", runId, `Submitted payroll for ${periodLabel(run.periodKey)} for Owner approval`);
    return { run: updated };
  },

  /** School Owner rejects a submitted payroll run back to HR with a reason. */
  async rejectRun(tx: DbTransaction, tenantId: string, runId: string, reason: string, actor: AuthenticatedTenantActor) {
    const run = await loadRun(tx, tenantId, runId, true);
    if (run.status !== "PENDING_APPROVAL") {
      throw new DomainError("NOT_PENDING_APPROVAL", 409, "Only payroll runs awaiting approval can be rejected.");
    }
    const cleanReason = reason.trim() || "Rejected by School Owner";
    const [updated] = await tx
      .update(payrollRuns)
      .set({
        status: "REJECTED",
        rejectionReason: cleanReason,
        approvedByUserId: actor.id,
        approvedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(payrollRuns.tenantId, tenantId), eq(payrollRuns.id, runId)))
      .returning();
    await audit(tx, actor, "REJECT_PAYROLL_RUN", "PayrollRun", runId, `Owner rejected payroll for ${periodLabel(run.periodKey)}: ${cleanReason}`);
    return { run: updated };
  },

  /** Posts the month's salary journal and applies advance recoveries (School Owner approval). */
  async finalizeRun(tx: DbTransaction, tenantId: string, runId: string, actor: AuthenticatedTenantActor) {
    const run = await loadRun(tx, tenantId, runId, true);
    if (run.status === "FINALIZED") {
      throw new DomainError("PAYROLL_FINALIZED", 409, `Payroll for ${periodLabel(run.periodKey)} is already finalised.`);
    }
    if (run.status === "REJECTED") {
      throw new DomainError("PAYROLL_REJECTED", 409, "Rejected payroll runs must be corrected and resubmitted before finalising.");
    }
    const slips = await tx
      .select()
      .from(payslips)
      .where(and(eq(payslips.tenantId, tenantId), eq(payslips.runId, runId)))
      .orderBy(asc(payslips.staffName));
    if (!slips.length) throw new DomainError("EMPTY_PAYROLL", 409, "This payroll run has no payslips.");

    // Apply advance recoveries oldest-first (issued on or before period end), locking advances so two runs can't over-recover.
    const periodEnd = `${run.periodKey}-${String(daysInMonth(run.periodKey)).padStart(2, "0")}`;
    await AccountingService.assertFiscalPeriodOpen(tx, tenantId, run.postingDate);
    const staffWithRecovery = slips.filter((s) => s.advanceRecoveryMinor > 0).map((s) => s.staffId);
    const advances = staffWithRecovery.length
      ? await tx
          .select()
          .from(staffAdvances)
          .where(
            and(
              eq(staffAdvances.tenantId, tenantId),
              eq(staffAdvances.approvalStatus, "APPROVED"),
              inArray(staffAdvances.staffId, staffWithRecovery),
              lte(staffAdvances.issuedOn, periodEnd),
              sql`${staffAdvances.recoveredMinor} < ${staffAdvances.amountMinor}`
            )
          )
          .orderBy(asc(staffAdvances.issuedOn), asc(staffAdvances.createdAt))
          .for("update")
      : [];
    for (const slip of slips) {
      if (slip.advanceRecoveryMinor <= 0) continue;
      const open = advances
        .filter((a) => a.staffId === slip.staffId)
        .map((a) => ({ id: a.id, outstandingMinor: a.amountMinor - a.recoveredMinor }));
      const outstanding = open.reduce((s, a) => s + a.outstandingMinor, 0);
      if (slip.advanceRecoveryMinor > outstanding) {
        throw new DomainError(
          "RECOVERY_TOO_LARGE",
          409,
          `${slip.staffName}'s advance recovery is more than the outstanding advance. Recalculate the payroll.`
        );
      }
      const alloc = allocateRecovery(slip.advanceRecoveryMinor, open);
      for (const a of alloc) {
        await tx
          .update(staffAdvances)
          .set({ recoveredMinor: sql`${staffAdvances.recoveredMinor} + ${a.amountMinor}` })
          .where(and(eq(staffAdvances.tenantId, tenantId), eq(staffAdvances.id, a.advanceId)));
        const adv = advances.find((x) => x.id === a.advanceId);
        if (adv) adv.recoveredMinor += a.amountMinor;
      }
      await tx
        .update(payslips)
        .set({ advanceAllocations: alloc })
        .where(and(eq(payslips.tenantId, tenantId), eq(payslips.id, slip.id)));
    }

    const sum = (f: (s: (typeof slips)[number]) => number) => slips.reduce((t, s) => t + f(s), 0);
    const expense = sum((s) => s.grossMinor - s.absenceDeductionMinor - s.otherDeductionMinor);
    const net = sum((s) => s.netMinor);
    const withholdings = sum((s) => s.withholdingsMinor);
    const recovered = sum((s) => s.advanceRecoveryMinor);
    const acct = await getPayrollAccountIds(tx, tenantId);

    let journalEntryId: string | null = null;
    let voucherNo: string | null = null;
    if (expense > 0) {
      const lines = [
        { accountId: acct.salaryExpense, debitMinor: expense, creditMinor: 0, memo: `Salaries for ${periodLabel(run.periodKey)}` },
        { accountId: acct.salariesPayable, debitMinor: 0, creditMinor: net, memo: "Net salaries payable" },
        { accountId: acct.withholdings, debitMinor: 0, creditMinor: withholdings, memo: "Tax / EOBI / PF withheld" },
        { accountId: acct.advances, debitMinor: 0, creditMinor: recovered, memo: "Advance recoveries" },
      ].filter((l) => l.debitMinor > 0 || l.creditMinor > 0);
      const entry = await AccountingService.postJournalEntry(
        tx,
        {
          tenantId,
          entryDate: run.postingDate,
          description: `Payroll for ${periodLabel(run.periodKey)} (${slips.length} staff)`,
          sourceType: "PAYROLL_RUN",
          sourceId: run.id,
          lines,
        },
        actor
      );
      journalEntryId = entry.id;
      voucherNo = entry.voucherNo;
    }

    await tx
      .update(payrollRuns)
      .set({
        status: "FINALIZED",
        journalEntryId,
        finalizedAt: new Date(),
        finalizedByUserId: actor.id,
        approvedByUserId: actor.id,
        approvedAt: new Date(),
        rejectionReason: "",
        updatedAt: new Date(),
      })
      .where(and(eq(payrollRuns.tenantId, tenantId), eq(payrollRuns.id, runId)));
    // Payslips with zero net pay are settled immediately.
    await tx
      .update(payslips)
      .set({ status: "PAID" })
      .where(and(eq(payslips.tenantId, tenantId), eq(payslips.runId, runId), eq(payslips.netMinor, 0)));
    await audit(tx, actor, "FINALIZE_PAYROLL", "PayrollRun", runId, `Finalised payroll for ${periodLabel(run.periodKey)}`, {
      expense,
      net,
      withholdings,
      recovered,
      voucherNo,
    });
    return { finalized: true, voucherNo };
  },

  /** Undoes a finalisation (reverses the journal, restores advances) if no salary has been paid yet. */
  async reopenRun(tx: DbTransaction, tenantId: string, runId: string, reason: string, actor: AuthenticatedTenantActor) {
    const run = await loadRun(tx, tenantId, runId, true);
    if (run.status !== "FINALIZED") throw new DomainError("NOT_FINALIZED", 409, "This payroll run is still a draft.");
    // Lock all payslips in deterministic order before checking salary_payments so no concurrent paySalaries can race.
    const slips = await tx
      .select()
      .from(payslips)
      .where(and(eq(payslips.tenantId, tenantId), eq(payslips.runId, runId)))
      .orderBy(asc(payslips.id))
      .for("update");
    const [paid] = await tx
      .select({ id: salaryPayments.id })
      .from(salaryPayments)
      .innerJoin(payslips, eq(payslips.id, salaryPayments.payslipId))
      .where(and(eq(salaryPayments.tenantId, tenantId), eq(payslips.runId, runId)))
      .limit(1);
    if (paid) {
      throw new DomainError(
        "PAYROLL_HAS_PAYMENTS",
        409,
        "Salaries have already been paid from this run, so it can't be reopened. Record corrections in next month's payroll."
      );
    }
    if (run.journalEntryId) {
      await AccountingService.reverseJournalEntry(tx, tenantId, run.journalEntryId, reason || "Payroll reopened", actor, {
        allowedSourceTypes: ["PAYROLL_RUN"],
      });
    }
    for (const slip of slips) {
      for (const a of slip.advanceAllocations ?? []) {
        await tx
          .update(staffAdvances)
          .set({ recoveredMinor: sql`GREATEST(0, ${staffAdvances.recoveredMinor} - ${a.amountMinor})` })
          .where(and(eq(staffAdvances.tenantId, tenantId), eq(staffAdvances.id, a.advanceId)));
      }
    }
    await tx
      .update(payslips)
      .set({ advanceAllocations: [], status: "UNPAID", paidMinor: 0 })
      .where(and(eq(payslips.tenantId, tenantId), eq(payslips.runId, runId)));
    await tx
      .update(payrollRuns)
      .set({
        status: "DRAFT",
        journalEntryId: null,
        finalizedAt: null,
        finalizedByUserId: null,
        submittedAt: null,
        submittedByUserId: null,
        approvedByUserId: null,
        approvedAt: null,
        rejectionReason: "",
        updatedAt: new Date(),
      })
      .where(and(eq(payrollRuns.tenantId, tenantId), eq(payrollRuns.id, runId)));
    await audit(tx, actor, "REOPEN_PAYROLL", "PayrollRun", runId, `Reopened payroll for ${periodLabel(run.periodKey)}`, { reason });
    return { reopened: true };
  },

  /** Pays salary against finalised payslips (partial payments allowed). */
  async paySalaries(
    tx: DbTransaction,
    tenantId: string,
    input: {
      payments: Array<{ payslipId: string; amountMinor?: number }>;
      paymentMode: SalaryPaymentMode;
      paidOn: string;
      referenceNo?: string;
    },
    actor: AuthenticatedTenantActor
  ) {
    const ids = [...new Set(input.payments.map((p) => p.payslipId))];
    if (ids.length !== input.payments.length) {
      throw new DomainError("DUPLICATE_PAYSLIP", 400, "Each payslip can only appear once.");
    }
    // Discover parent runs first, then acquire locks in consistent hierarchy: payroll_runs -> payslips.
    const slipRefs = await tx
      .select({ id: payslips.id, runId: payslips.runId })
      .from(payslips)
      .where(and(eq(payslips.tenantId, tenantId), inArray(payslips.id, ids)));
    if (slipRefs.length !== ids.length) throw new DomainError("PAYSLIP_NOT_FOUND", 404, "Payslip not found.");
    const runIds = [...new Set(slipRefs.map((s) => s.runId))].sort();
    const runs = await tx
      .select()
      .from(payrollRuns)
      .where(and(eq(payrollRuns.tenantId, tenantId), inArray(payrollRuns.id, runIds)))
      .orderBy(asc(payrollRuns.id))
      .for("update");
    if (runs.length !== runIds.length) throw new DomainError("PAYROLL_RUN_NOT_FOUND", 404, "Payroll run not found.");
    if (runs.some((r) => r.status !== "FINALIZED")) {
      throw new DomainError("PAYROLL_NOT_FINALIZED", 409, "Finalise the payroll before paying salaries.");
    }
    const slips = await tx
      .select()
      .from(payslips)
      .where(and(eq(payslips.tenantId, tenantId), inArray(payslips.id, ids)))
      .orderBy(asc(payslips.id))
      .for("update");
    if (slips.length !== ids.length) throw new DomainError("PAYSLIP_NOT_FOUND", 404, "Payslip not found.");
    const acct = await getPayrollAccountIds(tx, tenantId);
    const slipBy = new Map(slips.map((s) => [s.id, s]));

    const plan: Array<{ slip: (typeof slips)[number]; amount: number }> = [];
    for (const p of input.payments) {
      const slip = slipBy.get(p.payslipId)!;
      const due = slip.netMinor - slip.paidMinor;
      const amount = p.amountMinor ?? due;
      if (due <= 0) {
        if (p.amountMinor === undefined) continue; // "pay all" skips settled payslips
        throw new DomainError("ALREADY_PAID", 409, `${slip.staffName}'s salary is already fully paid.`);
      }
      if (amount <= 0 || amount > due) {
        throw new DomainError(
          "INVALID_AMOUNT",
          400,
          `Payment for ${slip.staffName} must be between PKR 1 and PKR ${(due / 100).toLocaleString("en-PK")}.`
        );
      }
      plan.push({ slip, amount });
    }
    if (!plan.length) throw new DomainError("NOTHING_TO_PAY", 409, "All selected salaries are already paid.");

    const total = plan.reduce((s, p) => s + p.amount, 0);
    const label = plan.length === 1 ? plan[0].slip.staffName : `${plan.length} staff`;
    const entry = await AccountingService.postJournalEntry(
      tx,
      {
        tenantId,
        entryDate: input.paidOn,
        description: `Salary paid to ${label}${input.referenceNo ? ` (ref ${input.referenceNo})` : ""}`,
        sourceType: "SALARY_PAYMENT",
        sourceId: plan.length === 1 ? plan[0].slip.id : runIds[0],
        lines: [
          { accountId: acct.salariesPayable, debitMinor: total, creditMinor: 0, memo: `Salary paid to ${label}` },
          {
            accountId: input.paymentMode === "CASH" ? acct.cash : acct.bank,
            debitMinor: 0,
            creditMinor: total,
            memo: input.paymentMode === "CASH" ? "Cash" : "Bank transfer",
          },
        ],
      },
      actor
    );

    for (const { slip, amount } of plan) {
      await tx.insert(salaryPayments).values({
        tenantId,
        payslipId: slip.id,
        staffId: slip.staffId,
        amountMinor: amount,
        paymentMode: input.paymentMode,
        referenceNo: input.referenceNo?.trim() ?? "",
        paidOn: input.paidOn,
        journalEntryId: entry.id,
        paidByUserId: actor.id,
      });
      const paid = slip.paidMinor + amount;
      await tx
        .update(payslips)
        .set({ paidMinor: paid, status: slipStatus(paid, slip.netMinor), updatedAt: new Date() })
        .where(and(eq(payslips.tenantId, tenantId), eq(payslips.id, slip.id)));
    }
    await audit(tx, actor, "PAY_SALARY", "SalaryPayment", entry.id, `Paid salary to ${label}`, {
      totalMinor: total,
      voucherNo: entry.voucherNo,
    });
    return { paidCount: plan.length, totalMinor: total, voucherNo: entry.voucherNo };
  },

  async listPayments(tx: DbTransaction, tenantId: string, runId: string) {
    return tx
      .select({
        id: salaryPayments.id,
        payslipId: salaryPayments.payslipId,
        staffName: payslips.staffName,
        amountMinor: salaryPayments.amountMinor,
        paymentMode: salaryPayments.paymentMode,
        referenceNo: salaryPayments.referenceNo,
        paidOn: salaryPayments.paidOn,
        createdAt: salaryPayments.createdAt,
      })
      .from(salaryPayments)
      .innerJoin(payslips, eq(payslips.id, salaryPayments.payslipId))
      .where(and(eq(salaryPayments.tenantId, tenantId), eq(payslips.runId, runId)))
      .orderBy(desc(salaryPayments.createdAt));
  },
};
