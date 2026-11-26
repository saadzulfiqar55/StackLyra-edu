import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  billingWebhookEvents,
  platformAuditLogs,
  subscriptions,
  tenants,
  type BillingProviderType,
} from "@/db/schema/platform";
import { getBillingProvider } from "@/core/billing";
import { DomainError, toApiErrorResponse } from "@/core/db/http-errors";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ provider: string }> }
) {
  try {
    const { provider } = await context.params;
    const upper = provider.toUpperCase();
    if (upper !== "STRIPE" && upper !== "PADDLE") {
      throw new DomainError(
        "UNSUPPORTED_PROVIDER",
        400,
        "Unsupported billing webhook provider."
      );
    }

    const providerType = upper as BillingProviderType;
    const rawBody = await req.text();
    const signatureHeader =
      upper === "STRIPE"
        ? req.headers.get("stripe-signature")
        : req.headers.get("paddle-signature");

    const adapter = getBillingProvider(providerType);
    const verified = await adapter.verifyWebhook(rawBody, signatureHeader);

    const db = getDb();
    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: billingWebhookEvents.id })
        .from(billingWebhookEvents)
        .where(
          and(
            eq(billingWebhookEvents.provider, providerType),
            eq(billingWebhookEvents.externalEventId, verified.externalEventId)
          )
        )
        .limit(1);

      if (existing) {
        return; // Idempotent deduplication
      }

      await tx.insert(billingWebhookEvents).values({
        provider: providerType,
        externalEventId: verified.externalEventId,
        eventType: verified.eventType,
        payload: verified.rawPayload,
      });

      if (!verified.tenantId || verified.eventType === "IGNORED") {
        return;
      }

      const now = new Date();
      if (verified.eventType === "INVOICE_PAID") {
        const periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
        await tx
          .update(tenants)
          .set({ status: "ACTIVE", graceEndsAt: null, updatedAt: now })
          .where(eq(tenants.id, verified.tenantId));
        await tx
          .update(subscriptions)
          .set({
            status: "ACTIVE",
            provider: providerType,
            providerSubscriptionId: verified.providerSubscriptionId,
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
            updatedAt: now,
          })
          .where(eq(subscriptions.tenantId, verified.tenantId));
      } else if (verified.eventType === "SUBSCRIPTION_PAST_DUE") {
        const graceEndsAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
        await tx
          .update(tenants)
          .set({ status: "PAST_DUE", graceEndsAt, updatedAt: now })
          .where(eq(tenants.id, verified.tenantId));
      } else if (verified.eventType === "SUBSCRIPTION_CANCELLED") {
        await tx
          .update(tenants)
          .set({ status: "SUSPENDED", updatedAt: now })
          .where(eq(tenants.id, verified.tenantId));
      }

      await tx.insert(platformAuditLogs).values({
        targetTenantId: verified.tenantId,
        action: `WEBHOOK_${verified.eventType}`,
        entityType: "BillingWebhook",
        entityId: verified.externalEventId,
        metadata: { provider: providerType },
      });
    });

    return NextResponse.json({ received: true });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
