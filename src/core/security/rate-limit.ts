import { sql } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { getDb } from "@/db";
import { DomainError } from "@/core/db/http-errors";

/**
 * Fixed-window rate limiting backed by PostgreSQL (`rate_limit_buckets`, migration 0003),
 * so limits hold across all serverless instances without extra infrastructure.
 */

export function clientIp(req: NextRequest): string {
  // On Vercel, x-forwarded-for is set by the platform edge (first hop = client).
  // Self-hosted deployments must run behind a proxy that overwrites this header.
  const fwd = req.headers.get("x-forwarded-for");
  const first = fwd?.split(",")[0]?.trim();
  return first || req.headers.get("x-real-ip")?.trim() || "unknown";
}

interface BucketState {
  hits: number;
  retryAfterSec: number;
}

async function readBucket(key: string, windowSec: number): Promise<BucketState> {
  const res = await getDb().execute<{ hits: number; age_sec: number }>(sql`
    SELECT hits, EXTRACT(EPOCH FROM (now() - window_start))::int AS age_sec
      FROM rate_limit_buckets
     WHERE key = ${key}
  `);
  const row = res.rows[0];
  if (!row || Number(row.age_sec) >= windowSec) return { hits: 0, retryAfterSec: 0 };
  return { hits: Number(row.hits), retryAfterSec: windowSec - Number(row.age_sec) };
}

/** Increments the bucket (starting a new window if the old one expired) and returns the new count. */
async function hitBucket(key: string, windowSec: number): Promise<BucketState> {
  const res = await getDb().execute<{ hits: number; age_sec: number }>(sql`
    INSERT INTO rate_limit_buckets (key, window_start, hits)
    VALUES (${key}, now(), 1)
    ON CONFLICT (key) DO UPDATE SET
      hits = CASE
        WHEN rate_limit_buckets.window_start < now() - make_interval(secs => ${windowSec})
          THEN 1 ELSE rate_limit_buckets.hits + 1 END,
      window_start = CASE
        WHEN rate_limit_buckets.window_start < now() - make_interval(secs => ${windowSec})
          THEN now() ELSE rate_limit_buckets.window_start END
    RETURNING hits, EXTRACT(EPOCH FROM (now() - window_start))::int AS age_sec
  `);
  const row = res.rows[0];
  return {
    hits: Number(row?.hits ?? 1),
    retryAfterSec: Math.max(0, windowSec - Number(row?.age_sec ?? 0)),
  };
}

function tooMany(retryAfterSec: number, what: string): DomainError {
  const minutes = Math.max(1, Math.ceil(retryAfterSec / 60));
  return new DomainError(
    "RATE_LIMITED",
    429,
    `Too many ${what}. Please wait about ${minutes} minute${minutes === 1 ? "" : "s"} and try again.`
  );
}

/** Counts this request and throws 429 once `limit` requests happened in the window. */
export async function enforceRateLimit(
  key: string,
  limit: number,
  windowSec: number,
  what = "requests"
): Promise<void> {
  const state = await hitBucket(key, windowSec);
  if (state.hits > limit) throw tooMany(state.retryAfterSec, what);
}

/**
 * Throws 429 if the key already reached `limit` (does not count this request).
 * Returns the current count so callers can skip clearing an empty bucket.
 */
export async function assertNotLockedOut(
  key: string,
  limit: number,
  windowSec: number
): Promise<number> {
  const state = await readBucket(key, windowSec);
  if (state.hits >= limit) throw tooMany(state.retryAfterSec, "failed sign-in attempts for this account");
  return state.hits;
}

export async function recordFailure(key: string, windowSec: number): Promise<void> {
  await hitBucket(key, windowSec);
}

export async function clearBucket(key: string): Promise<void> {
  await getDb().execute(sql`DELETE FROM rate_limit_buckets WHERE key = ${key}`);
}

/** Login policy shared by tenant and platform sign-in. */
export const LOGIN_LIMITS = {
  /** All attempts from one IP. */
  perIp: { limit: 30, windowSec: 15 * 60 },
  /** Failed attempts against one account before a temporary lockout. */
  perAccountFailures: { limit: 8, windowSec: 15 * 60 },
} as const;
