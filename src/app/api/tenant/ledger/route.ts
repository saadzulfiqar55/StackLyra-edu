import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { toMinorUnits } from "@/core/money";
import { assertFeatureEnabled } from "@/core/saas/entitlements";
import { AccountingService } from "@/modules/accounting/accounting.service";

const ManualJournalSchema = z.object({
  action: z.literal("POST_MANUAL").default("POST_MANUAL"),
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().min(3).max(200),
  lines: z
    .array(
      z.object({
        accountId: z.string().uuid(),
        debitPkr: z.number().min(0),
        creditPkr: z.number().min(0),
        memo: z.string().max(160).optional(),
      })
    )
    .min(2),
});

const ReverseJournalSchema = z.object({
  action: z.literal("REVERSE"),
  entryId: z.string().uuid(),
  reason: z.string().min(2).max(200),
});

export async function GET() {
  try {
    const actor = await requireTenantSession("accounting:ledger:view");
    const data = await withTenantDb(
      actor.tenantId,
      async (tx) => {
        await assertFeatureEnabled(tx, actor.tenantId, "ledger", "Growth");
        return AccountingService.listLedgerWithBalances(tx, actor.tenantId);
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
    const body = await req.json();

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
    const entry = await withTenantDb(
      actor.tenantId,
      async (tx) => {
        await assertFeatureEnabled(tx, actor.tenantId, "ledger", "Growth");
        return AccountingService.postJournalEntry(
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
      },
      { mode: "write", actorUserId: actor.id }
    );
    return NextResponse.json({ entry }, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
