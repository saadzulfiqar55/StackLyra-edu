-- Migration 0029: Normalize staff_applications RLS policy with NULLIF(..., '')
-- Consistent with 0005_staff_payroll.sql so empty string app.current_tenant never raises 22P02.

DROP POLICY IF EXISTS tenant_isolation_policy ON public.staff_applications;
CREATE POLICY tenant_isolation_policy ON public.staff_applications
  USING (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid);
