import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hasTenantPermission } from "@/core/auth/permissions";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { readJson } from "@/core/http/tenant-route";
import { resolveIdempotencyKey, runIdempotent } from "@/core/db/idempotency";
import { withTenantDb } from "@/core/db/tenant-db";
import { toMinorUnits } from "@/core/money";
import { assertFeatureEnabled } from "@/core/saas/entitlements";
import { isValidIsoDate } from "@/core/time";
import { AccountingService } from "@/modules/accounting/accounting.service";

const ManualJournalSchema = z.object({
  action: z.literal("POST_MANUAL").default("POST_MANUAL"),
  entryDate: z.string().refine(isValidIsoDate, "Valid YYYY-MM-DD entryDate is required"),
  description: z.string().trim().min(3).max(200),
  idempotencyKey: z.string().max(120).optional(),
  lines: z
    .array(
      z.object({
        accountId: z.string().uuid(),
        debitPkr: z.number().min(0).max(1_000_000_000),
        creditPkr: z.number().min(0).max(1_000_000_000),
        memo: z.string().max(160).optional(),
      })
    )
    .min(2)
    .max(100),
});

const ReverseJournalSchema = z.object({
  action: z.literal("REVERSE"),
  entryId: z.string().uuid(),
  reason: z.string().min(2).max(200),
});

export async function GET(req: NextRequest) {
  try {
    const actor = await requireTenantSession("accounting:ledger:view");
    const sp = req.nextUrl.searchParams;
    const rawPage = Number(sp.get("page") ?? 1);
    const rawLimit = Number(sp.get("limit") ?? 100);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(200, Math.floor(rawLimit)) : 100;
    const data = await withTenantDb(
      actor.tenantId,
      async (tx) => {
        await assertFeatureEnabled(tx, actor.tenantId, "ledger", "Growth");
        return AccountingService.listLedgerWithBalances(tx, actor.tenantId, {
          includePayrollDetails: hasTenantPermission(actor.role, "payroll:view"),
          page,
          limit,
        });
      },
      { mode: "read", actorUserId: actor.id }
    );
    return NextResponse.json(data);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await readJson(req)) as Record<string, unknown>;

    if (body?.action === "REVERSE") {
      const actor = await requireTenantSession("accounting:journal:reverse");
      const parsed = ReverseJournalSchema.parse(body);
      const entry = await withTenantDb(
        actor.tenantId,
        async (tx) => {
          await assertFeatureEnabled(tx, actor.tenantId, "ledger", "Growth");
          return AccountingService.reverseJournalEntry(
            tx,
            actor.tenantId,
            parsed.entryId,
            parsed.reason,
            actor,
            // Fee-generated journals must be reversed via the Fees module (void / payment reversal).
            { allowedSourceTypes: ["MANUAL_VOUCHER"] }
          );
        },
        { mode: "write", actorUserId: actor.id }
      );
      return NextResponse.json({ entry }, { status: 201 });
    }

    const actor = await requireTenantSession("accounting:journal:post");
    const parsed = ManualJournalSchema.parse(body);
    const idempotencyKey = resolveIdempotencyKey(req, parsed.idempotencyKey);
    const result = await withTenantDb(
      actor.tenantId,
      async (tx) => {
        await assertFeatureEnabled(tx, actor.tenantId, "ledger", "Growth");
        return runIdempotent(tx, actor.tenantId, "MANUAL_JOURNAL", idempotencyKey, 201, async () => {
          const entry = await AccountingService.postJournalEntry(
            tx,
            {
              tenantId: actor.tenantId,
              entryDate: parsed.entryDate,
              description: parsed.description,
              sourceType: "MANUAL_VOUCHER",
              lines: parsed.lines.map((l) => ({
                accountId: l.accountId,
                debitMinor: toMinorUnits(l.debitPkr),
                creditMinor: toMinorUnits(l.creditPkr),
                memo: l.memo,
              })),
            },
            actor
          );
          return { entry };
        });
      },
      { mode: "write", actorUserId: actor.id }
    );
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
