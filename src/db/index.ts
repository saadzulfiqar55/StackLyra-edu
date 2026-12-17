import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import fs from "node:fs";
import type { ConnectionOptions } from "node:tls";
import { Pool } from "pg";
import * as schema from "./schema";
import { SUPABASE_ROOT_2021_CA } from "./supabase-ca";

export type AppDatabase = NodePgDatabase<typeof schema>;
export type DbTransaction = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];

declare global {
  // eslint-disable-next-line no-var
  var __stacklyraEduPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __stacklyraEduDb: AppDatabase | undefined;
}

export function shouldUseSsl(connectionString: string): boolean {
  try {
    const url = new URL(connectionString);
    const sslmode = url.searchParams.get("sslmode")?.toLowerCase();
    const host = url.hostname.toLowerCase();
    const isLocal = host === "localhost" || host === "127.0.0.1" || host === "::1";
    if (sslmode === "disable") {
      if (process.env.NODE_ENV === "production" && !isLocal) {
        throw new Error("PostgreSQL sslmode=disable is not permitted in production.");
      }
      return false;
    }
    if (isLocal) {
      return sslmode === "require" || sslmode === "verify-full" || sslmode === "verify-ca";
    }
    return true;
  } catch (err) {
    if (err instanceof Error && err.message.includes("sslmode=disable")) throw err;
    const lower = connectionString.toLowerCase();
    if (lower.includes("sslmode=disable")) {
      if (process.env.NODE_ENV === "production") {
        throw new Error("PostgreSQL sslmode=disable is not permitted in production.");
      }
      return false;
    }
    return true;
  }
}

export function isSupabaseHost(connectionString: string): boolean {
  try {
    const host = new URL(connectionString).hostname.toLowerCase();
    return host.endsWith(".supabase.com") || host.endsWith(".supabase.co");
  } catch {
    return false;
  }
}

/**
 * TLS for PostgreSQL always verifies the server certificate. CA resolution order:
 * 1. DATABASE_CA_CERT: PEM contents (literal "\n" sequences are accepted)
 * 2. DATABASE_CA_CERT_PATH: path to a PEM file, if it exists on this machine
 * 3. Supabase hosts: the embedded Supabase Root 2021 CA (works on Vercel with no config)
 * 4. Otherwise Node's default public CA bundle.
 * DATABASE_SSL_ALLOW_SELF_SIGNED=true disables verification and is refused in production.
 */
export function resolvePgSsl(connectionString: string): ConnectionOptions | undefined {
  if (!shouldUseSsl(connectionString)) return undefined;

  const inlineCa = process.env.DATABASE_CA_CERT?.trim();
  const caPath = process.env.DATABASE_CA_CERT_PATH?.trim();
  if (inlineCa) {
    return { ca: inlineCa.replace(/\\n/g, "\n"), rejectUnauthorized: true };
  }
  if (caPath) {
    if (fs.existsSync(caPath)) {
      return { ca: fs.readFileSync(caPath, "utf-8"), rejectUnauthorized: true };
    }
    // Serverless bundles don't include arbitrary files; fall through to the embedded CA.
    console.warn(`[db] DATABASE_CA_CERT_PATH "${caPath}" not found; falling back.`);
  }
  if (isSupabaseHost(connectionString)) {
    return { ca: SUPABASE_ROOT_2021_CA, rejectUnauthorized: true };
  }

  if (process.env.DATABASE_SSL_ALLOW_SELF_SIGNED?.trim() === "true") {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "DATABASE_SSL_ALLOW_SELF_SIGNED is not permitted in production. Set DATABASE_CA_CERT or DATABASE_CA_CERT_PATH."
      );
    }
    console.warn(
      "[Security] PostgreSQL TLS certificate verification is DISABLED (DATABASE_SSL_ALLOW_SELF_SIGNED=true). Development only."
    );
    return { rejectUnauthorized: false };
  }

  return { rejectUnauthorized: true };
}

/**
 * Per-instance pool size. Serverless platforms (Vercel) run many instances,
 * each with its own pool, so keep this small against the Supabase transaction
 * pooler. Override with DATABASE_POOL_MAX for long-running servers.
 */
function poolMax(): number {
  const configured = Number(process.env.DATABASE_POOL_MAX);
  if (Number.isInteger(configured) && configured > 0) return configured;
  // 5 lets one workspace load run its 4 parallel read groups without queueing.
  return process.env.VERCEL ? 5 : 10;
}

export function createPgPool(connectionString: string): Pool {
  const pool = new Pool({
    connectionString,
    max: poolMax(),
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 20_000,
    idle_in_transaction_session_timeout: 15_000,
    ssl: resolvePgSsl(connectionString),
  });
  pool.on("error", (err) => {
    console.error("[db] Unexpected idle PostgreSQL client error:", err.message);
  });
  return pool;
}

export function getDb(): AppDatabase {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error(
      "DATABASE_URL is not configured. Add your Supabase/PostgreSQL URI to .env.local and run `npm run db:migrate`."
    );
  }

  if (!globalThis.__stacklyraEduPool) {
    globalThis.__stacklyraEduPool = createPgPool(url);
  }
  if (!globalThis.__stacklyraEduDb) {
    globalThis.__stacklyraEduDb = drizzle(globalThis.__stacklyraEduPool, {
      schema,
    });
  }
  return globalThis.__stacklyraEduDb;
}
