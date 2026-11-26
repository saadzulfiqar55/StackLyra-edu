import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { fiscalPeriods } from "@/db/schema/finance";
import { requireTenantSession } from "@/core/auth/session";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { assertFeatureEnabled } from "@/core/saas/entitlements";

const ToggleSchema = z.object({
  periodKey: z.string().regex(/^\d{4}-\d{2}$/),
  isLocked: z.boolean(),
});

export async function POST(req: NextRequest) {
  try {
    const actor = await requireTenantSession("accounting:period:close");
    const body = await req.json();
    const parsed = ToggleSchema.parse(body);

    const updated = await withTenantDb(
      actor.tenantId,
      async (tx) => {
        await assertFeatureEnabled(tx, actor.tenantId, "ledger", "Growth");
        const [existing] = await tx
          .select()
          .from(fiscalPeriods)
          .where(
            and(
              eq(fiscalPeriods.tenantId, actor.tenantId),
              eq(fiscalPeriods.periodKey, parsed.periodKey)
            )
          )
          .limit(1);

        if (!existing) {
          throw new DomainError(
            "PERIOD_NOT_FOUND",
            404,
            `Fiscal period ${parsed.periodKey} not found.`
          );
        }

        const [row] = await tx
          .update(fiscalPeriods)
          .set({
            isLocked: parsed.isLocked,
            lockedAt: parsed.isLocked ? new Date() : null,
            lockedByUserId: parsed.isLocked ? actor.id : null,
          })
          .where(eq(fiscalPeriods.id, existing.id))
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
