import crypto from "node:crypto";
import { DomainError } from "@/core/db/http-errors";
import type { BillingProvider, CheckoutInput, CheckoutOrProformaResult, VerifiedWebhookEvent } from "./provider";

export class PaddleBillingProvider implements BillingProvider {
  readonly type = "PADDLE" as const;

  async createCheckoutOrProforma(
    input: CheckoutInput
  ): Promise<CheckoutOrProformaResult> {
    if (!process.env.PADDLE_API_KEY?.trim()) {
      throw new DomainError(
        "BILLING_PROVIDER_NOT_CONFIGURED",
        503,
        "Paddle is not configured on this environment (missing PADDLE_API_KEY). Use Pakistan IBFT Bank Transfer or configure Paddle env vars."
      );
    }
    return {
      provider: "PADDLE",
      mode: "HOSTED_CHECKOUT",
      checkoutUrl: `/billing?provider=paddle&plan=${input.planCode}&cycle=${input.billingCycle}`,
    };
  }

  async verifyWebhook(
    rawBody: string,
    signatureHeader: string | null
  ): Promise<VerifiedWebhookEvent> {
    const secret = process.env.PADDLE_WEBHOOK_SECRET?.trim();
    if (!secret) {
      throw new DomainError("BILLING_PROVIDER_NOT_CONFIGURED", 503, "PADDLE_WEBHOOK_SECRET is not configured.");
    }
    if (!signatureHeader) {
      throw new DomainError("INVALID_WEBHOOK_SIGNATURE", 400, "Missing Paddle-Signature header.");
    }

    let ts = "";
    const signatures: string[] = [];
    for (const part of signatureHeader.split(";")) {
      const idx = part.indexOf("=");
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k === "ts") {
        if (ts) {
          throw new DomainError("INVALID_WEBHOOK_SIGNATURE", 400, "Duplicate timestamp in Paddle-Signature.");
        }
        ts = v;
      } else if (k === "h1" && v) signatures.push(v);
    }
    if (!/^\d+$/.test(ts) || signatures.length === 0) {
      throw new DomainError("INVALID_WEBHOOK_SIGNATURE", 400, "Invalid Paddle-Signature format.");
    }
    const tsSec = Number(ts);
    const nowSec = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSec - tsSec) > 300) {
      throw new DomainError("WEBHOOK_TIMESTAMP_EXPIRED", 400, "Paddle webhook timestamp outside replay window.");
    }

    const expected = crypto
      .createHmac("sha256", secret)
      .update(`${ts}:${rawBody}`)
      .digest("hex");

    const expBuf = Buffer.from(expected, "utf-8");
    const valid = signatures.some((sig) => {
      const sigBuf = Buffer.from(sig, "utf-8");
      return expBuf.length === sigBuf.length && crypto.timingSafeEqual(expBuf, sigBuf);
    });
    if (!valid) {
      throw new DomainError("INVALID_WEBHOOK_SIGNATURE", 400, "Invalid Paddle webhook signature.");
    }

    let event: {
      event_id: string;
      event_type: string;
      data?: Record<string, unknown>;
    };
    try {
      event = JSON.parse(rawBody);
    } catch {
      throw new DomainError("INVALID_WEBHOOK_PAYLOAD", 400, "Malformed Paddle webhook JSON.");
    }
    if (!event?.event_id || typeof event.event_id !== "string") {
      throw new DomainError("INVALID_WEBHOOK_PAYLOAD", 400, "Missing Paddle event id.");
    }
    const data = event.data || {};
    const customData =
      (data.custom_data as Record<string, string> | undefined) || {};

    return {
      externalEventId: event.event_id,
      eventType:
        event.event_type === "transaction.completed"
          ? "INVOICE_PAID"
          : event.event_type === "subscription.past_due"
          ? "SUBSCRIPTION_PAST_DUE"
          : event.event_type === "subscription.canceled"
          ? "SUBSCRIPTION_CANCELLED"
          : "IGNORED",
      tenantId: customData.tenantId,
      providerSubscriptionId:
        typeof data.subscription_id === "string"
          ? data.subscription_id
          : undefined,
      providerInvoiceId: typeof data.id === "string" ? data.id : undefined,
      amountMinor: (() => {
        const totals = (data.details as { totals?: { grand_total?: string } } | undefined)?.totals;
        const parsed = totals?.grand_total !== undefined ? Number(totals.grand_total) : NaN;
        return Number.isFinite(parsed) ? parsed : undefined;
      })(),
      currency:
        typeof data.currency_code === "string" ? data.currency_code.toUpperCase() : undefined,
      rawPayload: event as unknown as Record<string, unknown>,
    };
  }
}
