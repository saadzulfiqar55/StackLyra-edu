import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "../src/db";
import { withTenantDb } from "../src/core/db/tenant-db";
import { provisionSchoolTenant } from "../src/core/saas/provision.service";
import { SisService } from "../src/modules/sis/sis.service";
import { FeesService } from "../src/modules/fees/fees.service";
import { PlatformService } from "../src/modules/platform/platform.service";
import {
  addMonths,
  computeLateFine,
  FeeExtrasService,
  splitInstalments,
} from "../src/modules/fees/fee-extras.service";
import { AdmissionsService, renderTemplate } from "../src/modules/admissions/admissions.service";
import { hasTenantPermission } from "../src/core/auth/permissions";
import { platformUsers } from "../src/db/schema/platform";
import { feeChallans, feeHeads, feePayments } from "../src/db/schema/finance";
import { guardians, studentGuardians } from "../src/db/schema/sis";
import type { AuthenticatedTenantActor } from "../src/core/auth/session";
import type { DbTransaction } from "../src/db";

const results: string[] = [];
const check = (name: string, ok: boolean, detail = "") =>
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " -- " + detail : ""}`);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const code = (e: any) => e?.code || e?.cause?.code || String(e?.message).slice(0, 90);
const W = { mode: "write" as const };
const isoDay = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

async function expectError(name: string, expected: string, fn: () => Promise<unknown>) {
  try {
    await fn();
    check(name, false, "no error");
  } catch (e) {
    check(name, code(e) === expected, code(e));
  }
}

/** Ledger balance (debit − credit) of one account. */
async function balance(tx: DbTransaction, tenantId: string, accountCode: string) {
  const r = await tx.execute<{ b: string }>(sql`
    SELECT COALESCE(SUM(l.debit_minor - l.credit_minor), 0)::bigint AS b
      FROM journal_lines l JOIN accounts a ON a.id = l.account_id
     WHERE l.tenant_id = ${tenantId} AND a.code = ${accountCode}`);
  return Number(r.rows[0].b);
}

async function main() {
  // ---------------------------------------------------------------- pure helpers
  const rule = { mode: "PER_DAY" as const, amountMinor: 5000, graceDays: 2, maxMinor: 50000 };
  check(
    "per-day fine after grace days, capped",
    computeLateFine(rule, "2026-11-01", "2026-11-03") === 0 &&
      computeLateFine(rule, "2026-11-01", "2026-11-06") === 15000 &&
      computeLateFine(rule, "2026-11-01", "2026-12-31") === 50000
  );
  check("fixed fine once late", computeLateFine({ ...rule, mode: "FIXED" }, "2026-11-01", "2026-11-04") === 5000);
  check("no fine when switched off", computeLateFine({ ...rule, mode: "NONE" }, "2026-01-01", "2026-12-01") === 0);
  const parts = splitInstalments(1_000_000, 3);
  check("instalments in whole rupees add up", parts.join() === "333300,333300,333400" && parts.reduce((a, b) => a + b) === 1_000_000);
  check("month arithmetic crosses the year", addMonths("2026-11", 3) === "2027-02");
  check("placeholders render, unknown left visible", renderTemplate("{{a}} and {{ b }} {{zz}}", { a: "X", b: "Y" }) === "X and Y {{zz}}");
  check(
    "permissions: accountant handles inquiries, teacher doesn't",
    hasTenantPermission("ACCOUNTANT", "admissions:manage") && !hasTenantPermission("TEACHER", "admissions:manage")
  );

  // ---------------------------------------------------------------- database
  const db = getDb();
  const [admin] = await db.select().from(platformUsers).limit(1);
  const stamp = Date.now();
  const p = await provisionSchoolTenant({ schoolName: "Fee Depth Test", slug: `fee-test-${stamp}`, planCode: "GROWTH", billingCycle: "MONTHLY", ownerFullName: "Owner", ownerUsername: "owner", ownerEmail: `fd-${stamp}@example.com`, ownerPassword: "TestPassword123!" });
  const T = p.tenant.id;
  const owner: AuthenticatedTenantActor = { id: p.owner.id, tenantId: T, tenantSlug: p.tenant.slug, campusId: p.owner.campusId, username: "owner", fullName: "Owner", email: p.owner.email, role: "TENANT_OWNER" };
  const run = <X,>(fn: (tx: DbTransaction) => Promise<X>) => withTenantDb(T, fn, W);
  const month = new Date().toISOString().slice(0, 7);
  try {
    // ---- siblings share a family
    const s = await run(async (tx) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cls: any = await SisService.createClass(tx, T, { name: "Grade 5", monthlyTuitionMinor: 500_000, defaultSections: ["A"] }, owner);
      const classId = cls.classRow.id, sectionId = cls.sections[0].id;
      const a = await SisService.admitStudent(tx, T, { classId, sectionId, firstName: "Ali", lastName: "Khan", gender: "MALE", guardian: { fullName: "Imran Khan", phone: "0300-1234567" } }, owner);
      const b = await SisService.admitStudent(tx, T, { classId, sectionId, firstName: "Sara", lastName: "Khan", gender: "FEMALE", existingGuardianId: a.guardian.id, guardian: { fullName: "x", phone: "x" } }, owner);
      const heads = await tx.select().from(feeHeads).where(eq(feeHeads.tenantId, T));
      const head = (c: string) => heads.find((h) => h.code === c)!.id;
      return { classId, sectionId, a: a.student.id, b: b.student.id, guardianId: a.guardian.id, familyCode: a.guardian.familyCode, admission: head("ADMISSION"), misc: head("MISC"), security: head("SECURITY") };
    });
    const links = await run((tx) => tx.select().from(studentGuardians).where(eq(studentGuardians.guardianId, s.guardianId)));
    check("sibling admitted into the same family", /^FAM-\d{4}$/.test(s.familyCode) && links.length === 2, s.familyCode);
    const found = await run((tx) => FeeExtrasService.findFamiliesByPhone(tx, T, "+92 300 1234567"));
    check("family found by phone in any format", found.length === 1 && found[0].children.length === 2);

    // ---- scheduled charges
    await run((tx) => FeeExtrasService.addStudentItems(tx, T, { studentId: s.a, feeHeadId: s.admission, totalMinor: 1_000_000, startMonth: month, instalments: 1 }, owner));
    const annual = await run((tx) => FeeExtrasService.addStudentItems(tx, T, { studentId: s.a, feeHeadId: s.misc, totalMinor: 600_000, startMonth: month, instalments: 3, description: "Annual charges" }, owner));
    await run((tx) => FeeExtrasService.addStudentItems(tx, T, { studentId: s.a, feeHeadId: s.security, totalMinor: 500_000, startMonth: month, instalments: 1 }, owner));
    check("annual charge split into 3 monthly instalments", annual.length === 3 && annual[2].billingMonth === addMonths(month, 2) && annual[1].description.includes("2 of 3"));

    const gen = await run((tx) => FeesService.generateChallans(tx, T, { billingMonth: month, dueDate: isoDay(-10) }, owner));
    const chA = gen.generated.find((c) => c.studentId === s.a)!;
    const chB = gen.generated.find((c) => c.studentId === s.b)!;
    check("challan includes tuition + due scheduled charges", chA.netPayableMinor === 500_000 + 1_000_000 + 200_000 + 500_000 && chB.netPayableMinor === 500_000, `${chA.netPayableMinor}`);
    const items = await run((tx) => FeeExtrasService.listStudentItems(tx, T, s.a));
    check("billed charges are linked, later instalments wait", items.filter((i) => i.challanId === chA.id).length === 3 && items.filter((i) => !i.challanId).length === 2);
    await expectError("billed charge can't be deleted", "ITEM_BILLED", () => run((tx) => FeeExtrasService.deleteStudentItem(tx, T, items.find((i) => i.challanId)!.id)));
    check("deposit credited to Security Deposits, not revenue", (await run((tx) => balance(tx, T, "2030"))) === -500_000);

    // ---- late fines
    await expectError("fines refused while switched off", "FINES_OFF", () => run((tx) => FeeExtrasService.applyLateFines(tx, T, { asOf: isoDay(0) }, owner)));
    await run((tx) => FeeExtrasService.updatePreferences(tx, T, { lateFineMode: "PER_DAY", lateFineAmountMinor: 5000, lateFineGraceDays: 2, lateFineMaxMinor: 50_000 }, owner));
    const f1 = await run((tx) => FeeExtrasService.applyLateFines(tx, T, { asOf: isoDay(0) }, owner));
    const f2 = await run((tx) => FeeExtrasService.applyLateFines(tx, T, { asOf: isoDay(0) }, owner));
    check("fine = 8 days x Rs 50 on both challans; re-running adds nothing", f1.applied === 2 && f1.totalMinor === 80_000 && f2.applied === 0, JSON.stringify([f1, f2]));
    const fined = await run((tx) => tx.select().from(feeChallans).where(eq(feeChallans.id, chB.id)));
    check("fine added to the challan balance", fined[0].lateFeeMinor === 40_000 && fined[0].balanceMinor === 540_000);
    await run((tx) => FeeExtrasService.waiveLateFine(tx, T, chB.id, "First time", owner));
    await run((tx) => FeeExtrasService.applyLateFines(tx, T, { asOf: isoDay(0) }, owner));
    const waived = (await run((tx) => tx.select().from(feeChallans).where(eq(feeChallans.id, chB.id))))[0];
    check("waived fine is not charged again", waived.lateFeeMinor === 0 && waived.lateFeeWaivedMinor === 40_000 && waived.balanceMinor === 500_000);
    check("fines income = 400 charged − 400 waived... = Rs 400 net", (await run((tx) => balance(tx, T, "4040"))) === -40_000);

    // ---- advance payments
    const adv = await run((tx) => FeeExtrasService.receiveAdvance(tx, T, { studentId: s.b, amountMinor: 800_000, paymentMode: "CASH" }, owner));
    const afterAdv = (await run((tx) => tx.select().from(feeChallans).where(eq(feeChallans.id, chB.id))))[0];
    const walletB = await run((tx) => FeeExtrasService.walletSummary(tx, T, s.b));
    check("advance pays the open challan, rest stays as credit", adv.appliedMinor === 500_000 && afterAdv.status === "PAID" && walletB.advanceMinor === 300_000, JSON.stringify({ applied: adv.appliedMinor, w: walletB.advanceMinor }));
    const advPayment = (await run((tx) => tx.select().from(feePayments).where(and(eq(feePayments.challanId, chB.id), eq(feePayments.paymentMode, "ADVANCE")))))[0];
    await run((tx) => FeesService.reverseFeePayment(tx, T, advPayment.id, "test", owner));
    check("reversing an advance receipt returns the money to the advance", (await run((tx) => FeeExtrasService.walletSummary(tx, T, s.b))).advanceMinor === 800_000);
    await run((tx) => FeeExtrasService.applyAdvance(tx, T, s.b, owner));
    await expectError("refund can't exceed unused advance", "REFUND_TOO_LARGE", () =>
      run((tx) => FeeExtrasService.refund(tx, T, { studentId: s.b, kind: "ADVANCE", amountMinor: 400_000, paymentMode: "CASH" }, owner))
    );

    // ---- next month: second instalment billed, advance used automatically
    const next = addMonths(month, 1);
    const gen2 = await run((tx) => FeesService.generateChallans(tx, T, { billingMonth: next, dueDate: isoDay(20) }, owner));
    const chB2 = (await run((tx) => tx.select().from(feeChallans).where(eq(feeChallans.id, gen2.generated.find((c) => c.studentId === s.b)!.id))))[0];
    const chA2 = gen2.generated.find((c) => c.studentId === s.a)!;
    check("next challan carries the 2nd instalment", chA2.netPayableMinor === 500_000 + 200_000);
    check("leftover advance applied to the new challan", chB2.paidMinor === 300_000 && chB2.balanceMinor === 200_000, `${chB2.paidMinor}`);

    // ---- family payment over siblings
    const fam = await run((tx) => FeeExtrasService.familyDetail(tx, T, s.guardianId));
    check("family view totals both children", fam.children.length === 2 && fam.totalDueMinor === 2_240_000 + 700_000 + 200_000, String(fam.totalDueMinor));
    await expectError("family overpayment refused", "OVERPAYMENT_REJECTED", () =>
      run((tx) => FeeExtrasService.collectFamilyPayment(tx, T, { guardianId: s.guardianId, amountMinor: fam.totalDueMinor + 100, paymentMode: "CASH", idempotencyKey: `fam-${stamp}-x` }, owner))
    );
    const famPay = await run((tx) => FeeExtrasService.collectFamilyPayment(tx, T, { guardianId: s.guardianId, amountMinor: 2_240_000, paymentMode: "CASH", idempotencyKey: `fam-${stamp}` }, owner));
    const famAfter = await run((tx) => FeeExtrasService.familyDetail(tx, T, s.guardianId));
    check("family payment fills the oldest challan first", famPay.receipts.length === 1 && famPay.receipts[0].challanNo === chA.challanNo && famAfter.challans.length === 2 && famAfter.totalDueMinor === fam.totalDueMinor - 2_240_000, JSON.stringify(famPay.receipts.map((r) => r.amountMinor)));
    const replay = await run((tx) => FeeExtrasService.collectFamilyPayment(tx, T, { guardianId: s.guardianId, amountMinor: 2_240_000, paymentMode: "CASH", idempotencyKey: `fam-${stamp}` }, owner)).catch((e) => e);
    const famReplay = await run((tx) => FeeExtrasService.familyDetail(tx, T, s.guardianId));
    check("retrying the same family payment returns the same receipts", famReplay.totalDueMinor === famAfter.totalDueMinor && replay?.replayed === true && replay.receipts[0].receiptNo === famPay.receipts[0].receiptNo, code(replay));

    // ---- security deposit refund (only once paid)
    const wA = await run((tx) => FeeExtrasService.walletSummary(tx, T, s.a));
    check("deposit counted as held once its challan is paid", wA.depositHeldMinor === 500_000, String(wA.depositHeldMinor));
    await run((tx) => FeeExtrasService.refund(tx, T, { studentId: s.a, kind: "DEPOSIT", amountMinor: 500_000, paymentMode: "CASH" }, owner));
    await expectError("deposit can't be refunded twice", "REFUND_TOO_LARGE", () =>
      run((tx) => FeeExtrasService.refund(tx, T, { studentId: s.a, kind: "DEPOSIT", amountMinor: 100, paymentMode: "CASH" }, owner))
    );

    // ---- voiding a fined challan undoes the fine and releases its scheduled charge
    await run((tx) => FeesService.updateChallanDueDate(tx, T, chA2.id, isoDay(-5), owner));
    await run((tx) => FeeExtrasService.applyLateFines(tx, T, { asOf: isoDay(0) }, owner));
    await run((tx) => FeesService.voidAndDeleteChallan(tx, T, chA2.id, "test", owner));
    const released = (await run((tx) => FeeExtrasService.listStudentItems(tx, T, s.a))).filter((i) => !i.challanId);
    check("void releases the scheduled instalment for re-billing", released.length === 2);

    // ---- the ledger agrees with the fee records
    const agree = await run(async (tx) => {
      const open = await tx.execute<{ s: string }>(sql`SELECT COALESCE(SUM(balance_minor),0)::bigint s FROM fee_challans WHERE tenant_id = ${T} AND status <> 'VOID'`);
      const wallets = await Promise.all([s.a, s.b].map((id) => FeeExtrasService.walletSummary(tx, T, id)));
      const depositBilled = await tx.execute<{ s: string }>(sql`
        SELECT COALESCE(SUM(l.net_minor),0)::bigint s FROM fee_challan_lines l
          JOIN fee_challans c ON c.id = l.challan_id JOIN fee_heads h ON h.id = l.fee_head_id
         WHERE l.tenant_id = ${T} AND c.status <> 'VOID' AND h.code = 'SECURITY'`);
      return {
        receivable: (await balance(tx, T, "1200")) === Number(open.rows[0].s),
        advances: -(await balance(tx, T, "2040")) === wallets.reduce((t, w) => t + w.advanceMinor, 0),
        deposits: -(await balance(tx, T, "2030")) === Number(depositBilled.rows[0].s) - 500_000,
      };
    });
    check("ledger: receivable = open challan balances", agree.receivable);
    check("ledger: advances held = unused advance of students", agree.advances);
    check("ledger: deposits held = deposits billed − refunded", agree.deposits);

    // ---- inquiries
    const classId = s.classId;
    const inq = await run((tx) => AdmissionsService.createInquiry(tx, T, { studentName: "Bilal Khan", guardianName: "Imran Khan", guardianPhone: "03001234567", classId, source: "PHONE" }, owner));
    check("inquiry numbered and existing family spotted", /^INQ-\d{4}-\d{4}$/.test(inq.inquiry.inquiryNo) && inq.duplicates.families.length === 1);
    const inq2 = await run((tx) => AdmissionsService.createInquiry(tx, T, { studentName: "Bilal K", guardianName: "Imran", guardianPhone: "0300 1234567" }, null));
    check("repeat inquiry from same phone flagged", inq2.duplicates.inquiries.length === 1);
    await run((tx) => AdmissionsService.addFollowUp(tx, T, inq.inquiry.id, { note: "Called, visiting Monday", nextFollowUp: isoDay(3) }, owner));
    await expectError("can't mark admitted without admitting", "USE_ADMIT", () => run((tx) => AdmissionsService.updateInquiry(tx, T, inq.inquiry.id, { status: "ADMITTED" }, owner)));
    const admitted = await run((tx) => AdmissionsService.admitFromInquiry(tx, T, inq.inquiry.id, { classId, sectionId: s.sectionId, firstName: "Bilal", lastName: "Khan", existingGuardianId: s.guardianId }, owner));
    const detail = await run((tx) => AdmissionsService.getInquiry(tx, T, inq.inquiry.id));
    check("admit enrols into the family and closes the inquiry", admitted.guardian.id === s.guardianId && detail.inquiry.status === "ADMITTED" && detail.followUps.length === 2);
    await expectError("inquiry can't be admitted twice", "ALREADY_ADMITTED", () =>
      run((tx) => AdmissionsService.admitFromInquiry(tx, T, inq.inquiry.id, { classId, sectionId: s.sectionId, firstName: "B", lastName: "K" }, owner))
    );

    // ---- merge duplicate families
    const dup = await run((tx) => SisService.admitStudent(tx, T, { classId, sectionId: s.sectionId, firstName: "Zain", lastName: "Khan", guardian: { fullName: "Imran Khan", phone: "0300 1234567" } }, owner));
    const before = await run((tx) => FeeExtrasService.listFamilies(tx, T));
    check("same-phone families offered for merge", before.possibleDuplicates.some((g) => g.includes(dup.guardian.id) && g.includes(s.guardianId)));
    await run((tx) => FeeExtrasService.mergeFamilies(tx, T, { keepGuardianId: s.guardianId, mergeGuardianIds: [dup.guardian.id] }, owner));
    const merged = await run(async (tx) => ({
      links: await tx.select().from(studentGuardians).where(eq(studentGuardians.guardianId, s.guardianId)),
      gone: (await tx.select().from(guardians).where(eq(guardians.id, dup.guardian.id))).length === 0,
    }));
    check("merge moves children and removes the duplicate", merged.links.length === 4 && merged.gone);

    // ---- custom fields
    const field = await run((tx) => AdmissionsService.saveCustomField(tx, T, { label: "Transport route", fieldType: "SELECT", options: ["Route 1", "Route 2"] }, owner));
    await expectError("value outside the list refused", "INVALID_FIELD", () => run((tx) => AdmissionsService.setStudentCustomFields(tx, T, s.a, { [field.id]: "Route 9" }, owner)));
    await run((tx) => AdmissionsService.setStudentCustomFields(tx, T, s.a, { [field.id]: "Route 2" }, owner));
    const extras = await run((tx) => AdmissionsService.getStudentExtras(tx, T, s.a));
    check("custom field saved; siblings listed", extras.values[field.id] === "Route 2" && extras.siblings.length === 3);

    // ---- certificates
    const defs = await run((tx) => AdmissionsService.addDefaultTemplates(tx, T));
    const again = await run((tx) => AdmissionsService.addDefaultTemplates(tx, T));
    const list = await run((tx) => AdmissionsService.listCertificates(tx, T));
    check("3 default certificate templates, added once", defs.added === 3 && again.added === 0 && list.templates.length === 3);
    const leaving = list.templates.find((t) => t.name === "Character Certificate")!;
    const prev = await run((tx) => AdmissionsService.previewCertificate(tx, T, leaving.id, s.b, "Fee Depth Test"));
    check("certificate filled from the record (daughter / her)", prev.body.includes("Sara Khan, daughter of Imran Khan") && prev.body.includes("her stay") && !prev.body.includes("{{"), prev.body.slice(0, 80));
    const cert = await run((tx) => AdmissionsService.issueCertificate(tx, T, { templateId: leaving.id, studentId: s.b, title: "", body: "" }, "Fee Depth Test", owner));
    const got = await run((tx) => AdmissionsService.getIssuedCertificate(tx, T, cert.id));
    check("issued certificate numbered and stored as printed", /^CRT-\d{4}-\d{4}$/.test(cert.certificateNo) && got.body === prev.body);
  } finally {
    await PlatformService.deleteTenant(T, { id: admin.id, username: admin.username, fullName: admin.fullName, email: admin.email, role: admin.role });
  }

  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
