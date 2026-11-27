import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import fs from "node:fs";
import type { ConnectionOptions } from "node:tls";
import { Pool } from "pg";
import * as schema from "./schema";

export type AppDatabase = NodePgDatabase<typeof schema>;
export type DbTransaction = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];

declare global {
  // eslint-disable-next-line no-var
  var __stacklyraEduPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __stacklyraEduDb: AppDatabase | undefined;
}

export function shouldUseSsl(connectionString: string): boolean {
  const lower = connectionString.toLowerCase();
  if (lower.includes("sslmode=disable")) return false;
  if (
    lower.includes("localhost") ||
    lower.includes("127.0.0.1") ||
    lower.includes("::1")
  ) {
    return lower.includes("sslmode=require");
  }
  return true;
}

/**
 * TLS for PostgreSQL always verifies the server certificate.
 * - DATABASE_CA_CERT: PEM contents (literal "\n" sequences are accepted), or
 * - DATABASE_CA_CERT_PATH: path to a PEM file (e.g. Supabase "prod-ca-2021.crt").
 * Without either, Node's default public CA bundle is used.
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
    return { ca: fs.readFileSync(caPath, "utf-8"), rejectUnauthorized: true };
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

export function createPgPool(connectionString: string): Pool {
  return new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000,
    ssl: resolvePgSsl(connectionString),
  });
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
