-- Migration 0026: Security Hardening, Check Constraints, Grants & Hot-Query Indexes
-- 1. Enforce MIME allowlist + length cap on fee_payments.bank_receipt_url and bank_receipt_name
--    (defense-in-depth matching brand_logo_url / photo_url constraints).
-- 2. Ensure standalone grant on academic_calendar_events for stacklyra_app.
-- 3. Add hot-query composite & partial indexes for families, fee defaulters, and public calendar.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fee_payments_bank_receipt_url_chk'
  ) THEN
    ALTER TABLE fee_payments
      ADD CONSTRAINT fee_payments_bank_receipt_url_chk
      CHECK (
        bank_receipt_url = ''
        OR (
          length(bank_receipt_url) <= 2850000
          AND bank_receipt_url ~ '^data:(image/(jpeg|png|webp)|application/pdf);base64,[A-Za-z0-9+/]+=*$'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fee_payments_bank_receipt_name_chk'
  ) THEN
    ALTER TABLE fee_payments
      ADD CONSTRAINT fee_payments_bank_receipt_name_chk
      CHECK (length(bank_receipt_name) <= 120);
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stacklyra_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.academic_calendar_events TO stacklyra_app;
  END IF;
END $$;

-- Hot-query indexes for Families, Fee Defaulters, Advance Allocation, and Public Calendar
CREATE INDEX IF NOT EXISTS student_guardians_tenant_guardian_idx
  ON student_guardians (tenant_id, guardian_id);

CREATE INDEX IF NOT EXISTS fee_challans_tenant_open_bal_due_idx
  ON fee_challans (tenant_id, due_date, challan_no)
  WHERE status IN ('UNPAID', 'PARTIAL') AND balance_minor > 0;

CREATE INDEX IF NOT EXISTS fee_challans_tenant_student_open_due_idx
  ON fee_challans (tenant_id, student_id, due_date)
  WHERE status IN ('UNPAID', 'PARTIAL') AND balance_minor > 0;

CREATE INDEX IF NOT EXISTS academic_calendar_events_tenant_public_idx
  ON academic_calendar_events (tenant_id, start_date)
  WHERE is_public = true;
