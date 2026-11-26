-- StackLyra Edu v0.5.0 — Row-Level Security, Double-Entry Ledger Triggers & Platform Usage Summary

DO $$
DECLARE
  tbl text;
  tenant_tables text[] := ARRAY[
    'campuses',
    'users',
    'invitations',
    'idempotency_keys',
    'document_sequences',
    'tenant_audit_logs',
    'academic_years',
    'classes',
    'sections',
    'guardians',
    'students',
    'student_guardians',
    'enrollments',
    'accounts',
    'fiscal_periods',
    'fee_heads',
    'class_fee_structures',
    'student_fee_discounts',
    'fee_challans',
    'fee_challan_lines',
    'fee_payments',
    'journal_entries',
    'journal_lines',
    'attendance_sessions',
    'attendance_records'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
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

-- Enforce positive single-sided journal lines at the row level
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_journal_lines_single_sided_positive'
  ) THEN
    ALTER TABLE journal_lines
      ADD CONSTRAINT chk_journal_lines_single_sided_positive
      CHECK (
        debit_minor >= 0
        AND credit_minor >= 0
        AND (debit_minor > 0 OR credit_minor > 0)
        AND NOT (debit_minor > 0 AND credit_minor > 0)
      );
  END IF;
END $$;

-- Deferred constraint trigger enforcing SUM(debit_minor) = SUM(credit_minor) at COMMIT
CREATE OR REPLACE FUNCTION assert_balanced_journal_entry() RETURNS trigger AS $$
DECLARE
  v_entry_id uuid := COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);
  v_debit bigint;
  v_credit bigint;
BEGIN
  SELECT COALESCE(SUM(debit_minor), 0), COALESCE(SUM(credit_minor), 0)
    INTO v_debit, v_credit
    FROM journal_lines
   WHERE journal_entry_id = v_entry_id;

  IF v_debit <> v_credit OR v_debit = 0 THEN
    RAISE EXCEPTION 'Unbalanced journal entry %: debits=% credits=%', v_entry_id, v_debit, v_credit;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_journal_lines_balanced ON journal_lines;
CREATE CONSTRAINT TRIGGER trg_journal_lines_balanced
  AFTER INSERT OR UPDATE OR DELETE ON journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_balanced_journal_entry();

-- Read-only SECURITY DEFINER summary function for Platform Control Plane (Saad)
-- Exposes aggregate counts ONLY — never leaks student, guardian, or financial PII.
CREATE OR REPLACE FUNCTION platform_tenant_usage_summary()
RETURNS TABLE (
  tenant_id uuid,
  active_students bigint,
  total_staff bigint,
  total_campuses bigint
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    t.id AS tenant_id,
    (SELECT COUNT(*) FROM students s WHERE s.tenant_id = t.id AND s.status = 'ACTIVE')::bigint AS active_students,
    (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id AND u.role <> 'PARENT' AND u.is_active = true)::bigint AS total_staff,
    (SELECT COUNT(*) FROM campuses c WHERE c.tenant_id = t.id AND c.is_active = true)::bigint AS total_campuses
  FROM tenants t;
$$;
