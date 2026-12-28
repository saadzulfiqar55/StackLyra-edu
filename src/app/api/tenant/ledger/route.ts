import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hasTenantPermission } from "@/core/auth/permissions";
import { withAuthenticatedTenantDb } from "@/core/auth/session";
import { DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import { resolveIdempotencyKey, runIdempotent } from "@/core/db/idempotency";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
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
  const sp = req.nextUrl.searchParams;
  const rawPage = Number(sp.get("page") ?? 1);
  const rawLimit = Number(sp.get("limit") ?? 100);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(200, Math.floor(rawLimit)) : 100;

  return tenantRoute("accounting:ledger:view", "read", ({ tx, actor }) =>
    AccountingService.listLedgerWithBalances(tx, actor.tenantId, {
      includePayrollDetails: hasTenantPermission(actor.role, "payroll:view"),
      page,
      limit,
    })
  );
}

export async function POST(req: NextRequest) {
  try {
    // Authenticate and enforce tenant write-lock BEFORE reading/parsing request body.
    const data = await withAuthenticatedTenantDb(
      { mode: "write" },
      async ({ tx, actor }) => {
        await assertFeatureEnabled(tx, actor.tenantId, "ledger", "Growth");
        const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;

        if (body?.action === "REVERSE") {
          if (!hasTenantPermission(actor.role, "accounting:journal:reverse")) {
            throw new DomainError(
              "FORBIDDEN",
              403,
              "Your role does not have permission to reverse journal entries."
            );
          }
          const parsed = ReverseJournalSchema.parse(body);
          const entry = await AccountingService.reverseJournalEntry(
            tx,
            actor.tenantId,
            parsed.entryId,
            parsed.reason,
            actor,
            // Fee-generated journals must be reversed via the Fees module (void / payment reversal).
            { allowedSourceTypes: ["MANUAL_VOUCHER"] }
          );
          return { entry };
        }

        if (!hasTenantPermission(actor.role, "accounting:journal:post")) {
          throw new DomainError(
            "FORBIDDEN",
            403,
            "Your role does not have permission to post manual journal vouchers."
          );
        }
        const parsed = ManualJournalSchema.parse(body);
        const idempotencyKey = resolveIdempotencyKey(req, parsed.idempotencyKey);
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
      }
    );
    return NextResponse.json(data, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
