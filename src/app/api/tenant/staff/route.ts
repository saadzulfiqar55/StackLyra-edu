import { NextRequest } from "next/server";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { hasTenantPermission } from "@/core/auth/permissions";
import { resolveTenantEntitlements } from "@/core/saas/entitlements";
import { StaffService } from "@/modules/payroll/staff.service";
import { StaffBody } from "./schema";

export async function GET() {
  return tenantRoute("staff:view", "read", async ({ tx, actor }) => {
    const ent = await resolveTenantEntitlements(tx, actor.tenantId);
    return StaffService.listStaff(tx, actor.tenantId, {
      includeSalary: hasTenantPermission(actor.role, "payroll:view") && ent.features.payroll,
      includeLogins: hasTenantPermission(actor.role, "staff:manage"),
    });
  });
}

export async function POST(req: NextRequest) {
  return tenantRoute(
    "staff:manage",
    "write",
    async ({ tx, actor }) => ({
      staff: await StaffService.createStaff(tx, actor.tenantId, StaffBody.parse(await readJson(req)), actor),
    }),
    201
  );
}
