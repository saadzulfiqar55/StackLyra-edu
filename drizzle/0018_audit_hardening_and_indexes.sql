-- StackLyra Edu v0.9.5: Complete Audit Hardening & Composite Performance Indexes
--
-- 1. Enable RLS on all platform control-plane tables and revoke PUBLIC/anon/authenticated
--    grants in `public` so Supabase PostgREST / Data API cannot read or write them.
-- 2. Harden `platform_tenant_usage_summary()` with explicit `pg_catalog, public, pg_temp`
--    search_path, aggregated LEFT JOINs (eliminating 3xN correlated subqueries), and
--    explicit REVOKE EXECUTE inside the migration.
-- 3. Add `purge_expired_idempotency_keys()` SECURITY DEFINER helper + created_at index
--    so daily maintenance works reliably under FORCE RLS.
-- 4. Add 12 missing composite indexes for high-scale queries (5,000+ students / 50k+ rows).
-- 5. Widen `student_fee_discounts.value` to bigint, add raster-only CHECK on
--    `students.photo_url`, and pin `search_path` on ledger trigger functions.

-- ============================================================================
-- 1. Platform Control-Plane Table RLS & PostgREST Lockdown (C-01)
-- ============================================================================
ALTER TABLE IF EXISTS public.platform_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.tenant_entitlement_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.billing_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.billing_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.platform_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.revoked_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public._stacklyra_migrations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC;

DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', r);
    END IF;
  END LOOP;
END
$$;

-- ============================================================================
-- 2. Hardened + Aggregated `platform_tenant_usage_summary()` (H-04)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.platform_tenant_usage_summary()
RETURNS TABLE (
  tenant_id uuid,
  active_students bigint,
  total_staff bigint,
  total_campuses bigint
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT
    t.id AS tenant_id,
    COALESCE(s.cnt, 0)::bigint AS active_students,
    COALESCE(st.cnt, 0)::bigint AS total_staff,
    COALESCE(c.cnt, 0)::bigint AS total_campuses
  FROM public.tenants t
  LEFT JOIN (
    SELECT tenant_id, COUNT(*)::bigint AS cnt
    FROM public.students
    WHERE status = 'ACTIVE'
    GROUP BY tenant_id
  ) s ON s.tenant_id = t.id
  LEFT JOIN (
    SELECT tenant_id, COUNT(*)::bigint AS cnt
    FROM public.staff_members
    WHERE status = 'ACTIVE'
    GROUP BY tenant_id
  ) st ON st.tenant_id = t.id
  LEFT JOIN (
    SELECT tenant_id, COUNT(*)::bigint AS cnt
    FROM public.campuses
    WHERE is_active = true
    GROUP BY tenant_id
  ) c ON c.tenant_id = t.id;
$$;

REVOKE ALL ON FUNCTION public.platform_tenant_usage_summary() FROM PUBLIC;
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['stacklyra_app', 'anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.platform_tenant_usage_summary() FROM %I', r);
    END IF;
  END LOOP;
END
$$;

-- ============================================================================
-- 3. `idempotency_keys` Maintenance Function & Index (H-17)
-- ============================================================================
CREATE INDEX IF NOT EXISTS idempotency_keys_created_idx
  ON public.idempotency_keys (created_at);

CREATE OR REPLACE FUNCTION public.purge_expired_idempotency_keys(retention_days integer DEFAULT 30)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  deleted_count integer := 0;
BEGIN
  DELETE FROM public.idempotency_keys
   WHERE created_at < now() - make_interval(days => GREATEST(1, retention_days));
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_expired_idempotency_keys(integer) FROM PUBLIC;
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['stacklyra_app', 'anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.purge_expired_idempotency_keys(integer) FROM %I', r);
    END IF;
  END LOOP;
END
$$;

-- ============================================================================
-- 4. Missing Composite Performance Indexes (M-11)
-- ============================================================================
CREATE INDEX IF NOT EXISTS journal_entries_tenant_created_idx
  ON public.journal_entries (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS journal_entries_tenant_source_idx
  ON public.journal_entries (tenant_id, source_type, source_id)
  WHERE source_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS fee_challans_tenant_created_idx
  ON public.fee_challans (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS fee_challans_tenant_open_due_idx
  ON public.fee_challans (tenant_id, status, due_date)
  WHERE status IN ('UNPAID', 'PARTIAL');

CREATE INDEX IF NOT EXISTS fee_payments_tenant_collected_idx
  ON public.fee_payments (tenant_id, collected_at DESC);

CREATE INDEX IF NOT EXISTS fee_payments_tenant_student_idx
  ON public.fee_payments (tenant_id, student_id);

CREATE INDEX IF NOT EXISTS enrollments_tenant_student_idx
  ON public.enrollments (tenant_id, student_id);

CREATE INDEX IF NOT EXISTS enrollments_tenant_year_class_idx
  ON public.enrollments (tenant_id, academic_year_id, class_id);

CREATE INDEX IF NOT EXISTS admission_inquiries_tenant_created_idx
  ON public.admission_inquiries (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS admission_inquiries_tenant_phone10_idx
  ON public.admission_inquiries (
    tenant_id,
    right(regexp_replace(guardian_phone, '[^0-9]', '', 'g'), 10)
  );

CREATE INDEX IF NOT EXISTS lecture_att_sessions_tenant_sec_date_idx
  ON public.lecture_attendance_sessions (tenant_id, section_id, attendance_date);

CREATE INDEX IF NOT EXISTS billing_invoices_status_created_idx
  ON public.billing_invoices (status, created_at DESC);

CREATE INDEX IF NOT EXISTS certificates_issued_tenant_issued_idx
  ON public.certificates_issued (tenant_id, issued_at DESC);

CREATE INDEX IF NOT EXISTS students_tenant_created_idx
  ON public.students (tenant_id, created_at DESC);

-- ============================================================================
-- 5. Schema Integrity & Ledger Trigger `search_path` Pinning (M-20, L-05)
-- ============================================================================
ALTER TABLE public.student_fee_discounts
  ALTER COLUMN value TYPE bigint;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'students_photo_url_chk'
  ) THEN
    ALTER TABLE public.students
      ADD CONSTRAINT students_photo_url_chk
      CHECK (
        photo_url IS NULL
        OR photo_url = ''
        OR (
          length(photo_url) <= 420000
          AND photo_url ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'
        )
      ) NOT VALID;
  END IF;
END
$$;

ALTER FUNCTION public.ledger_purge_allowed()
  SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.forbid_journal_line_mutation()
  SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.guard_journal_entry_mutation()
  SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.assert_balanced_journal_entry()
  SET search_path = pg_catalog, public, pg_temp;
