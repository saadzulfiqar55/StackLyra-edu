import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePlatformSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { readJson } from "@/core/http/tenant-route";
import { PlatformService } from "@/modules/platform/platform.service";

const ProvisionPlatformTenantSchema = z.object({
  schoolName: z.string().min(2).max(120),
  slug: z.string().min(3).max(48),
  planCode: z.enum(["STARTER", "GROWTH", "ENTERPRISE"]).default("STARTER"),
  billingCycle: z.enum(["MONTHLY", "ANNUAL"]).default("MONTHLY"),
  initialStatus: z.enum(["TRIALING", "ACTIVE"]).default("ACTIVE"),
  ownerFullName: z.string().min(2).max(100),
  ownerUsername: z
    .string()
    .min(3)
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/),
  ownerEmail: z.string().email().max(120),
  ownerPassword: z.string().min(8).max(128),
  ownerPhone: z.string().max(30).optional(),
  campusName: z.string().max(80).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const admin = await requirePlatformSession("PLATFORM_SUPER_ADMIN");
    const body = await readJson(req);
    const parsed = ProvisionPlatformTenantSchema.parse(body);

    const result = await PlatformService.provisionTenantAsPlatformAdmin(
      parsed,
      admin
    );
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
