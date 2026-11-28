import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { platformUsers, type PlatformRole } from "@/db/schema/platform";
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

export async function tryResolveTenantSession(): Promise<AuthenticatedTenantActor | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(TENANT_COOKIE_NAME)?.value;
  if (!token) return null;

  const decoded = verifyTenantJwt(token);
  if (!decoded) return null;

  // Host-bound check when request arrives on a tenant host
  const hostTenant = await resolveRequestTenant();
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
      })
      .from(users)
      .where(and(eq(users.id, decoded.sub), eq(users.tenantId, tenant.id)))
      .limit(1);

    if (!user || !user.isActive) return null;
    // Parent portal is not available yet; parent accounts get no workspace session.
    if (user.role === "PARENT") return null;
    return {
      ...user,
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
  const cookieStore = await cookies();
  const token = cookieStore.get(PLATFORM_COOKIE_NAME)?.value;
  if (!token) return null;

  const decoded = verifyPlatformJwt(token);
  if (!decoded) return null;

  const db = getDb();
  const [admin] = await db
    .select({
      id: platformUsers.id,
      username: platformUsers.username,
      fullName: platformUsers.fullName,
      email: platformUsers.email,
      role: platformUsers.role,
      isActive: platformUsers.isActive,
    })
    .from(platformUsers)
    .where(eq(platformUsers.id, decoded.sub))
    .limit(1);

  if (!admin || !admin.isActive) return null;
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
