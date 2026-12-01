import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";

export const dynamic = "force-dynamic";

/**
 * Lightweight liveness & database readiness endpoint for load balancers,
 * uptime monitors, and zero-downtime deployment probes.
 */
export async function GET() {
  const timestamp = new Date().toISOString();
  try {
    await getDb().execute(sql`SELECT 1`);
    return NextResponse.json(
      { ok: true, db: "ok", timestamp },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, db: "error", timestamp },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
