import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePlatformSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { readJson } from "@/core/http/tenant-route";
import { PlatformService } from "@/modules/platform/platform.service";

const UpdateTenantSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  customDomain: z.string().max(120).nullable().optional(),
  planCode: z.enum(["STARTER", "GROWTH", "ENTERPRISE"]).optional(),
  billingCycle: z.enum(["MONTHLY", "ANNUAL"]).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requirePlatformSession("PLATFORM_SUPER_ADMIN");
    const id = z.string().uuid().parse((await context.params).id);
    const body = await readJson(req);
    const parsed = UpdateTenantSchema.parse(body);

    const tenant = await PlatformService.updateTenantDetails(id, parsed, admin);
    return NextResponse.json({ tenant });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requirePlatformSession("PLATFORM_SUPER_ADMIN");
    const id = z.string().uuid().parse((await context.params).id);

    const result = await PlatformService.deleteTenant(id, admin);
    return NextResponse.json(result);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
