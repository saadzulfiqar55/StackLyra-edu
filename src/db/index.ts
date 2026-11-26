import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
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

export function createPgPool(connectionString: string): Pool {
  return new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000,
    ssl: shouldUseSsl(connectionString)
      ? { rejectUnauthorized: false }
      : undefined,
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
