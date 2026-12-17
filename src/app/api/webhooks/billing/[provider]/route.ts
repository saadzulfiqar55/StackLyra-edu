import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  billingWebhookEvents,
  plans,
  platformAuditLogs,
  subscriptions,
  tenants,
  type BillingProviderType,
} from "@/db/schema/platform";
import { getBillingProvider } from "@/core/billing";
import { DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import { readBoundedText } from "@/core/http/tenant-route";
import { clientIp, enforceRateLimit } from "@/core/security/rate-limit";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_WEBHOOK_BYTES = 256 * 1024;

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ provider: string }> }
) {
  try {
    await enforceRateLimit(`webhook:billing:ip:${clientIp(req)}`, 120, 60, "webhook deliveries");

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
    const rawBody = await readBoundedText(req, MAX_WEBHOOK_BYTES);
    const signatureHeader =
      upper === "STRIPE"
        ? req.headers.get("stripe-signature")
        : req.headers.get("paddle-signature");

    const adapter = getBillingProvider(providerType);
    const verified = await adapter.verifyWebhook(rawBody, signatureHeader);

    const db = getDb();
    await db.transaction(async (tx) => {
      // Atomic idempotent deduplication (safe under concurrent retries).
      const inserted = await tx
        .insert(billingWebhookEvents)
        .values({
          provider: providerType,
          externalEventId: verified.externalEventId,
          eventType: verified.eventType,
          payload: verified.rawPayload,
        })
        .onConflictDoNothing()
        .returning({ id: billingWebhookEvents.id });

      if (inserted.length === 0) {
        return; // Duplicate delivery
      }

      if (!verified.tenantId || !UUID_RE.test(verified.tenantId) || verified.eventType === "IGNORED") {
        return;
      }

      const [sub] = await tx
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.tenantId, verified.tenantId))
        .limit(1)
        .for("update");

      if (!sub) {
        return;
      }

      // Verify provider subscription ownership when already bound (prevents cross-subscription metadata spoofing).
      if (
        sub.providerSubscriptionId &&
        verified.providerSubscriptionId &&
        sub.providerSubscriptionId !== verified.providerSubscriptionId
      ) {
        await tx.insert(platformAuditLogs).values({
          targetTenantId: verified.tenantId,
          action: "WEBHOOK_SUBSCRIPTION_MISMATCH",
          entityType: "BillingWebhook",
          entityId: verified.externalEventId,
          metadata: {
            provider: providerType,
            expectedSub: sub.providerSubscriptionId,
            receivedSub: verified.providerSubscriptionId,
          },
        });
        return;
      }

      const now = new Date();
      if (verified.eventType === "INVOICE_PAID") {
        const [plan] = await tx
          .select()
          .from(plans)
          .where(eq(plans.id, sub.planId))
          .limit(1);
        const expectedMinMinor = plan
          ? sub.billingCycle === "ANNUAL"
            ? plan.annualPriceMinor
            : plan.monthlyPriceMinor
          : 0;
        const paidAmount = verified.amountMinor ?? 0;
        if (expectedMinMinor > 0 && paidAmount < expectedMinMinor) {
          await tx.insert(platformAuditLogs).values({
            targetTenantId: verified.tenantId,
            action: "WEBHOOK_INVOICE_AMOUNT_MISMATCH",
            entityType: "BillingWebhook",
            entityId: verified.externalEventId,
            metadata: {
              provider: providerType,
              expectedMinMinor,
              paidAmount,
              currency: verified.currency ?? null,
            },
          });
          return;
        }
        if (plan && verified.currency && verified.currency !== plan.currency.toUpperCase()) {
          await tx.insert(platformAuditLogs).values({
            targetTenantId: verified.tenantId,
            action: "WEBHOOK_INVOICE_CURRENCY_MISMATCH",
            entityType: "BillingWebhook",
            entityId: verified.externalEventId,
            metadata: {
              provider: providerType,
              expectedCurrency: plan.currency,
              receivedCurrency: verified.currency,
            },
          });
          return;
        }

        const cycleDays = sub.billingCycle === "ANNUAL" ? 365 : 30;
        const baseStart = sub.currentPeriodEnd > now ? sub.currentPeriodEnd : now;
        const periodEnd = new Date(baseStart.getTime() + cycleDays * 24 * 60 * 60 * 1000);
        await tx
          .update(tenants)
          .set({ status: "ACTIVE", graceEndsAt: null, updatedAt: now })
          .where(eq(tenants.id, verified.tenantId));
        await tx
          .update(subscriptions)
          .set({
            status: "ACTIVE",
            provider: providerType,
            providerSubscriptionId: verified.providerSubscriptionId ?? sub.providerSubscriptionId,
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
            updatedAt: now,
          })
          .where(eq(subscriptions.id, sub.id));
      } else if (verified.eventType === "SUBSCRIPTION_PAST_DUE") {
        const graceEndsAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
        await tx
          .update(tenants)
          .set({ status: "PAST_DUE", graceEndsAt, updatedAt: now })
          .where(eq(tenants.id, verified.tenantId));
        await tx
          .update(subscriptions)
          .set({ status: "PAST_DUE", updatedAt: now })
          .where(eq(subscriptions.id, sub.id));
      } else if (verified.eventType === "SUBSCRIPTION_CANCELLED") {
        await tx
          .update(tenants)
          .set({ status: "SUSPENDED", updatedAt: now })
          .where(eq(tenants.id, verified.tenantId));
        await tx
          .update(subscriptions)
          .set({ status: "CANCELLED", updatedAt: now })
          .where(eq(subscriptions.id, sub.id));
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
