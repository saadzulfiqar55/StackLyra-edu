-- Migration 0008: Phase 2 Security Hardening
-- 1. Server-side JWT session revocation (token_version + revoked_sessions)
-- 2. Restrict ledger_purge_allowed() so unprivileged stacklyra_app cannot enable purge
-- 3. Fix nullable period_id uniqueness in lecture_att_sessions_uidx

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS token_version integer NOT NULL DEFAULT 1;

ALTER TABLE platform_users
  ADD COLUMN IF NOT EXISTS token_version integer NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS revoked_sessions (
  sid uuid PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS revoked_sessions_expires_idx
  ON revoked_sessions (expires_at);

-- Prevent unprivileged tenant role `stacklyra_app` from toggling app.allow_ledger_purge.
CREATE OR REPLACE FUNCTION ledger_purge_allowed()
RETURNS boolean AS $$
BEGIN
  RETURN current_user <> 'stacklyra_app'
    AND COALESCE(current_setting('app.allow_ledger_purge', true), '') = 'on';
END;
$$ LANGUAGE plpgsql STABLE;

-- Ensure NULL period_id rows cannot duplicate lecture attendance sessions.
DROP INDEX IF EXISTS lecture_att_sessions_uidx;
CREATE UNIQUE INDEX lecture_att_sessions_uidx
  ON lecture_attendance_sessions (
    tenant_id,
    attendance_date,
    section_id,
    COALESCE(period_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(study_group_id, '00000000-0000-0000-0000-000000000000'::uuid)
  );
