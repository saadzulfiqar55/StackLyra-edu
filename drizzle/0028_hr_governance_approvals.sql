-- Migration 0028: HR Role Governance & Owner Approval Workflows
-- 1. Staff onboarding approvals + requested portal login fields on staff_members
-- 2. Hiring application Owner decision & PENDING_APPROVAL stage on staff_applications
-- 3. Payroll run PENDING_APPROVAL / REJECTED states + Owner approval audit columns on payroll_runs
-- 4. Advance request approval workflow on staff_advances

-- 1. staff_members approval columns (existing rows default to APPROVED)
ALTER TABLE staff_members
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'APPROVED',
  ADD COLUMN IF NOT EXISTS approved_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejection_reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS requested_login_role text,
  ADD COLUMN IF NOT EXISTS requested_username text NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_members_approval_status_chk') THEN
    ALTER TABLE staff_members
      ADD CONSTRAINT staff_members_approval_status_chk
      CHECK (approval_status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_members_requested_login_role_chk') THEN
    ALTER TABLE staff_members
      ADD CONSTRAINT staff_members_requested_login_role_chk
      CHECK (requested_login_role IS NULL OR requested_login_role IN ('PRINCIPAL', 'ACCOUNTANT', 'TEACHER'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS staff_members_tenant_approval_idx
  ON staff_members (tenant_id, approval_status);

-- 2. staff_applications: allow PENDING_APPROVAL stage + owner decision tracking
ALTER TABLE staff_applications
  ADD COLUMN IF NOT EXISTS owner_decision text NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS owner_decided_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS owner_decided_at timestamptz,
  ADD COLUMN IF NOT EXISTS owner_decision_note text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS requested_login_role text,
  ADD COLUMN IF NOT EXISTS requested_username text NOT NULL DEFAULT '';

DO $$
DECLARE
  con_name text;
BEGIN
  SELECT conname INTO con_name
  FROM pg_constraint
  WHERE conrelid = 'public.staff_applications'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%DEMO_CLASS%';
  IF con_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.staff_applications DROP CONSTRAINT %I', con_name);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_applications_status_v2_chk') THEN
    ALTER TABLE public.staff_applications
      ADD CONSTRAINT staff_applications_status_v2_chk
      CHECK (status IN ('APPLIED', 'SHORTLISTED', 'INTERVIEW', 'DEMO_CLASS', 'OFFERED', 'PENDING_APPROVAL', 'HIRED', 'REJECTED'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_applications_owner_decision_chk') THEN
    ALTER TABLE public.staff_applications
      ADD CONSTRAINT staff_applications_owner_decision_chk
      CHECK (owner_decision IN ('PENDING', 'APPROVED', 'REJECTED'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_applications_requested_login_role_chk') THEN
    ALTER TABLE public.staff_applications
      ADD CONSTRAINT staff_applications_requested_login_role_chk
      CHECK (requested_login_role IS NULL OR requested_login_role IN ('PRINCIPAL', 'ACCOUNTANT', 'TEACHER'));
  END IF;
END $$;

-- 3. payroll_runs: add PENDING_APPROVAL and REJECTED states + submit/approval metadata
ALTER TABLE payroll_runs
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS submitted_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejection_reason text NOT NULL DEFAULT '';

DO $$
DECLARE
  con_name text;
BEGIN
  SELECT conname INTO con_name
  FROM pg_constraint
  WHERE conrelid = 'public.payroll_runs'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%FINALIZED%';
  IF con_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.payroll_runs DROP CONSTRAINT %I', con_name);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payroll_runs_status_v2_chk') THEN
    ALTER TABLE public.payroll_runs
      ADD CONSTRAINT payroll_runs_status_v2_chk
      CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'FINALIZED', 'REJECTED'));
  END IF;
END $$;

-- 4. staff_advances: approval workflow (existing advances stay APPROVED)
ALTER TABLE staff_advances
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'APPROVED',
  ADD COLUMN IF NOT EXISTS approved_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejection_reason text NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_advances_approval_status_chk') THEN
    ALTER TABLE staff_advances
      ADD CONSTRAINT staff_advances_approval_status_chk
      CHECK (approval_status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED'));
  END IF;
END $$;
