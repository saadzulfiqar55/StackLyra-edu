-- Migration 0015: Student 360° Portfolio — PTM Reports, Sports, Extracurricular Activities, Achievements & Conduct
-- Full PostgreSQL Row-Level Security (FORCE RLS) bound to `app.current_tenant`.

CREATE TABLE IF NOT EXISTS student_ptm_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  academic_year_id uuid REFERENCES academic_years(id) ON DELETE SET NULL,
  meeting_date date NOT NULL,
  term_label text NOT NULL DEFAULT '',
  attended_by text NOT NULL,
  teacher_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  teacher_name text NOT NULL DEFAULT '',
  academic_summary text NOT NULL DEFAULT '',
  strengths text NOT NULL DEFAULT '',
  areas_of_improvement text NOT NULL DEFAULT '',
  action_items text NOT NULL DEFAULT '',
  parent_feedback text NOT NULL DEFAULT '',
  follow_up_date date,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS student_ptm_reports_tenant_stu_date_idx
  ON student_ptm_reports (tenant_id, student_id, meeting_date DESC);

CREATE TABLE IF NOT EXISTS student_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  academic_year_id uuid REFERENCES academic_years(id) ON DELETE SET NULL,
  category text NOT NULL CHECK (category IN ('SPORTS', 'EXTRACURRICULAR', 'ACHIEVEMENT', 'CONDUCT')),
  title text NOT NULL,
  role_or_position text NOT NULL DEFAULT '',
  level text NOT NULL DEFAULT 'SCHOOL' CHECK (level IN ('CLASS', 'HOUSE', 'SCHOOL', 'DISTRICT', 'PROVINCIAL', 'NATIONAL')),
  performance_rating text NOT NULL DEFAULT '',
  activity_date date,
  season_or_term text NOT NULL DEFAULT '',
  coach_or_mentor text NOT NULL DEFAULT '',
  remarks text NOT NULL DEFAULT '',
  recorded_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS student_activities_tenant_stu_cat_idx
  ON student_activities (tenant_id, student_id, category);

CREATE INDEX IF NOT EXISTS student_activities_tenant_stu_date_idx
  ON student_activities (tenant_id, student_id, activity_date DESC);

-- Enable & Force Multi-Tenant Row-Level Security
ALTER TABLE student_ptm_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_ptm_reports FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON student_ptm_reports;
CREATE POLICY tenant_isolation_policy ON student_ptm_reports
  FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid);

ALTER TABLE student_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_activities FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON student_activities;
CREATE POLICY tenant_isolation_policy ON student_activities
  FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid);
