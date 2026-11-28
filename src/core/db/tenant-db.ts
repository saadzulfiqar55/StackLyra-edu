import { eq, sql } from "drizzle-orm";
import { getDb, type DbTransaction } from "@/db";
import { tenants } from "@/db/schema/platform";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class TenantBoundaryError extends Error {
  constructor(
    public readonly code:
      | "INVALID_TENANT_ID"
      | "TENANT_NOT_FOUND"
      | "TENANT_SUSPENDED_READ_ONLY",
    public readonly httpStatus: number,
    message: string
  ) {
    super(message);
    this.name = "TenantBoundaryError";
  }
}

export class PlanLimitError extends Error {
  constructor(
    public readonly code: "PLAN_LIMIT_REACHED" | "FEATURE_NOT_IN_PLAN",
    public readonly details: {
      metric?: string;
      current?: number;
      limit?: number;
      feature?: string;
      requiredPlan?: string;
    }
  ) {
    super(
      code === "PLAN_LIMIT_REACHED"
        ? `Plan limit reached for ${details.metric} (${details.current}/${details.limit}). Upgrade your subscription to continue.`
        : `Feature "${details.feature}" requires the ${details.requiredPlan} plan.`
    );
    this.name = "PlanLimitError";
  }
}

export interface WithTenantOptions {
  /** 'write' enforces read-only lock when tenant is SUSPENDED / CANCELLED / expired past grace. */
  mode?: "read" | "write";
  actorUserId?: string;
}

export type TenantRow = typeof tenants.$inferSelect;

export function isTenantReadOnlyLocked(tenant: TenantRow, now = new Date()): boolean {
  if (tenant.status === "SUSPENDED" || tenant.status === "CANCELLED") {
    return true;
  }
  if (
    (tenant.status === "TRIALING" || tenant.status === "PAST_DUE") &&
    tenant.graceEndsAt != null &&
    now > tenant.graceEndsAt
  ) {
    return true;
  }
  return false;
}

/**
 * Canonical Multi-Tenant RLS Transaction Wrapper
 *
 * Every tenant-scoped database query or mutation MUST run inside `withTenantDb()`.
 * Uses PostgreSQL transaction-local `set_config('app.current_tenant', $1, true)`
 * (equivalent to `SET LOCAL`) so pooled connections automatically reset on COMMIT/ROLLBACK.
 */
export async function withTenantDb<T>(
  tenantId: string,
  fn: (tx: DbTransaction, tenant: TenantRow) => Promise<T>,
  options: WithTenantOptions = {}
): Promise<T> {
  if (!UUID_RE.test(tenantId)) {
    throw new TenantBoundaryError(
      "INVALID_TENANT_ID",
      400,
      "Malformed tenant identifier."
    );
  }

  const mode = options.mode ?? "read";
  const db = getDb();

  const actorId =
    options.actorUserId && UUID_RE.test(options.actorUserId) ? options.actorUserId : "";

  return db.transaction(async (tx) => {
    // One round trip instead of four: read the tenant row (as the owner role,
    // permission-checked before execution), then pin the RLS context and drop
    // to the NOBYPASSRLS role. set_config(..., true) == SET LOCAL, so all of it
    // resets at COMMIT/ROLLBACK and is safe on the transaction pooler.
    // If the tenant doesn't exist no row is produced and nothing is set.
    const [row] = await tx
      .select({
        tenant: tenants,
        _tenantCtx: sql<string>`set_config('app.current_tenant', ${tenantId}, true)`,
        _actorCtx: sql<string>`set_config('app.current_actor', ${actorId}, true)`,
        _role: sql<string>`set_config('role', 'stacklyra_app', true)`,
      })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);
    const tenant = row?.tenant;

    if (!tenant) {
      throw new TenantBoundaryError(
        "TENANT_NOT_FOUND",
        404,
        "Workspace does not exist."
      );
    }

    if (mode === "write" && isTenantReadOnlyLocked(tenant)) {
      throw new TenantBoundaryError(
        "TENANT_SUSPENDED_READ_ONLY",
        403,
        "Workspace is in read-only mode due to subscription status. Your school data is preserved; renew billing to resume edits."
      );
    }

    return fn(tx, tenant);
  });
}
