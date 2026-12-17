import { sql } from "drizzle-orm";
import { getDb } from "@/db";

export interface LifecycleRunResult {
  markedPastDue: number;
  suspended: number;
  rateLimitRowsPurged: number;
  revokedSessionsPurged: number;
  idempotencyKeysPurged: number;
}

const GRACE_DAYS = 7;

/**
 * Daily subscription lifecycle (run by Vercel Cron → /api/cron/subscriptions):
 * 1. ACTIVE schools whose paid period ended become PAST_DUE with a 7-day grace window.
 * 2. TRIALING / PAST_DUE schools whose grace window ended become SUSPENDED (read-only).
 * 3. Expired rate-limit buckets are purged.
 * Idempotent: running it twice on the same day changes nothing the second time.
 */
export async function runSubscriptionLifecycle(): Promise<LifecycleRunResult> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const pastDue = await tx.execute<{ tenant_id: string }>(sql`
      WITH lapsed AS (
        SELECT t.id AS tenant_id
          FROM tenants t
          JOIN subscriptions s ON s.tenant_id = t.id
         WHERE t.status = 'ACTIVE'
           AND s.current_period_end < now()
         FOR UPDATE OF t
      ), upd_t AS (
        UPDATE tenants t
           SET status = 'PAST_DUE',
               grace_ends_at = now() + make_interval(days => ${GRACE_DAYS}),
               updated_at = now()
          FROM lapsed l
         WHERE t.id = l.tenant_id
        RETURNING t.id
      )
      UPDATE subscriptions s
         SET status = 'PAST_DUE', updated_at = now()
        FROM upd_t
       WHERE s.tenant_id = upd_t.id
      RETURNING s.tenant_id
    `);

    const suspended = await tx.execute<{ tenant_id: string }>(sql`
      WITH expired AS (
        UPDATE tenants
           SET status = 'SUSPENDED', updated_at = now()
         WHERE status IN ('TRIALING', 'PAST_DUE')
           AND grace_ends_at IS NOT NULL
           AND grace_ends_at < now()
        RETURNING id
      )
      UPDATE subscriptions s
         SET status = 'SUSPENDED', updated_at = now()
        FROM expired e
       WHERE s.tenant_id = e.id
      RETURNING s.tenant_id
    `);

    for (const row of pastDue.rows) {
      await tx.execute(sql`
        INSERT INTO platform_audit_logs (target_tenant_id, action, entity_type, entity_id, metadata)
        VALUES (${row.tenant_id}, 'LIFECYCLE_PAST_DUE', 'Tenant', ${row.tenant_id},
                ${JSON.stringify({ graceDays: GRACE_DAYS })}::jsonb)
      `);
    }
    for (const row of suspended.rows) {
      await tx.execute(sql`
        INSERT INTO platform_audit_logs (target_tenant_id, action, entity_type, entity_id, metadata)
        VALUES (${row.tenant_id}, 'LIFECYCLE_SUSPENDED', 'Tenant', ${row.tenant_id}, '{}'::jsonb)
      `);
    }

    const purged = await tx.execute(sql`
      DELETE FROM rate_limit_buckets WHERE window_start < now() - interval '1 day'
    `);
    const purgedSessions = await tx.execute(sql`
      DELETE FROM revoked_sessions WHERE expires_at < now()
    `);
    const purgedIdempotency = await tx.execute<{ deleted: number }>(sql`
      SELECT public.purge_expired_idempotency_keys(30) AS deleted
    `);

    return {
      markedPastDue: pastDue.rows.length,
      suspended: suspended.rows.length,
      rateLimitRowsPurged: purged.rowCount ?? 0,
      revokedSessionsPurged: purgedSessions.rowCount ?? 0,
      idempotencyKeysPurged: Number(purgedIdempotency.rows[0]?.deleted ?? 0),
    };
  });
}
