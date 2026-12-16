-- =============================================================================
-- 0017_platform_2fa.sql
-- Authenticator-app TOTP Two-Factor Authentication for Platform Control Plane
-- operators (`platform_users`): encrypted secret, replay-guard step, and
-- SHA-256 hashed one-time recovery codes.
-- =============================================================================

ALTER TABLE platform_users
  ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS totp_secret_enc TEXT,
  ADD COLUMN IF NOT EXISTS totp_last_step BIGINT,
  ADD COLUMN IF NOT EXISTS recovery_codes TEXT[] NOT NULL DEFAULT '{}'::text[];
