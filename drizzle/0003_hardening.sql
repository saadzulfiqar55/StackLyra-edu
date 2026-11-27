-- StackLyra Edu v0.5.3: abuse limits, billing integrity, challan uniqueness,
-- and tenant-scoped read access to platform billing tables.

-- 1. Rate limiting (login, signup, slug checks). Platform-internal; never exposed to stacklyra_app.
CREATE TABLE IF NOT EXISTS rate_limit_buckets (
  key text PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  hits integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS rate_limit_buckets_window_idx ON rate_limit_buckets (window_start);

-- 2. Collision-free billing invoice numbers (replaces Math.random()).
CREATE SEQUENCE IF NOT EXISTS billing_invoice_no_seq START 1;

-- 3. A student can have at most one non-void challan per billing month.
--    Concurrent "generate challans" runs now fail cleanly instead of double-billing.
CREATE UNIQUE INDEX IF NOT EXISTS fee_challans_active_month_uidx
  ON fee_challans (tenant_id, student_id, billing_month)
  WHERE status <> 'VOID';

-- 4. Tenant code (SET LOCAL ROLE stacklyra_app) may only read its own billing rows.
--    Grants are applied by scripts/db-migrate.ts; these policies scope the reads.
--    Not FORCEd: the migration/platform owner role keeps full access.
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_entitlement_overrides ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_read_own_subscription ON subscriptions;
CREATE POLICY tenant_read_own_subscription ON subscriptions
  FOR SELECT TO stacklyra_app
  USING (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid);

DROP POLICY IF EXISTS tenant_read_own_invoices ON billing_invoices;
CREATE POLICY tenant_read_own_invoices ON billing_invoices
  FOR SELECT TO stacklyra_app
  USING (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid);

DROP POLICY IF EXISTS tenant_read_own_overrides ON tenant_entitlement_overrides;
CREATE POLICY tenant_read_own_overrides ON tenant_entitlement_overrides
  FOR SELECT TO stacklyra_app
  USING (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid);
