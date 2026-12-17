import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { signTenantJwt, TENANT_COOKIE_NAME } from "@/core/auth/jwt";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { readJson } from "@/core/http/tenant-route";
import { provisionSchoolTenant } from "@/core/saas/provision.service";
import { DEV_TENANT_COOKIE } from "@/core/saas/tenant-host";
import { assertPublicSignupEnabled } from "@/core/saas/signup-gate";
import { clientIp, enforceRateLimit } from "@/core/security/rate-limit";

const ProvisionSchema = z.object({
  schoolName: z.string().min(2).max(120),
  slug: z.string().min(3).max(48),
  planCode: z.enum(["STARTER", "GROWTH", "ENTERPRISE"]).default("STARTER"),
  billingCycle: z.enum(["MONTHLY", "ANNUAL"]).default("MONTHLY"),
  ownerFullName: z.string().min(2).max(100),
  ownerUsername: z
    .string()
    .min(3)
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/, "Username may contain letters, numbers, ., _, -"),
  ownerEmail: z.string().email().max(120),
  ownerPassword: z.string().min(8).max(128),
  ownerPhone: z.string().max(30).optional(),
  campusName: z.string().max(80).optional(),
});

export async function POST(req: NextRequest) {
  try {
    assertPublicSignupEnabled();
    await enforceRateLimit(`provision:ip:${clientIp(req)}`, 3, 60 * 60, "signups from your network");
    const body = await readJson(req, 32 * 1024);
    const parsed = ProvisionSchema.parse(body);

    const result = await provisionSchoolTenant(parsed);

    const { token } = signTenantJwt({
      sub: result.owner.id,
      tenantId: result.tenant.id,
      tenantSlug: result.tenant.slug,
      campusId: result.owner.campusId,
      username: result.owner.username,
      fullName: result.owner.fullName,
      role: "TENANT_OWNER",
    });

    const response = NextResponse.json(
      {
        tenant: result.tenant,
        owner: result.owner,
        planCode: result.planCode,
        workspacePath: "/workspace",
      },
      { status: 201 }
    );

    response.cookies.set(TENANT_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 12 * 60 * 60,
    });

    if (process.env.NODE_ENV !== "production") {
      response.cookies.set(DEV_TENANT_COOKIE, result.tenant.slug, {
        httpOnly: false,
        sameSite: "lax",
        path: "/",
        maxAge: 7 * 24 * 60 * 60,
      });
    }

    return response;
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
