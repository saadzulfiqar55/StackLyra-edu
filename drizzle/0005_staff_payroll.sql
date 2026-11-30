-- StackLyra Edu v0.7.0: Staff & Payroll.
-- Staff profiles (separate from logins), staff attendance, salary structures,
-- advances, monthly payroll runs, payslips and salary payments.
-- Every table is tenant-scoped with FORCE ROW LEVEL SECURITY, like 0001.
-- Money is integer paisa (bigint), like the fees tables.

-- 1. Staff profiles. A profile may be linked to one login (users row), but does not need one.
CREATE TABLE IF NOT EXISTS staff_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  campus_id uuid REFERENCES campuses(id) ON DELETE SET NULL,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  employee_code text NOT NULL,
  full_name text NOT NULL,
  father_name text NOT NULL DEFAULT '',
  cnic text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  designation text NOT NULL DEFAULT '',
  department text NOT NULL DEFAULT '',
  join_date date,
  leave_date date,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'LEFT')),
  basic_salary_minor bigint NOT NULL DEFAULT 0 CHECK (basic_salary_minor >= 0),
  salary_payment_mode text NOT NULL DEFAULT 'CASH' CHECK (salary_payment_mode IN ('CASH', 'BANK_TRANSFER')),
  bank_name text NOT NULL DEFAULT '',
  bank_account text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS staff_members_tenant_code_uidx ON staff_members (tenant_id, lower(employee_code));
CREATE UNIQUE INDEX IF NOT EXISTS staff_members_tenant_user_uidx ON staff_members (tenant_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS staff_members_tenant_status_idx ON staff_members (tenant_id, status);

-- 2. Salary heads: allowances (EARNING) and withholdings (DEDUCTION) such as tax or EOBI.
CREATE TABLE IF NOT EXISTS salary_components (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('EARNING', 'DEDUCTION')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS salary_components_tenant_name_uidx ON salary_components (tenant_id, lower(name));

-- 3. Each staff member's fixed monthly amount per salary head.
CREATE TABLE IF NOT EXISTS staff_salary_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES staff_members(id) ON DELETE CASCADE,
  component_id uuid NOT NULL REFERENCES salary_components(id) ON DELETE RESTRICT,
  amount_minor bigint NOT NULL CHECK (amount_minor >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS staff_salary_items_uidx ON staff_salary_items (tenant_id, staff_id, component_id);

-- 4. Daily staff attendance.
CREATE TABLE IF NOT EXISTS staff_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES staff_members(id) ON DELETE CASCADE,
  attendance_date date NOT NULL,
  status text NOT NULL CHECK (status IN ('PRESENT', 'ABSENT', 'LATE', 'HALF_DAY', 'LEAVE')),
  remarks text NOT NULL DEFAULT '',
  marked_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS staff_attendance_uidx ON staff_attendance (tenant_id, staff_id, attendance_date);
CREATE INDEX IF NOT EXISTS staff_attendance_tenant_date_idx ON staff_attendance (tenant_id, attendance_date);

-- 5. Salary advances / loans, recovered in monthly instalments through payroll.
CREATE TABLE IF NOT EXISTS staff_advances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES staff_members(id) ON DELETE RESTRICT,
  issued_on date NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  monthly_installment_minor bigint NOT NULL CHECK (monthly_installment_minor > 0),
  recovered_minor bigint NOT NULL DEFAULT 0 CHECK (recovered_minor >= 0),
  payment_mode text NOT NULL CHECK (payment_mode IN ('CASH', 'BANK_TRANSFER')),
  notes text NOT NULL DEFAULT '',
  journal_entry_id uuid REFERENCES journal_entries(id) ON DELETE SET NULL,
  issued_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_advances_recovered_le_amount CHECK (recovered_minor <= amount_minor)
);
CREATE INDEX IF NOT EXISTS staff_advances_tenant_staff_idx ON staff_advances (tenant_id, staff_id);

-- 6. One payroll run per month.
CREATE TABLE IF NOT EXISTS payroll_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  period_key text NOT NULL CHECK (period_key ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'FINALIZED')),
  days_in_period integer NOT NULL CHECK (days_in_period BETWEEN 1 AND 31),
  deduct_absences boolean NOT NULL DEFAULT true,
  posting_date date NOT NULL,
  journal_entry_id uuid REFERENCES journal_entries(id) ON DELETE SET NULL,
  finalized_at timestamptz,
  finalized_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS payroll_runs_tenant_period_uidx ON payroll_runs (tenant_id, period_key);

-- 7. Payslips: a snapshot of each staff member's pay for the run.
CREATE TABLE IF NOT EXISTS payslips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  run_id uuid NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES staff_members(id) ON DELETE RESTRICT,
  employee_code text NOT NULL,
  staff_name text NOT NULL,
  designation text NOT NULL DEFAULT '',
  basic_minor bigint NOT NULL CHECK (basic_minor >= 0),
  allowances_minor bigint NOT NULL DEFAULT 0 CHECK (allowances_minor >= 0),
  unpaid_days numeric(4,1) NOT NULL DEFAULT 0 CHECK (unpaid_days >= 0),
  absence_deduction_minor bigint NOT NULL DEFAULT 0 CHECK (absence_deduction_minor >= 0),
  bonus_minor bigint NOT NULL DEFAULT 0 CHECK (bonus_minor >= 0),
  withholdings_minor bigint NOT NULL DEFAULT 0 CHECK (withholdings_minor >= 0),
  other_deduction_minor bigint NOT NULL DEFAULT 0 CHECK (other_deduction_minor >= 0),
  advance_recovery_minor bigint NOT NULL DEFAULT 0 CHECK (advance_recovery_minor >= 0),
  gross_minor bigint NOT NULL CHECK (gross_minor >= 0),
  net_minor bigint NOT NULL CHECK (net_minor >= 0),
  paid_minor bigint NOT NULL DEFAULT 0 CHECK (paid_minor >= 0),
  status text NOT NULL DEFAULT 'UNPAID' CHECK (status IN ('UNPAID', 'PARTIAL', 'PAID')),
  attendance jsonb NOT NULL DEFAULT '{}'::jsonb,
  lines jsonb NOT NULL DEFAULT '[]'::jsonb,
  advance_allocations jsonb NOT NULL DEFAULT '[]'::jsonb,
  remarks text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payslips_paid_le_net CHECK (paid_minor <= net_minor)
);
CREATE UNIQUE INDEX IF NOT EXISTS payslips_run_staff_uidx ON payslips (tenant_id, run_id, staff_id);
CREATE INDEX IF NOT EXISTS payslips_tenant_staff_idx ON payslips (tenant_id, staff_id);

-- 8. Salary disbursements against a payslip (partial payments allowed).
CREATE TABLE IF NOT EXISTS salary_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  payslip_id uuid NOT NULL REFERENCES payslips(id) ON DELETE RESTRICT,
  staff_id uuid NOT NULL REFERENCES staff_members(id) ON DELETE RESTRICT,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  payment_mode text NOT NULL CHECK (payment_mode IN ('CASH', 'BANK_TRANSFER')),
  reference_no text NOT NULL DEFAULT '',
  paid_on date NOT NULL,
  journal_entry_id uuid REFERENCES journal_entries(id) ON DELETE SET NULL,
  paid_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS salary_payments_tenant_payslip_idx ON salary_payments (tenant_id, payslip_id);

-- Tenant isolation on every new table
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'staff_members', 'salary_components', 'staff_salary_items', 'staff_attendance',
    'staff_advances', 'payroll_runs', 'payslips', 'salary_payments'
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

-- Payroll accounts for schools created before this release (new schools get them at signup).
-- accounts has FORCE RLS, so set the tenant context for each school in turn.
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN SELECT id FROM tenants LOOP
    PERFORM set_config('app.current_tenant', t.id::text, true);
    INSERT INTO accounts (tenant_id, code, name, type, is_system)
    VALUES
      (t.id, '1300', 'Staff Advances & Loans', 'ASSET', true),
      (t.id, '2020', 'Payroll Withholdings Payable', 'LIABILITY', true)
    ON CONFLICT (tenant_id, code) DO NOTHING;
  END LOOP;
  PERFORM set_config('app.current_tenant', '', true);
END $$;
