# StackLyra Edu v0.5.1: Production Readiness Audit

**Date:** 2026-11-27 · **Scope:** the whole repo at `4adcc31` (122 files: Next.js 16 App Router, Drizzle, PostgreSQL RLS, Supabase pooler)
**Verdict:** **Not production-ready.** The architecture is sound. There is a real RLS boundary, money is stored as integer minor units, a DB trigger enforces double entry, and every request re-checks the session against the DB. But there are **6 blockers**: privilege escalation, parent/teacher data overexposure, money race conditions, ledger/challan desync, a TLS bypass, and fake secrets. Expect roughly 2–3 focused weeks to clear P0 + P1.

> **Update 2026-11-27:** fixes for P0-1 to P0-6 are in the working tree, not yet committed. They typecheck and build. The DB connection now uses verified TLS with the Supabase Root 2021 CA (`certs/supabase-ca.crt`). Migration `0002_ledger_immutability.sql` has been applied. `verify-rls` passes 5/5, and a throwaway end-to-end test passed 15/15: concurrent same-key and cross-cashier payments, payment reversal, the reversal guards, the append-only ledger triggers, and deleting a tenant that has ledger history. That last result means P1-10's deletion concern did not reproduce. Still open from the P0 list: teacher-to-section scoping (there's no UI for assigning teachers yet) and the parent portal (parents are blocked for now).

> **Update 2 (second pass, after cross-checking the Antigravity audit):** the following are now fixed in the working tree, and migration `0003_hardening.sql` is applied:
> - **Offline payment queue:** keeps 4xx failures and shows them instead of dropping them, replays only the signed-in user's own items, and logout wipes the cached school data.
> - **Logins:** per-IP and per-account rate limits with lockout, async scrypt, and identical errors and timing for unknown schools or users.
> - **Public signup:** closed unless `PUBLIC_SIGNUP_ENABLED=true`, and rate-limited when open.
> - **Bank-transfer (IBFT) invoices:** strict state transitions under row locks, numbers from a sequence, and paid periods extended from the current end date. Stripe/Paddle proformas are refused until a real integration exists.
> - **Platform actions:** destructive or money-related actions require `PLATFORM_SUPER_ADMIN`.
> - **Errors:** generic 500s with a reference ID, and Postgres conflicts mapped to friendly 409s.
> - **Challans:** a partial unique index stops a student being billed twice for the same month, and FIXED discounts are applied once per challan.
> - **Database:** the connection pool is limited to 3 per instance on Vercel. `stacklyra_app` has no access to platform tables and only RLS-scoped reads of billing tables.
> - **Subscriptions:** a daily Vercel Cron job (`/api/cron/subscriptions`) moves lapsed ACTIVE schools to PAST_DUE and expired grace periods to SUSPENDED.
>
> A DB test passed 20/20, and `verify-rls` passed 5/5.

Severity: **P0** = must fix before any real school uses it · **P1** = before paid launch · **P2** = hardening / scale.

---

## What's good (keep it)

- `withTenantDb()` ([tenant-db.ts](../src/core/db/tenant-db.ts)): `set_config(..., true)` + `SET LOCAL ROLE stacklyra_app` is pooler-safe. It uses `FORCE ROW LEVEL SECURITY` and a UUID check, and `scripts/verify-rls.ts` proves isolation.
- The session is re-validated against `users.is_active` and `role` on **every** request ([session.ts](../src/core/auth/session.ts)). Deactivation and role changes take effect immediately, even with stateless JWTs.
- Money is stored in paisa as `bigint`, `assertBalancedJournal` runs in the app, and a **deferred constraint trigger** checks balance in the DB.
- Passwords use scrypt with a per-user salt and constant-time compare. Webhook HMACs use `timingSafeEqual` and dedupe on event ID.
- The module layering is clean: routes → services → `tx`. Zod validates every input, and suspended tenants are read-only.

---

## P0: Blockers

### P0-1 Privilege escalation: a PRINCIPAL can become TENANT_OWNER or take over the owner
[users/[id]/route.ts:131,165-169](../src/app/api/tenant/users/[id]/route.ts)
`PRINCIPAL` has `users:manage`. PATCH accepts `role: "TENANT_OWNER"` on **any** user, including the principal themself. It can also reset the **owner's password** and set `isActive:false` on the last owner; the last-owner guard exists only in DELETE.
**Fix:** an actor may only assign roles strictly below their own. Only an owner may edit another owner. Forbid self role changes. Apply the last-active-owner guard to PATCH (role and isActive). Require the current password for self-changes.

### P0-2 PARENT and TEACHER roles see the entire school
[permissions.ts:70-79](../src/core/auth/permissions.ts), [bootstrap/route.ts:301,303](../src/app/api/tenant/bootstrap/route.ts)
`PARENT` holds `sis:students:view`, `fees:challan:view` and `attendance:view` with **no row scoping**. `/api/tenant/bootstrap` sends every role the full directory (all students, plus all challans and payments when the role has `fees:challan:view`). A parent login exposes every child's data, including guardian CNIC and phone numbers. Teachers can also mark attendance for any section. `guardians.portalUserId` exists but nothing uses it.
**Fix:** add an authorization scope layer (`own children` / `assigned sections` / `campus`). Until the parent portal is built properly, block `PARENT` from the API entirely. Split `bootstrap` into per-module endpoints that each apply that scope. Consider row-level policies keyed on `app.current_actor`.

### P0-3 Fee payment race: double collection and lost updates
[fees.service.ts:493-601](../src/modules/fees/fees.service.ts)
The challan is read without a lock. Two cashiers, or a retry without an idempotency key, both pass `amount <= balance`. Both post journals, and the second `UPDATE` writes a `paidMinor` computed from the stale read. Result: two receipts, two ledger entries, and a challan that shows only one. The idempotency check has the same race: two lookups miss, and `onConflictDoNothing` silently swallows the second insert.
**Fix:** `SELECT … FOR UPDATE` the challan. Update atomically (`SET paid_minor = paid_minor + $1 … WHERE balance_minor >= $1 RETURNING`). Insert the idempotency key **first**, as a claim with a unique constraint, and treat a conflict as a replay. Make the key required for POS writes.

### P0-4 The ledger and sub-ledgers can be desynchronised through the API
[ledger/route.ts](../src/app/api/tenant/ledger/route.ts), [accounting.service.ts:142-210](../src/modules/accounting/accounting.service.ts)
- `REVERSE` accepts **any** entry: a challan's issue journal (the challan stays UNPAID), a payment journal (the challan stays PAID while the cash disappears), or a reversal entry (reversal chains are possible because `isReversed` is never set on the REV row).
- There is no row lock, so a concurrent double reversal is possible.
- There is **no fee-payment reversal/refund flow** at all, so cashier mistakes can't be corrected without a manual journal that desyncs again.
- Manual journal `accountId` values aren't checked to belong to the tenant or to be active. FKs ignore RLS, so another tenant's account UUID is accepted.
**Fix:** allow `REVERSE` only for `MANUAL_VOUCHER`. Route challan and payment reversals through `FeesService` so the sub-ledger is updated in the same transaction. Use `FOR UPDATE` and forbid reversing `FEE_REVERSAL` entries. Validate that accounts belong to the tenant and are active. Make posted `journal_lines` and `journal_entries` immutable with a DB trigger (block UPDATE/DELETE except the `is_reversed` flag).

### P0-5 Postgres TLS certificate verification is disabled
[db/index.ts:34-36](../src/db/index.ts): `ssl: { rejectUnauthorized: false }` accepts any certificate, so a man-in-the-middle on the DB link gets every school's data and the superuser credentials.
**Fix:** pin the Supabase CA (`ssl: { ca: process.env.DATABASE_CA_CERT }`) or use `sslmode=verify-full`.

### P0-6 Secrets fail open
- [jwt.ts:13-30](../src/core/auth/jwt.ts): if `JWT_SECRET` is missing in prod, it generates a **per-process random key**. With multiple instances or serverless, every request on another instance logs the user out (silent breakage). In dev it falls back to a hard-coded key.
- [db-migrate.ts:189-202](../scripts/db-migrate.ts): if `PLATFORM_ADMIN_PASSWORD` is unset, the super admin gets `ChangeMeSaad!2026`, a password committed to git. Every migration also **resets** the admin password (`ON CONFLICT DO UPDATE password_hash`).
- `.env.example` ships a usable-looking `JWT_SECRET`.
**Fix:** crash at boot if `JWT_SECRET` is missing or under 32 bytes (validate all env with Zod in one `env.ts`). Refuse to seed the admin without an explicit password, and never overwrite an existing hash. Remove the example secret value.

---

## P1: Before paid launch

### Auth & sessions
1. **No brute-force protection.** The tenant and platform login routes, `provision`, and `check-slug` have no rate limit, lockout or CAPTCHA. Add per-IP and per-account limits (Upstash/Redis or a Postgres table) and exponential lockout.
2. **No platform RBAC.** `PLATFORM_SUPPORT` can delete tenants, approve invoices and set overrides ([platform routes](../src/app/api/platform)). Gate destructive actions on `PLATFORM_SUPER_ADMIN`, and require MFA for the control plane.
3. **No revocation.** Logout only deletes the cookie, and the token stays valid for 8–12h. `sid` is generated but never stored. Keep a `sessions` table (or a `token_version` on users) and check it in `tryResolve*Session`. Bump it on password change.
4. **User enumeration by timing.** scrypt runs only when the user exists ([tenant/login:73](../src/app/api/auth/tenant/login/route.ts)). Verify against a dummy hash when the user is missing.
5. **CSRF.** The cookies are `SameSite=Lax`, and all tenants share one registrable domain (`*.edu.stacklyra.com` = same-site). Check `Origin`/`Sec-Fetch-Site` on state-changing routes in middleware.
6. Password policy is inconsistent: bulk users accept 6 characters, other paths require 8 ([users/bulk:25](../src/app/api/tenant/users/bulk/route.ts)). There is no password-reset or email-verification flow, and `invitations` is unused.

### Tenancy & data model
7. **Cross-tenant foreign keys.** RLS `WITH CHECK` validates only the row's own `tenant_id`, and FK checks bypass RLS. Any endpoint taking an ID it doesn't verify can attach rows to another tenant's UUIDs: `studentId` in discounts and attendance, `feeHeadId` in structures, `accountId` in manual journals. Fix it at the schema level with **composite FKs** `(tenant_id, id)` on every tenant table. That makes this impossible by construction.
8. **The runtime role can read platform tables.** `GRANT … ON ALL TABLES` gives `stacklyra_app` full access to `platform_users` (password hashes), `tenants`, `subscriptions`, `billing_invoices` and `tenant_entitlement_overrides`, none of which have RLS ([db-migrate.ts:85-90](../scripts/db-migrate.ts)). Revoke these, and expose only what tenants need through views or SECURITY DEFINER functions.
9. **Two DB-access paths.** The billing routes ([tenant/billing](../src/app/api/tenant/billing/route.ts)), the webhooks and the platform service use the superuser pool directly, so they rely only on hand-written `WHERE tenant_id`. Run the app under a **non-owner login role** and keep owner credentials for migrations only. Today one forgotten `withTenantDb` means a full bypass.
10. **Tenant deletion likely fails** for any tenant with ledger activity. The cascade deletes `journal_lines`, the deferred balance trigger then sees debit = 0 and raises, and the `ON DELETE restrict` FKs (`fee_challans.student_id`, …) can also abort the cascade. Hard delete is also wrong for a school's financial records. Implement soft delete plus a retention-based purge job, and test it.
11. `deleteStudent` hard-deletes VOID challans whose journal entries remain, which breaks the audit trail. Prefer soft delete (`status=WITHDRAWN`) for anything with history.

### Billing / SaaS
12. **IBFT invoice state machine is unenforced.** A tenant can re-`SUBMIT_IBFT` a PAID or FAILED invoice. An admin can approve any status, repeatedly, and an approval *restarts* the period from now instead of extending it ([platform.service.ts:257-346](../src/modules/platform/platform.service.ts)). Enforce the allowed transitions (`PROFORMA_PENDING→SUBMITTED→PAID|FAILED`), lock the row, and extend from `max(now, currentPeriodEnd)`.
13. Webhooks: `INVOICE_PAID` always grants 30 days, even on annual plans. Neither the amount nor the plan is checked. There is no timestamp tolerance (replay window). `tenantId` from metadata is not validated as a UUID or as an existing tenant. Signature failures return **500**, so the provider retries forever; return 400.
14. Invoice numbers are `Math.random()` six-digit values, which collide and then throw a 500 on the unique index. Use `nextDocumentNumber`.
15. **Nothing expires subscriptions.** `TRIALING → PAST_DUE → SUSPENDED` relies only on `graceEndsAt` checked at write time. `ACTIVE` tenants whose `currentPeriodEnd` has passed stay active forever. Add a scheduled job (pg_cron or Vercel Cron) for expiry and dunning.
16. `maxStaff` is never enforced (there is no `assertStaffQuota`). The student and campus quota checks race (count-then-insert). Section `capacity` is never enforced.
17. Custom domains: `customDomainVerifiedAt` is never set anywhere, and the domain isn't lowercased or validated. The feature is half-built, so either ship the verification flow (TXT record) or hide it.
18. Self-serve `provision` has no CAPTCHA, email verification or rate limit, so anyone can script thousands of tenants.

### Fees / accounting correctness
19. A **FIXED discount with `feeHeadId = null` is applied to every line** of the challan ([fees.service.ts:331-338](../src/modules/fees/fees.service.ts)), so a 1,000 discount becomes 3,000 on a three-line challan. `validFrom`/`validTo` are ignored.
20. **Concurrent challan generation creates duplicates.** There is no unique index on `(tenant_id, student_id, billing_month) WHERE status <> 'VOID'`. Add that partial unique index.
21. **Time zones.** Every "today" uses `toISOString()` (UTC), while tenants are `Asia/Karachi` (UTC+5). Payments, challans and attendance made between 00:00 and 05:00 PKT land on the previous day and possibly the previous fiscal period. Derive dates from `tenant.timezone`.
22. An accountant can **re-open** locked periods freely ([fiscal-periods/route.ts](../src/app/api/tenant/fiscal-periods/route.ts)). Restrict reopening to the owner, require a reason, and enforce the lock in the DB (a trigger on `journal_entries` checking `fiscal_periods.is_locked`).
23. Domain failures are thrown as plain `Error`s and string-matched (`"Fiscal Period Locked:"`), so unbalanced-journal errors return 500. Use `DomainError` throughout.
24. Late fees (`lateFeeMinor`, `lateFeePerDayMinor`) are modelled but never computed.

### Privacy / client
25. **The full school dataset is persisted in the browser and never cleared.** The bootstrap snapshot (students, guardian CNIC and phones, fees, staff list) goes to IndexedDB and localStorage ([EduWorkspaceShell.tsx:104-114](../src/components/shell/EduWorkspaceShell.tsx)), and logout doesn't wipe it. On shared school PCs this is a data leak. Clear it on logout and on user switch, keep the cache to the minimum, and set an expiry.
26. `toApiErrorResponse` returns raw `err.message` on 500s, which can include Postgres errors with table and constraint names. Return a generic message plus a request ID, and log the details server-side.
27. Security headers are missing: there is no **CSP** and no **HSTS**. `X-Frame-Options` is set but `frame-ancestors` is not. Add these in middleware or `next.config` headers.
28. `ibftReceiptUrl` is free text with no scheme validation. If it's ever rendered as a link in the admin UI, `javascript:` URLs are possible. Validate with `z.string().url()` and an https-only check.

---

## P2: Scale, operations, maintainability

- **No tests and no CI.** There are no unit or integration tests and no lint configuration; the only check is the `verify-rls.ts` script. Minimum before launch: integration tests against a real Postgres (Testcontainers) for RLS, payments under concurrency, reversals and role matrix enforcement, plus GitHub Actions running `typecheck`, lint, tests and `verify-rls`. `tsc --noEmit` passes today.
- **Bootstrap does not scale.** One request loads every class, section and student, 250 challans, 200 payments, `attendanceRecords.limit(500)` (unfiltered: not today's records, a bug) and all plans. A 1,200-student school will be slow. Use paginated per-module endpoints with server-side filtering.
- Bulk import runs about 6 sequential queries per row inside a single transaction (500 rows ≈ 3k round trips to the pooler). Batch the inserts. Attendance also inserts row by row.
- Pool `max: 10` per instance × serverless instances can exhaust Supabase pooler limits. Size it deliberately and set a statement timeout (`SET LOCAL statement_timeout`) in `withTenantDb`.
- **Observability.** There's only `console.error`: no structured logs, request IDs, error tracking (Sentry), metrics or health endpoint.
- **Backups and DR.** Document PITR, restore drills and a per-tenant export, which schools will ask for. The data includes minors' records (B-Form numbers), so write a data-retention and privacy policy.
- **Migrations.** The custom runner only goes forward, has no checksums or lock (two deploys can race), and runs `GRANT … ON ALL TABLES` only at the end, so tables created later need a re-run. Use `ALTER DEFAULT PRIVILEGES` and an advisory lock.
- `middleware.ts` trusts `x-forwarded-host`. That's OK behind Vercel or a proxy that overwrites it, but document the requirement. Impact is limited because the JWT `tenantId` is authoritative.
- `updatedAt` columns are set manually; add a trigger. Guardians are duplicated per sibling (there's no dedupe by CNIC or phone).
- Remove the dev hard-coded secret and the `x-tenant-slug` header path, or gate them behind an explicit `ALLOW_DEV_TENANT_OVERRIDE` flag instead of `NODE_ENV`.
- Large client components (`PlatformAdminShell` 965 lines, `StudentsView` 1171 lines, `FeesView` 1091 lines) should be split. There are no error boundaries per view.

---

## Suggested order of work

| Week | Work |
|---|---|
| 1 | P0-1, P0-2 (block PARENT and add scoping), P0-5, P0-6, rate limiting, error-message scrubbing, CSP/HSTS |
| 1–2 | P0-3 and P0-4 with concurrency tests, payment reversal flow, period-lock DB trigger, the challan partial unique index, the discount fix |
| 2 | Composite tenant FKs, a non-owner runtime role with platform tables revoked, the invoice state machine, the expiry cron job |
| 3 | CI with an integration suite, Sentry and structured logs, paginated endpoints, the client cache wipe, a backup and restore drill |
