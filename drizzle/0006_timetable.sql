-- StackLyra Edu v0.8.0: Timetable (versions, bell schedule, class slots with
-- teacher/room clash protection) and subject-wise (lecture) attendance.
-- Every table is tenant-scoped with FORCE ROW LEVEL SECURITY, like 0001.
-- Days of the week use ISO numbering: 1 = Monday ... 7 = Sunday.

-- 1. Timetables: a school can keep several (e.g. "Summer timing", "Winter timing");
--    exactly one is active at a time.
CREATE TABLE IF NOT EXISTS timetables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  working_days smallint[] NOT NULL DEFAULT '{1,2,3,4,5,6}',
  effective_from date,
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT timetables_days_valid CHECK (
    cardinality(working_days) BETWEEN 1 AND 7 AND working_days <@ '{1,2,3,4,5,6,7}'::smallint[]
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS timetables_tenant_name_uidx ON timetables (tenant_id, lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS timetables_tenant_active_uidx ON timetables (tenant_id) WHERE is_active;

-- 2. Bell schedule: periods and breaks. A period can run on only some days
--    (e.g. a Friday-only short schedule).
CREATE TABLE IF NOT EXISTS timetable_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  timetable_id uuid NOT NULL REFERENCES timetables(id) ON DELETE CASCADE,
  label text NOT NULL,
  kind text NOT NULL DEFAULT 'PERIOD' CHECK (kind IN ('PERIOD', 'BREAK')),
  start_time text NOT NULL CHECK (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time text NOT NULL CHECK (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  days smallint[] NOT NULL DEFAULT '{1,2,3,4,5,6}',
  sort_order integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT timetable_periods_time_order CHECK (start_time < end_time),
  CONSTRAINT timetable_periods_days_valid CHECK (
    cardinality(days) BETWEEN 1 AND 7 AND days <@ '{1,2,3,4,5,6,7}'::smallint[]
  )
);
CREATE INDEX IF NOT EXISTS timetable_periods_tenant_tt_idx ON timetable_periods (tenant_id, timetable_id);

-- 3. Slots: what a section (or one study group of it) has in a period on a day.
--    Unique indexes make double-booking impossible even under concurrent edits:
--    one entry per section per period, one class per teacher per period, one class per room.
CREATE TABLE IF NOT EXISTS timetable_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  timetable_id uuid NOT NULL REFERENCES timetables(id) ON DELETE CASCADE,
  period_id uuid NOT NULL REFERENCES timetable_periods(id) ON DELETE CASCADE,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  section_id uuid NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  study_group_id uuid REFERENCES study_groups(id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  teacher_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  room text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS timetable_slots_section_uidx ON timetable_slots
  (tenant_id, timetable_id, period_id, day_of_week, section_id,
   COALESCE(study_group_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE UNIQUE INDEX IF NOT EXISTS timetable_slots_teacher_uidx ON timetable_slots
  (tenant_id, timetable_id, period_id, day_of_week, teacher_user_id)
  WHERE teacher_user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS timetable_slots_room_uidx ON timetable_slots
  (tenant_id, timetable_id, period_id, day_of_week, lower(room))
  WHERE room <> '';
CREATE INDEX IF NOT EXISTS timetable_slots_tenant_section_idx ON timetable_slots (tenant_id, section_id);
CREATE INDEX IF NOT EXISTS timetable_slots_tenant_teacher_idx ON timetable_slots (tenant_id, teacher_user_id);

-- 4. Subject-wise (lecture) attendance: one roll call per section, period and date.
--    Period label/time and subject are snapshotted so history survives timetable edits.
CREATE TABLE IF NOT EXISTS lecture_attendance_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  attendance_date date NOT NULL,
  section_id uuid NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  study_group_id uuid REFERENCES study_groups(id) ON DELETE SET NULL,
  subject_id uuid NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  period_id uuid REFERENCES timetable_periods(id) ON DELETE SET NULL,
  period_label text NOT NULL DEFAULT '',
  start_time text NOT NULL DEFAULT '',
  teacher_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  taken_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS lecture_att_sessions_uidx ON lecture_attendance_sessions
  (tenant_id, section_id, attendance_date, period_id,
   COALESCE(study_group_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX IF NOT EXISTS lecture_att_sessions_tenant_date_idx ON lecture_attendance_sessions (tenant_id, attendance_date);

CREATE TABLE IF NOT EXISTS lecture_attendance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES lecture_attendance_sessions(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'PRESENT' CHECK (status IN ('PRESENT', 'ABSENT', 'LATE', 'EXCUSED')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS lecture_att_records_uidx ON lecture_attendance_records (tenant_id, session_id, student_id);
CREATE INDEX IF NOT EXISTS lecture_att_records_student_idx ON lecture_attendance_records (tenant_id, student_id);

-- Tenant isolation on every new table
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'timetables', 'timetable_periods', 'timetable_slots',
    'lecture_attendance_sessions', 'lecture_attendance_records'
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
