-- Migration 0016: Standard Admission & Campus Fee Heads
-- Backfills REGISTRATION, ANNUAL_DUES, and AC_CHARGES (and ensures ADMISSION & SECURITY)
-- for every existing tenant idempotently, mapped to proper COA revenue/liability accounts.

DO $$
DECLARE
  t record;
  adm_rev_acc uuid;
  misc_rev_acc uuid;
  deposit_acc uuid;
BEGIN
  FOR t IN SELECT id FROM tenants LOOP
    PERFORM set_config('app.current_tenant', t.id::text, true);

    INSERT INTO accounts (tenant_id, code, name, type, is_system)
    VALUES
      (t.id, '2030', 'Student Security Deposits', 'LIABILITY', true),
      (t.id, '4020', 'Admission Fee Revenue', 'REVENUE', true),
      (t.id, '4030', 'Examination & Misc Revenue', 'REVENUE', true)
    ON CONFLICT (tenant_id, code) DO NOTHING;

    SELECT id INTO adm_rev_acc FROM accounts WHERE tenant_id = t.id AND code = '4020';
    SELECT id INTO misc_rev_acc FROM accounts WHERE tenant_id = t.id AND code = '4030';
    SELECT id INTO deposit_acc FROM accounts WHERE tenant_id = t.id AND code = '2030';

    INSERT INTO fee_heads (tenant_id, code, name, revenue_account_id, is_recurring, default_amount_minor)
    VALUES
      (t.id, 'ADMISSION', 'Admission Fee', adm_rev_acc, false, 0),
      (t.id, 'REGISTRATION', 'Registration Fee', adm_rev_acc, false, 0),
      (t.id, 'ANNUAL_DUES', 'Annual Dues', misc_rev_acc, false, 0),
      (t.id, 'AC_CHARGES', 'AC Charges', misc_rev_acc, false, 0),
      (t.id, 'SECURITY', 'Security Deposit (refundable)', deposit_acc, false, 0)
    ON CONFLICT (tenant_id, code) DO NOTHING;
  END LOOP;
  PERFORM set_config('app.current_tenant', '', true);
END $$;
