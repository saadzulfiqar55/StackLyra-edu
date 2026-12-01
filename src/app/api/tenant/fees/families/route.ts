import { tenantRoute } from "@/core/http/tenant-route";
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";

export async function GET() {
  return tenantRoute("fees:challan:view", "read", ({ tx, actor }) => FeeExtrasService.listFamilies(tx, actor.tenantId));
}
