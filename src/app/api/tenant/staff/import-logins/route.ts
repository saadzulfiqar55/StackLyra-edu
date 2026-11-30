import { tenantRoute } from "@/core/http/tenant-route";
import { StaffService } from "@/modules/payroll/staff.service";

export async function POST() {
  return tenantRoute("staff:manage", "write", ({ tx, actor }) =>
    StaffService.importFromLogins(tx, actor.tenantId, actor)
  );
}
