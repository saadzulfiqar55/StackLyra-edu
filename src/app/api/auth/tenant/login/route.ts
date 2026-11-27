import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { tenants } from "@/db/schema/platform";
import { users } from "@/db/schema/tenant";
import { signTenantJwt, TENANT_COOKIE_NAME } from "@/core/auth/jwt";
import { burnPasswordCheck, verifyPassword } from "@/core/auth/password";
import { tryResolveTenantSession } from "@/core/auth/session";
import { AuthError, DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { DEV_TENANT_COOKIE, resolveRequestTenant } from "@/core/saas/tenant-host";
import {
  assertNotLockedOut,
  clearBucket,
  clientIp,
  enforceRateLimit,
  LOGIN_LIMITS,
  recordFailure,
} from "@/core/security/rate-limit";

const LoginSchema = z.object({
  tenantSlug: z.string().min(2).max(48).optional(),
  username: z.string().min(1).max(60),
  password: z.string().min(1).max(128),
});

export async function GET() {
  try {
    const actor = await tryResolveTenantSession();
    return NextResponse.json({ actor });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

const INVALID_CREDENTIALS = "Invalid school, username or password.";

export async function POST(req: NextRequest) {
  try {
    await enforceRateLimit(
      `login:tenant:ip:${clientIp(req)}`,
      LOGIN_LIMITS.perIp.limit,
      LOGIN_LIMITS.perIp.windowSec,
      "sign-in attempts from your network"
    );

    const body = await req.json();
    const parsed = LoginSchema.parse(body);
    const username = parsed.username.trim().toLowerCase();

    const hostTenant = await resolveRequestTenant();
    let targetTenant = hostTenant;

    if (!targetTenant) {
      if (!parsed.tenantSlug?.trim()) {
        throw new DomainError(
          "TENANT_REQUIRED",
          400,
          "Enter your school workspace slug (e.g. alnoor-academy)."
        );
      }
      const db = getDb();
      const [found] = await db
        .select()
        .from(tenants)
        .where(eq(tenants.slug, parsed.tenantSlug.trim().toLowerCase()))
        .limit(1);
      if (!found) {
        // Same work and same message as a wrong password: no slug/user enumeration.
        await burnPasswordCheck(parsed.password);
        throw new AuthError("UNAUTHENTICATED", 401, INVALID_CREDENTIALS);
      }
      targetTenant = found;
    }

    const accountKey = `login:tenant:acct:${targetTenant.id}:${username}`;
    await assertNotLockedOut(
      accountKey,
      LOGIN_LIMITS.perAccountFailures.limit,
      LOGIN_LIMITS.perAccountFailures.windowSec
    );

    // Fetch the row inside the RLS transaction, but run the slow password
    // check after it so a DB connection isn't held during hashing.
    const candidate = await withTenantDb(targetTenant.id, async (tx) => {
      const [u] = await tx
        .select()
        .from(users)
        .where(and(eq(users.tenantId, targetTenant.id), eq(users.username, username)))
        .limit(1);
      return u ?? null;
    });

    const passwordOk = candidate
      ? await verifyPassword(parsed.password, candidate.passwordHash)
      : (await burnPasswordCheck(parsed.password), false);
    const user = candidate && candidate.isActive && passwordOk ? candidate : null;

    if (!user) {
      await recordFailure(accountKey, LOGIN_LIMITS.perAccountFailures.windowSec);
      throw new AuthError("UNAUTHENTICATED", 401, INVALID_CREDENTIALS);
    }
    await clearBucket(accountKey);

    if (user.role === "PARENT") {
      throw new AuthError(
        "FORBIDDEN",
        403,
        "The parent portal is not available yet. Please contact the school office."
      );
    }

    const { token } = signTenantJwt({
      sub: user.id,
      tenantId: targetTenant.id,
      tenantSlug: targetTenant.slug,
      campusId: user.campusId,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
    });

    const response = NextResponse.json({
      actor: {
        id: user.id,
        tenantId: targetTenant.id,
        tenantSlug: targetTenant.slug,
        campusId: user.campusId,
        username: user.username,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
      },
      tenant: {
        id: targetTenant.id,
        slug: targetTenant.slug,
        name: targetTenant.name,
        status: targetTenant.status,
      },
    });

    response.cookies.set(TENANT_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 12 * 60 * 60,
    });

    if (process.env.NODE_ENV !== "production") {
      response.cookies.set(DEV_TENANT_COOKIE, targetTenant.slug, {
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

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.delete(TENANT_COOKIE_NAME);
  return response;
}
