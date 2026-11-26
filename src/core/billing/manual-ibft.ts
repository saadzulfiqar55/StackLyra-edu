import type { BillingProvider, CheckoutInput, CheckoutOrProformaResult, VerifiedWebhookEvent } from "./provider";

export class ManualIbftProvider implements BillingProvider {
  readonly type = "MANUAL_IBFT" as const;

  async createCheckoutOrProforma(
    input: CheckoutInput
  ): Promise<CheckoutOrProformaResult> {
    return {
      provider: "MANUAL_IBFT",
      mode: "IBFT_PROFORMA",
      instructions: {
        bankName: process.env.IBFT_BANK_NAME?.trim() || "Meezan Bank",
        accountTitle:
          process.env.IBFT_ACCOUNT_TITLE?.trim() || "StackLyra Technologies",
        iban:
          process.env.IBFT_IBAN?.trim() || "PK00MEZN0000000000000000",
        amountMinor: input.amountMinor,
        referenceNote: `EDU-${input.tenantSlug.toUpperCase()}`,
      },
    };
  }

  async verifyWebhook(): Promise<VerifiedWebhookEvent> {
    throw new Error("Manual IBFT does not use external webhooks.");
  }
}
