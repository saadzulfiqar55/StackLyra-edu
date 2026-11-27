import { getJwtSecret } from "@/core/auth/jwt";

/**
 * Validates security-critical configuration at server boot (see src/instrumentation.ts)
 * so a misconfigured deployment fails immediately instead of on the first request.
 */
export function assertRuntimeEnv(): void {
  const problems: string[] = [];

  try {
    getJwtSecret();
  } catch (err) {
    problems.push(err instanceof Error ? err.message : String(err));
  }

  if (process.env.NODE_ENV === "production") {
    if (!process.env.DATABASE_URL?.trim()) {
      problems.push("DATABASE_URL must be set in production.");
    }
    if (process.env.DATABASE_SSL_ALLOW_SELF_SIGNED?.trim() === "true") {
      problems.push("DATABASE_SSL_ALLOW_SELF_SIGNED must not be enabled in production.");
    }
  }

  if (problems.length > 0) {
    throw new Error(`[StackLyra Edu] Invalid configuration:\n- ${problems.join("\n- ")}`);
  }
}
