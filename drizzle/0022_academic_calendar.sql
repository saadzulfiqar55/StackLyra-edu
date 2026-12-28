-- StackLyra Edu: Academic Calendar (National Holidays, Festivals, Vacations, Events + Public Calendar Route)
-- Tenant-scoped with FORCE ROW LEVEL SECURITY matching all other school tables.

CREATE TABLE IF NOT EXISTS public.academic_calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  academic_year_id uuid REFERENCES public.academic_years(id) ON DELETE SET NULL,
  title text NOT NULL,
  category text NOT NULL CHECK (
    category IN ('NATIONAL_HOLIDAY', 'FESTIVAL', 'VACATION', 'SCHOOL_EVENT', 'PTM', 'EXAM_NOTE')
  ),
  start_date date NOT NULL,
  end_date date NOT NULL,
  is_day_off boolean NOT NULL DEFAULT true,
  description text NOT NULL DEFAULT '',
  is_public boolean NOT NULL DEFAULT true,
  created_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT academic_calendar_events_date_order CHECK (end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS academic_calendar_events_tenant_dates_idx
  ON public.academic_calendar_events (tenant_id, start_date, end_date);

CREATE INDEX IF NOT EXISTS academic_calendar_events_tenant_year_idx
  ON public.academic_calendar_events (tenant_id, academic_year_id, start_date);

ALTER TABLE public.academic_calendar_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_calendar_events FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_policy ON public.academic_calendar_events;
CREATE POLICY tenant_isolation_policy ON public.academic_calendar_events
  FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid);

ALTER TABLE public.school_preferences
  ADD COLUMN IF NOT EXISTS public_calendar_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS public_calendar_note text NOT NULL DEFAULT '';
