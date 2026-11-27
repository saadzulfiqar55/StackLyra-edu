# StackLyra Edu — Independent Production Readiness Audit

| Field | Value |
| :--- | :--- |
| **Auditor** | Antigravity (Google DeepMind) |
| **Model Used** | Underlying model ID is not exposed inside the agent runtime prompt (refer to the Antigravity UI model selector for the exact model tag) |
| **Effort Level** | `0.50` (Medium) |
| **Commit Audited** | `cfc20e7` (`HEAD` at time of audit) |
| **Date** | 2026-11-27 |
| **Scope** | Read-only code & architecture audit (independent review; `docs/production-readiness-audit.md` was intentionally not read prior to authoring) |

---

## Executive Verdict

**Not yet production-ready for an open or paid public SaaS.**

At `HEAD` (`cfc20e7`), StackLyra Edu is a **strong MVP / controlled private-beta build**. Its PostgreSQL multi-tenant RLS isolation (`NOBYPASSRLS` role drop), double-entry accounting invariants, fee concurrency hardening, TLS CA verification, and startup fail-closed checks are well above average.

However, several **P0 security, billing, and state-machine blockers** and **P1 scale/reliability gaps** must be resolved before accepting paying schools or exposing public signups on the internet.

---

## 1. Verified Strengths (Already Production-Grade)

1. **Defense-in-Depth Multi-Tenant PostgreSQL RLS**
   * `drizzle/0001_rls_and_triggers.sql`: Enables and forces RLS (`ENABLE` + `FORCE ROW LEVEL SECURITY`) across all 25 tenant tables with `tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid`.
   * `src/core/db/tenant-db.ts` (`L108–L124`): `withTenantDb()` pins transaction-local `set_config('app.current_tenant', $1, true)` **and** executes `SET LOCAL ROLE stacklyra_app` (`NOBYPASSRLS`) so Supabase's `postgres` (`BYPASSRLS`) user cannot accidentally bypass tenant isolation.
   * `platform_tenant_usage_summary()` (`SECURITY DEFINER`) exposes aggregate usage counts only to the Platform Admin plane, isolating student/guardian PII.

2. **Double-Entry Financial Integrity & Concurrency Hardening**
   * `src/modules/fees/fees.service.ts` (`L460–L615`) + `src/core/db/idempotency.ts` (`L22–L71`): `collectFeePayment()` claims idempotency keys via unique-index conflict locks before mutating state, locks `fee_challans` with `SELECT ... FOR UPDATE`, and applies guarded relative SQL updates (`balance_minor >= amountMinor`).
   * `src/modules/fees/fees.service.ts` (`L636–L721`, `L988–L1049`) and `src/app/api/tenant/ledger/route.ts` (`L53–L73`): Reversals of payments and voided challans post paired GL reversals atomically in one transaction; manual ledger reversals are restricted to `MANUAL_VOUCHER` so the fee sub-ledger and GL cannot drift.
   * PostgreSQL `DEFERRABLE INITIALLY DEFERRED` constraint trigger `trg_journal_lines_balanced` enforces `SUM(debit_minor) = SUM(credit_minor) > 0` at `COMMIT` alongside append-only ledger guards.

3. **TLS Pinning, Fail-Closed Boot & RBAC Hierarchy**
   * `src/db/index.ts` (`L19–L68`): Enforces `rejectUnauthorized: true` against the embedded Supabase Root 2021 CA and refuses `DATABASE_SSL_ALLOW_SELF_SIGNED` in production.
   * `src/instrumentation.ts`, `src/core/config/env.ts`, and `src/core/auth/jwt.ts`: Fail closed in production if `JWT_SECRET` is missing or `< 32` chars.
   * `src/core/auth/role-policy.ts`: Enforces strict role rank hierarchy so Principals cannot escalate to `TENANT_OWNER` or modify peer Principals; `PARENT` logins are blocked until a child-scoped parent portal exists.
   * `scripts/db-migrate.ts` (`L188–L222`): Bootstraps Platform Super Admin (`saad`) once with a mandatory `>= 12`-char `PLATFORM_ADMIN_PASSWORD` and does not silently overwrite credentials on subsequent migration runs.

---

## 2. P0 — Production Blockers (Must Fix Before Public / Paid Launch)

### P0.1 — Zero Rate Limiting & Event-Loop Blocking on Auth Endpoints
* **Locations:**
  * `src/app/api/auth/tenant/login/route.ts`
  * `src/app/api/auth/platform/login/route.ts`
  * `src/core/auth/password.ts` (`L6–L30`)
* **Findings:**
  * Neither tenant login nor Platform Super Admin (`saad`) login enforces IP throttling, sliding-window rate limiting, or account lockout.
  * `hashPassword()` and `verifyPassword()` call `crypto.scryptSync` synchronously on the Node.js event loop, allowing a small burst of concurrent login requests to stall the server worker (CPU DoS) while brute-forcing credentials.
  * Tenant login returns distinct error responses for unknown school slug vs. invalid credentials and returns `403` for `PARENT` accounts, enabling tenant slug, username, and role enumeration.
* **Recommendation:** Switch `scryptSync` to async `crypto.scrypt`, add distributed rate limiting (e.g., Upstash Redis / Vercel WAF) + per-account lockout/backoff, and unify invalid-credential responses.

### P0.2 — Unauthenticated Public Tenant Provisioning & Slug Enumeration
* **Locations:**
  * `src/app/api/saas/provision/route.ts`
  * `src/app/api/saas/check-slug/route.ts`
* **Findings:**
  * `POST /api/saas/provision` is unauthenticated with **no rate limiting, no CAPTCHA/Turnstile, no email verification, and no billing/checkout verification**.
  * Any unauthenticated caller can script creation of unlimited `ENTERPRISE` 14-day trial tenants, squat school slugs, and bloat PostgreSQL tables (`tenants`, `subscriptions`, `accounts`, `fee_heads`, `document_sequences`, audit logs).
  * `GET /api/saas/check-slug` allows unthrottled enumeration of existing customer slugs.
* **Recommendation:** Gate provisioning behind a verified checkout/signed invite token (or Turnstile + email verification + strict IP/email rate limits) if public self-serve is kept; otherwise restrict provisioning to Platform Admin or signed webhook handoff from `stacklyra.com`.

### P0.3 — Raw Internal Error Leakage on HTTP 500
* **Locations:**
  * `src/core/db/http-errors.ts` (`L119–L123`)
  * `src/modules/accounting/accounting.service.ts` (`L37–L41`)
* **Findings:**
  * `toApiErrorResponse()` returns `error: err.message` verbatim for unexpected `Error` instances on HTTP `500`, leaking raw PostgreSQL schema/table/constraint/query/connection errors to clients.
  * `AccountingService.assertFiscalPeriodOpen()` throws a plain `new Error(...)` instead of `DomainError("FISCAL_PERIOD_LOCKED", 409, ...)`, causing locked fiscal period rejections to surface as HTTP `500` instead of `409`.
* **Recommendation:** Log full error details server-side with a correlation ID, return a generic `"Internal server error."` message for 500s in production, and convert expected domain rejections to `DomainError`.

### P0.4 — Stubbed Stripe/Paddle Providers, Webhook Vulnerabilities & IBFT State-Machine Bypass
* **Locations:**
  * `src/core/billing/stripe.ts` (`L15–L55`)
  * `src/core/billing/paddle.ts` (`L15–L55`)
  * `src/app/api/webhooks/billing/[provider]/route.ts` (`L68–L84`)
  * `src/app/api/tenant/billing/route.ts` (`L92–L165`)
  * `src/modules/platform/platform.service.ts` (`L257–L346`)
* **Findings:**
  1. **Stubbed Providers:** `StripeBillingProvider` and `PaddleBillingProvider` do not integrate with Stripe/Paddle APIs; `createCheckoutOrProforma()` returns fake local URLs (`/billing?...`), and `/billing` does not exist as a Next.js App Router route.
  2. **Webhook Replay & Lifecycle Bugs:** Signature verification does not validate timestamp tolerance (`t` / `ts`) against replay attacks. `stripe.ts` splits headers with `Object.fromEntries`, silently dropping multiple `v1` signatures during secret rotation. The webhook handler hardcodes `+30 days` even for annual subscriptions, never updates `planId` on upgrades, and never marks `billing_invoices` as `PAID`.
  3. **Tenant IBFT State Bypass:** `POST /api/tenant/billing` (`SUBMIT_IBFT`) never checks `inv.status === "PROFORMA_PENDING"`, allowing a tenant to overwrite an already `PAID`, `FAILED`, or `VOID` invoice back to `SUBMITTED_FOR_REVIEW`. `CREATE_PROFORMA` uses `Math.random()` (`L160–L162`) for `invoiceNo` and allows creating unlimited open proformas.
  4. **Platform IBFT Race & State Bypass:** `PlatformService.reviewIbftInvoice()` does not lock the invoice row (`.for("update")`) and does not require `inv.status === "SUBMITTED_FOR_REVIEW"`. Re-approving or rejecting an already `PAID` invoice corrupts invoice/subscription state.
* **Recommendation:** Enforce strict invoice state transitions with `SELECT ... FOR UPDATE`, use cryptographic/sequence invoice numbers, disable Stripe/Paddle endpoints until real SDK integration + timestamp replay checks + full invoice/plan sync are implemented.

### P0.5 — No Session Revocation, Missing Cross-Subdomain CSRF Checks & Platform Role Separation
* **Locations:**
  * `src/core/auth/jwt.ts`
  * `src/core/auth/session.ts` (`L35–L70`)
  * `src/app/api/platform/tenants/[id]/route.ts` (`L14–L44`)
  * `src/app/api/platform/tenants/[id]/action/route.ts` (`L25–L40`)
  * `src/app/api/platform/billing/ibft/route.ts` (`L13–L29`)
* **Findings:**
  * **No JWT Revocation:** `DELETE /api/auth/tenant/login` and `DELETE /api/auth/platform/login` only clear the browser cookie. Stolen tokens remain valid until expiry (`12h` tenant / `8h` platform) even after explicit logout or a password reset.
  * **No CSRF `Origin` Validation:** Relying solely on `SameSite=Lax` does not protect against same-site subdomain CSRF across `*.edu.stacklyra.com` and `stacklyra.com` (all share eTLD+1 `stacklyra.com`).
  * **Platform Role Separation Missing:** `requirePlatformSession()` does not distinguish `PLATFORM_SUPER_ADMIN` from `PLATFORM_SUPPORT`. A `PLATFORM_SUPPORT` user can permanently hard-delete an entire tenant (setting `app.allow_ledger_purge = 'on'` and cascading all financial records) or approve IBFT invoices.
* **Recommendation:** Add server-side `tokenVersion` (or session table) checked on auth, enforce `Origin`/`Referer` verification on mutating routes, and gate destructive platform operations (`deleteTenant`, `reviewIbftInvoice`, plan overrides) to `PLATFORM_SUPER_ADMIN`.

---

## 3. P1 — High-Priority Scale, Reliability & Data Integrity Gaps

### P1.1 — Unpaginated Monolithic `/api/tenant/bootstrap` & Unwiped PII on Shared PCs
* **Locations:**
  * `src/app/api/tenant/bootstrap/route.ts`
  * `src/modules/sis/sis.service.ts` (`L362–L438`)
  * `src/modules/fees/fees.service.ts` (`L723–L790`)
  * `src/components/shell/EduWorkspaceShell.tsx` (`L104–L106`, `L209–L213`, `L254–L256`)
* **Findings:**
  * Every login, reload, and sync fetches **all students, enrollments, and guardians (unbounded)** plus 250 challans/lines, 200 payments, 100 journal entries/lines, all accounts, and all users in one transaction and JSON payload. This will degrade severely on Growth (1,200 students) and Enterprise tiers.
  * Hard caps (`limit(250)` challans, `limit(200)` payments) cause client-computed badges like `openChallansCount` to silently undercount once a school exceeds 250 challans.
  * `EduWorkspaceShell` writes the full bootstrap PII snapshot (student B-Forms, guardian phones/addresses, financial data) to `localStorage` and `IndexedDB`, and `handleLogout()` (`L209–L213`) **never clears it**, leaving PII persisted on shared school office PCs.

### P1.2 — Offline Outbox Silently Discards 4xx Errors
* **Location:** `src/components/shell/EduWorkspaceShell.tsx` (`L141–L169`)
* **Findings:**
  * `flushOutbox()` only retries items on `res.status >= 500` or network failure. Any `401` (expired 12h session after overnight offline work), `402` (quota reached), or `409` (conflict/locked period) is **silently dropped** while displaying `"Offline queue synced with PostgreSQL."`
  * For a fee collection counter, silently dropping a queued payment after session expiry causes real accounting/cash-drawer discrepancies.

### P1.3 — Concurrent Double-Billing Risk in Monthly Challan Generation
* **Location:** `src/modules/fees/fees.service.ts` (`L251–L449`)
* **Findings:**
  * `generateChallans()` checks `alreadyBilledStudents` in memory without a database partial unique index on `(tenant_id, student_id, billing_month) WHERE status <> 'VOID'`.
  * Two accountants triggering monthly challan generation concurrently can double-bill the same students and double-post ledger revenue.

### P1.4 — SaaS Quota & Plan Entitlement Enforcement Gaps
* **Locations:**
  * `src/core/saas/entitlements.ts` (`L18–L90`)
  * `src/modules/sis/sis.service.ts` (`L753–L766`, `L938–L940`)
  * `scripts/db-migrate.ts` (`L104–L154`)
  * `src/components/billing/BillingView.tsx` (`L136–L143`)
* **Findings:**
  * `maxStaff` is stored on `plans` and returned by `resolveTenantEntitlements()`, but **never enforced** in `POST /api/tenant/users` or `/api/tenant/users/bulk`.
  * `SisService.updateStudent()` permits changing a student's status from `WITHDRAWN`/`TRANSFERRED`/`GRADUATED` back to `ACTIVE` **without calling `assertStudentQuota()`**. Concurrent admissions/bulk imports can also race past `maxStudents` because `COUNT(*)` is not serialized against a locked tenant row.
  * Growth/Enterprise plans seed and display feature chips for `payroll`, `parentPortal`, `notifications`, `multiCampus`, `transport`, `library`, and `customDomain`, while only `ledger` is implemented and gated today.

### P1.5 — Serverless Pool Sizing, Bulk Import Latency & Non-Atomic Admin Provisioning
* **Locations:**
  * `src/db/index.ts` (`L85`)
  * `src/modules/sis/sis.service.ts` (`L986–L1099`)
  * `src/modules/platform/platform.service.ts` (`L348–L392`)
* **Findings:**
  * `max: 10` connections per Node instance risks exhausting Supabase pooler slots under concurrent Vercel serverless lambdas (`N × 10`); serverless deployments should typically use `max: 1–3` with Transaction Pooler (`:6543`).
  * `SisService.bulkImportStudents()` runs ~6 sequential SQL round-trips per student inside one transaction (`~3,000` queries for 500 rows), risking Vercel serverless timeouts on large CSV imports.
  * `PlatformService.provisionTenantAsPlatformAdmin()` calls `provisionSchoolTenant()` in one transaction and then updates `tenants`/`subscriptions` to `ACTIVE` and writes `platformAuditLogs` in separate non-transactional queries.

---

## 4. P2 — Operational, Security & DevOps Readiness Gaps

1. **Missing Security Headers & Next.js 16 Deprecation (`src/middleware.ts`):** Missing `Strict-Transport-Security` (HSTS) and `Content-Security-Policy` (CSP); Next.js 16 deprecates `middleware.ts` in favor of `proxy.ts`.
2. **Zero Automated Tests & CI/CD (`package.json`):** Only `npm run db:verify-rls` exists. No unit/integration tests covering ledger balance invariants, fee payment/reversal concurrency, RBAC boundaries, or IBFT state transitions; no `.github/workflows` CI pipeline.
3. **Observability & Operations:** No `/api/health` endpoint, no structured JSON request/tenant logging, no error tracking (Sentry/Axiom), no password-reset/email-verification flow, and no documented PITR backup/restore drill.

---

## 5. Phased Pre-Launch Checklist

### Phase A — Controlled Private Beta (1–5 Pilot Schools Onboarded Manually)
- [ ] Gate or disable public `POST /api/saas/provision` (admin-only or signed invite token).
- [ ] Sanitize unexpected HTTP `500` errors in `src/core/db/http-errors.ts` and convert locked fiscal period errors to `DomainError(..., 409)`.
- [ ] Replace `crypto.scryptSync` with async `crypto.scrypt` and add rate limiting + lockout on tenant and platform login endpoints.
- [ ] Enforce IBFT invoice state transitions (`PROFORMA_PENDING` / `SUBMITTED_FOR_REVIEW` with `FOR UPDATE`) and restrict destructive platform actions to `PLATFORM_SUPER_ADMIN`.
- [ ] Fix `flushOutbox()` to preserve/surface `401`/`4xx` errors instead of silently dropping queued mutations, and wipe tenant `localStorage`/`IndexedDB` on logout.
- [ ] Reduce serverless PG pool `max` to `2–3` and add a PostgreSQL partial unique index on active monthly challans `(tenant_id, student_id, billing_month) WHERE status <> 'VOID'`.

### Phase B — Public Paid SaaS Launch
- [ ] Add JWT revocation (`tokenVersion` or server-side sessions) on logout and password change.
- [ ] Add `Origin`/`Referer` CSRF protection across mutating API routes.
- [ ] Enforce `maxStaff` quotas, enforce `assertStudentQuota` on student reactivation, and serialize quota checks.
- [ ] Replace monolithic `/api/tenant/bootstrap` with paginated domain endpoints (`students`, `challans`, `payments`, `ledger`) and SQL-computed dashboard KPIs.
- [ ] Complete real Stripe/Paddle checkout + webhook timestamp/plan/invoice handling (or hide non-IBFT providers until ready).
- [ ] Align advertised plan feature chips with implemented modules (clearly mark roadmap modules as Coming Soon).
- [ ] Add automated integration test suite (financial + RBAC + RLS), GitHub Actions CI, HSTS/CSP headers, `/api/health`, Sentry/structured logging, and a tested backup restore runbook.
