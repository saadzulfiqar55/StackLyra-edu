-- Migration 0014: Restore & Align `platform_tenant_usage_summary()`
-- Restores the SECURITY DEFINER zero-PII aggregate function used by PlatformService.getOverview()
-- and aligns `total_staff` with `staff_members` (status = 'ACTIVE') to match `assertStaffQuota()`.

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
    (SELECT COUNT(*) FROM staff_members sm WHERE sm.tenant_id = t.id AND sm.status = 'ACTIVE')::bigint AS total_staff,
    (SELECT COUNT(*) FROM campuses c WHERE c.tenant_id = t.id AND c.is_active = true)::bigint AS total_campuses
  FROM tenants t;
$$;
