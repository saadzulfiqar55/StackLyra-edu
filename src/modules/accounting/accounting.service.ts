import { and, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import {
  accounts,
  fiscalPeriods,
  journalEntries,
  journalLines,
  type JournalSourceType,
} from "@/db/schema/finance";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError } from "@/core/db/http-errors";
import { nextDocumentNumber } from "@/core/db/sequences";
import {
  assertBalancedJournal,
  type DoubleEntryInputLine,
} from "@/core/money";
import { schoolTodayIso } from "@/core/time";
import type { AuthenticatedTenantActor } from "@/core/auth/session";

export const AccountingService = {
  async assertFiscalPeriodOpen(
    tx: DbTransaction,
    tenantId: string,
    isoDate: string
  ): Promise<string> {
    const periodKey = isoDate.slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodKey)) {
      throw new DomainError("INVALID_DATE", 400, "Please provide a valid entry date.");
    }
    let [period] = await tx
      .select()
      .from(fiscalPeriods)
      .where(
        and(
          eq(fiscalPeriods.tenantId, tenantId),
          eq(fiscalPeriods.periodKey, periodKey)
        )
      )
      .limit(1)
      .for("share");

    if (!period) {
      const [y, m] = periodKey.split("-");
      const labelDate = new Date(Date.UTC(Number(y), Number(m) - 1, 1));
      const label = Number.isNaN(labelDate.getTime())
        ? periodKey
        : labelDate.toLocaleDateString("en-US", {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          });
      await tx
        .insert(fiscalPeriods)
        .values({ tenantId, periodKey, label, isLocked: false })
        .onConflictDoNothing();
      [period] = await tx
        .select()
        .from(fiscalPeriods)
        .where(
          and(
            eq(fiscalPeriods.tenantId, tenantId),
            eq(fiscalPeriods.periodKey, periodKey)
          )
        )
        .limit(1)
        .for("share");
    }

    if (period?.isLocked) {
      throw new DomainError(
        "FISCAL_PERIOD_LOCKED",
        409,
        `Fiscal Period Locked: Cannot post or mutate transactions in closed period "${period.label}" (${period.periodKey}).`
      );
    }

    return periodKey;
  },

  async getAccountMap(tx: DbTransaction, tenantId: string) {
    const rows = await tx
      .select()
      .from(accounts)
      .where(and(eq(accounts.tenantId, tenantId), eq(accounts.isActive, true)));
    return new Map(rows.map((a) => [a.code, a]));
  },

  async postJournalEntry(
    tx: DbTransaction,
    params: {
      tenantId: string;
      campusId?: string | null;
      entryDate: string;
      description: string;
      sourceType: JournalSourceType;
      sourceId?: string;
      lines: DoubleEntryInputLine[];
      docType?: "VCH" | "REV";
      prefix?: string;
      /** System reversals may reference accounts deactivated after the original posting. */
      allowInactiveAccounts?: boolean;
    },
    actor: AuthenticatedTenantActor
  ) {
    try {
      assertBalancedJournal(params.lines);
    } catch (err) {
      throw new DomainError(
        "UNBALANCED_JOURNAL",
        400,
        err instanceof Error ? err.message : "Unbalanced journal entry."
      );
    }

    // Foreign keys bypass RLS, so explicitly confirm every account belongs to this tenant.
    const accountIds = Array.from(new Set(params.lines.map((l) => l.accountId)));
    const ownedAccounts = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(
        and(
          eq(accounts.tenantId, params.tenantId),
          ...(params.allowInactiveAccounts ? [] : [eq(accounts.isActive, true)]),
          inArray(accounts.id, accountIds)
        )
      );
    if (ownedAccounts.length !== accountIds.length) {
      throw new DomainError(
        "INVALID_ACCOUNT",
        400,
        "One or more journal lines reference an unknown or inactive account."
      );
    }

    const fiscalPeriodKey = await this.assertFiscalPeriodOpen(
      tx,
      params.tenantId,
      params.entryDate
    );

    const voucherNo = await nextDocumentNumber(
      tx,
      params.tenantId,
      params.docType ?? "VCH",
      params.prefix ?? "VCH",
      Number(params.entryDate.slice(0, 4)) || new Date().getFullYear()
    );

    const [entry] = await tx
      .insert(journalEntries)
      .values({
        tenantId: params.tenantId,
        campusId: params.campusId ?? actor.campusId ?? null,
        voucherNo,
        entryDate: params.entryDate,
        fiscalPeriodKey,
        description: params.description,
        sourceType: params.sourceType,
        sourceId: params.sourceId ?? null,
        postedByUserId: actor.id,
      })
      .returning();

    await tx.insert(journalLines).values(
      params.lines.map((line) => ({
        tenantId: params.tenantId,
        journalEntryId: entry.id,
        accountId: line.accountId,
        debitMinor: Math.round(line.debitMinor),
        creditMinor: Math.round(line.creditMinor),
        memo: line.memo || "",
      }))
    );

    await appendTenantAuditLog(tx, {
      tenantId: params.tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "ACCOUNTING",
      action: "POST_JOURNAL",
      entityType: "JournalEntry",
      entityId: entry.id,
      summary: `Posted balanced journal ${voucherNo}: ${params.description}`,
    });

    return entry;
  },

  async reverseJournalEntry(
    tx: DbTransaction,
    tenantId: string,
    entryId: string,
    reason: string,
    actor: AuthenticatedTenantActor,
    options: { allowedSourceTypes?: JournalSourceType[] } = {}
  ) {
    // Lock the original so two concurrent reversals cannot both pass the isReversed check.
    const [original] = await tx
      .select()
      .from(journalEntries)
      .where(
        and(eq(journalEntries.tenantId, tenantId), eq(journalEntries.id, entryId))
      )
      .limit(1)
      .for("update");

    if (!original) {
      throw new DomainError("JOURNAL_NOT_FOUND", 404, "Journal entry not found.");
    }
    if (original.sourceType === "FEE_REVERSAL") {
      throw new DomainError(
        "CANNOT_REVERSE_REVERSAL",
        409,
        `Journal ${original.voucherNo} is itself a reversal and cannot be reversed.`
      );
    }
    if (
      options.allowedSourceTypes &&
      !options.allowedSourceTypes.includes(original.sourceType)
    ) {
      throw new DomainError(
        "REVERSAL_NOT_ALLOWED_HERE",
        409,
        `Journal ${original.voucherNo} was created by ${original.sourceType}; reverse it from the Fees module so the challan/receipt stays in sync.`
      );
    }
    if (original.isReversed) {
      throw new DomainError(
        "ALREADY_REVERSED",
        409,
        `Journal ${original.voucherNo} has already been reversed.`
      );
    }

    await this.assertFiscalPeriodOpen(tx, tenantId, original.entryDate);
    const todayIso = schoolTodayIso();

    const origLines = await tx
      .select()
      .from(journalLines)
      .where(
        and(
          eq(journalLines.tenantId, tenantId),
          eq(journalLines.journalEntryId, entryId)
        )
      );

    const reversalEntry = await this.postJournalEntry(
      tx,
      {
        tenantId,
        campusId: original.campusId,
        entryDate: todayIso,
        description: `REVERSAL of ${original.voucherNo}${reason ? `: ${reason}` : ""}`,
        sourceType: "FEE_REVERSAL",
        sourceId: original.id,
        docType: "REV",
        prefix: "REV",
        allowInactiveAccounts: true,
        lines: origLines.map((l) => ({
          accountId: l.accountId,
          debitMinor: l.creditMinor,
          creditMinor: l.debitMinor,
          memo: `Reversal: ${l.memo}`,
        })),
      },
      actor
    );

    await tx
      .update(journalEntries)
      .set({ isReversed: true, reversedByEntryId: reversalEntry.id })
      .where(
        and(eq(journalEntries.tenantId, tenantId), eq(journalEntries.id, entryId))
      );

    return reversalEntry;
  },

  async listLedgerWithBalances(
    tx: DbTransaction,
    tenantId: string,
    opts?: { includePayrollDetails?: boolean; page?: number; limit?: number }
  ) {
    const page = Math.max(1, Math.floor(opts?.page ?? 1));
    const limit = Math.min(200, Math.max(1, Math.floor(opts?.limit ?? 100)));
    const offset = (page - 1) * limit;

    const allAccounts = await tx
      .select()
      .from(accounts)
      .where(eq(accounts.tenantId, tenantId))
      .orderBy(accounts.code);

    const accountBalances = await tx
      .select({
        accountId: journalLines.accountId,
        totalDebit: sql<number>`COALESCE(SUM(${journalLines.debitMinor}), 0)::bigint`,
        totalCredit: sql<number>`COALESCE(SUM(${journalLines.creditMinor}), 0)::bigint`,
      })
      .from(journalLines)
      .where(eq(journalLines.tenantId, tenantId))
      .groupBy(journalLines.accountId);

    const balMap = new Map(accountBalances.map((b) => [b.accountId, b]));

    const includePayrollDetails = opts?.includePayrollDetails !== false;
    const entriesWhere = includePayrollDetails
      ? eq(journalEntries.tenantId, tenantId)
      : and(
          eq(journalEntries.tenantId, tenantId),
          notInArray(journalEntries.sourceType, ["SALARY_PAYMENT", "STAFF_ADVANCE"])
        );

    const [{ total }] = await tx
      .select({ total: sql<number>`COUNT(*)::int` })
      .from(journalEntries)
      .where(entriesWhere);

    const entries = await tx
      .select()
      .from(journalEntries)
      .where(entriesWhere)
      .orderBy(desc(journalEntries.createdAt))
      .limit(limit)
      .offset(offset);

    const entryIds = entries.map((e) => e.id);
    const lines =
      entryIds.length > 0
        ? await tx
            .select()
            .from(journalLines)
            .where(
              and(
                eq(journalLines.tenantId, tenantId),
                inArray(journalLines.journalEntryId, entryIds)
              )
            )
        : [];

    const accountNameById = new Map(
      allAccounts.map((a) => [a.id, `${a.code} · ${a.name}`])
    );

    const linesByEntry = new Map<string, Array<(typeof lines)[number] & { accountLabel: string }>>();
    for (const line of lines) {
      const list = linesByEntry.get(line.journalEntryId) || [];
      list.push({
        ...line,
        accountLabel: accountNameById.get(line.accountId) || line.accountId,
      });
      linesByEntry.set(line.journalEntryId, list);
    }

    const periods = await tx
      .select()
      .from(fiscalPeriods)
      .where(eq(fiscalPeriods.tenantId, tenantId))
      .orderBy(desc(fiscalPeriods.periodKey));

    return {
      accounts: allAccounts.map((a) => {
        const agg = balMap.get(a.id);
        const totalDebit = Number(agg?.totalDebit ?? 0);
        const totalCredit = Number(agg?.totalCredit ?? 0);
        return {
          ...a,
          totalDebitMinor: totalDebit,
          totalCreditMinor: totalCredit,
          netBalanceMinor:
            a.type === "ASSET" || a.type === "EXPENSE"
              ? totalDebit - totalCredit
              : totalCredit - totalDebit,
        };
      }),
      entries: entries.map((e) => ({
        ...e,
        lines: linesByEntry.get(e.id) || [],
      })),
      fiscalPeriods: periods,
      pagination: {
        page,
        limit,
        total: Number(total ?? 0),
        totalPages: Math.max(1, Math.ceil(Number(total ?? 0) / limit)),
      },
    };
  },
};
