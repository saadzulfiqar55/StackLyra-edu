import { NextRequest } from "next/server";
import { hasTenantPermission } from "@/core/auth/permissions";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { resolveTenantEntitlements } from "@/core/saas/entitlements";
import { HrHiringService } from "@/modules/payroll/hr-hiring.service";
import { HiringApplicationBody } from "./schema";

const MAX_BODY_BYTES = 320 * 1024;

export async function GET() {
  return tenantRoute("staff:view", "read", async ({ tx, actor, tenant }) => {
    const ent = await resolveTenantEntitlements(tx, actor.tenantId);
    const includeSalary = hasTenantPermission(actor.role, "payroll:view") && ent.features.payroll;
    return HrHiringService.listApplications(tx, actor.tenantId, {
      includeSalary,
      tenantSlug: tenant.slug,
    });
  });
}

export async function POST(req: NextRequest) {
  return tenantRoute(
    "staff:manage",
    "write",
    async ({ tx, actor }) => {
      const ent = await resolveTenantEntitlements(tx, actor.tenantId);
      const canSetSalary = hasTenantPermission(actor.role, "payroll:manage") && ent.features.payroll;
      const body = HiringApplicationBody.parse(await readJson(req, MAX_BODY_BYTES));
      const application = await HrHiringService.createApplication(tx, actor.tenantId, body, actor, {
        canSetSalary,
      });
      return { application };
    },
    201
  );
}
