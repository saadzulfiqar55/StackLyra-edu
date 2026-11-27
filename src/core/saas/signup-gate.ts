import { DomainError } from "@/core/db/http-errors";

/**
 * Public self-serve school signup is OFF unless PUBLIC_SIGNUP_ENABLED=true.
 * While closed, schools are provisioned by a platform admin from the control plane.
 * Before opening it, add bot protection (e.g. Cloudflare Turnstile) and email verification.
 */
export function isPublicSignupEnabled(): boolean {
  return process.env.PUBLIC_SIGNUP_ENABLED?.trim() === "true";
}

export function assertPublicSignupEnabled(): void {
  if (!isPublicSignupEnabled()) {
    throw new DomainError(
      "SIGNUP_CLOSED",
      403,
      "Self-serve signup is currently closed. Contact StackLyra and we'll set up your school workspace."
    );
  }
}
