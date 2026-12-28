import { tenantRoute } from "@/core/http/tenant-route";
import { enforceRateLimit } from "@/core/security/rate-limit";
import { FeeDefaultersService } from "@/modules/fees/defaulters.service";

/**
 * Returns categorized Fee Defaulters data broken down by:
 * - Every fee head (Tuition, Admission, Registration, Annual Dues, AC Charges,
 *   Security Deposit, Late Fine, plus any custom school fee head)
 * - Default status & aging categories (All, Overdue, Unpaid, Partial, Chronic 2+ Months,
 *   1-30 / 31-60 / 60+ Days Overdue)
 * with exact paisa-reconciled line allocations for partial payments.
 */
export async function GET() {
  return tenantRoute("fees:challan:view", "read", async ({ tx, actor }) => {
    await enforceRateLimit(
      `fees:defaulters:${actor.tenantId}:${actor.id}`,
      30,
      60,
      "defaulter report refreshes"
    );
    return FeeDefaultersService.getReport(tx, actor.tenantId);
  });
}
