import crypto from "node:crypto";
import type { BillingProvider, CheckoutInput, CheckoutOrProformaResult, VerifiedWebhookEvent } from "./provider";

export class PaddleBillingProvider implements BillingProvider {
  readonly type = "PADDLE" as const;

  async createCheckoutOrProforma(
    input: CheckoutInput
  ): Promise<CheckoutOrProformaResult> {
    if (!process.env.PADDLE_API_KEY?.trim()) {
      throw new Error(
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
      throw new Error("PADDLE_WEBHOOK_SECRET is not configured.");
    }
    if (!signatureHeader) {
      throw new Error("Missing Paddle-Signature header.");
    }

    const parts = Object.fromEntries(
      signatureHeader.split(";").map((kv) => kv.split("="))
    );
    const ts = parts.ts;
    const h1 = parts.h1;
    if (!ts || !h1) {
      throw new Error("Invalid Paddle-Signature format.");
    }

    const expected = crypto
      .createHmac("sha256", secret)
      .update(`${ts}:${rawBody}`)
      .digest("hex");

    const expBuf = Buffer.from(expected, "utf-8");
    const sigBuf = Buffer.from(h1, "utf-8");
    if (
      expBuf.length !== sigBuf.length ||
      !crypto.timingSafeEqual(expBuf, sigBuf)
    ) {
      throw new Error("Invalid Paddle webhook signature.");
    }

    const event = JSON.parse(rawBody) as {
      event_id: string;
      event_type: string;
      data?: Record<string, unknown>;
    };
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
      rawPayload: event as unknown as Record<string, unknown>,
    };
  }
}
