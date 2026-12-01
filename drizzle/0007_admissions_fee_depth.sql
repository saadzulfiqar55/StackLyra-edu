-- StackLyra Edu v0.9.0: Admissions & fee depth.
-- Admission inquiries (with a public online form), family codes for siblings,
-- scheduled per-student charges (instalments, security deposits), advance
-- payments and deposit refunds, late-fee fines, student custom fields and
-- certificates. Every new table is tenant-scoped with FORCE ROW LEVEL SECURITY.

-- 1. School preferences: late fines and the online admission form
CREATE TABLE IF NOT EXISTS school_preferences (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  late_fine_mode text NOT NULL DEFAULT 'NONE' CHECK (late_fine_mode IN ('NONE', 'FIXED', 'PER_DAY')),
  late_fine_amount_minor bigint NOT NULL DEFAULT 0 CHECK (late_fine_amount_minor >= 0),
  late_fine_grace_days integer NOT NULL DEFAULT 0 CHECK (late_fine_grace_days BETWEEN 0 AND 60),
  late_fine_max_minor bigint NOT NULL DEFAULT 0 CHECK (late_fine_max_minor >= 0),
  online_admission_enabled boolean NOT NULL DEFAULT false,
  online_admission_note text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Admission inquiries and their follow-ups
CREATE TABLE IF NOT EXISTS admission_inquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  inquiry_no text NOT NULL,
  student_name text NOT NULL,
  gender text CHECK (gender IN ('MALE', 'FEMALE', 'OTHER')),
  date_of_birth date,
  class_id uuid REFERENCES classes(id) ON DELETE SET NULL,
  previous_school text NOT NULL DEFAULT '',
  guardian_name text NOT NULL,
  guardian_phone text NOT NULL,
  guardian_email text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT 'WALK_IN' CHECK (source IN ('WALK_IN', 'PHONE', 'ONLINE', 'REFERRAL', 'SOCIAL', 'OTHER')),
  status text NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW', 'FOLLOW_UP', 'VISITED', 'TEST', 'ADMITTED', 'CLOSED')),
  next_follow_up date,
  notes text NOT NULL DEFAULT '',
  admitted_student_id uuid REFERENCES students(id) ON DELETE SET NULL,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS admission_inquiries_no_uidx ON admission_inquiries (tenant_id, inquiry_no);
CREATE INDEX IF NOT EXISTS admission_inquiries_tenant_status_idx ON admission_inquiries (tenant_id, status);
CREATE INDEX IF NOT EXISTS admission_inquiries_tenant_phone_idx ON admission_inquiries (tenant_id, guardian_phone);

CREATE TABLE IF NOT EXISTS inquiry_followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  inquiry_id uuid NOT NULL REFERENCES admission_inquiries(id) ON DELETE CASCADE,
  note text NOT NULL,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inquiry_followups_inquiry_idx ON inquiry_followups (tenant_id, inquiry_id);

-- 3. Family code on guardians: siblings share one guardian (one family)
ALTER TABLE guardians ADD COLUMN IF NOT EXISTS family_code text NOT NULL DEFAULT '';

-- 4. Scheduled per-student charges, billed on the challan of their month
--    (admission fee, annual charges in instalments, security deposit, ...)
CREATE TABLE IF NOT EXISTS student_fee_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  fee_head_id uuid NOT NULL REFERENCES fee_heads(id) ON DELETE RESTRICT,
  billing_month text NOT NULL CHECK (billing_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  description text NOT NULL DEFAULT '',
  challan_id uuid REFERENCES fee_challans(id) ON DELETE SET NULL,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS student_fee_items_student_idx ON student_fee_items (tenant_id, student_id, billing_month);
CREATE INDEX IF NOT EXISTS student_fee_items_challan_idx ON student_fee_items (tenant_id, challan_id);

-- 5. Student money held by the school: advance payments and deposit refunds
CREATE TABLE IF NOT EXISTS student_wallet_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('ADVANCE_IN', 'ADVANCE_APPLIED', 'ADVANCE_RESTORED', 'ADVANCE_REFUND', 'DEPOSIT_REFUND')),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  payment_mode text NOT NULL DEFAULT '',
  challan_id uuid REFERENCES fee_challans(id) ON DELETE SET NULL,
  fee_payment_id uuid REFERENCES fee_payments(id) ON DELETE SET NULL,
  journal_entry_id uuid REFERENCES journal_entries(id) ON DELETE SET NULL,
  note text NOT NULL DEFAULT '',
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS student_wallet_entries_student_idx ON student_wallet_entries (tenant_id, student_id);

-- 6. Custom fields on student records
CREATE TABLE IF NOT EXISTS custom_field_defs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  label text NOT NULL,
  field_type text NOT NULL DEFAULT 'TEXT' CHECK (field_type IN ('TEXT', 'NUMBER', 'DATE', 'SELECT')),
  options text[] NOT NULL DEFAULT '{}',
  display_order integer NOT NULL DEFAULT 1,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS custom_field_defs_label_uidx ON custom_field_defs (tenant_id, lower(label));
ALTER TABLE students ADD COLUMN IF NOT EXISTS custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 7. Certificates: templates with {{placeholders}} and a numbered issue register
CREATE TABLE IF NOT EXISTS certificate_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  left_signature text NOT NULL DEFAULT 'Class Teacher',
  right_signature text NOT NULL DEFAULT 'Principal',
  show_watermark boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS certificate_templates_name_uidx ON certificate_templates (tenant_id, lower(name));

CREATE TABLE IF NOT EXISTS certificates_issued (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  certificate_no text NOT NULL,
  template_id uuid REFERENCES certificate_templates(id) ON DELETE SET NULL,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL,
  left_signature text NOT NULL DEFAULT '',
  right_signature text NOT NULL DEFAULT '',
  show_watermark boolean NOT NULL DEFAULT true,
  issued_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  issued_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS certificates_issued_no_uidx ON certificates_issued (tenant_id, certificate_no);
CREATE INDEX IF NOT EXISTS certificates_issued_student_idx ON certificates_issued (tenant_id, student_id);

-- Tenant isolation on every new table
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'school_preferences', 'admission_inquiries', 'inquiry_followups', 'student_fee_items',
    'student_wallet_entries', 'custom_field_defs', 'certificate_templates', 'certificates_issued'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', tbl);
    EXECUTE format($pol$
      CREATE POLICY tenant_isolation_policy ON %I
        FOR ALL
        USING (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid)
        WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid)
    $pol$, tbl);
  END LOOP;
END $$;

-- Backfill for schools created before this release (new schools get these at signup):
-- ledger accounts, the Security Deposit fee head, and family codes for existing guardians.
DO $$
DECLARE
  t record;
  deposit_acc uuid;
BEGIN
  FOR t IN SELECT id FROM tenants LOOP
    PERFORM set_config('app.current_tenant', t.id::text, true);
    INSERT INTO accounts (tenant_id, code, name, type, is_system)
    VALUES
      (t.id, '2030', 'Student Security Deposits', 'LIABILITY', true),
      (t.id, '2040', 'Advance Fees Received', 'LIABILITY', true),
      (t.id, '4040', 'Late Fee Fines', 'REVENUE', true)
    ON CONFLICT (tenant_id, code) DO NOTHING;
    SELECT id INTO deposit_acc FROM accounts WHERE tenant_id = t.id AND code = '2030';
    INSERT INTO fee_heads (tenant_id, code, name, revenue_account_id, is_recurring, default_amount_minor)
    VALUES (t.id, 'SECURITY', 'Security Deposit (refundable)', deposit_acc, false, 0)
    ON CONFLICT (tenant_id, code) DO NOTHING;
    UPDATE guardians g
       SET family_code = 'FAM-' || lpad(n.rn::text, 4, '0')
      FROM (SELECT id, row_number() OVER (ORDER BY created_at, id) AS rn
              FROM guardians WHERE tenant_id = t.id) n
     WHERE g.id = n.id AND g.family_code = '';
    -- Continue numbering new families after the backfilled ones.
    INSERT INTO document_sequences (tenant_id, doc_type, prefix, fiscal_year, last_number)
    VALUES (t.id, 'FAM', 'FAM', 0, (SELECT count(*) FROM guardians WHERE tenant_id = t.id))
    ON CONFLICT (tenant_id, doc_type, fiscal_year) DO NOTHING;
  END LOOP;
  PERFORM set_config('app.current_tenant', '', true);
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS guardians_family_code_uidx ON guardians (tenant_id, family_code) WHERE family_code <> '';

-- 8. Late fines waived on a challan, so re-applying fines never charges a waived fine again
ALTER TABLE fee_challans ADD COLUMN IF NOT EXISTS late_fee_waived_minor bigint NOT NULL DEFAULT 0;
