import { ManualIbftProvider } from "./manual-ibft";
import { PaddleBillingProvider } from "./paddle";
import type { BillingProvider } from "./provider";
import { StripeBillingProvider } from "./stripe";
import type { BillingProviderType } from "@/db/schema/platform";

export function getBillingProvider(type: BillingProviderType): BillingProvider {
  switch (type) {
    case "STRIPE":
      return new StripeBillingProvider();
    case "PADDLE":
      return new PaddleBillingProvider();
    case "MANUAL_IBFT":
    default:
      return new ManualIbftProvider();
  }
}
