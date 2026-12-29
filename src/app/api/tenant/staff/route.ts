import { NextRequest } from "next/server";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { hasTenantPermission } from "@/core/auth/permissions";
import { resolveTenantEntitlements } from "@/core/saas/entitlements";
import { StaffService } from "@/modules/payroll/staff.service";
import { StaffBody } from "./schema";

const MAX_STAFF_BODY_BYTES = 320 * 1024;

export async function GET() {
  return tenantRoute("staff:view", "read", async ({ tx, actor }) => {
    const ent = await resolveTenantEntitlements(tx, actor.tenantId);
    return StaffService.listStaff(tx, actor.tenantId, {
      includeSalary: hasTenantPermission(actor.role, "payroll:view") && ent.features.payroll,
      includeLogins: hasTenantPermission(actor.role, "users:manage"),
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
      const body = StaffBody.parse(await readJson(req, MAX_STAFF_BODY_BYTES));
      const staff = await StaffService.createStaff(tx, actor.tenantId, body, actor, { canSetSalary });
      return { staff };
    },
    201
  );
}
