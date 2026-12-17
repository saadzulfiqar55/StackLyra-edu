-- StackLyra Edu v0.9.7: Allow `stacklyra_app` read-only access to public plan catalog under RLS.
-- Migration 0018 enabled RLS on `public.plans` (blocking PostgREST `anon`/`authenticated`),
-- which caused tenant queries (`resolveTenantEntitlements`, `/api/tenant/billing`,
-- `/api/tenant/bootstrap`) running as `stacklyra_app` to see 0 plan rows and silently
-- fall back to STARTER limits. `plans` is a non-PII pricing catalog; `anon`/`authenticated`/
-- `PUBLIC` remain revoked, while `stacklyra_app` only holds SELECT privilege.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stacklyra_app') THEN
    DROP POLICY IF EXISTS tenant_read_plans ON public.plans;
    CREATE POLICY tenant_read_plans ON public.plans
      FOR SELECT TO stacklyra_app
      USING (true);
  END IF;
END
$$;
