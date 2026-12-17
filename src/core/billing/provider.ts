import type { BillingCycle, BillingProviderType, PlanCode } from "@/db/schema/platform";

export interface CheckoutInput {
  tenantId: string;
  tenantSlug: string;
  planId: string;
  planCode: PlanCode;
  billingCycle: BillingCycle;
  amountMinor: number;
  currency: string;
}

export interface CheckoutOrProformaResult {
  provider: BillingProviderType;
  mode: "IBFT_PROFORMA" | "HOSTED_CHECKOUT";
  invoiceNo?: string;
  checkoutUrl?: string;
  instructions?: {
    bankName: string;
    accountTitle: string;
    iban: string;
    amountMinor: number;
    referenceNote: string;
  };
}

export interface VerifiedWebhookEvent {
  externalEventId: string;
  eventType:
    | "INVOICE_PAID"
    | "SUBSCRIPTION_PAST_DUE"
    | "SUBSCRIPTION_CANCELLED"
    | "IGNORED";
  tenantId?: string;
  providerSubscriptionId?: string;
  providerInvoiceId?: string;
  amountMinor?: number;
  currency?: string;
  rawPayload: Record<string, unknown>;
}

export interface BillingProvider {
  readonly type: BillingProviderType;
  createCheckoutOrProforma(input: CheckoutInput): Promise<CheckoutOrProformaResult>;
  verifyWebhook(rawBody: string, signatureHeader: string | null): Promise<VerifiedWebhookEvent>;
}
