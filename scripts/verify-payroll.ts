import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "../src/db";
import { withTenantDb } from "../src/core/db/tenant-db";
import { provisionSchoolTenant } from "../src/core/saas/provision.service";
import { PlatformService } from "../src/modules/platform/platform.service";
import { AccountingService } from "../src/modules/accounting/accounting.service";
import { StaffService } from "../src/modules/payroll/staff.service";
import { HrHiringService } from "../src/modules/payroll/hr-hiring.service";
import { PayrollService } from "../src/modules/payroll/payroll.service";
import { allocateRecovery, computePayslip, PayslipCalcError } from "../src/modules/payroll/payslip-calc";
import { hasTenantPermission } from "../src/core/auth/permissions";
import { platformUsers } from "../src/db/schema/platform";
import { users } from "../src/db/schema/tenant";
import { hashPassword } from "../src/core/auth/password";
import type { AuthenticatedTenantActor } from "../src/core/auth/session";

const results: string[] = [];
const check = (name: string, ok: boolean, detail = "") =>
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " -- " + detail : ""}`);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const code = (e: any) => e?.code || e?.cause?.code || String(e?.message).slice(0, 90);
const W = { mode: "write" as const };
const NO_ATT = { present: 0, absent: 0, late: 0, halfDay: 0, leave: 0, unmarked: 30 };

async function expectError(name: string, expected: string, fn: () => Promise<unknown>) {
  try {
    await fn();
    check(name, false, "no error");
  } catch (e) {
    check(name, code(e) === expected, code(e));
  }
}

async function main() {
  // ---------------------------------------------------------------- pure maths
  const a = computePayslip({
    basicMinor: 5_000_000,
    items: [
      { name: "HRA", kind: "EARNING", amountMinor: 1_000_000 },
      { name: "Tax", kind: "DEDUCTION", amountMinor: 200_000 },
    ],
    attendance: { ...NO_ATT, absent: 2, halfDay: 1, unmarked: 27 },
    daysInPeriod: 30,
    deductAbsences: true,
  });
  check(
    "absence deduction = (basic+allowances) x unpaid days / days",
    a.unpaidDays === 2.5 && a.absenceDeductionMinor === 500_000 && a.grossMinor === 6_000_000 && a.netMinor === 5_300_000,
    JSON.stringify({ u: a.unpaidDays, abs: a.absenceDeductionMinor, net: a.netMinor })
  );
  check("expense excludes absence deduction", a.expenseMinor === 5_500_000);
  const b = computePayslip({ basicMinor: 1_000_000, items: [], attendance: NO_ATT, daysInPeriod: 30, deductAbsences: true, advanceRecoveryMinor: 5_000_000 });
  check("advance recovery capped at available pay", b.advanceRecoveryMinor === 1_000_000 && b.netMinor === 0);
  let threw = false;
  try {
    computePayslip({ basicMinor: 100, items: [], attendance: NO_ATT, daysInPeriod: 30, deductAbsences: false, otherDeductionMinor: 500 });
  } catch (e) {
    threw = e instanceof PayslipCalcError;
  }
  check("deductions above salary rejected", threw);
  const alloc = allocateRecovery(15, [{ id: "old", outstandingMinor: 10 }, { id: "new", outstandingMinor: 10 }]);
  check("recovery allocated oldest first", alloc.length === 2 && alloc[0].amountMinor === 10 && alloc[1].amountMinor === 5);

  // ---------------------------------------------------------------- permissions
  check(
    "role access: principal sees staff not salaries, teacher sees neither",
    hasTenantPermission("PRINCIPAL", "staff:view") &&
      !hasTenantPermission("PRINCIPAL", "payroll:view") &&
      hasTenantPermission("ACCOUNTANT", "payroll:manage") &&
      !hasTenantPermission("TEACHER", "staff:view") &&
      !hasTenantPermission("TEACHER", "payroll:view")
  );
  check(
    "HR governance RBAC: only owner has users:manage & hr:approve; HR sees only HR/payroll",
    hasTenantPermission("TENANT_OWNER", "users:manage") &&
      hasTenantPermission("TENANT_OWNER", "hr:approve") &&
      !hasTenantPermission("PRINCIPAL", "users:manage") &&
      !hasTenantPermission("HR", "users:manage") &&
      !hasTenantPermission("HR", "hr:approve") &&
      !hasTenantPermission("HR", "sis:students:view") &&
      !hasTenantPermission("HR", "fees:challan:view") &&
      hasTenantPermission("HR", "staff:manage") &&
      hasTenantPermission("HR", "payroll:manage")
  );

  // ---------------------------------------------------------------- database
  const db = getDb();
  const [admin] = await db.select().from(platformUsers).limit(1);
  const stamp = Date.now();
  const p = await provisionSchoolTenant({ schoolName: "Payroll Test", slug: `payroll-test-${stamp}`, planCode: "GROWTH", billingCycle: "MONTHLY", ownerFullName: "Owner", ownerUsername: "owner", ownerEmail: `pr-${stamp}@example.com`, ownerPassword: "TestPassword123!" });
  const T = p.tenant.id;
  const owner: AuthenticatedTenantActor = { id: p.owner.id, tenantId: T, tenantSlug: p.tenant.slug, campusId: p.owner.campusId, username: "owner", fullName: "Owner", email: p.owner.email, role: "TENANT_OWNER" };
  const balances = async () => {
    const l = await withTenantDb(T, (tx) => AccountingService.listLedgerWithBalances(tx, T));
    return Object.fromEntries(l.accounts.map((x) => [x.code, x.netBalanceMinor])) as Record<string, number>;
  };

  try {
    const acc = await balances();
    check("payroll accounts 1300 and 2020 exist for new schools", "1300" in acc && "2020" in acc);

    const teacher = await withTenantDb(T, async (tx) => {
      const [u] = await tx.insert(users).values({ tenantId: T, campusId: p.owner.campusId, username: "teach", email: `t-${stamp}@example.com`, fullName: "Ayesha Teacher", passwordHash: await hashPassword("x-not-used-123"), role: "TEACHER" }).returning();
      return u;
    }, W);

    const imp = await withTenantDb(T, (tx) => StaffService.importFromLogins(tx, T, owner), W);
    const imp2 = await withTenantDb(T, (tx) => StaffService.importFromLogins(tx, T, owner), W);
    check("staff profiles created from logins once", imp.created === 2 && imp2.created === 0, `${imp.created}/${imp2.created}`);

    const clerk = await withTenantDb(T, (tx) => StaffService.createStaff(tx, T, { fullName: "Bilal Clerk", designation: "Clerk", joinDate: "2026-01-01" }, owner), W);
    check("employee codes auto-numbered", clerk!.employeeCode === "EMP-003", clerk!.employeeCode);
    await expectError("duplicate employee code rejected", "DUPLICATE_EMPLOYEE_CODE", () =>
      withTenantDb(T, (tx) => StaffService.createStaff(tx, T, { fullName: "Dup", employeeCode: "emp-003" }, owner), W)
    );
    await expectError("a login can link to only one profile", "USER_ALREADY_LINKED", () =>
      withTenantDb(T, (tx) => StaffService.createStaff(tx, T, { fullName: "Dup Link", userId: teacher.id }, owner), W)
    );

    const list0 = await withTenantDb(T, (tx) => StaffService.listStaff(tx, T, { includeSalary: false }));
    const ayesha = list0.staff.find((s) => s.userId === teacher.id)!;
    check("salary hidden without payroll access", list0.staff.every((s) => s.salary === null) && list0.components.length === 0);

    // Salary structure
    await withTenantDb(T, (tx) => StaffService.createComponents(tx, T, [
      { name: "House Rent Allowance", kind: "EARNING" },
      { name: "Income Tax", kind: "DEDUCTION" },
      { name: "house rent allowance", kind: "EARNING" },
    ], owner), W);
    const withSal = await withTenantDb(T, (tx) => StaffService.listStaff(tx, T, { includeSalary: true }));
    const hra = withSal.components.find((c) => c.name === "House Rent Allowance")!;
    const tax = withSal.components.find((c) => c.name === "Income Tax")!;
    check("salary heads de-duplicated", withSal.components.length === 2);
    await withTenantDb(T, (tx) => StaffService.setSalary(tx, T, ayesha.id, { basicMinor: 5_000_000, paymentMode: "BANK_TRANSFER", bankName: "HBL", bankAccount: "123", items: [{ componentId: hra.id, amountMinor: 1_000_000 }, { componentId: tax.id, amountMinor: 200_000 }] }, owner), W);
    await withTenantDb(T, (tx) => StaffService.setSalary(tx, T, clerk!.id, { basicMinor: 3_000_000, paymentMode: "CASH", bankName: "", bankAccount: "", items: [] }, owner), W);
    await expectError("salary head in use can't be deleted", "COMPONENT_IN_USE", () =>
      withTenantDb(T, (tx) => StaffService.deleteComponent(tx, T, hra.id, owner), W)
    );

    // Attendance (November 2026: 30 days)
    await withTenantDb(T, async (tx) => {
      await StaffService.saveAttendance(tx, T, "2026-11-02", [{ staffId: ayesha.id, status: "ABSENT" }, { staffId: clerk!.id, status: "PRESENT" }], owner);
      await StaffService.saveAttendance(tx, T, "2026-11-03", [{ staffId: ayesha.id, status: "ABSENT" }], owner);
      await StaffService.saveAttendance(tx, T, "2026-11-04", [{ staffId: ayesha.id, status: "HALF_DAY" }], owner);
      await StaffService.saveAttendance(tx, T, "2026-11-05", [{ staffId: ayesha.id, status: "LEAVE" }], owner);
      // re-marking a day replaces, clearing removes
      await StaffService.saveAttendance(tx, T, "2026-11-06", [{ staffId: clerk!.id, status: "ABSENT" }], owner);
      await StaffService.saveAttendance(tx, T, "2026-11-06", [{ staffId: clerk!.id, status: null }], owner);
    }, W);
    const day = await withTenantDb(T, (tx) => StaffService.getAttendanceDay(tx, T, "2026-11-02"));
    check("attendance day roster", day.rows.find((r) => r.id === ayesha.id)?.status === "ABSENT" && day.rows.length === 3);
    await expectError("future attendance rejected", "FUTURE_DATE", () =>
      withTenantDb(T, (tx) => StaffService.saveAttendance(tx, T, "2099-01-01", [{ staffId: ayesha.id, status: "PRESENT" }], owner), W)
    );

    // Advance: PKR 30,000 at PKR 10,000/month, issued in September
    const adv = await withTenantDb(T, (tx) => StaffService.issueAdvance(tx, T, { staffId: ayesha.id, amountMinor: 3_000_000, monthlyInstallmentMinor: 1_000_000, issuedOn: "2026-09-15", paymentMode: "CASH" }, owner), W);
    let bal = await balances();
    check("advance posted: Dr Staff Advances, Cr Cash", bal["1300"] === 3_000_000 && bal["1010"] === -3_000_000 && Boolean(adv.voucherNo));

    // Payroll run for November
    const created = await withTenantDb(T, (tx) => PayrollService.createRun(tx, T, { periodKey: "2026-11", deductAbsences: true }, owner), W);
    const runId = created.run.id;
    let run = await withTenantDb(T, (tx) => PayrollService.getRun(tx, T, runId));
    const slipA = run.payslips.find((s) => s.staffId === ayesha.id)!;
    const slipC = run.payslips.find((s) => s.staffId === clerk!.id)!;
    // Ayesha: 60,000 monthly, 2.5 unpaid days of 30 -> 5,000; tax 2,000; advance 10,000 -> net 43,000
    check(
      "payslip computed from salary, attendance and advance",
      run.payslips.length === 2 && slipA.unpaidDays === 2.5 && slipA.absenceDeductionMinor === 500_000 &&
        slipA.withholdingsMinor === 200_000 && slipA.advanceRecoveryMinor === 1_000_000 && slipA.netMinor === 4_300_000,
      JSON.stringify({ n: run.payslips.length, u: slipA.unpaidDays, net: slipA.netMinor })
    );
    check("leave day is paid, unmarked days are paid", slipA.attendance.leave === 1 && slipC.netMinor === 3_000_000);
    await expectError("one payroll run per month", "PAYROLL_RUN_EXISTS", () =>
      withTenantDb(T, (tx) => PayrollService.createRun(tx, T, { periodKey: "2026-11", deductAbsences: true }, owner), W)
    );

    await withTenantDb(T, (tx) => PayrollService.updatePayslip(tx, T, slipC.id, { bonusMinor: 500_000, remarks: "Eid bonus" }, owner), W);
    await expectError("recovery above outstanding advance rejected", "RECOVERY_TOO_LARGE", () =>
      withTenantDb(T, (tx) => PayrollService.updatePayslip(tx, T, slipA.id, { advanceRecoveryMinor: 5_000_000 }, owner), W)
    );
    await withTenantDb(T, (tx) => PayrollService.recalculateRun(tx, T, runId, owner), W);
    run = await withTenantDb(T, (tx) => PayrollService.getRun(tx, T, runId));
    const slipC2 = run.payslips.find((s) => s.staffId === clerk!.id)!;
    check("recalculate keeps manual bonus", slipC2.bonusMinor === 500_000 && slipC2.netMinor === 3_500_000 && slipC2.remarks === "Eid bonus");

    await expectError("salary can't be paid before finalising", "PAYROLL_NOT_FINALIZED", () =>
      withTenantDb(T, (tx) => PayrollService.paySalaries(tx, T, { payments: [{ payslipId: slipC2.id }], paymentMode: "CASH", paidOn: "2026-11-30" }, owner), W)
    );

    const fin = await withTenantDb(T, (tx) => PayrollService.finalizeRun(tx, T, runId, owner), W);
    bal = await balances();
    // expense = 60,000-5,000 (Ayesha) + 35,000 (clerk) = 90,000; the owner has no salary so is left out; net = 43,000 + 35,000 = 78,000
    check(
      "finalise posts balanced payroll journal",
      Boolean(fin.voucherNo) && bal["5010"] === 9_000_000 && bal["2010"] === 7_800_000 && bal["2020"] === 200_000 && bal["1300"] === 2_000_000,
      JSON.stringify({ exp: bal["5010"], pay: bal["2010"], wh: bal["2020"], adv: bal["1300"] })
    );
    await expectError("attendance locked after finalising", "PAYROLL_FINALIZED", () =>
      withTenantDb(T, (tx) => StaffService.saveAttendance(tx, T, "2026-11-10", [{ staffId: ayesha.id, status: "ABSENT" }], owner), W)
    );
    await expectError("finalised payslips can't be edited", "PAYROLL_FINALIZED", () =>
      withTenantDb(T, (tx) => PayrollService.updatePayslip(tx, T, slipA.id, { bonusMinor: 1 }, owner), W)
    );

    // Payments
    await withTenantDb(T, (tx) => PayrollService.paySalaries(tx, T, { payments: [{ payslipId: slipA.id, amountMinor: 2_000_000 }], paymentMode: "BANK_TRANSFER", paidOn: "2026-11-30", referenceNo: "IBFT-1" }, owner), W);
    run = await withTenantDb(T, (tx) => PayrollService.getRun(tx, T, runId));
    check("partial payment marks payslip PARTIAL", run.payslips.find((s) => s.id === slipA.id)?.status === "PARTIAL");
    await expectError("overpayment rejected", "INVALID_AMOUNT", () =>
      withTenantDb(T, (tx) => PayrollService.paySalaries(tx, T, { payments: [{ payslipId: slipA.id, amountMinor: 5_000_000 }], paymentMode: "CASH", paidOn: "2026-11-30" }, owner), W)
    );
    const payAll = await withTenantDb(T, (tx) => PayrollService.paySalaries(tx, T, { payments: run.payslips.map((s) => ({ payslipId: s.id })), paymentMode: "CASH", paidOn: "2026-11-30" }, owner), W);
    run = await withTenantDb(T, (tx) => PayrollService.getRun(tx, T, runId));
    bal = await balances();
    check(
      "pay all settles remaining balances",
      payAll.paidCount === 2 && run.payslips.every((s) => s.status === "PAID") && bal["2010"] === 0 && run.totals.paidMinor === run.totals.netMinor,
      JSON.stringify({ c: payAll.paidCount, payable: bal["2010"] })
    );
    await expectError("paid run can't be reopened", "PAYROLL_HAS_PAYMENTS", () =>
      withTenantDb(T, (tx) => PayrollService.reopenRun(tx, T, runId, "test", owner), W)
    );

    // October run: recovers the next instalment, then reopen restores it
    const oct = await withTenantDb(T, (tx) => PayrollService.createRun(tx, T, { periodKey: "2026-10", deductAbsences: false }, owner), W);
    await withTenantDb(T, (tx) => PayrollService.finalizeRun(tx, T, oct.run.id, owner), W);
    let advs = await withTenantDb(T, (tx) => StaffService.listAdvances(tx, T));
    const afterOct = advs[0].recoveredMinor;
    await withTenantDb(T, (tx) => PayrollService.reopenRun(tx, T, oct.run.id, "wrong bonus", owner), W);
    advs = await withTenantDb(T, (tx) => StaffService.listAdvances(tx, T));
    bal = await balances();
    check(
      "reopen reverses journal and restores advance",
      afterOct === 2_000_000 && advs[0].recoveredMinor === 1_000_000 && bal["2010"] === 0 && bal["1300"] === 2_000_000,
      JSON.stringify({ afterOct, now: advs[0].recoveredMinor, pay: bal["2010"] })
    );
    await withTenantDb(T, (tx) => PayrollService.deleteRun(tx, T, oct.run.id, owner), W);

    await expectError("staff with payroll history can't be deleted", "STAFF_HAS_HISTORY", () =>
      withTenantDb(T, (tx) => StaffService.deleteStaff(tx, T, ayesha.id, owner), W)
    );

    // HR Hiring Form -> Hire & Onboard with Education, Experience & Salary Package
    const app = await withTenantDb(
      T,
      (tx) =>
        HrHiringService.createApplication(
          tx,
          T,
          {
            fullName: "Sana Science Teacher",
            phone: "0300-7778899",
            staffCategory: "TEACHING",
            appliedDesignation: "Senior Physics Teacher",
            department: "Science",
            employmentType: "FULL_TIME",
            highestQualification: "M.Phil Physics",
            experienceYears: 5.5,
            educationHistory: [{ degree: "M.Phil", fieldOfStudy: "Physics", institution: "Punjab University", year: "2020", grade: "3.8 CGPA" }],
            experienceHistory: [{ organization: "City Grammar", role: "Physics Teacher", fromYear: "2020", toYear: "2026", highlights: "Matric & FSc Physics" }],
            expectedSalaryMinor: 6_500_000,
            offeredBasicMinor: 5_500_000,
            offeredAllowances: [{ componentId: hra.id, name: hra.name, kind: "EARNING", amountMinor: 1_000_000 }],
            offeredPaymentMode: "BANK_TRANSFER",
            offeredBankName: "Meezan",
            offeredBankAccount: "PK00MEZN0001",
          },
          owner
        ),
      W
    );
    check("HR hiring application numbered HR-YYYY-0001", /^HR-\d{4}-0001$/.test(app.applicationNo), app.applicationNo);

    const hired = await withTenantDb(
      T,
      (tx) => HrHiringService.hireApplication(tx, T, app.id, { joinDate: "2026-11-01" }, owner, { canSetSalary: true }),
      W
    );
    check(
      "hireApplication creates active staff with education, experience & salary package",
      hired.application.status === "HIRED" &&
        hired.salaryApplied &&
        hired.staff !== null &&
        hired.staff.staffCategory === "TEACHING" &&
        hired.staff.highestQualification === "M.Phil Physics" &&
        Number(hired.staff.experienceYears) === 5.5
    );
    await expectError("applicant can't be hired twice", "ALREADY_HIRED", () =>
      withTenantDb(T, (tx) => HrHiringService.hireApplication(tx, T, app.id, {}, owner, { canSetSalary: true }), W)
    );

    // HR -> Owner approval workflow (staff onboarding, hiring, advance & payroll)
    const hrUser = await withTenantDb(
      T,
      async (tx) => {
        const [u] = await tx
          .insert(users)
          .values({
            tenantId: T,
            campusId: p.owner.campusId,
            username: "hr.mgr",
            email: `hr-${stamp}@example.com`,
            fullName: "Nadia HR",
            passwordHash: await hashPassword("HrPass!2026"),
            role: "HR",
          })
          .returning();
        return u;
      },
      W
    );
    const hrActor: AuthenticatedTenantActor = {
      id: hrUser.id,
      tenantId: T,
      tenantSlug: p.tenant.slug,
      campusId: hrUser.campusId,
      username: hrUser.username,
      fullName: hrUser.fullName,
      email: hrUser.email,
      role: "HR",
    };

    const pendingStaff = await withTenantDb(
      T,
      (tx) => StaffService.createStaff(tx, T, { fullName: "Pending Staff HR", designation: "Librarian", staffCategory: "SUPPORT" }, hrActor),
      W
    );
    check("HR-submitted staff starts in PENDING_APPROVAL", pendingStaff!.approvalStatus === "PENDING_APPROVAL");
    const approvedStaff = await withTenantDb(
      T,
      (tx) => StaffService.decideStaffApproval(tx, T, pendingStaff!.id, { decision: "APPROVE" }, owner),
      W
    );
    check("Owner approval activates HR staff profile", approvedStaff.staff.approvalStatus === "APPROVED");

    const hrApp = await withTenantDb(
      T,
      (tx) => HrHiringService.createApplication(tx, T, { fullName: "Tariq Math", phone: "0300-9991122", staffCategory: "TEACHING" }, hrActor),
      W
    );
    const hrSub = await withTenantDb(
      T,
      (tx) => HrHiringService.hireApplication(tx, T, hrApp.id, { designation: "Math Teacher" }, hrActor, { canSetSalary: true }),
      W
    );
    check("HR hiring submission waits for Owner approval", hrSub.submittedForApproval === true && hrSub.application.status === "PENDING_APPROVAL");

    // Regression tests for P0 audit findings (tenants permission crash + RBAC bypasses)
    const listedHiring = await withTenantDb(T, (tx) =>
      HrHiringService.listApplications(tx, T, { includeSalary: false, tenantSlug: p.tenant.slug })
    );
    check(
      "listApplications runs cleanly under stacklyra_app RLS & redacts salary when !includeSalary",
      listedHiring.applications.length >= 2 &&
        listedHiring.settings.slug === p.tenant.slug &&
        listedHiring.applications.every((a) => a.expectedSalaryMinor === 0 && a.offeredBasicMinor === 0)
    );
    await expectError("HR cannot edit PENDING_APPROVAL application", "OWNER_REVIEW_LOCKED", () =>
      withTenantDb(T, (tx) => HrHiringService.updateApplication(tx, T, hrApp.id, { notes: "tamper" }, hrActor), W)
    );
    await expectError("HR cannot re-hire PENDING_APPROVAL application to tamper with salary", "OWNER_REVIEW_LOCKED", () =>
      withTenantDb(T, (tx) => HrHiringService.hireApplication(tx, T, hrApp.id, { salaryPackage: { basicMinor: 99_000_000, paymentMode: "CASH" } }, hrActor, { canSetSalary: true }), W)
    );
    await expectError("HR cannot delete PENDING_APPROVAL application", "OWNER_REVIEW_LOCKED", () =>
      withTenantDb(T, (tx) => HrHiringService.deleteApplication(tx, T, hrApp.id, hrActor), W)
    );
    await expectError("HR cannot delete APPROVED staff", "OWNER_APPROVAL_REQUIRED", () =>
      withTenantDb(T, (tx) => StaffService.deleteStaff(tx, T, pendingStaff!.id, hrActor), W)
    );
    await expectError("HR cannot link userId on staff profile", "FORBIDDEN_LOGIN_LINK", () =>
      withTenantDb(T, (tx) => StaffService.updateStaff(tx, T, pendingStaff!.id, { userId: hrUser.id }, hrActor), W)
    );
    check(
      "HR cannot disburse salaries (payroll:pay restricted to Owner & Accountant)",
      !hasTenantPermission("HR", "payroll:pay") &&
        hasTenantPermission("TENANT_OWNER", "payroll:pay") &&
        hasTenantPermission("ACCOUNTANT", "payroll:pay")
    );

    const ownerRej = await withTenantDb(
      T,
      (tx) => HrHiringService.rejectApplicationByOwner(tx, T, hrApp.id, "Budget freeze", owner),
      W
    );
    check("Owner can reject HR hiring application with reason", ownerRej.application.status === "REJECTED" && ownerRej.application.ownerDecisionNote === "Budget freeze");
    await expectError("HR cannot re-submit Owner-rejected application via hire endpoint", "APPLICATION_REJECTED", () =>
      withTenantDb(T, (tx) => HrHiringService.hireApplication(tx, T, hrApp.id, { designation: "Math Teacher" }, hrActor, { canSetSalary: true }), W)
    );

    const hrAdv = await withTenantDb(
      T,
      (tx) => StaffService.issueAdvance(tx, T, { staffId: clerk!.id, amountMinor: 500_000, monthlyInstallmentMinor: 250_000, issuedOn: "2026-12-01", paymentMode: "CASH" }, hrActor),
      W
    );
    check("HR advance request starts PENDING_APPROVAL without ledger entry", hrAdv.approvalStatus === "PENDING_APPROVAL" && hrAdv.journalEntryId === null);
    const advApproved = await withTenantDb(
      T,
      (tx) => StaffService.decideAdvance(tx, T, hrAdv.id, { decision: "APPROVE" }, owner),
      W
    );
    check("Owner approval posts advance to ledger", advApproved.advance.approvalStatus === "APPROVED" && Boolean(advApproved.voucherNo));

    const decRun = await withTenantDb(T, (tx) => PayrollService.createRun(tx, T, { periodKey: "2026-12", deductAbsences: false }, hrActor), W);
    const subRun = await withTenantDb(T, (tx) => PayrollService.submitRun(tx, T, decRun.run.id, hrActor), W);
    const rejRun = await withTenantDb(T, (tx) => PayrollService.rejectRun(tx, T, decRun.run.id, "Check bonus", owner), W);
    const resubRun = await withTenantDb(T, (tx) => PayrollService.submitRun(tx, T, decRun.run.id, hrActor), W);
    const appFin = await withTenantDb(T, (tx) => PayrollService.finalizeRun(tx, T, decRun.run.id, owner), W);
    check(
      "HR payroll submit -> Owner reject -> HR resubmit -> Owner approve & finalise",
      subRun.run.status === "PENDING_APPROVAL" &&
        rejRun.run.status === "REJECTED" &&
        resubRun.run.status === "PENDING_APPROVAL" &&
        appFin.finalized === true
    );
    const attMonthSum = await withTenantDb(T, (tx) => StaffService.getAttendanceMonthSummary(tx, T, "2026-11"));
    check(
      "monthly staff attendance summary computes per-staff counts",
      attMonthSum.rows.length >= 4 &&
        attMonthSum.rows.find((r) => r.id === ayesha.id)?.unpaidDays === 2.5
    );

    // Tenant isolation: another school's context sees none of these rows
    const leaked = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.current_tenant', ${randomUUID()}, true), set_config('role', 'stacklyra_app', true)`);
      const r = await tx.execute<{ n: number }>(sql`
        SELECT (SELECT count(*) FROM staff_members WHERE tenant_id = ${T})
             + (SELECT count(*) FROM staff_applications WHERE tenant_id = ${T})
             + (SELECT count(*) FROM payslips WHERE tenant_id = ${T})
             + (SELECT count(*) FROM staff_advances WHERE tenant_id = ${T})
             + (SELECT count(*) FROM salary_payments WHERE tenant_id = ${T}) AS n
      `);
      return Number(r.rows[0].n);
    });
    check("other schools can't read staff or payroll rows", leaked === 0, String(leaked));
  } finally {
    await PlatformService.deleteTenant(T, { id: admin.id, username: admin.username, fullName: admin.fullName, email: admin.email, role: admin.role });
    const left = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM tenants WHERE slug LIKE 'payroll-test-%'`);
    results.push(left.rows[0].n === 0 ? "     test schools cleaned up" : `     WARNING: ${left.rows[0].n} test school(s) left`);
    console.log(results.join("\n"));
    const fails = results.filter((r) => r.startsWith("FAIL")).length;
    console.log(`\n${results.filter((r) => r.startsWith("PASS")).length} passed, ${fails} failed`);
    await globalThis.__stacklyraEduPool?.end();
    if (fails) process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
