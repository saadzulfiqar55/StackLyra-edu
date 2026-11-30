import { NextRequest } from "next/server";
import { z } from "zod";
import { tenantRoute } from "@/core/http/tenant-route";
import { StaffService } from "@/modules/payroll/staff.service";

type Ctx = { params: Promise<{ componentId: string }> };

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { componentId } = await ctx.params;
  return tenantRoute("payroll:manage", "write", ({ tx, actor }) =>
    StaffService.deleteComponent(tx, actor.tenantId, z.string().uuid().parse(componentId), actor)
  );
}
