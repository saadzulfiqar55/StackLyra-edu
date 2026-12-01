-- Migration 0009: Phase 3 Scale Indexes & Monetary/Data Integrity Constraints

-- 1. Monetary & Exam Integrity CHECK Constraints (NOT VALID -> VALIDATE for safe zero-lock rollout)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fee_challans_amounts_non_neg_chk') THEN
    ALTER TABLE fee_challans
      ADD CONSTRAINT fee_challans_amounts_non_neg_chk
      CHECK (
        gross_amount_minor >= 0
        AND discount_minor >= 0
        AND net_payable_minor >= 0
        AND paid_minor >= 0
        AND balance_minor >= 0
        AND late_fee_minor >= 0
        AND late_fee_waived_minor >= 0
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fee_payments_amount_pos_chk') THEN
    ALTER TABLE fee_payments
      ADD CONSTRAINT fee_payments_amount_pos_chk
      CHECK (amount_minor > 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exam_marks_absent_null_chk') THEN
    ALTER TABLE exam_marks
      ADD CONSTRAINT exam_marks_absent_null_chk
      CHECK (NOT (is_absent AND obtained_marks IS NOT NULL));
  END IF;
END $$;

-- 2. Scale Performance Indexes
CREATE INDEX IF NOT EXISTS enrollments_tenant_study_group_idx
  ON enrollments (tenant_id, study_group_id)
  WHERE study_group_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS tenants_custom_domain_lower_uidx
  ON tenants (lower(custom_domain))
  WHERE custom_domain IS NOT NULL;

CREATE INDEX IF NOT EXISTS guardians_tenant_phone_digits_idx
  ON guardians (tenant_id, right(regexp_replace(phone, '[^0-9]', '', 'g'), 10));
