-- Migration 0027: HR Structure, Staff Qualifications/Experience, Hiring Pipeline & Public Job Form
-- Extends staff_members with HR classification, education history, experience history & identity fields.
-- Adds staff_applications (recruitment pipeline & hiring form) with FORCE ROW LEVEL SECURITY.
-- Adds online_hiring_enabled / online_hiring_note toggles on school_preferences (default closed).

-- 1. Extend staff_members with HR structure, qualifications, experience & emergency contact
ALTER TABLE staff_members
  ADD COLUMN IF NOT EXISTS staff_category text NOT NULL DEFAULT 'TEACHING',
  ADD COLUMN IF NOT EXISTS employment_type text NOT NULL DEFAULT 'FULL_TIME',
  ADD COLUMN IF NOT EXISTS shift text NOT NULL DEFAULT 'MORNING',
  ADD COLUMN IF NOT EXISTS gender text,
  ADD COLUMN IF NOT EXISTS date_of_birth date,
  ADD COLUMN IF NOT EXISTS photo_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS emergency_contact_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS emergency_contact_phone text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS highest_qualification text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS subjects_specialty text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS experience_years numeric(4,1) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS education_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS experience_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS probation_end_date date,
  ADD COLUMN IF NOT EXISTS contract_end_date date;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_members_category_chk') THEN
    ALTER TABLE staff_members
      ADD CONSTRAINT staff_members_category_chk
      CHECK (staff_category IN ('TEACHING', 'ADMIN', 'SUPPORT'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_members_employment_type_chk') THEN
    ALTER TABLE staff_members
      ADD CONSTRAINT staff_members_employment_type_chk
      CHECK (employment_type IN ('FULL_TIME', 'PART_TIME', 'CONTRACT', 'VISITING', 'PROBATION'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_members_shift_chk') THEN
    ALTER TABLE staff_members
      ADD CONSTRAINT staff_members_shift_chk
      CHECK (shift IN ('MORNING', 'EVENING', 'FLEXIBLE'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_members_gender_chk') THEN
    ALTER TABLE staff_members
      ADD CONSTRAINT staff_members_gender_chk
      CHECK (gender IS NULL OR gender IN ('MALE', 'FEMALE', 'OTHER'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_members_exp_years_chk') THEN
    ALTER TABLE staff_members
      ADD CONSTRAINT staff_members_exp_years_chk
      CHECK (experience_years >= 0 AND experience_years <= 70);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_members_photo_url_chk') THEN
    ALTER TABLE staff_members
      ADD CONSTRAINT staff_members_photo_url_chk
      CHECK (
        photo_url = ''
        OR (
          length(photo_url) <= 180000
          AND photo_url ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$'
        )
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS staff_members_tenant_category_idx
  ON staff_members (tenant_id, staff_category, status);

-- 2. Extend school_preferences with public hiring form settings (closed by default)
ALTER TABLE school_preferences
  ADD COLUMN IF NOT EXISTS online_hiring_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS online_hiring_note text NOT NULL DEFAULT '';

-- 3. HR Hiring & Recruitment Applications (Teaching Faculty & Non-Teaching Staff)
CREATE TABLE IF NOT EXISTS staff_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  application_no text NOT NULL,
  full_name text NOT NULL,
  father_name text NOT NULL DEFAULT '',
  gender text CHECK (gender IS NULL OR gender IN ('MALE', 'FEMALE', 'OTHER')),
  date_of_birth date,
  cnic text NOT NULL DEFAULT '',
  phone text NOT NULL,
  alternate_phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  photo_url text NOT NULL DEFAULT '' CHECK (
    photo_url = ''
    OR (
      length(photo_url) <= 180000
      AND photo_url ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$'
    )
  ),
  emergency_contact_name text NOT NULL DEFAULT '',
  emergency_contact_phone text NOT NULL DEFAULT '',
  staff_category text NOT NULL DEFAULT 'TEACHING' CHECK (staff_category IN ('TEACHING', 'ADMIN', 'SUPPORT')),
  applied_designation text NOT NULL DEFAULT '',
  department text NOT NULL DEFAULT '',
  employment_type text NOT NULL DEFAULT 'FULL_TIME' CHECK (employment_type IN ('FULL_TIME', 'PART_TIME', 'CONTRACT', 'VISITING', 'PROBATION')),
  shift text NOT NULL DEFAULT 'MORNING' CHECK (shift IN ('MORNING', 'EVENING', 'FLEXIBLE')),
  subjects_specialty text NOT NULL DEFAULT '',
  available_from date,
  highest_qualification text NOT NULL DEFAULT '',
  education_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  experience_years numeric(4,1) NOT NULL DEFAULT 0 CHECK (experience_years >= 0 AND experience_years <= 70),
  experience_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  expected_salary_minor bigint NOT NULL DEFAULT 0 CHECK (expected_salary_minor >= 0),
  offered_basic_minor bigint NOT NULL DEFAULT 0 CHECK (offered_basic_minor >= 0),
  offered_allowances jsonb NOT NULL DEFAULT '[]'::jsonb,
  offered_payment_mode text NOT NULL DEFAULT 'CASH' CHECK (offered_payment_mode IN ('CASH', 'BANK_TRANSFER')),
  offered_bank_name text NOT NULL DEFAULT '',
  offered_bank_account text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT 'WALK_IN' CHECK (source IN ('WALK_IN', 'ONLINE', 'REFERRAL', 'JOB_BOARD', 'OTHER')),
  status text NOT NULL DEFAULT 'APPLIED' CHECK (status IN ('APPLIED', 'SHORTLISTED', 'INTERVIEW', 'DEMO_CLASS', 'OFFERED', 'HIRED', 'REJECTED')),
  interview_date date,
  interview_notes text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  hired_staff_id uuid REFERENCES staff_members(id) ON DELETE SET NULL,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS staff_applications_tenant_no_uidx
  ON staff_applications (tenant_id, lower(application_no));
CREATE INDEX IF NOT EXISTS staff_applications_tenant_status_idx
  ON staff_applications (tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS staff_applications_tenant_category_idx
  ON staff_applications (tenant_id, staff_category);

ALTER TABLE staff_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_applications FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'staff_applications' AND policyname = 'tenant_isolation_policy'
  ) THEN
    EXECUTE '
      CREATE POLICY tenant_isolation_policy ON public.staff_applications
      USING (tenant_id = current_setting(''app.current_tenant'', true)::uuid)
      WITH CHECK (tenant_id = current_setting(''app.current_tenant'', true)::uuid)
    ';
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stacklyra_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_applications TO stacklyra_app;
  END IF;
END $$;
