import { and, eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { getDb } from "@/db";
import { platformUsers, revokedSessions, type PlatformRole } from "@/db/schema/platform";
import { users, type TenantRole } from "@/db/schema/tenant";
import { AuthError } from "@/core/db/http-errors";
import { TenantBoundaryError, withTenantDb } from "@/core/db/tenant-db";
import { resolveRequestTenant } from "@/core/saas/tenant-host";
import {
  PLATFORM_COOKIE_NAME,
  TENANT_COOKIE_NAME,
  verifyPlatformJwt,
  verifyTenantJwt,
} from "./jwt";
import {
  describeMissingPermission,
  hasTenantPermission,
  type EduPermission,
} from "./permissions";

export interface AuthenticatedTenantActor {
  id: string;
  tenantId: string;
  tenantSlug: string;
  campusId: string | null;
  username: string;
  fullName: string;
  email: string;
  role: TenantRole;
}

export interface AuthenticatedPlatformActor {
  id: string;
  username: string;
  fullName: string;
  email: string;
  role: PlatformRole;
}

/**
 * The signed (HMAC-verified) claims from the tenant session cookie, WITHOUT the
 * database checks (user still active, current role, host binding). Only use it
 * to start work early; never return data until requireTenantSession() confirms.
 */
export async function readTenantSessionClaims(): Promise<{
  userId: string;
  tenantId: string;
  role: TenantRole;
} | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(TENANT_COOKIE_NAME)?.value;
  if (!token) return null;
  const decoded = verifyTenantJwt(token);
  if (!decoded) return null;
  return { userId: decoded.sub, tenantId: decoded.tenantId, role: decoded.role };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function revokeSessionSid(sid: string, expUnixSec: number): Promise<void> {
  if (!UUID_RE.test(sid)) return;
  const expiresAt = new Date(Math.max(Date.now() + 60_000, expUnixSec * 1000));
  await getDb()
    .insert(revokedSessions)
    .values({ sid, expiresAt })
    .onConflictDoNothing();
}

async function isSessionRevoked(sid: string): Promise<boolean> {
  if (!UUID_RE.test(sid)) return true;
  const [row] = await getDb()
    .select({ sid: revokedSessions.sid })
    .from(revokedSessions)
    .where(eq(revokedSessions.sid, sid))
    .limit(1);
  return Boolean(row);
}

export async function tryResolveTenantSession(): Promise<AuthenticatedTenantActor | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(TENANT_COOKIE_NAME)?.value;
  if (!token) return null;

  const decoded = verifyTenantJwt(token);
  if (!decoded) return null;

  // Host-bound check & server-side logout revocation check
  const [hostTenant, revoked] = await Promise.all([
    resolveRequestTenant(),
    isSessionRevoked(decoded.sid),
  ]);
  if (revoked) return null;
  if (hostTenant && hostTenant.id !== decoded.tenantId) {
    return null;
  }

  try {
    return await withTenantDb(decoded.tenantId, async (tx, tenant) => {
    const [user] = await tx
      .select({
        id: users.id,
        tenantId: users.tenantId,
        campusId: users.campusId,
        username: users.username,
        fullName: users.fullName,
        email: users.email,
        role: users.role,
        isActive: users.isActive,
        tokenVersion: users.tokenVersion,
      })
      .from(users)
      .where(and(eq(users.id, decoded.sub), eq(users.tenantId, tenant.id)))
      .limit(1);

    if (!user || !user.isActive) return null;
    if ((decoded.tv ?? 1) !== user.tokenVersion) return null;
    // Parent portal is not available yet; parent accounts get no workspace session.
    if (user.role === "PARENT") return null;
    return {
      id: user.id,
      tenantId: user.tenantId,
      campusId: user.campusId,
      username: user.username,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      tenantSlug: tenant.slug,
    };
    });
  } catch (err) {
    // A token for a school that no longer exists is just an invalid session.
    if (err instanceof TenantBoundaryError && err.code !== "TENANT_SUSPENDED_READ_ONLY") {
      return null;
    }
    throw err;
  }
}

export async function requireTenantSession(
  requiredPermission?: EduPermission
): Promise<AuthenticatedTenantActor> {
  const actor = await tryResolveTenantSession();
  if (!actor) {
    throw new AuthError(
      "UNAUTHENTICATED",
      401,
      "Authentication required. Please sign in to this school workspace."
    );
  }

  if (requiredPermission && !hasTenantPermission(actor.role, requiredPermission)) {
    throw new AuthError(
      "FORBIDDEN",
      403,
      describeMissingPermission(actor.role, requiredPermission)
    );
  }

  return actor;
}

export async function tryResolvePlatformSession(): Promise<AuthenticatedPlatformActor | null> {
  const configuredAdminHost = process.env.PLATFORM_ADMIN_HOST?.trim().toLowerCase();
  if (configuredAdminHost) {
    const hdrs = await headers();
    const rawHost = hdrs.get("x-forwarded-host") || hdrs.get("host") || "";
    const reqHost = rawHost.split(":")[0].trim().toLowerCase();
    const allowLocal = process.env.NODE_ENV !== "production" && reqHost === "admin.localhost";
    if (reqHost !== configuredAdminHost && !allowLocal) {
      return null;
    }
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(PLATFORM_COOKIE_NAME)?.value;
  if (!token) return null;

  const decoded = verifyPlatformJwt(token);
  if (!decoded) return null;

  if (await isSessionRevoked(decoded.sid)) return null;

  const db = getDb();
  const [admin] = await db
    .select({
      id: platformUsers.id,
      username: platformUsers.username,
      fullName: platformUsers.fullName,
      email: platformUsers.email,
      role: platformUsers.role,
      isActive: platformUsers.isActive,
      tokenVersion: platformUsers.tokenVersion,
    })
    .from(platformUsers)
    .where(eq(platformUsers.id, decoded.sub))
    .limit(1);

  if (!admin || !admin.isActive) return null;
  if ((decoded.tv ?? 1) !== admin.tokenVersion) return null;
  return {
    id: admin.id,
    username: admin.username,
    fullName: admin.fullName,
    email: admin.email,
    role: admin.role,
  };
}

/**
 * `requiredRole: "PLATFORM_SUPER_ADMIN"` gates destructive or money-related
 * control-plane actions; PLATFORM_SUPPORT keeps read-only access.
 */
export async function requirePlatformSession(
  requiredRole?: PlatformRole
): Promise<AuthenticatedPlatformActor> {
  const admin = await tryResolvePlatformSession();
  if (!admin) {
    throw new AuthError(
      "UNAUTHENTICATED",
      401,
      "Platform Control Plane authentication required."
    );
  }
  if (requiredRole && admin.role !== requiredRole) {
    throw new AuthError(
      "FORBIDDEN",
      403,
      `This action requires the ${requiredRole} role.`
    );
  }
  return admin;
}
