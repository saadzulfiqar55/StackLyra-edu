import { NextResponse } from "next/server";
import type { DbTransaction } from "@/db";
import type { EduPermission } from "@/core/auth/permissions";
import { requireTenantSession, type AuthenticatedTenantActor } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb, type TenantRow } from "@/core/db/tenant-db";

export interface TenantRouteContext {
  tx: DbTransaction;
  actor: AuthenticatedTenantActor;
  tenant: TenantRow;
}

/**
 * Standard tenant API handler: checks the session and permission, runs `fn` inside
 * the school's RLS transaction, and maps errors to JSON responses.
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
      (tx, tenant) => fn({ tx, actor, tenant }),
      { mode, actorUserId: actor.id }
    );
    return NextResponse.json(data, { status: successStatus });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

/** Reads and parses a JSON body; a missing/invalid body becomes `{}` for Zod to reject. */
export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return {};
  }
}
