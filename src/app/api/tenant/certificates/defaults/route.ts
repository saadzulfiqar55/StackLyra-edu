import { tenantRoute } from "@/core/http/tenant-route";
import { AdmissionsService } from "@/modules/admissions/admissions.service";

export async function POST() {
  return tenantRoute("sis:students:write", "write", ({ tx, actor }) => AdmissionsService.addDefaultTemplates(tx, actor.tenantId, actor));
}
