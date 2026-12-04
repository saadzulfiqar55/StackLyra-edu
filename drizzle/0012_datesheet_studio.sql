-- Migration 0012: Smart Date Sheet & Syllabus Studio (date_sheet_plans)
-- Persists automated exam & test-series schedules with per-subject syllabus plans,
-- holiday calendars, row edits, and print presets under strict tenant RLS.

CREATE TABLE IF NOT EXISTS date_sheet_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  academic_year_id uuid NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  class_id uuid REFERENCES classes(id) ON DELETE SET NULL,
  term_id uuid REFERENCES exam_terms(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 140),
  mode text NOT NULL DEFAULT 'EXAM' CHECK (mode IN ('EXAM', 'TEST_SERIES', 'AUTO_FILL')),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  rows jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS date_sheet_plans_tenant_year_idx
  ON date_sheet_plans (tenant_id, academic_year_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS date_sheet_plans_tenant_class_idx
  ON date_sheet_plans (tenant_id, class_id);

ALTER TABLE date_sheet_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE date_sheet_plans FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_policy ON date_sheet_plans;
CREATE POLICY tenant_isolation_policy ON date_sheet_plans
  FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid);
