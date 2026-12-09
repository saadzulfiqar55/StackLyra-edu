import { getJwtSecret } from "@/core/auth/jwt";

const PLACEHOLDER_IBFT_IBAN = "PK00MEZN0000000000000000";

/**
 * Validates security-critical configuration at server boot (see src/instrumentation.ts)
 * so a misconfigured deployment fails immediately instead of on the first request.
 *
 * Also checks operational production variables (`CRON_SECRET`, `IBFT_IBAN`,
 * `PLATFORM_ADMIN_HOST`) and logs warnings — or fails fast if `STRICT_PROD_ENV=true`.
 */
export function assertRuntimeEnv(): void {
  const problems: string[] = [];
  const warnings: string[] = [];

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

    if (!process.env.CRON_SECRET?.trim()) {
      warnings.push("CRON_SECRET is unset; /api/cron/subscriptions will return 503.");
    }
    const ibftIban = process.env.IBFT_IBAN?.trim();
    if (!ibftIban || ibftIban === PLACEHOLDER_IBFT_IBAN) {
      warnings.push("IBFT_IBAN is unset or still using the placeholder IBAN.");
    }
    if (!process.env.PLATFORM_ADMIN_HOST?.trim()) {
      warnings.push(
        "PLATFORM_ADMIN_HOST is unset; platform control plane shares the main host instead of an isolated admin subdomain."
      );
    }

    if (warnings.length > 0) {
      if (process.env.STRICT_PROD_ENV?.trim() === "true") {
        problems.push(...warnings);
      } else {
        console.warn(`[StackLyra Edu] Production config warnings:\n- ${warnings.join("\n- ")}`);
      }
    }
  }

  if (problems.length > 0) {
    throw new Error(`[StackLyra Edu] Invalid configuration:\n- ${problems.join("\n- ")}`);
  }
}
