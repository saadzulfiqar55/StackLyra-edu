import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { tenants } from "@/db/schema/platform";
import { users } from "@/db/schema/tenant";
import { signTenantJwt, TENANT_COOKIE_NAME, verifyTenantJwt } from "@/core/auth/jwt";
import { burnPasswordCheck, verifyPassword } from "@/core/auth/password";
import { revokeSessionSid, tryResolveTenantSession } from "@/core/auth/session";
import { appendTenantAuditLog } from "@/core/db/audit";
import { AuthError, DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import { readJson } from "@/core/http/tenant-route";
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
    const body = await readJson(req);
    const parsed = LoginSchema.parse(body);
    const username = parsed.username.trim().toLowerCase();
    const requestedSlug = parsed.tenantSlug?.trim().toLowerCase() || "";
    const ip = clientIp(req);

    // Independent lookups run concurrently: each is a full round trip to the DB.
    const resolveTarget = async () => {
      const hostTenant = await resolveRequestTenant();
      if (hostTenant) return hostTenant;
      if (!requestedSlug) {
        throw new DomainError(
          "TENANT_REQUIRED",
          400,
          "Enter your school workspace slug (e.g. alnoor-academy)."
        );
      }
      const [found] = await getDb()
        .select()
        .from(tenants)
        .where(eq(tenants.slug, requestedSlug))
        .limit(1);
      return found ?? null;
    };
    const [, targetTenant] = await Promise.all([
      enforceRateLimit(
        `login:tenant:ip:${ip}`,
        LOGIN_LIMITS.perIp.limit,
        LOGIN_LIMITS.perIp.windowSec,
        "sign-in attempts from your network"
      ),
      resolveTarget(),
    ]);

    // Key the account lockout bucket on normalized (slug, username) so missing slugs
    // experience the exact same lockout threshold (429) as valid slugs (prevents slug enumeration).
    const slugForBucket = targetTenant?.slug ?? (requestedSlug || "host");
    const accountKey = `login:tenant:acct:${slugForBucket}:${username}`;

    if (!targetTenant) {
      await assertNotLockedOut(
        accountKey,
        LOGIN_LIMITS.perAccountFailures.limit,
        LOGIN_LIMITS.perAccountFailures.windowSec
      );
      // Same work, same failure tracking, and same message as a wrong password: no slug/user enumeration.
      await burnPasswordCheck(parsed.password);
      await recordFailure(accountKey, LOGIN_LIMITS.perAccountFailures.windowSec);
      throw new AuthError("UNAUTHENTICATED", 401, INVALID_CREDENTIALS);
    }

    const tenantForLogin = targetTenant;

    // Lockout check and user lookup in parallel. The user row is fetched inside
    // the RLS transaction; the slow password check runs after it so a DB
    // connection isn't held during hashing.
    const [previousFailures, candidate] = await Promise.all([
      assertNotLockedOut(
        accountKey,
        LOGIN_LIMITS.perAccountFailures.limit,
        LOGIN_LIMITS.perAccountFailures.windowSec
      ),
      withTenantDb(tenantForLogin.id, async (tx) => {
        const [u] = await tx
          .select()
          .from(users)
          .where(and(eq(users.tenantId, tenantForLogin.id), eq(users.username, username)))
          .limit(1);
        return u ?? null;
      }),
    ]);

    const passwordOk = candidate
      ? await verifyPassword(parsed.password, candidate.passwordHash)
      : (await burnPasswordCheck(parsed.password), false);
    const user = candidate && candidate.isActive && passwordOk ? candidate : null;

    if (!user) {
      await recordFailure(accountKey, LOGIN_LIMITS.perAccountFailures.windowSec);
      throw new AuthError("UNAUTHENTICATED", 401, INVALID_CREDENTIALS);
    }
    if (previousFailures > 0) await clearBucket(accountKey);

    if (user.role === "PARENT") {
      throw new AuthError(
        "FORBIDDEN",
        403,
        "The parent portal is not available yet. Please contact the school office."
      );
    }

    // Record lastLoginAt and audit trail (uses mode: "read" so suspended tenants can still sign in to view/renew).
    await withTenantDb(
      targetTenant.id,
      async (tx) => {
        await tx
          .update(users)
          .set({ lastLoginAt: new Date() })
          .where(and(eq(users.tenantId, targetTenant.id), eq(users.id, user.id)));
        await appendTenantAuditLog(tx, {
          tenantId: targetTenant.id,
          actorUserId: user.id,
          actorName: user.fullName,
          actorRole: user.role,
          module: "AUTH",
          action: "TENANT_LOGIN",
          entityType: "User",
          entityId: user.id,
          summary: `${user.fullName} (${user.username}) signed in.`,
          metadata: { ip },
        });
      },
      { mode: "read", actorUserId: user.id }
    );

    const { token } = signTenantJwt({
      sub: user.id,
      tenantId: targetTenant.id,
      tenantSlug: targetTenant.slug,
      campusId: user.campusId,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
      tv: user.tokenVersion,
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

export async function DELETE(req: NextRequest) {
  const token = req.cookies.get(TENANT_COOKIE_NAME)?.value;
  if (token) {
    const decoded = verifyTenantJwt(token);
    if (decoded) {
      await revokeSessionSid(decoded.sid, decoded.exp).catch(() => undefined);
    }
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.delete(TENANT_COOKIE_NAME);
  if (process.env.NODE_ENV !== "production") {
    response.cookies.delete(DEV_TENANT_COOKIE);
  }
  return response;
}
