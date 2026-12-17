import { NextResponse } from "next/server";
import type { DbTransaction } from "@/db";
import type { PlanFeatures } from "@/db/schema/platform";
import type { EduPermission } from "@/core/auth/permissions";
import {
  withAuthenticatedTenantDb,
  type AuthenticatedTenantActor,
} from "@/core/auth/session";
import { DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import type { TenantRow } from "@/core/db/tenant-db";
import { assertFeatureEnabled } from "@/core/saas/entitlements";

export interface TenantRouteContext {
  tx: DbTransaction;
  actor: AuthenticatedTenantActor;
  tenant: TenantRow;
}

export interface TenantRouteOptions {
  status?: number;
  feature?: {
    key: keyof PlanFeatures;
    requiredPlan?: "Growth" | "Enterprise";
  };
}

/**
 * Standard tenant API handler: authenticates the session, checks permission,
 * verifies revocation & host binding, enforces plan feature gates (e.g. Growth
 * for payroll/ledger), and executes `fn` inside ONE single RLS transaction.
 * `mode: "write"` also enforces the read-only lock for suspended schools.
 */
export async function tenantRoute<T>(
  permission: EduPermission,
  mode: "read" | "write",
  fn: (ctx: TenantRouteContext) => Promise<T>,
  statusOrOptions: number | TenantRouteOptions = 200
): Promise<NextResponse> {
  const opts: TenantRouteOptions =
    typeof statusOrOptions === "number" ? { status: statusOrOptions } : statusOrOptions;
  const successStatus = opts.status ?? 200;

  try {
    const data = await withAuthenticatedTenantDb(
      { requiredPermission: permission, mode },
      async ({ tx, actor, tenant }) => {
        if (opts.feature) {
          await assertFeatureEnabled(
            tx,
            actor.tenantId,
            opts.feature.key,
            opts.feature.requiredPlan ?? "Growth"
          );
        } else if (permission === "payroll:view" || permission === "payroll:manage") {
          await assertFeatureEnabled(tx, actor.tenantId, "payroll", "Growth");
        } else if (permission.startsWith("accounting:")) {
          await assertFeatureEnabled(tx, actor.tenantId, "ledger", "Growth");
        }
        return fn({ tx, actor, tenant });
      }
    );
    return NextResponse.json(data, { status: successStatus });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

/**
 * Reads a UTF-8 request body with a hard streaming byte cap so chunked or
 * oversized payloads cannot exhaust server memory before parsing/validation.
 */
export async function readBoundedText(
  req: Request,
  maxBytes = 1024 * 1024
): Promise<string> {
  const declared = Number(req.headers.get("content-length") || "0");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new DomainError(
      "PAYLOAD_TOO_LARGE",
      413,
      `Request body exceeds the maximum allowed size (${Math.round(maxBytes / 1024)} KB).`
    );
  }
  const reader = req.body?.getReader();
  if (!reader) {
    const raw = await req.text();
    if (Buffer.byteLength(raw, "utf8") > maxBytes) {
      throw new DomainError(
        "PAYLOAD_TOO_LARGE",
        413,
        `Request body exceeds the maximum allowed size (${Math.round(maxBytes / 1024)} KB).`
      );
    }
    return raw;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        // ignore cancel error
      }
      throw new DomainError(
        "PAYLOAD_TOO_LARGE",
        413,
        `Request body exceeds the maximum allowed size (${Math.round(maxBytes / 1024)} KB).`
      );
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total).toString("utf8");
}

/** Reads and parses a JSON body with a hard byte cap; empty body becomes `{}`. */
export async function readJson(
  req: Request,
  maxBytes = 1024 * 1024
): Promise<unknown> {
  const raw = await readBoundedText(req, maxBytes);
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new DomainError("INVALID_JSON", 400, "Request body must be valid JSON.");
  }
}
