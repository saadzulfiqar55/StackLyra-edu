import { NextRequest, NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";

export const dynamic = "force-dynamic";

const CACHE_TTL_MS = 5_000;
let cachedHealth: { ok: boolean; checkedAt: number } | null = null;

/**
 * Lightweight liveness & database readiness endpoint for load balancers,
 * uptime monitors, and zero-downtime deployment probes.
 * Cached briefly (5s) so unauthenticated probe floods cannot exhaust the DB pool.
 */
export async function GET(_req: NextRequest) {
  const now = Date.now();
  const timestamp = new Date(now).toISOString();

  if (cachedHealth && now - cachedHealth.checkedAt < CACHE_TTL_MS) {
    return NextResponse.json(
      { ok: cachedHealth.ok, db: cachedHealth.ok ? "ok" : "error", timestamp },
      { status: cachedHealth.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    await getDb().execute(sql`SELECT 1`);
    cachedHealth = { ok: true, checkedAt: now };
    return NextResponse.json(
      { ok: true, db: "ok", timestamp },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    cachedHealth = { ok: false, checkedAt: now };
    return NextResponse.json(
      { ok: false, db: "error", timestamp },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
