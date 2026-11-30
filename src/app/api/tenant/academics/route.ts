import { tenantRoute } from "@/core/http/tenant-route";
import { AcademicsService } from "@/modules/academics/academics.service";

export async function GET() {
  return tenantRoute("exams:results:view", "read", ({ tx, actor }) =>
    AcademicsService.getOverview(tx, actor.tenantId)
  );
}
