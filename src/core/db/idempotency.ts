import { and, eq } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import { idempotencyKeys } from "@/db/schema/tenant";

export async function lookupIdempotencyResponse(
  tx: DbTransaction,
  tenantId: string,
  scope: string,
  key: string | undefined | null
): Promise<{ status: number; body: unknown } | null> {
  if (!key?.trim()) return null;
  const [existing] = await tx
    .select()
    .from(idempotencyKeys)
    .where(
      and(
        eq(idempotencyKeys.tenantId, tenantId),
        eq(idempotencyKeys.scope, scope),
        eq(idempotencyKeys.key, key.trim())
      )
    )
    .limit(1);

  if (!existing) return null;
  return {
    status: existing.responseStatus,
    body: existing.responseBody,
  };
}

export async function storeIdempotencyResponse(
  tx: DbTransaction,
  tenantId: string,
  scope: string,
  key: string | undefined | null,
  responseStatus: number,
  responseBody: unknown
): Promise<void> {
  if (!key?.trim()) return;
  await tx
    .insert(idempotencyKeys)
    .values({
      tenantId,
      scope,
      key: key.trim(),
      responseStatus,
      responseBody,
    })
    .onConflictDoNothing();
}
