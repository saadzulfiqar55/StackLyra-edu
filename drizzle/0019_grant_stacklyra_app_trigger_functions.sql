-- StackLyra Edu v0.9.5: Grant EXECUTE on ledger trigger functions to `stacklyra_app`
-- Migration 0018 revoked EXECUTE on all public functions from PUBLIC (blocking anon/authenticated).
-- `stacklyra_app` needs EXECUTE on the 4 ledger trigger functions while remaining
-- denied on SECURITY DEFINER platform functions (`platform_tenant_usage_summary`,
-- `purge_expired_idempotency_keys`).

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stacklyra_app') THEN
    GRANT EXECUTE ON FUNCTION public.ledger_purge_allowed() TO stacklyra_app;
    GRANT EXECUTE ON FUNCTION public.assert_balanced_journal_entry() TO stacklyra_app;
    GRANT EXECUTE ON FUNCTION public.forbid_journal_line_mutation() TO stacklyra_app;
    GRANT EXECUTE ON FUNCTION public.guard_journal_entry_mutation() TO stacklyra_app;
  END IF;
END
$$;
