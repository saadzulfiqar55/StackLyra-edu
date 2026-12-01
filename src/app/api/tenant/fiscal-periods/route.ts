import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { fiscalPeriods } from "@/db/schema/finance";
import { requireTenantSession } from "@/core/auth/session";
import { appendTenantAuditLog } from "@/core/db/audit";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { readJson } from "@/core/http/tenant-route";
import { assertFeatureEnabled } from "@/core/saas/entitlements";

const ToggleSchema = z.object({
  periodKey: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use a valid month (YYYY-MM)."),
  isLocked: z.boolean(),
});

function formatPeriodLabel(periodKey: string): string {
  const [y, m] = periodKey.split("-");
  const d = new Date(Date.UTC(Number(y), Number(m) - 1, 1));
  return Number.isNaN(d.getTime())
    ? periodKey
    : d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireTenantSession("accounting:period:close");
    const body = await readJson(req);
    const parsed = ToggleSchema.parse(body);

    const updated = await withTenantDb(
      actor.tenantId,
      async (tx) => {
        await assertFeatureEnabled(tx, actor.tenantId, "ledger", "Growth");
        let [existing] = await tx
          .select()
          .from(fiscalPeriods)
          .where(
            and(
              eq(fiscalPeriods.tenantId, actor.tenantId),
              eq(fiscalPeriods.periodKey, parsed.periodKey)
            )
          )
          .limit(1)
          .for("update");

        if (!existing) {
          // Allow pre-locking historical or future empty periods to prevent backdated postings.
          const [created] = await tx
            .insert(fiscalPeriods)
            .values({
              tenantId: actor.tenantId,
              periodKey: parsed.periodKey,
              label: formatPeriodLabel(parsed.periodKey),
              isLocked: parsed.isLocked,
              lockedAt: parsed.isLocked ? new Date() : null,
              lockedByUserId: parsed.isLocked ? actor.id : null,
            })
            .onConflictDoNothing()
            .returning();
          if (created) {
            await appendTenantAuditLog(tx, {
              tenantId: actor.tenantId,
              actorUserId: actor.id,
              actorName: actor.fullName,
              actorRole: actor.role,
              module: "ACCOUNTING",
              action: parsed.isLocked ? "LOCK_PERIOD" : "UNLOCK_PERIOD",
              entityType: "FiscalPeriod",
              entityId: created.id,
              summary: `${parsed.isLocked ? "Locked" : "Opened"} fiscal period ${created.label}.`,
            });
            return created;
          }
          [existing] = await tx
            .select()
            .from(fiscalPeriods)
            .where(
              and(
                eq(fiscalPeriods.tenantId, actor.tenantId),
                eq(fiscalPeriods.periodKey, parsed.periodKey)
              )
            )
            .limit(1)
            .for("update");
        }

        const [row] = await tx
          .update(fiscalPeriods)
          .set({
            isLocked: parsed.isLocked,
            lockedAt: parsed.isLocked ? new Date() : null,
            lockedByUserId: parsed.isLocked ? actor.id : null,
          })
          .where(
            and(
              eq(fiscalPeriods.tenantId, actor.tenantId),
              eq(fiscalPeriods.id, existing.id)
            )
          )
          .returning();

        await appendTenantAuditLog(tx, {
          tenantId: actor.tenantId,
          actorUserId: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          module: "ACCOUNTING",
          action: parsed.isLocked ? "LOCK_PERIOD" : "UNLOCK_PERIOD",
          entityType: "FiscalPeriod",
          entityId: row.id,
          summary: `${parsed.isLocked ? "Locked" : "Reopened"} fiscal period ${row.label}.`,
        });

        return row;
      },
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json({ period: updated });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
