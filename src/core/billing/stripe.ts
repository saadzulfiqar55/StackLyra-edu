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

    const parts = Object.fromEntries(
      signatureHeader.split(",").map((kv) => kv.split("="))
    );
    const timestamp = parts.t;
    const signature = parts.v1;
    if (!timestamp || !signature) {
      throw new DomainError("INVALID_WEBHOOK_SIGNATURE", 400, "Invalid Stripe-Signature format.");
    }

    const expected = crypto
      .createHmac("sha256", secret)
      .update(`${timestamp}.${rawBody}`)
      .digest("hex");

    const expBuf = Buffer.from(expected, "utf-8");
    const sigBuf = Buffer.from(signature, "utf-8");
    if (
      expBuf.length !== sigBuf.length ||
      !crypto.timingSafeEqual(expBuf, sigBuf)
    ) {
      throw new DomainError("INVALID_WEBHOOK_SIGNATURE", 400, "Invalid Stripe webhook signature.");
    }

    const event = JSON.parse(rawBody) as {
      id: string;
      type: string;
      data?: { object?: Record<string, unknown> };
    };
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
      rawPayload: event as unknown as Record<string, unknown>,
    };
  }
}
