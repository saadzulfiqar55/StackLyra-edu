-- Migration 0030: HR Composite Indexes & Platform Usage Summary Sync
-- 1. Align platform_tenant_usage_summary() active_staff with assertStaffQuota (only APPROVED + ACTIVE staff)
-- 2. Add composite indexes matching HR pendingCounts, payroll run & advance queries

CREATE INDEX IF NOT EXISTS staff_advances_tenant_approval_staff_idx
  ON staff_advances (tenant_id, approval_status, staff_id);

CREATE INDEX IF NOT EXISTS payroll_runs_tenant_status_idx
  ON payroll_runs (tenant_id, status);

CREATE INDEX IF NOT EXISTS staff_applications_tenant_created_idx
  ON staff_applications (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS staff_members_tenant_status_approval_idx
  ON staff_members (tenant_id, status, approval_status);

CREATE OR REPLACE FUNCTION public.platform_tenant_usage_summary()
RETURNS TABLE (
  tenant_id uuid,
  active_students bigint,
  total_staff bigint,
  total_campuses bigint
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    t.id AS tenant_id,
    COALESCE(st.cnt, 0)::bigint AS active_students,
    COALESCE(sm.cnt, 0)::bigint AS total_staff,
    COALESCE(c.cnt, 0)::bigint AS total_campuses
  FROM public.tenants t
  LEFT JOIN (
    SELECT tenant_id, count(*)::bigint AS cnt
    FROM public.students
    WHERE status = 'ACTIVE'
    GROUP BY tenant_id
  ) st ON st.tenant_id = t.id
  LEFT JOIN (
    SELECT tenant_id, count(*)::bigint AS cnt
    FROM public.staff_members
    WHERE status = 'ACTIVE' AND approval_status = 'APPROVED'
    GROUP BY tenant_id
  ) sm ON sm.tenant_id = t.id
  LEFT JOIN (
    SELECT tenant_id, count(*)::bigint AS cnt
    FROM public.campuses
    WHERE is_active = true
    GROUP BY tenant_id
  ) c ON c.tenant_id = t.id;
$$;

REVOKE ALL ON FUNCTION public.platform_tenant_usage_summary() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stacklyra_app') THEN
    REVOKE ALL ON FUNCTION public.platform_tenant_usage_summary() FROM stacklyra_app;
  END IF;
END $$;
