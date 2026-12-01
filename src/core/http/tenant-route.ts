import { NextResponse } from "next/server";
import type { DbTransaction } from "@/db";
import type { EduPermission } from "@/core/auth/permissions";
import { requireTenantSession, type AuthenticatedTenantActor } from "@/core/auth/session";
import { DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb, type TenantRow } from "@/core/db/tenant-db";
import { assertFeatureEnabled } from "@/core/saas/entitlements";

export interface TenantRouteContext {
  tx: DbTransaction;
  actor: AuthenticatedTenantActor;
  tenant: TenantRow;
}

/**
 * Standard tenant API handler: checks the session and permission, runs `fn` inside
 * the school's RLS transaction, enforces plan feature gates (e.g. Growth for payroll),
 * and maps errors to JSON responses.
 * `mode: "write"` also enforces the read-only lock for suspended schools.
 */
export async function tenantRoute<T>(
  permission: EduPermission,
  mode: "read" | "write",
  fn: (ctx: TenantRouteContext) => Promise<T>,
  successStatus = 200
): Promise<NextResponse> {
  try {
    const actor = await requireTenantSession(permission);
    const data = await withTenantDb(
      actor.tenantId,
      async (tx, tenant) => {
        if (permission === "payroll:view" || permission === "payroll:manage") {
          await assertFeatureEnabled(tx, actor.tenantId, "payroll", "Growth");
        }
        return fn({ tx, actor, tenant });
      },
      { mode, actorUserId: actor.id }
    );
    return NextResponse.json(data, { status: successStatus });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

/** Reads and parses a JSON body; empty body becomes `{}`, malformed non-empty JSON throws 400. */
export async function readJson(req: Request): Promise<unknown> {
  const raw = await req.text();
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new DomainError("INVALID_JSON", 400, "Request body must be valid JSON.");
  }
}
