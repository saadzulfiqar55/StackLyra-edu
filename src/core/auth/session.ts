import { and, eq, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { getDb, type DbTransaction } from "@/db";
import { platformUsers, revokedSessions, tenants, type PlatformRole } from "@/db/schema/platform";
import { users, type TenantRole } from "@/db/schema/tenant";
import { AuthError } from "@/core/db/http-errors";
import {
  isTenantReadOnlyLocked,
  TenantBoundaryError,
  type TenantRow,
} from "@/core/db/tenant-db";
import { readRequestHostHint } from "@/core/saas/tenant-host";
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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const UNAUTHENTICATED_TENANT_MSG =
  "Authentication required. Please sign in to this school workspace.";

export async function revokeSessionSid(sid: string, expUnixSec: number): Promise<void> {
  if (!UUID_RE.test(sid)) return;
  const expiresAt = new Date(Math.max(Date.now() + 60_000, expUnixSec * 1000));
  await getDb()
    .insert(revokedSessions)
    .values({ sid, expiresAt })
    .onConflictDoNothing();
}

/**
 * Authenticates the tenant session, verifies revocation/host-binding/token_version/RBAC,
 * pins PostgreSQL RLS (`app.current_tenant`, `app.current_actor`, `role = stacklyra_app`),
 * and runs `fn` inside ONE single database transaction.
 */
export async function withAuthenticatedTenantDb<T>(
  options: {
    requiredPermission?: EduPermission;
    mode?: "read" | "write";
  },
  fn: (ctx: {
    tx: DbTransaction;
    actor: AuthenticatedTenantActor;
    tenant: TenantRow;
  }) => Promise<T>
): Promise<T> {
  const cookieStore = await cookies();
  const token = cookieStore.get(TENANT_COOKIE_NAME)?.value;
  if (!token) {
    throw new AuthError("UNAUTHENTICATED", 401, UNAUTHENTICATED_TENANT_MSG);
  }

  const decoded = verifyTenantJwt(token);
  if (
    !decoded ||
    !UUID_RE.test(decoded.sid) ||
    !UUID_RE.test(decoded.tenantId) ||
    !UUID_RE.test(decoded.sub) ||
    decoded.role === "PARENT"
  ) {
    throw new AuthError("UNAUTHENTICATED", 401, UNAUTHENTICATED_TENANT_MSG);
  }

  const { slug: hostSlug, customDomain: hostCustomDomain } = await readRequestHostHint();
  const mode = options.mode ?? "read";
  const db = getDb();

  const hostMismatchExpr = hostSlug
    ? sql<boolean>`EXISTS (
        SELECT 1 FROM tenants ht
         WHERE ht.slug = ${hostSlug}
           AND ht.id <> ${decoded.tenantId}::uuid
      )`
    : hostCustomDomain
    ? sql<boolean>`EXISTS (
        SELECT 1 FROM tenants ht
         WHERE lower(ht.custom_domain) = ${hostCustomDomain}
           AND ht.custom_domain_verified_at IS NOT NULL
           AND ht.id <> ${decoded.tenantId}::uuid
      )`
    : sql<boolean>`false`;

  return db.transaction(async (tx) => {
    // Query 1 (owner role): fetch tenant, check session revocation & host binding,
    // and pin transaction-local RLS context + drop to NOBYPASSRLS `stacklyra_app`
    // in a single round-trip.
    const [ctxRow] = await tx
      .select({
        tenant: tenants,
        revoked: sql<boolean>`EXISTS (
          SELECT 1 FROM revoked_sessions rs WHERE rs.sid = ${decoded.sid}::uuid
        )`,
        hostMismatch: hostMismatchExpr,
        _tenantCtx: sql<string>`set_config('app.current_tenant', ${decoded.tenantId}, true)`,
        _actorCtx: sql<string>`set_config('app.current_actor', ${decoded.sub}, true)`,
        _role: sql<string>`set_config('role', 'stacklyra_app', true)`,
      })
      .from(tenants)
      .where(eq(tenants.id, decoded.tenantId))
      .limit(1);

    const tenant = ctxRow?.tenant;
    if (!tenant || ctxRow.revoked || ctxRow.hostMismatch) {
      throw new AuthError("UNAUTHENTICATED", 401, UNAUTHENTICATED_TENANT_MSG);
    }

    // Query 2 (as NOBYPASSRLS `stacklyra_app` with `app.current_tenant` pinned):
    // verify live user state, token_version, role, and permission.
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

    if (
      !user ||
      !user.isActive ||
      (decoded.tv ?? 1) !== user.tokenVersion ||
      user.role === "PARENT"
    ) {
      throw new AuthError("UNAUTHENTICATED", 401, UNAUTHENTICATED_TENANT_MSG);
    }

    if (
      options.requiredPermission &&
      !hasTenantPermission(user.role, options.requiredPermission)
    ) {
      throw new AuthError(
        "FORBIDDEN",
        403,
        describeMissingPermission(user.role, options.requiredPermission)
      );
    }

    if (mode === "write" && isTenantReadOnlyLocked(tenant)) {
      throw new TenantBoundaryError(
        "TENANT_SUSPENDED_READ_ONLY",
        403,
        "Workspace is in read-only mode due to subscription status. Your school data is preserved; renew billing to resume edits."
      );
    }

    const actor: AuthenticatedTenantActor = {
      id: user.id,
      tenantId: user.tenantId,
      campusId: user.campusId,
      username: user.username,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      tenantSlug: tenant.slug,
    };

    return fn({ tx, actor, tenant });
  });
}

export async function tryResolveTenantSession(): Promise<AuthenticatedTenantActor | null> {
  try {
    return await withAuthenticatedTenantDb({ mode: "read" }, async ({ actor }) => actor);
  } catch (err) {
    if (err instanceof AuthError && err.code === "UNAUTHENTICATED") {
      return null;
    }
    if (err instanceof TenantBoundaryError && err.code !== "TENANT_SUSPENDED_READ_ONLY") {
      return null;
    }
    throw err;
  }
}

export async function requireTenantSession(
  requiredPermission?: EduPermission
): Promise<AuthenticatedTenantActor> {
  return withAuthenticatedTenantDb(
    { requiredPermission, mode: "read" },
    async ({ actor }) => actor
  );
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
  if (!decoded || !UUID_RE.test(decoded.sid) || !UUID_RE.test(decoded.sub)) return null;

  // Single round-trip: verify platform user and session revocation together.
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
      revoked: sql<boolean>`EXISTS (
        SELECT 1 FROM revoked_sessions rs WHERE rs.sid = ${decoded.sid}::uuid
      )`,
    })
    .from(platformUsers)
    .where(eq(platformUsers.id, decoded.sub))
    .limit(1);

  if (!admin || !admin.isActive || admin.revoked) return null;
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
