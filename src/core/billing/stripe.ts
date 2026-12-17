import crypto from "node:crypto";
import { DomainError } from "@/core/db/http-errors";
import type { BillingProvider, CheckoutInput, CheckoutOrProformaResult, VerifiedWebhookEvent } from "./provider";

export class StripeBillingProvider implements BillingProvider {
  readonly type = "STRIPE" as const;

  async createCheckoutOrProforma(
    input: CheckoutInput
  ): Promise<CheckoutOrProformaResult> {
    if (!process.env.STRIPE_SECRET_KEY?.trim()) {
      throw new DomainError(
        "BILLING_PROVIDER_NOT_CONFIGURED",
        503,
        "Stripe is not configured on this environment (missing STRIPE_SECRET_KEY). Use Pakistan IBFT Bank Transfer or configure Stripe env vars."
      );
    }
    return {
      provider: "STRIPE",
      mode: "HOSTED_CHECKOUT",
      checkoutUrl: `/billing?provider=stripe&plan=${input.planCode}&cycle=${input.billingCycle}`,
    };
  }

  async verifyWebhook(
    rawBody: string,
    signatureHeader: string | null
  ): Promise<VerifiedWebhookEvent> {
    const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
    if (!secret) {
      throw new DomainError("BILLING_PROVIDER_NOT_CONFIGURED", 503, "STRIPE_WEBHOOK_SECRET is not configured.");
    }
    if (!signatureHeader) {
      throw new DomainError("INVALID_WEBHOOK_SIGNATURE", 400, "Missing Stripe-Signature header.");
    }

    let timestamp = "";
    const signatures: string[] = [];
    for (const part of signatureHeader.split(",")) {
      const idx = part.indexOf("=");
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k === "t") {
        if (timestamp) {
          throw new DomainError("INVALID_WEBHOOK_SIGNATURE", 400, "Duplicate timestamp in Stripe-Signature.");
        }
        timestamp = v;
      } else if (k === "v1" && v) signatures.push(v);
    }
    if (!/^\d+$/.test(timestamp) || signatures.length === 0) {
      throw new DomainError("INVALID_WEBHOOK_SIGNATURE", 400, "Invalid Stripe-Signature format.");
    }
    const tsSec = Number(timestamp);
    const nowSec = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSec - tsSec) > 300) {
      throw new DomainError("WEBHOOK_TIMESTAMP_EXPIRED", 400, "Stripe webhook timestamp outside replay window.");
    }

    const expected = crypto
      .createHmac("sha256", secret)
      .update(`${timestamp}.${rawBody}`)
      .digest("hex");

    const expBuf = Buffer.from(expected, "utf-8");
    const valid = signatures.some((sig) => {
      const sigBuf = Buffer.from(sig, "utf-8");
      return expBuf.length === sigBuf.length && crypto.timingSafeEqual(expBuf, sigBuf);
    });
    if (!valid) {
      throw new DomainError("INVALID_WEBHOOK_SIGNATURE", 400, "Invalid Stripe webhook signature.");
    }

    let event: {
      id: string;
      type: string;
      data?: { object?: Record<string, unknown> };
    };
    try {
      event = JSON.parse(rawBody);
    } catch {
      throw new DomainError("INVALID_WEBHOOK_PAYLOAD", 400, "Malformed Stripe webhook JSON.");
    }
    if (!event?.id || typeof event.id !== "string") {
      throw new DomainError("INVALID_WEBHOOK_PAYLOAD", 400, "Missing Stripe event id.");
    }
    const obj = event.data?.object || {};
    const metadata = (obj.metadata as Record<string, string> | undefined) || {};

    return {
      externalEventId: event.id,
      eventType:
        event.type === "invoice.paid"
          ? "INVOICE_PAID"
          : event.type === "invoice.payment_failed"
          ? "SUBSCRIPTION_PAST_DUE"
          : event.type === "customer.subscription.deleted"
          ? "SUBSCRIPTION_CANCELLED"
          : "IGNORED",
      tenantId: metadata.tenantId,
      providerSubscriptionId:
        typeof obj.subscription === "string" ? obj.subscription : undefined,
      providerInvoiceId: typeof obj.id === "string" ? obj.id : undefined,
      amountMinor:
        typeof obj.amount_paid === "number" ? obj.amount_paid : undefined,
      currency:
        typeof obj.currency === "string" ? obj.currency.toUpperCase() : undefined,
      rawPayload: event as unknown as Record<string, unknown>,
    };
  }
}
