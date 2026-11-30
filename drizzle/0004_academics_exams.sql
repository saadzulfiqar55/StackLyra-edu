-- StackLyra Edu v0.6.0: Academics (subjects, study groups, class subjects) and
-- Exams & Results (terms, papers, marks, grading, result remarks).
-- Every table is tenant-scoped with FORCE ROW LEVEL SECURITY, like 0001.

-- 1. Subjects
CREATE TABLE IF NOT EXISTS subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  code text NOT NULL DEFAULT '',
  display_order integer NOT NULL DEFAULT 1,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS subjects_tenant_name_uidx ON subjects (tenant_id, lower(name));

-- 2. Study groups (e.g. Science / Arts / Computer streams within a class)
CREATE TABLE IF NOT EXISTS study_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS study_groups_tenant_class_name_uidx ON study_groups (tenant_id, class_id, lower(name));

ALTER TABLE enrollments
  ADD COLUMN IF NOT EXISTS study_group_id uuid REFERENCES study_groups(id) ON DELETE SET NULL;

-- 3. Subjects taught in a class (optionally only for one study group), with the teacher
CREATE TABLE IF NOT EXISTS class_subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  study_group_id uuid REFERENCES study_groups(id) ON DELETE CASCADE,
  teacher_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  display_order integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS class_subjects_uidx ON class_subjects
  (tenant_id, class_id, subject_id, COALESCE(study_group_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- 4. Exam terms (e.g. "First Term 2026", "Monthly Test - March")
CREATE TABLE IF NOT EXISTS exam_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  academic_year_id uuid NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  name text NOT NULL,
  start_date date,
  end_date date,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED')),
  marks_locked boolean NOT NULL DEFAULT false,
  display_order integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS exam_terms_tenant_year_name_uidx ON exam_terms (tenant_id, academic_year_id, lower(name));

-- 5. Exam papers: one per term x class x subject (x study group)
CREATE TABLE IF NOT EXISTS exam_papers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  term_id uuid NOT NULL REFERENCES exam_terms(id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  study_group_id uuid REFERENCES study_groups(id) ON DELETE CASCADE,
  total_marks numeric(6,2) NOT NULL CHECK (total_marks > 0),
  pass_marks numeric(6,2) NOT NULL CHECK (pass_marks >= 0),
  exam_date date,
  start_time text,
  end_time text,
  teacher_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  syllabus text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT exam_papers_pass_le_total CHECK (pass_marks <= total_marks)
);
CREATE UNIQUE INDEX IF NOT EXISTS exam_papers_uidx ON exam_papers
  (tenant_id, term_id, class_id, subject_id, COALESCE(study_group_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX IF NOT EXISTS exam_papers_teacher_idx ON exam_papers (tenant_id, teacher_user_id);

-- 6. Marks (one row per student per paper)
CREATE TABLE IF NOT EXISTS exam_marks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  paper_id uuid NOT NULL REFERENCES exam_papers(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  obtained_marks numeric(6,2) CHECK (obtained_marks IS NULL OR obtained_marks >= 0),
  is_absent boolean NOT NULL DEFAULT false,
  remarks text NOT NULL DEFAULT '',
  entered_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS exam_marks_paper_student_uidx ON exam_marks (tenant_id, paper_id, student_id);
CREATE INDEX IF NOT EXISTS exam_marks_student_idx ON exam_marks (tenant_id, student_id);

-- 7. Grading scale (per school; app falls back to a default scale when empty)
CREATE TABLE IF NOT EXISTS grade_bands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  label text NOT NULL,
  min_percent numeric(5,2) NOT NULL CHECK (min_percent >= 0 AND min_percent <= 100),
  remark text NOT NULL DEFAULT '',
  is_fail boolean NOT NULL DEFAULT false,
  display_order integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS grade_bands_tenant_label_uidx ON grade_bands (tenant_id, label);

-- 8. Result card remarks per student per term
CREATE TABLE IF NOT EXISTS exam_result_remarks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  term_id uuid NOT NULL REFERENCES exam_terms(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  teacher_remarks text NOT NULL DEFAULT '',
  principal_remarks text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS exam_result_remarks_uidx ON exam_result_remarks (tenant_id, term_id, student_id);

-- Tenant isolation on every new table
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'subjects', 'study_groups', 'class_subjects', 'exam_terms',
    'exam_papers', 'exam_marks', 'grade_bands', 'exam_result_remarks'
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
