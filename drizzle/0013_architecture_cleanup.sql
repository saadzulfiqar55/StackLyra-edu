-- Migration 0013: Core Architecture Cleanup
-- Drops the unused, stale `platform_tenant_usage_summary()` SQL function
-- (superseded by direct platform queries and `staff_members`-based staff quotas).

DROP FUNCTION IF EXISTS platform_tenant_usage_summary();
