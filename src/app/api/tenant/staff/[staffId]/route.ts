import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { StaffService } from "@/modules/payroll/staff.service";
import { StaffBody } from "../schema";

type Ctx = { params: Promise<{ staffId: string }> };
const MAX_STAFF_BODY_BYTES = 320 * 1024;

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { staffId } = await ctx.params;
  return tenantRoute("staff:manage", "write", async ({ tx, actor }) => ({
    staff: await StaffService.updateStaff(
      tx,
      actor.tenantId,
      z.string().uuid().parse(staffId),
      StaffBody.omit({ salaryPackage: true }).partial().parse(await readJson(req, MAX_STAFF_BODY_BYTES)),
      actor
    ),
  }));
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { staffId } = await ctx.params;
  return tenantRoute("staff:manage", "write", ({ tx, actor }) =>
    StaffService.deleteStaff(tx, actor.tenantId, z.string().uuid().parse(staffId), actor)
  );
}
