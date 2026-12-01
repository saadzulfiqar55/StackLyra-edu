import { and, eq } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import { idempotencyKeys } from "@/db/schema/tenant";
import { DomainError } from "@/core/db/http-errors";

/** Placeholder status for a key that has been claimed but not yet completed. */
const IN_FLIGHT_STATUS = 0;

export type IdempotencyClaim =
  | { kind: "claimed"; key: string }
  | { kind: "replay"; status: number; body: unknown };

/**
 * Claims an idempotency key *before* doing the work, inside the caller's transaction.
 *
 * The INSERT takes the unique-index lock on (tenant_id, scope, key). A concurrent
 * request with the same key blocks on that lock until the first transaction ends:
 * - first commits  -> our INSERT does nothing and we replay the stored response;
 * - first rolls back -> our INSERT succeeds and we do the work ourselves.
 * So the same key can never execute twice.
 */
export async function claimIdempotencyKey(
  tx: DbTransaction,
  tenantId: string,
  scope: string,
  rawKey: string
): Promise<IdempotencyClaim> {
  const key = rawKey.trim();
  if (!key) {
    throw new DomainError("IDEMPOTENCY_KEY_REQUIRED", 400, "Idempotency-Key is required.");
  }

  const inserted = await tx
    .insert(idempotencyKeys)
    .values({
      tenantId,
      scope,
      key,
      responseStatus: IN_FLIGHT_STATUS,
      responseBody: {},
    })
    .onConflictDoNothing()
    .returning({ id: idempotencyKeys.id });

  if (inserted.length > 0) {
    return { kind: "claimed", key };
  }

  const [existing] = await tx
    .select()
    .from(idempotencyKeys)
    .where(
      and(
        eq(idempotencyKeys.tenantId, tenantId),
        eq(idempotencyKeys.scope, scope),
        eq(idempotencyKeys.key, key)
      )
    )
    .limit(1);

  if (!existing || existing.responseStatus === IN_FLIGHT_STATUS) {
    // Only reachable if a previous holder committed without completing; never replay a partial result.
    throw new DomainError(
      "IDEMPOTENCY_IN_PROGRESS",
      409,
      "This request is already being processed. Refresh before retrying."
    );
  }

  return { kind: "replay", status: existing.responseStatus, body: existing.responseBody };
}

/** Extracts and validates an Idempotency-Key from body or HTTP header (max 120 chars). */
export function resolveIdempotencyKey(req: Request, bodyKey?: string | null): string {
  const key = bodyKey?.trim() || req.headers.get("idempotency-key")?.trim() || "";
  if (!key || key.length > 120) {
    throw new DomainError(
      "IDEMPOTENCY_KEY_REQUIRED",
      400,
      "An Idempotency-Key (1-120 chars) is required for this operation."
    );
  }
  return key;
}

/**
 * Runs a state-changing financial operation inside an idempotency claim.
 * Replays the stored response body if the same (tenant, scope, key) already completed.
 */
export async function runIdempotent<T>(
  tx: DbTransaction,
  tenantId: string,
  scope: string,
  rawKey: string,
  responseStatus: number,
  work: () => Promise<T>
): Promise<T> {
  const claim = await claimIdempotencyKey(tx, tenantId, scope, rawKey);
  if (claim.kind === "replay") {
    return claim.body as T;
  }
  const result = await work();
  await completeIdempotencyKey(tx, tenantId, scope, claim.key, responseStatus, result);
  return result;
}

/** Records the final response for a key previously returned as `claimed`. */
export async function completeIdempotencyKey(
  tx: DbTransaction,
  tenantId: string,
  scope: string,
  key: string,
  responseStatus: number,
  responseBody: unknown
): Promise<void> {
  await tx
    .update(idempotencyKeys)
    .set({ responseStatus, responseBody })
    .where(
      and(
        eq(idempotencyKeys.tenantId, tenantId),
        eq(idempotencyKeys.scope, scope),
        eq(idempotencyKeys.key, key)
      )
    );
}
