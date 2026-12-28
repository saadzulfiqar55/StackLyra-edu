import crypto from "node:crypto";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import {
  classFeeStructures,
  feeChallanLines,
  feeChallans,
  feeHeads,
  feePayments,
  journalEntries,
  journalLines,
  studentFeeDiscounts,
  type DiscountType,
  type FeeFrequency,
  type FeePaymentMode,
} from "@/db/schema/finance";
import { academicYears, classes, enrollments, students } from "@/db/schema/sis";
import { users } from "@/db/schema/tenant";
import type { AuthenticatedTenantActor } from "@/core/auth/session";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError } from "@/core/db/http-errors";
import {
  isValidBankReceiptDataUrl,
  sanitizeReceiptFilename,
} from "@/lib/bank-receipt";
import { formatStudentName } from "@/lib/student-name";
import {
  claimIdempotencyKey,
  completeIdempotencyKey,
} from "@/core/db/idempotency";
import { nextDocumentNumber, nextDocumentNumbers } from "@/core/db/sequences";
import {
  addMinor,
  assertBalancedJournal,
  multiplyMinorByRate,
  subtractMinor,
  toMinorUnits,
} from "@/core/money";
import { schoolTodayIso } from "@/core/time";
import { AccountingService } from "@/modules/accounting/accounting.service";
import { SisService } from "@/modules/sis/sis.service";
import { studentFeeItems, studentWalletEntries } from "@/db/schema/admissions";
import { FeeExtrasService } from "./fee-extras.service";

export const FeesService = {
  async upsertClassFeeStructure(
    tx: DbTransaction,
    tenantId: string,
    input: {
      classId: string;
      feeHeadId: string;
      amountMinor: number;
      frequency: FeeFrequency;
    },
    actor: AuthenticatedTenantActor
  ) {
    const ay = await SisService.getCurrentAcademicYear(tx, tenantId);
    const [cls] = await tx
      .select()
      .from(classes)
      .where(and(eq(classes.tenantId, tenantId), eq(classes.id, input.classId)))
      .limit(1);
    if (!cls) {
      throw new DomainError("CLASS_NOT_FOUND", 404, "Class not found.");
    }

    // Verify feeHead belongs to this tenant before insert/update (PG FKs bypass RLS).
    const [head] = await tx
      .select()
      .from(feeHeads)
      .where(and(eq(feeHeads.tenantId, tenantId), eq(feeHeads.id, input.feeHeadId)))
      .limit(1);
    if (!head) {
      throw new DomainError("FEE_HEAD_NOT_FOUND", 404, "Fee head not found.");
    }

    const amountMinor = Math.max(0, Math.round(input.amountMinor));

    const [existing] = await tx
      .select()
      .from(classFeeStructures)
      .where(
        and(
          eq(classFeeStructures.tenantId, tenantId),
          eq(classFeeStructures.academicYearId, ay.id),
          eq(classFeeStructures.classId, cls.id),
          eq(classFeeStructures.feeHeadId, input.feeHeadId),
          eq(classFeeStructures.frequency, input.frequency)
        )
      )
      .limit(1);

    let row;
    if (existing) {
      [row] = await tx
        .update(classFeeStructures)
        .set({ amountMinor })
        .where(
          and(
            eq(classFeeStructures.tenantId, tenantId),
            eq(classFeeStructures.id, existing.id)
          )
        )
        .returning();
    } else {
      [row] = await tx
        .insert(classFeeStructures)
        .values({
          tenantId,
          campusId: cls.campusId,
          academicYearId: ay.id,
          classId: cls.id,
          feeHeadId: input.feeHeadId,
          amountMinor,
          frequency: input.frequency,
        })
        .returning();
    }

    // Keep class.monthlyTuitionMinor synced when TUITION monthly is set
    if (head.code === "TUITION" && input.frequency === "MONTHLY") {
      await tx
        .update(classes)
        .set({ monthlyTuitionMinor: amountMinor })
        .where(and(eq(classes.tenantId, tenantId), eq(classes.id, cls.id)));
    }

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "FEES",
      action: "UPSERT_FEE_STRUCTURE",
      entityType: "ClassFeeStructure",
      entityId: row.id,
      summary: `Set ${head?.name || "Fee"} (${input.frequency}) for ${cls.name} to ${amountMinor} paisa.`,
    });

    return row;
  },

  /**
   * Sets a fee structure across every class in the school at once (e.g. school-wide
   * Security Fee, AC Charges, Admission Fee, Registration Fee, Annual Dues) and updates
   * `fee_heads.default_amount_minor` so new classes inherit the same default.
   */
  async upsertClassFeeStructureForAllClasses(
    tx: DbTransaction,
    tenantId: string,
    input: {
      feeHeadId: string;
      amountMinor: number;
      frequency: FeeFrequency;
    },
    actor: AuthenticatedTenantActor
  ) {
    const ay = await SisService.getCurrentAcademicYear(tx, tenantId);
    const [head] = await tx
      .select()
      .from(feeHeads)
      .where(and(eq(feeHeads.tenantId, tenantId), eq(feeHeads.id, input.feeHeadId)))
      .limit(1);
    if (!head) {
      throw new DomainError("FEE_HEAD_NOT_FOUND", 404, "Fee head not found.");
    }

    const amountMinor = Math.max(0, Math.round(input.amountMinor));

    await tx
      .update(feeHeads)
      .set({ defaultAmountMinor: amountMinor })
      .where(and(eq(feeHeads.tenantId, tenantId), eq(feeHeads.id, head.id)));

    const allClasses = await tx
      .select()
      .from(classes)
      .where(eq(classes.tenantId, tenantId))
      .orderBy(asc(classes.displayOrder), asc(classes.name));

    const existingRows = await tx
      .select()
      .from(classFeeStructures)
      .where(
        and(
          eq(classFeeStructures.tenantId, tenantId),
          eq(classFeeStructures.academicYearId, ay.id),
          eq(classFeeStructures.feeHeadId, head.id),
          eq(classFeeStructures.frequency, input.frequency)
        )
      );
    const existingByClass = new Map(existingRows.map((r) => [r.classId, r]));

    let updatedCount = 0;
    for (const cls of allClasses) {
      const existing = existingByClass.get(cls.id);
      if (existing) {
        await tx
          .update(classFeeStructures)
          .set({ amountMinor })
          .where(
            and(
              eq(classFeeStructures.tenantId, tenantId),
              eq(classFeeStructures.id, existing.id)
            )
          );
      } else {
        await tx.insert(classFeeStructures).values({
          tenantId,
          campusId: cls.campusId,
          academicYearId: ay.id,
          classId: cls.id,
          feeHeadId: head.id,
          amountMinor,
          frequency: input.frequency,
        });
      }
      if (head.code === "TUITION" && input.frequency === "MONTHLY") {
        await tx
          .update(classes)
          .set({ monthlyTuitionMinor: amountMinor })
          .where(and(eq(classes.tenantId, tenantId), eq(classes.id, cls.id)));
      }
      updatedCount += 1;
    }

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "FEES",
      action: "UPSERT_FEE_STRUCTURE_ALL",
      entityType: "FeeHead",
      entityId: head.id,
      summary: `Set ${head.name} (${input.frequency}) to ${amountMinor} paisa across all ${updatedCount} class(es).`,
    });

    return { updatedCount, defaultAmountMinor: amountMinor };
  },

  async assignStudentDiscount(
    tx: DbTransaction,
    tenantId: string,
    input: {
      studentId: string;
      feeHeadId?: string | null;
      discountType: DiscountType;
      value: number;
      reason: string;
    },
    actor: AuthenticatedTenantActor
  ) {
    if (input.discountType === "PERCENT" && (input.value < 0 || input.value > 100)) {
      throw new DomainError(
        "INVALID_DISCOUNT",
        400,
        "Percentage scholarship/discount must be between 0 and 100."
      );
    }
    if (input.value < 0) {
      throw new DomainError("INVALID_DISCOUNT", 400, "Discount cannot be negative.");
    }

    // Verify student and optional feeHead belong to this tenant (PG FKs bypass RLS).
    const [stu] = await tx
      .select({ id: students.id })
      .from(students)
      .where(and(eq(students.tenantId, tenantId), eq(students.id, input.studentId)))
      .limit(1);
    if (!stu) {
      throw new DomainError("STUDENT_NOT_FOUND", 404, "Student not found.");
    }

    if (input.feeHeadId) {
      const [head] = await tx
        .select({ id: feeHeads.id, code: feeHeads.code })
        .from(feeHeads)
        .where(and(eq(feeHeads.tenantId, tenantId), eq(feeHeads.id, input.feeHeadId)))
        .limit(1);
      if (!head) {
        throw new DomainError("FEE_HEAD_NOT_FOUND", 404, "Fee head not found.");
      }
      if (head.code === "SECURITY") {
        throw new DomainError(
          "DEPOSIT_DISCOUNT_FORBIDDEN",
          400,
          "Discounts cannot be applied to refundable security deposits."
        );
      }
    }

    const [created] = await tx
      .insert(studentFeeDiscounts)
      .values({
        tenantId,
        studentId: input.studentId,
        feeHeadId: input.feeHeadId ?? null,
        discountType: input.discountType,
        value: Math.round(input.value),
        reason: input.reason.trim(),
        approvedByUserId: actor.id,
        isActive: true,
      })
      .returning();

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "FEES",
      action: "ASSIGN_DISCOUNT",
      entityType: "StudentFeeDiscount",
      entityId: created.id,
      summary: `Assigned ${input.discountType} (${input.value}) scholarship/discount to student ${input.studentId}.`,
    });

    return created;
  },

  /**
   * Server-Side Recomputed Challan Generation (Monthly / Annual / Class-Batch)
   * Automatically posts balanced Double-Entry Journal:
   *   DR 1200 Student Fee Receivable (netPayableMinor)
   *   DR 4090 Fee Discounts & Scholarships (discountMinor, if > 0)
   *   CR 40xx Revenue Accounts (grossAmountMinor grouped by revenue account)
   */
  async generateChallans(
    tx: DbTransaction,
    tenantId: string,
    input: {
      billingMonth: string; // YYYY-MM
      dueDate: string; // YYYY-MM-DD
      classId?: string;
      studentId?: string;
      includeAnnual?: boolean;
      onlyScheduledItems?: boolean;
    },
    actor: AuthenticatedTenantActor
  ) {
    const issueDate = schoolTodayIso();
    await AccountingService.assertFiscalPeriodOpen(tx, tenantId, issueDate);

    const ay = await SisService.getCurrentAcademicYear(tx, tenantId);
    const accountMap = await AccountingService.getAccountMap(tx, tenantId);
    const receivableAcc = accountMap.get("1200");
    const discountAcc = accountMap.get("4090");
    const fallbackRevAcc = accountMap.get("4010");

    if (!receivableAcc || !discountAcc || !fallbackRevAcc) {
      throw new DomainError(
        "MISSING_COA",
        500,
        "Core Chart of Accounts (1200, 4010, 4090) missing for tenant."
      );
    }

    const activeEnrollments = await tx
      .select({
        enrollmentId: enrollments.id,
        studentId: students.id,
        campusId: enrollments.campusId,
        classId: enrollments.classId,
        admissionNo: students.admissionNo,
        firstName: students.firstName,
        lastName: students.lastName,
        classMonthlyTuitionMinor: classes.monthlyTuitionMinor,
        className: classes.name,
      })
      .from(enrollments)
      .innerJoin(students, eq(enrollments.studentId, students.id))
      .innerJoin(classes, eq(enrollments.classId, classes.id))
      .where(
        and(
          eq(enrollments.tenantId, tenantId),
          eq(enrollments.academicYearId, ay.id),
          eq(students.status, "ACTIVE"),
          input.classId ? eq(enrollments.classId, input.classId) : undefined,
          input.studentId ? eq(students.id, input.studentId) : undefined
        )
      );

    if (activeEnrollments.length === 0) {
      return { generated: [], skippedExisting: 0 };
    }

    const heads = await tx
      .select()
      .from(feeHeads)
      .where(and(eq(feeHeads.tenantId, tenantId), eq(feeHeads.isActive, true)));
    const headMap = new Map(heads.map((h) => [h.id, h]));
    const tuitionHead = heads.find((h) => h.code === "TUITION") || heads[0];

    const structures = await tx
      .select()
      .from(classFeeStructures)
      .where(
        and(
          eq(classFeeStructures.tenantId, tenantId),
          eq(classFeeStructures.academicYearId, ay.id)
        )
      );

    const existingChallans = await tx
      .select({ studentId: feeChallans.studentId })
      .from(feeChallans)
      .where(
        and(
          eq(feeChallans.tenantId, tenantId),
          eq(feeChallans.billingMonth, input.billingMonth),
          ne(feeChallans.status, "VOID")
        )
      );
    const alreadyBilledStudents = new Set(
      existingChallans.map((c) => c.studentId)
    );

    const allDiscounts = await tx
      .select()
      .from(studentFeeDiscounts)
      .where(
        and(
          eq(studentFeeDiscounts.tenantId, tenantId),
          eq(studentFeeDiscounts.isActive, true)
        )
      );

    // Charges scheduled for individual students (instalments, deposits, admission fee)
    // that fall due in or before this month and aren't on a challan yet.
    const pendingItems = await tx
      .select()
      .from(studentFeeItems)
      .where(
        and(
          eq(studentFeeItems.tenantId, tenantId),
          sql`${studentFeeItems.challanId} IS NULL`,
          sql`${studentFeeItems.billingMonth} <= ${input.billingMonth}`,
          inArray(studentFeeItems.studentId, activeEnrollments.map((e) => e.studentId))
        )
      )
      .orderBy(asc(studentFeeItems.id))
      .for("update");

    // Students holding unused advance money: scoped to target enrollments instead of whole tenant.
    const targetStudentIds = activeEnrollments.map((e) => e.studentId);
    const advanceRows = targetStudentIds.length
      ? await tx
          .select({
            studentId: studentWalletEntries.studentId,
            bal: sql<number>`SUM(CASE WHEN ${studentWalletEntries.kind} IN ('ADVANCE_IN','ADVANCE_RESTORED') THEN ${studentWalletEntries.amountMinor}
                                      WHEN ${studentWalletEntries.kind} IN ('ADVANCE_APPLIED','ADVANCE_REFUND') THEN -${studentWalletEntries.amountMinor}
                                      ELSE 0 END)::bigint`,
          })
          .from(studentWalletEntries)
          .where(
            and(
              eq(studentWalletEntries.tenantId, tenantId),
              inArray(studentWalletEntries.studentId, targetStudentIds)
            )
          )
          .groupBy(studentWalletEntries.studentId)
      : [];
    const hasAdvance = new Set(advanceRows.filter((r) => Number(r.bal) > 0).map((r) => r.studentId));

    // Pre-index structures, pending items, and discounts into O(1) maps (eliminates O(N*M) scans).
    const structuresByClass = new Map<string, typeof structures>();
    for (const s of structures) {
      if (s.frequency !== "MONTHLY" && !(input.includeAnnual && s.frequency === "ANNUAL")) continue;
      const arr = structuresByClass.get(s.classId) ?? [];
      arr.push(s);
      structuresByClass.set(s.classId, arr);
    }
    const pendingByStudent = new Map<string, typeof pendingItems>();
    for (const item of pendingItems) {
      const arr = pendingByStudent.get(item.studentId) ?? [];
      arr.push(item);
      pendingByStudent.set(item.studentId, arr);
    }
    const discountsByStudent = new Map<string, typeof allDiscounts>();
    for (const d of allDiscounts) {
      const arr = discountsByStudent.get(d.studentId) ?? [];
      arr.push(d);
      discountsByStudent.set(d.studentId, arr);
    }

    const generated: Array<typeof feeChallans.$inferSelect> = [];
    let skippedExisting = 0;

    type PendingChallan = {
      enr: (typeof activeEnrollments)[number];
      computedLines: Array<{
        feeHeadId: string | null;
        description: string;
        grossMinor: number;
        revenueAccountId: string;
        discountMinor: number;
        netMinor: number;
      }>;
      totalGross: number;
      totalDiscount: number;
      netPayableMinor: number;
      itemIds: string[];
    };
    const pending: PendingChallan[] = [];

    for (const enr of activeEnrollments) {
      if (alreadyBilledStudents.has(enr.studentId)) {
        skippedExisting += 1;
        continue;
      }

      const classLines = structuresByClass.get(enr.classId) ?? [];
      const hasExplicitTuition = classLines.some(
        (s) => headMap.get(s.feeHeadId)?.code === "TUITION"
      );

      // Include class.monthlyTuitionMinor whenever no explicit TUITION structure row exists
      // (so adding monthly AC Charges or other heads never drops Tuition Fee).
      const candidateLines = input.onlyScheduledItems
        ? []
        : [
            ...(!hasExplicitTuition && enr.classMonthlyTuitionMinor > 0 && tuitionHead
              ? [
                  {
                    feeHeadId: tuitionHead.id,
                    description: `${tuitionHead.name} (${input.billingMonth})`,
                    grossMinor: enr.classMonthlyTuitionMinor,
                    revenueAccountId: tuitionHead.revenueAccountId,
                  },
                ]
              : []),
            ...classLines.map((s) => ({
              feeHeadId: s.feeHeadId,
              description: `${headMap.get(s.feeHeadId)?.name || "Fee"} (${input.billingMonth})`,
              grossMinor: s.amountMinor,
              revenueAccountId:
                headMap.get(s.feeHeadId)?.revenueAccountId || fallbackRevAcc.id,
            })),
          ];

      const itemsForStudent = pendingByStudent.get(enr.studentId) ?? [];
      // If a fee head is already explicitly scheduled for this billing month (e.g. an editable
      // admission package tuition or AC charge), don't double-charge it from class defaults.
      const scheduledSameMonthHeadIds = new Set(
        itemsForStudent
          .filter((it) => it.billingMonth === input.billingMonth)
          .map((it) => it.feeHeadId)
      );
      const dedupedCandidateLines = candidateLines.filter(
        (l) => !scheduledSameMonthHeadIds.has(l.feeHeadId)
      );
      const allLines: Array<{
        feeHeadId: string;
        description: string;
        grossMinor: number;
        revenueAccountId: string;
        scheduled?: boolean;
      }> = [
        ...dedupedCandidateLines,
        ...itemsForStudent.map((it) => ({
          feeHeadId: it.feeHeadId,
          description: it.description || headMap.get(it.feeHeadId)?.name || "Charge",
          grossMinor: it.amountMinor,
          revenueAccountId: headMap.get(it.feeHeadId)?.revenueAccountId || fallbackRevAcc.id,
          scheduled: true,
        })),
      ];

      if (allLines.length === 0) continue;

      // Only discounts valid for the billed month apply (validFrom/validTo are dates).
      const monthStart = `${input.billingMonth}-01`;
      const monthEnd = `${input.billingMonth}-31`;
      const stuDiscounts = (discountsByStudent.get(enr.studentId) ?? []).filter(
        (d) =>
          (!d.validFrom || d.validFrom <= monthEnd) &&
          (!d.validTo || d.validTo >= monthStart)
      );
      // A FIXED discount is an amount per challan, not per line: track how much
      // of each one is still unused while walking the lines.
      const fixedRemaining = new Map(
        stuDiscounts
          .filter((d) => d.discountType !== "PERCENT")
          .map((d) => [d.id, Math.max(0, d.value)])
      );

      let totalGross = 0;
      let totalDiscount = 0;
      const computedLines: Array<{
        feeHeadId: string;
        description: string;
        grossMinor: number;
        discountMinor: number;
        netMinor: number;
        revenueAccountId: string;
      }> = [];

      for (const line of allLines) {
        const lineHead = headMap.get(line.feeHeadId);
        let lineDiscount = 0;
        // Refundable liability deposits (SECURITY) are never discounted so liability account 2030 stays exact.
        if (lineHead?.code !== "SECURITY") {
          // Percentages first, then fixed amounts fill the remaining line value.
          // Scheduled one-off charges only get discounts set for their own fee head.
          for (const d of stuDiscounts) {
            if (d.feeHeadId && d.feeHeadId !== line.feeHeadId) continue;
            if (line.scheduled && !d.feeHeadId) continue;
            if (d.discountType === "PERCENT") {
              lineDiscount += multiplyMinorByRate(line.grossMinor, d.value);
            }
          }
          lineDiscount = Math.min(line.grossMinor, Math.max(0, lineDiscount));
          for (const d of stuDiscounts) {
            if (d.discountType === "PERCENT") continue;
            if (d.feeHeadId && d.feeHeadId !== line.feeHeadId) continue;
            if (line.scheduled && !d.feeHeadId) continue;
            const available = fixedRemaining.get(d.id) ?? 0;
            const take = Math.min(available, line.grossMinor - lineDiscount);
            if (take <= 0) continue;
            lineDiscount += take;
            fixedRemaining.set(d.id, available - take);
          }
        }
        const netMinor = subtractMinor(line.grossMinor, lineDiscount);
        totalGross = addMinor(totalGross, line.grossMinor);
        totalDiscount = addMinor(totalDiscount, lineDiscount);

        computedLines.push({
          feeHeadId: line.feeHeadId,
          description: line.description,
          grossMinor: line.grossMinor,
          revenueAccountId: line.revenueAccountId,
          discountMinor: lineDiscount,
          netMinor,
        });
      }

      if (totalGross <= 0) continue;
      const netPayableMinor = subtractMinor(totalGross, totalDiscount);
      pending.push({
        enr,
        computedLines,
        totalGross,
        totalDiscount,
        netPayableMinor,
        itemIds: itemsForStudent.map((it) => it.id),
      });
    }

    if (pending.length === 0) {
      return { generated, skippedExisting };
    }

    // Batch-allocate all CHL and VCH document numbers in 2 atomic SQL updates (instead of 2*N).
    const chlYear = Number(input.billingMonth.slice(0, 4)) || Number(issueDate.slice(0, 4));
    const vchYear = Number(issueDate.slice(0, 4));
    const fiscalPeriodKey = issueDate.slice(0, 7);
    const challanNos = await nextDocumentNumbers(tx, tenantId, "CHL", "CHL", pending.length, chlYear);
    const voucherNos = await nextDocumentNumbers(tx, tenantId, "VCH", "VCH", pending.length, vchYear);

    const journalEntryRows: Array<typeof journalEntries.$inferInsert> = [];
    const journalLineRows: Array<typeof journalLines.$inferInsert> = [];
    const challanRows: Array<typeof feeChallans.$inferInsert> = [];
    const challanLineRows: Array<typeof feeChallanLines.$inferInsert> = [];
    const itemChallanPairs: Array<{ itemId: string; challanId: string }> = [];
    const advanceTargets: Array<{ studentId: string; challanId: string }> = [];

    for (let i = 0; i < pending.length; i++) {
      const p = pending[i];
      const challanNo = challanNos[i];
      const voucherNo = voucherNos[i];
      const journalEntryId = crypto.randomUUID();
      const challanId = crypto.randomUUID();

      // Build balanced Double-Entry Journal lines
      const creditByAccount = new Map<string, number>();
      for (const l of p.computedLines) {
        if (l.grossMinor > 0) {
          creditByAccount.set(
            l.revenueAccountId,
            (creditByAccount.get(l.revenueAccountId) || 0) + l.grossMinor
          );
        }
      }

      const jLines = [
        ...(p.netPayableMinor > 0
          ? [
              {
                accountId: receivableAcc.id,
                debitMinor: p.netPayableMinor,
                creditMinor: 0,
                memo: `Fee Challan ${challanNo} receivable (${p.enr.admissionNo})`,
              },
            ]
          : []),
        ...(p.totalDiscount > 0
          ? [
              {
                accountId: discountAcc.id,
                debitMinor: p.totalDiscount,
                creditMinor: 0,
                memo: `Fee Discount / Scholarship on ${challanNo}`,
              },
            ]
          : []),
        ...Array.from(creditByAccount.entries()).map(([accountId, amt]) => ({
          accountId,
          debitMinor: 0,
          creditMinor: amt,
          memo: `Fee Billing ${challanNo} (${p.enr.className})`,
        })),
      ];
      assertBalancedJournal(jLines);

      journalEntryRows.push({
        id: journalEntryId,
        tenantId,
        campusId: p.enr.campusId,
        voucherNo,
        entryDate: issueDate,
        fiscalPeriodKey,
        description: `Challan ${challanNo} issued for ${formatStudentName(p.enr.firstName, p.enr.lastName)} (${input.billingMonth})`,
        sourceType: "CHALLAN_ISSUE",
        sourceId: null,
        postedByUserId: actor.id,
      });

      for (const l of jLines) {
        journalLineRows.push({
          tenantId,
          journalEntryId,
          accountId: l.accountId,
          debitMinor: l.debitMinor,
          creditMinor: l.creditMinor,
          memo: l.memo,
        });
      }

      challanRows.push({
        id: challanId,
        tenantId,
        campusId: p.enr.campusId,
        studentId: p.enr.studentId,
        enrollmentId: p.enr.enrollmentId,
        challanNo,
        billingMonth: input.billingMonth,
        issueDate,
        dueDate: input.dueDate,
        grossAmountMinor: p.totalGross,
        discountMinor: p.totalDiscount,
        lateFeeMinor: 0,
        netPayableMinor: p.netPayableMinor,
        paidMinor: 0,
        balanceMinor: p.netPayableMinor,
        status: p.netPayableMinor === 0 ? "PAID" : "UNPAID",
        journalEntryId,
      });

      for (const l of p.computedLines) {
        challanLineRows.push({
          tenantId,
          challanId,
          feeHeadId: l.feeHeadId,
          description: l.description,
          grossMinor: l.grossMinor,
          discountMinor: l.discountMinor,
          netMinor: l.netMinor,
        });
      }

      for (const itemId of p.itemIds) {
        itemChallanPairs.push({ itemId, challanId });
      }
      if (hasAdvance.has(p.enr.studentId) && p.netPayableMinor > 0) {
        advanceTargets.push({ studentId: p.enr.studentId, challanId });
      }
    }

    // Bulk-insert in safe parameter-limit chunks (400 rows per statement).
    const CHUNK = 400;
    for (let i = 0; i < journalEntryRows.length; i += CHUNK) {
      await tx.insert(journalEntries).values(journalEntryRows.slice(i, i + CHUNK));
    }
    for (let i = 0; i < journalLineRows.length; i += CHUNK) {
      await tx.insert(journalLines).values(journalLineRows.slice(i, i + CHUNK));
    }
    for (let i = 0; i < challanRows.length; i += CHUNK) {
      const inserted = await tx
        .insert(feeChallans)
        .values(challanRows.slice(i, i + CHUNK))
        .returning();
      generated.push(...inserted);
    }
    for (let i = 0; i < challanLineRows.length; i += CHUNK) {
      await tx.insert(feeChallanLines).values(challanLineRows.slice(i, i + CHUNK));
    }

    // Bulk-link scheduled student_fee_items to their newly created challans.
    for (let i = 0; i < itemChallanPairs.length; i += CHUNK) {
      const slice = itemChallanPairs.slice(i, i + CHUNK);
      const valuesSql = sql.join(
        slice.map((pair) => sql`(${pair.itemId}::uuid, ${pair.challanId}::uuid)`),
        sql`, `
      );
      await tx.execute(sql`
        UPDATE student_fee_items AS sfi
           SET challan_id = v.challan_id
          FROM (VALUES ${valuesSql}) AS v(item_id, challan_id)
         WHERE sfi.tenant_id = ${tenantId}::uuid
           AND sfi.id = v.item_id
      `);
    }

    // Settle advance balances only for students with wallet credit, and refresh their returned rows.
    if (advanceTargets.length > 0) {
      for (const target of advanceTargets) {
        await FeeExtrasService.applyAdvance(tx, tenantId, target.studentId, actor, target.challanId);
      }
      const updatedAdvanceChallans = await tx
        .select()
        .from(feeChallans)
        .where(
          and(
            eq(feeChallans.tenantId, tenantId),
            inArray(feeChallans.id, advanceTargets.map((t) => t.challanId))
          )
        );
      const updatedMap = new Map(updatedAdvanceChallans.map((c) => [c.id, c]));
      for (let i = 0; i < generated.length; i++) {
        const refreshed = updatedMap.get(generated[i].id);
        if (refreshed) generated[i] = refreshed;
      }
    }

    // One summary audit log per batch instead of N individual audit rows.
    const batchNetTotal = pending.reduce((sum, p) => sum + p.netPayableMinor, 0);
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "FEES",
      action: "GENERATE_CHALLANS",
      entityType: "FeeChallan",
      summary: `Generated ${generated.length} fee challan${generated.length === 1 ? "" : "s"} for ${input.billingMonth} (net ${(batchNetTotal / 100).toLocaleString("en-PK")} PKR, ${skippedExisting} skipped).`,
      metadata: {
        billingMonth: input.billingMonth,
        count: generated.length,
        skippedExisting,
        batchNetTotalMinor: batchNetTotal,
      },
    });

    return { generated, skippedExisting };
  },

  /**
   * Idempotent Fee Counter POS Collection (Full or Partial)
   * Posts balanced Double-Entry Journal:
   *   DR 1010 Cash / 1020 Bank-IBFT Clearing
   *   CR 1200 Student Fee Receivable
   */
  async collectFeePayment(
    tx: DbTransaction,
    tenantId: string,
    input: {
      challanId: string;
      amountMinor: number;
      paymentMode: FeePaymentMode;
      referenceNo?: string;
      bankReceiptUrl?: string;
      bankReceiptName?: string;
      idempotencyKey: string;
    },
    actor: AuthenticatedTenantActor
  ) {
    // Claim the key first so a concurrent retry blocks, then replays instead of double-charging.
    const claim = await claimIdempotencyKey(
      tx,
      tenantId,
      "FEE_PAYMENT",
      input.idempotencyKey
    );
    if (claim.kind === "replay") {
      return { ...(claim.body as Record<string, unknown>), replayed: true };
    }

    const amountMinor = Math.round(input.amountMinor);
    if (amountMinor <= 0) {
      throw new DomainError(
        "INVALID_AMOUNT",
        400,
        "Payment amount must be greater than zero."
      );
    }

    // Row lock serialises concurrent collections/voids on the same challan.
    const [challan] = await tx
      .select()
      .from(feeChallans)
      .where(
        and(eq(feeChallans.tenantId, tenantId), eq(feeChallans.id, input.challanId))
      )
      .limit(1)
      .for("update");

    if (!challan) {
      throw new DomainError("CHALLAN_NOT_FOUND", 404, "Fee challan not found.");
    }
    if (challan.status === "VOID") {
      throw new DomainError(
        "CHALLAN_VOID",
        400,
        "Cannot collect payment against a voided challan."
      );
    }
    if (challan.balanceMinor <= 0) {
      throw new DomainError(
        "CHALLAN_ALREADY_PAID",
        409,
        `Challan ${challan.challanNo} is already fully paid.`
      );
    }
    if (amountMinor > challan.balanceMinor) {
      throw new DomainError(
        "OVERPAYMENT_REJECTED",
        400,
        `Payment (${amountMinor} paisa) exceeds remaining challan balance (${challan.balanceMinor} paisa).`
      );
    }

    if (input.paymentMode === "ADVANCE") {
      throw new DomainError(
        "INVALID_PAYMENT_MODE",
        400,
        "Advance wallet balances are settled via applyAdvance(), not direct counter collection."
      );
    }

    const cleanReceiptUrl = (input.bankReceiptUrl ?? "").trim();
    if (cleanReceiptUrl && !isValidBankReceiptDataUrl(cleanReceiptUrl)) {
      throw new DomainError(
        "INVALID_BANK_RECEIPT",
        400,
        "Bank receipt must be a JPG, PNG, WebP image or PDF up to 2 MB."
      );
    }
    const cleanReceiptName = cleanReceiptUrl
      ? sanitizeReceiptFilename(input.bankReceiptName, cleanReceiptUrl)
      : "";

    const accountMap = await AccountingService.getAccountMap(tx, tenantId);
    const cashOrBankCode = input.paymentMode === "CASH" ? "1010" : "1020";
    const cashOrBankAcc = accountMap.get(cashOrBankCode);
    const receivableAcc = accountMap.get("1200");

    if (!cashOrBankAcc || !receivableAcc) {
      throw new DomainError(
        "MISSING_COA",
        500,
        "Cash/Bank or Receivable account missing."
      );
    }

    const receiptNo = await nextDocumentNumber(tx, tenantId, "RCP", "RCP");
    const entryDate = schoolTodayIso();

    const journalEntry = await AccountingService.postJournalEntry(
      tx,
      {
        tenantId,
        campusId: challan.campusId,
        entryDate,
        description: `Fee Receipt ${receiptNo} for ${challan.challanNo} (${input.paymentMode})`,
        sourceType: "FEE_PAYMENT",
        sourceId: challan.id,
        lines: [
          {
            accountId: cashOrBankAcc.id,
            debitMinor: amountMinor,
            creditMinor: 0,
            memo: `Receipt ${receiptNo} (${input.paymentMode})`,
          },
          {
            accountId: receivableAcc.id,
            debitMinor: 0,
            creditMinor: amountMinor,
            memo: `Settlement against ${challan.challanNo}`,
          },
        ],
      },
      actor
    );

    const [payment] = await tx
      .insert(feePayments)
      .values({
        tenantId,
        campusId: challan.campusId,
        challanId: challan.id,
        studentId: challan.studentId,
        receiptNo,
        amountMinor,
        paymentMode: input.paymentMode,
        referenceNo: input.referenceNo?.trim() || "",
        bankReceiptUrl: cleanReceiptUrl,
        bankReceiptName: cleanReceiptName,
        collectedByUserId: actor.id,
        journalEntryId: journalEntry.id,
        idempotencyKey: claim.key,
      })
      .returning();

    // Relative, guarded update: never trusts the earlier read and can never overdraw.
    const [updatedChallan] = await tx
      .update(feeChallans)
      .set({
        paidMinor: sql`${feeChallans.paidMinor} + ${amountMinor}`,
        balanceMinor: sql`${feeChallans.balanceMinor} - ${amountMinor}`,
        status: sql`CASE WHEN ${feeChallans.balanceMinor} - ${amountMinor} <= 0 THEN 'PAID' ELSE 'PARTIAL' END`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(feeChallans.tenantId, tenantId),
          eq(feeChallans.id, challan.id),
          sql`${feeChallans.balanceMinor} >= ${amountMinor}`
        )
      )
      .returning();

    if (!updatedChallan) {
      throw new DomainError(
        "OVERPAYMENT_REJECTED",
        409,
        `Challan ${challan.challanNo} balance changed; payment would exceed the remaining balance.`
      );
    }

    const { bankReceiptUrl: _omitReceiptUrl, ...paymentSummary } = payment;
    void _omitReceiptUrl;

    const resultPayload = {
      replayed: false,
      payment: {
        ...paymentSummary,
        hasBankReceipt: Boolean(payment.bankReceiptUrl),
      },
      challan: updatedChallan,
    };

    await completeIdempotencyKey(
      tx,
      tenantId,
      "FEE_PAYMENT",
      claim.key,
      201,
      resultPayload
    );

    return resultPayload;
  },

  /**
   * Reverses a collected fee receipt (cashier error, bounced cheque, refund).
   * Posts the ledger reversal AND restores the challan balance in one transaction,
   * so the general ledger and the fee sub-ledger can never drift apart.
   */
  async reverseFeePayment(
    tx: DbTransaction,
    tenantId: string,
    paymentId: string,
    reason: string,
    actor: AuthenticatedTenantActor
  ) {
    // Look up studentId first so we can lock the student row before fee_payments/fee_challans,
    // matching FeeExtrasService.refund()'s lock order and serializing deposit refund vs reversal.
    const [paymentRef] = await tx
      .select({ id: feePayments.id, studentId: feePayments.studentId })
      .from(feePayments)
      .where(and(eq(feePayments.tenantId, tenantId), eq(feePayments.id, paymentId)))
      .limit(1);
    if (!paymentRef) {
      throw new DomainError("PAYMENT_NOT_FOUND", 404, "Fee receipt not found.");
    }
    await tx
      .select({ id: students.id })
      .from(students)
      .where(and(eq(students.tenantId, tenantId), eq(students.id, paymentRef.studentId)))
      .limit(1)
      .for("update");

    const [payment] = await tx
      .select()
      .from(feePayments)
      .where(and(eq(feePayments.tenantId, tenantId), eq(feePayments.id, paymentId)))
      .limit(1)
      .for("update");

    if (!payment) {
      throw new DomainError("PAYMENT_NOT_FOUND", 404, "Fee receipt not found.");
    }
    if (payment.isReversed) {
      throw new DomainError(
        "PAYMENT_ALREADY_REVERSED",
        409,
        `Receipt ${payment.receiptNo} has already been reversed.`
      );
    }

    const [challan] = await tx
      .select()
      .from(feeChallans)
      .where(and(eq(feeChallans.tenantId, tenantId), eq(feeChallans.id, payment.challanId)))
      .limit(1)
      .for("update");

    if (!challan) {
      throw new DomainError("CHALLAN_NOT_FOUND", 404, "Fee challan not found.");
    }
    if (challan.paidMinor < payment.amountMinor) {
      throw new DomainError(
        "CHALLAN_PAYMENT_MISMATCH",
        409,
        `Challan ${challan.challanNo} records less paid than receipt ${payment.receiptNo}; reconcile manually.`
      );
    }

    // If this challan is currently PAID and includes a SECURITY deposit line, reversing any
    // payment will un-pay the challan and remove it from depositPaid. Block if that deposit
    // has already been refunded so liability account 2030 can never go negative.
    if (challan.status === "PAID") {
      const [challanDep] = await tx
        .select({ total: sql<number>`COALESCE(SUM(${feeChallanLines.netMinor}), 0)::bigint` })
        .from(feeChallanLines)
        .innerJoin(feeHeads, eq(feeChallanLines.feeHeadId, feeHeads.id))
        .where(
          and(
            eq(feeChallanLines.tenantId, tenantId),
            eq(feeChallanLines.challanId, challan.id),
            eq(feeHeads.code, "SECURITY")
          )
        );
      const challanDepositMinor = Number(challanDep?.total ?? 0);
      if (challanDepositMinor > 0) {
        const wallet = await FeeExtrasService.walletSummary(tx, tenantId, payment.studentId);
        if (wallet.depositHeldMinor < challanDepositMinor) {
          throw new DomainError(
            "DEPOSIT_ALREADY_REFUNDED",
            409,
            `Receipt ${payment.receiptNo} cannot be reversed because the security deposit on ${challan.challanNo} has already been refunded.`
          );
        }
      }
    }

    const reversalEntry = payment.journalEntryId
      ? await AccountingService.reverseJournalEntry(
          tx,
          tenantId,
          payment.journalEntryId,
          `Receipt ${payment.receiptNo} reversed: ${reason}`,
          actor,
          { allowedSourceTypes: ["FEE_PAYMENT"] }
        )
      : null;

    await tx
      .update(feePayments)
      .set({ isReversed: true })
      .where(and(eq(feePayments.tenantId, tenantId), eq(feePayments.id, payment.id)));

    if (payment.paymentMode === "ADVANCE") {
      // The money goes back to the student's unused advance.
      await tx.insert(studentWalletEntries).values({
        tenantId,
        studentId: payment.studentId,
        kind: "ADVANCE_RESTORED",
        amountMinor: payment.amountMinor,
        paymentMode: "ADVANCE",
        challanId: challan.id,
        feePaymentId: payment.id,
        journalEntryId: reversalEntry?.id ?? null,
        note: `Receipt ${payment.receiptNo} reversed`,
        createdByUserId: actor.id,
      });
    }

    const nextPaid = subtractMinor(challan.paidMinor, payment.amountMinor);
    const [updatedChallan] = await tx
      .update(feeChallans)
      .set({
        paidMinor: nextPaid,
        balanceMinor: subtractMinor(challan.netPayableMinor, nextPaid),
        status: nextPaid > 0 ? "PARTIAL" : "UNPAID",
        updatedAt: new Date(),
      })
      .where(and(eq(feeChallans.tenantId, tenantId), eq(feeChallans.id, challan.id)))
      .returning();

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "FEES",
      action: "REVERSE_PAYMENT",
      entityType: "FeePayment",
      entityId: payment.id,
      summary: `Reversed receipt ${payment.receiptNo} (${payment.amountMinor} paisa) on ${challan.challanNo}: ${reason}`,
      metadata: { reversalJournalEntryId: reversalEntry?.id ?? null },
    });

    const { bankReceiptUrl: _omitRevReceipt, ...paymentSummary } = payment;
    void _omitRevReceipt;
    return {
      payment: {
        ...paymentSummary,
        isReversed: true,
        hasBankReceipt: Boolean(payment.bankReceiptUrl),
      },
      challan: updatedChallan,
      reversalEntry,
    };
  },

  async listFeesSnapshot(tx: DbTransaction, tenantId: string) {
    const heads = await tx
      .select()
      .from(feeHeads)
      .where(eq(feeHeads.tenantId, tenantId));

    const [currentAy] = await tx
      .select({ id: academicYears.id })
      .from(academicYears)
      .where(
        and(eq(academicYears.tenantId, tenantId), eq(academicYears.isCurrent, true))
      )
      .limit(1);

    const structures = await tx
      .select()
      .from(classFeeStructures)
      .where(
        currentAy
          ? and(
              eq(classFeeStructures.tenantId, tenantId),
              eq(classFeeStructures.academicYearId, currentAy.id)
            )
          : eq(classFeeStructures.tenantId, tenantId)
      );

    const discounts = await tx
      .select()
      .from(studentFeeDiscounts)
      .where(
        and(
          eq(studentFeeDiscounts.tenantId, tenantId),
          eq(studentFeeDiscounts.isActive, true)
        )
      )
      .orderBy(desc(studentFeeDiscounts.createdAt));

    const challanRows = await tx
      .select()
      .from(feeChallans)
      .where(eq(feeChallans.tenantId, tenantId))
      .orderBy(desc(feeChallans.createdAt))
      .limit(250);

    const challanIds = challanRows.map((c) => c.id);
    const lines =
      challanIds.length > 0
        ? await tx
            .select()
            .from(feeChallanLines)
            .where(
              and(
                eq(feeChallanLines.tenantId, tenantId),
                inArray(feeChallanLines.challanId, challanIds)
              )
            )
        : [];

    const payments = await tx
      .select({
        id: feePayments.id,
        tenantId: feePayments.tenantId,
        campusId: feePayments.campusId,
        challanId: feePayments.challanId,
        challanNo: feeChallans.challanNo,
        studentId: feePayments.studentId,
        receiptNo: feePayments.receiptNo,
        amountMinor: feePayments.amountMinor,
        paymentMode: feePayments.paymentMode,
        referenceNo: feePayments.referenceNo,
        hasBankReceipt: sql<boolean>`${feePayments.bankReceiptUrl} <> ''`,
        bankReceiptName: feePayments.bankReceiptName,
        collectedByUserId: feePayments.collectedByUserId,
        collectedByName: users.fullName,
        collectedAt: feePayments.collectedAt,
        journalEntryId: feePayments.journalEntryId,
        isReversed: feePayments.isReversed,
      })
      .from(feePayments)
      .leftJoin(feeChallans, eq(feePayments.challanId, feeChallans.id))
      .leftJoin(users, eq(feePayments.collectedByUserId, users.id))
      .where(eq(feePayments.tenantId, tenantId))
      .orderBy(desc(feePayments.collectedAt))
      .limit(200);

    const linesMap = new Map<string, typeof lines>();
    for (const l of lines) {
      const arr = linesMap.get(l.challanId) || [];
      arr.push(l);
      linesMap.set(l.challanId, arr);
    }

    return {
      feeHeads: heads,
      structures,
      discounts,
      challans: challanRows.map((c) => ({
        ...c,
        lines: linesMap.get(c.id) || [],
      })),
      payments,
    };
  },

  async getPaymentBankReceipt(
    tx: DbTransaction,
    tenantId: string,
    paymentId: string
  ) {
    const [row] = await tx
      .select({
        id: feePayments.id,
        challanId: feePayments.challanId,
        challanNo: feeChallans.challanNo,
        studentId: feePayments.studentId,
        firstName: students.firstName,
        lastName: students.lastName,
        receiptNo: feePayments.receiptNo,
        amountMinor: feePayments.amountMinor,
        paymentMode: feePayments.paymentMode,
        referenceNo: feePayments.referenceNo,
        collectedAt: feePayments.collectedAt,
        isReversed: feePayments.isReversed,
        bankReceiptUrl: feePayments.bankReceiptUrl,
        bankReceiptName: feePayments.bankReceiptName,
      })
      .from(feePayments)
      .innerJoin(feeChallans, eq(feePayments.challanId, feeChallans.id))
      .innerJoin(students, eq(feePayments.studentId, students.id))
      .where(
        and(eq(feePayments.tenantId, tenantId), eq(feePayments.id, paymentId))
      )
      .limit(1);

    if (!row) {
      throw new DomainError("PAYMENT_NOT_FOUND", 404, "Fee payment receipt not found.");
    }

    return {
      id: row.id,
      challanId: row.challanId,
      challanNo: row.challanNo,
      studentId: row.studentId,
      studentName: formatStudentName(row.firstName, row.lastName),
      receiptNo: row.receiptNo,
      amountMinor: row.amountMinor,
      paymentMode: row.paymentMode,
      referenceNo: row.referenceNo,
      collectedAt: row.collectedAt,
      isReversed: row.isReversed,
      bankReceiptUrl: row.bankReceiptUrl,
      bankReceiptName: row.bankReceiptName,
      hasBankReceipt: Boolean(row.bankReceiptUrl),
    };
  },

  async attachPaymentBankReceipt(
    tx: DbTransaction,
    tenantId: string,
    paymentId: string,
    input: { bankReceiptUrl: string; bankReceiptName?: string },
    actor: AuthenticatedTenantActor
  ) {
    const cleanUrl = (input.bankReceiptUrl ?? "").trim();
    if (cleanUrl && !isValidBankReceiptDataUrl(cleanUrl)) {
      throw new DomainError(
        "INVALID_BANK_RECEIPT",
        400,
        "Bank receipt must be a JPG, PNG, WebP image or PDF up to 2 MB."
      );
    }
    const cleanName = cleanUrl
      ? sanitizeReceiptFilename(input.bankReceiptName, cleanUrl)
      : "";

    // Lock payment row and block modifying bank slip evidence on reversed payments.
    const [existing] = await tx
      .select({
        id: feePayments.id,
        receiptNo: feePayments.receiptNo,
        isReversed: feePayments.isReversed,
      })
      .from(feePayments)
      .where(
        and(eq(feePayments.tenantId, tenantId), eq(feePayments.id, paymentId))
      )
      .limit(1)
      .for("update");

    if (!existing) {
      throw new DomainError("PAYMENT_NOT_FOUND", 404, "Fee payment receipt not found.");
    }
    if (existing.isReversed) {
      throw new DomainError(
        "PAYMENT_REVERSED",
        409,
        "Cannot modify bank receipt attachments on a reversed payment."
      );
    }

    const [updated] = await tx
      .update(feePayments)
      .set({
        bankReceiptUrl: cleanUrl,
        bankReceiptName: cleanName,
      })
      .where(
        and(eq(feePayments.tenantId, tenantId), eq(feePayments.id, paymentId))
      )
      .returning({
        id: feePayments.id,
        receiptNo: feePayments.receiptNo,
        bankReceiptName: feePayments.bankReceiptName,
      });

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "FEES",
      action: cleanUrl ? "ATTACH_BANK_RECEIPT" : "REMOVE_BANK_RECEIPT",
      entityType: "FeePayment",
      entityId: updated.id,
      summary: cleanUrl
        ? `Attached bank receipt (${cleanName}) to ${updated.receiptNo}.`
        : `Removed bank receipt attachment from ${updated.receiptNo}.`,
    });

    return {
      id: updated.id,
      receiptNo: updated.receiptNo,
      hasBankReceipt: Boolean(cleanUrl),
      bankReceiptName: updated.bankReceiptName,
    };
  },

  async deleteClassFeeStructure(
    tx: DbTransaction,
    tenantId: string,
    structureId: string,
    actor: AuthenticatedTenantActor
  ) {
    const [existing] = await tx
      .select()
      .from(classFeeStructures)
      .where(
        and(
          eq(classFeeStructures.tenantId, tenantId),
          eq(classFeeStructures.id, structureId)
        )
      )
      .limit(1);

    if (!existing) {
      throw new DomainError("STRUCTURE_NOT_FOUND", 404, "Fee structure not found.");
    }

    await tx
      .delete(classFeeStructures)
      .where(
        and(
          eq(classFeeStructures.tenantId, tenantId),
          eq(classFeeStructures.id, structureId)
        )
      );

    // Keep classes.monthlyTuitionMinor synced when monthly TUITION is removed.
    const [head] = await tx
      .select({ code: feeHeads.code })
      .from(feeHeads)
      .where(and(eq(feeHeads.tenantId, tenantId), eq(feeHeads.id, existing.feeHeadId)))
      .limit(1);
    if (head?.code === "TUITION" && existing.frequency === "MONTHLY") {
      await tx
        .update(classes)
        .set({ monthlyTuitionMinor: 0 })
        .where(and(eq(classes.tenantId, tenantId), eq(classes.id, existing.classId)));
    }

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "FEES",
      action: "DELETE_FEE_STRUCTURE",
      entityType: "ClassFeeStructure",
      entityId: structureId,
      summary: `Deleted class fee structure (${existing.frequency}).`,
    });

    return { ok: true };
  },

  async updateStudentDiscount(
    tx: DbTransaction,
    tenantId: string,
    discountId: string,
    input: {
      discountType?: DiscountType;
      value?: number;
      /** Raw user-entered value (PKR for FIXED_MINOR, percent 0-100 for PERCENT); converted using resolved discountType. */
      rawValue?: number;
      reason?: string;
    },
    actor: AuthenticatedTenantActor
  ) {
    const [existing] = await tx
      .select()
      .from(studentFeeDiscounts)
      .where(
        and(
          eq(studentFeeDiscounts.tenantId, tenantId),
          eq(studentFeeDiscounts.id, discountId)
        )
      )
      .limit(1);

    if (!existing) {
      throw new DomainError("DISCOUNT_NOT_FOUND", 404, "Discount not found.");
    }

    const nextType = input.discountType ?? existing.discountType;
    if (
      input.discountType !== undefined &&
      input.discountType !== existing.discountType &&
      input.value === undefined &&
      input.rawValue === undefined
    ) {
      throw new DomainError(
        "INVALID_DISCOUNT",
        400,
        "Provide the new discount value when changing discount type."
      );
    }

    const nextVal =
      input.rawValue !== undefined
        ? nextType === "FIXED_MINOR"
          ? toMinorUnits(input.rawValue)
          : Math.round(input.rawValue)
        : input.value !== undefined
        ? Math.round(input.value)
        : existing.value;
    if (nextType === "PERCENT" && (nextVal < 0 || nextVal > 100)) {
      throw new DomainError("INVALID_DISCOUNT", 400, "Percentage must be 0–100.");
    }
    if (nextVal < 0) {
      throw new DomainError("INVALID_DISCOUNT", 400, "Discount cannot be negative.");
    }

    const [updated] = await tx
      .update(studentFeeDiscounts)
      .set({
        discountType: nextType,
        value: nextVal,
        reason: input.reason !== undefined ? input.reason.trim() : existing.reason,
      })
      .where(
        and(
          eq(studentFeeDiscounts.tenantId, tenantId),
          eq(studentFeeDiscounts.id, discountId)
        )
      )
      .returning();

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "FEES",
      action: "UPDATE_DISCOUNT",
      entityType: "StudentFeeDiscount",
      entityId: discountId,
      summary: `Updated scholarship/discount (${nextType} = ${nextVal}).`,
    });

    return updated;
  },

  async deleteStudentDiscount(
    tx: DbTransaction,
    tenantId: string,
    discountId: string,
    actor: AuthenticatedTenantActor
  ) {
    const [existing] = await tx
      .select()
      .from(studentFeeDiscounts)
      .where(
        and(
          eq(studentFeeDiscounts.tenantId, tenantId),
          eq(studentFeeDiscounts.id, discountId)
        )
      )
      .limit(1);

    if (!existing) {
      throw new DomainError("DISCOUNT_NOT_FOUND", 404, "Discount not found.");
    }

    await tx
      .delete(studentFeeDiscounts)
      .where(
        and(
          eq(studentFeeDiscounts.tenantId, tenantId),
          eq(studentFeeDiscounts.id, discountId)
        )
      );

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "FEES",
      action: "DELETE_DISCOUNT",
      entityType: "StudentFeeDiscount",
      entityId: discountId,
      summary: `Removed student scholarship/discount (${existing.reason}).`,
    });

    return { ok: true };
  },

  async updateChallanDueDate(
    tx: DbTransaction,
    tenantId: string,
    challanId: string,
    dueDate: string,
    actor: AuthenticatedTenantActor
  ) {
    const [existing] = await tx
      .select()
      .from(feeChallans)
      .where(and(eq(feeChallans.tenantId, tenantId), eq(feeChallans.id, challanId)))
      .limit(1)
      .for("update");

    if (!existing) {
      throw new DomainError("CHALLAN_NOT_FOUND", 404, "Fee challan not found.");
    }
    if (existing.status === "VOID") {
      throw new DomainError("CHALLAN_VOID", 400, "Cannot edit a voided challan.");
    }
    if (existing.status === "PAID") {
      throw new DomainError("CHALLAN_ALREADY_PAID", 409, "Cannot edit the due date of a paid challan.");
    }

    const [updated] = await tx
      .update(feeChallans)
      .set({ dueDate, updatedAt: new Date() })
      .where(and(eq(feeChallans.tenantId, tenantId), eq(feeChallans.id, challanId)))
      .returning();

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "FEES",
      action: "UPDATE_CHALLAN_DUE_DATE",
      entityType: "FeeChallan",
      entityId: challanId,
      summary: `Updated challan ${existing.challanNo} due date to ${dueDate}.`,
    });

    return updated;
  },

  async voidAndDeleteChallan(
    tx: DbTransaction,
    tenantId: string,
    challanId: string,
    reason: string,
    actor: AuthenticatedTenantActor
  ) {
    const [existing] = await tx
      .select()
      .from(feeChallans)
      .where(and(eq(feeChallans.tenantId, tenantId), eq(feeChallans.id, challanId)))
      .limit(1)
      .for("update");

    if (!existing) {
      throw new DomainError("CHALLAN_NOT_FOUND", 404, "Fee challan not found.");
    }
    if (existing.status === "VOID") {
      throw new DomainError("CHALLAN_VOID", 409, `${existing.challanNo} is already void.`);
    }
    if (existing.paidMinor > 0) {
      throw new DomainError(
        "CHALLAN_HAS_PAYMENTS",
        409,
        `Cannot void or delete ${existing.challanNo} because ${existing.paidMinor} paisa has already been collected.`
      );
    }

    if (existing.journalEntryId) {
      await AccountingService.reverseJournalEntry(
        tx,
        tenantId,
        existing.journalEntryId,
        reason || `Voided challan ${existing.challanNo}`,
        actor,
        { allowedSourceTypes: ["CHALLAN_ISSUE"] }
      );
    }

    // Late fines (and waivers) were posted separately: reverse them too.
    const fineEntries = await tx
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.tenantId, tenantId),
          eq(journalEntries.sourceType, "LATE_FEE"),
          eq(journalEntries.sourceId, existing.id),
          eq(journalEntries.isReversed, false)
        )
      );
    for (const fe of fineEntries) {
      await AccountingService.reverseJournalEntry(tx, tenantId, fe.id, `Voided challan ${existing.challanNo}`, actor, {
        allowedSourceTypes: ["LATE_FEE"],
      });
    }

    // Scheduled charges on this challan go back to "not billed" for the next challan.
    await tx
      .update(studentFeeItems)
      .set({ challanId: null })
      .where(and(eq(studentFeeItems.tenantId, tenantId), eq(studentFeeItems.challanId, existing.id)));

    await tx
      .update(feeChallans)
      .set({
        status: "VOID",
        balanceMinor: 0,
        updatedAt: new Date(),
      })
      .where(and(eq(feeChallans.tenantId, tenantId), eq(feeChallans.id, challanId)));

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "FEES",
      action: "VOID_CHALLAN",
      entityType: "FeeChallan",
      entityId: challanId,
      summary: `Voided challan ${existing.challanNo} and posted balanced ledger reversal.`,
    });

    return { ok: true };
  },
};
