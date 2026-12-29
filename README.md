# StackLyra Edu

Multi-tenant SaaS School Operating System built with **Next.js 16 (App Router)**, **React 19**, **TypeScript**, **Drizzle ORM**, **PostgreSQL Row-Level Security (RLS)**, and **Material 3 Expressive** (Tailwind CSS v4).

Designed for K-12 schools with strict tenant isolation, integer-paisa double-entry accounting, Pakistani IBFT / Stripe / Paddle SaaS billing, and printable A4 academic & financial documents.

> **Full Software Engineering Documentation (SRS & SDD):** See [docs/SOFTWARE_ENGINEERING_SPEC.md](./docs/SOFTWARE_ENGINEERING_SPEC.md) for functional & non-functional requirements, architecture/UML/ERD/DFD/sequence/state diagrams, the 68-table data dictionary, RBAC matrix, 140-route API inventory, and STRIDE threat model.

---

## Modules

- **Student Information System (SIS), Admissions & Student 360° Portfolio:** Classes, sections, study groups, bulk CSV/Excel import, admission inquiries with follow-ups, rich public school admission form (`/apply/[slug]` with cascading classes/sections/study groups, live subjects & fee preview, Pakistan province/city selectors, and photo upload + live camera capture), family codes, sibling linking, custom student fields, numbered printable certificates (Leaving, Character, Bonafide), and a **Student 360° Holistic Profile & Report System** aggregating multi-term grades, daily & subject attendance, Parent–Teacher Meeting (PTM) reports, sports, extracurricular activities, achievements, conduct notes, certificates, and permission-gated fee standing with 1-click branded PDF export.
- **Fees & Family Billing:** Class fee structures, **Admission Fee Package & Installments** (Admission Fee, Registration Fee, Annual Dues, AC Charges, and Refundable Security Fee splittable across 1–3 monthly installments with custom voucher due dates at admission or from the student fee account), monthly & annual challan generation with editable due dates, family vouchers, split sibling payments, per-student scheduled instalments, refundable security deposits, advance fee wallets & refunds, scholarships/discounts, and configurable late fines (fixed or per-day with grace days & caps).
- **Double-Entry Accounting (Growth+):** Immutable journal entries & lines enforced by deferred PostgreSQL triggers, Chart of Accounts, manual vouchers & reversals, fiscal period locking (including pre-locking historical months), and paginated ledger queries.
- **Staff & Payroll (Growth+):** Staff profiles, daily staff attendance, allowances & withholdings (tax, EOBI, provident fund), staff advances with instalment recovery, monthly payroll runs, partial/full salary disbursements, printable payslips, and landscape salary sheets.
- **Timetable, Attendance & Branded Hard-Copy PDFs:** Multiple timetable versions with bell schedules (day-wise variations & breaks), clash detection (teacher/room), daily roll call, subject-wise period attendance, Daily / Weekly / Monthly attendance PDF reports, branded 3-copy fee challan PDFs, universal hard-copy PDF downloads across modules (lazy-loaded on demand), and timetable-driven teacher section scoping.
- **Exams, Auto Date Sheet Studio & Results:** Subject assignments, study-group papers, **Auto Date Sheet & Syllabus Studio** (exam & test-series scheduling, holiday/off-day working-day spacing, heavy-subject prep gaps, parallel study-group electives, automatic syllabus chapter chunking, monthly matrix, 1-click Apply to Exam Term, and themed A4 printouts), **Class-Wide Spreadsheet Marks Grid** (all subjects in one live table with instant totals/%/grades/positions, 1-click bulk subject max marks, CSV template & import, and per-paper teacher ownership), **Multi-Term Combined Results** (consolidate 2–6 exam terms with per-term subject breakdowns and tie-safe competition ranking), offline native Excel (`.xls`) & branded PDF gazette exports, marks locking, configurable grading bands, auto-remarks fallback, and **3-theme printable Result Cards** (Classic Academic, Modern Executive, Gold Prestige) with custom school logo support.
- **School Branding & SaaS Governance:** Per-tenant custom **School Name & Logo** (replaces StackLyra Edu across sidebar, mobile drawer, browser tab, subdomain/custom-domain sign-in, and public admission form), Platform Control Plane tenant provisioning, Starter / Growth / Enterprise plan quotas & feature gates, IBFT invoice approval workflow, suspension read-only mode, custom domains, and automated daily subscription lifecycle cron.

---

## Architecture & Security Highlights

- **Strict Multi-Tenant Isolation:** Every tenant query runs inside `withTenantDb()`, dropping to the non-bypass `stacklyra_app` role with transaction-local `app.current_tenant` (`FORCE ROW LEVEL SECURITY` across tenant tables).
- **Financial Integrity:** All monetary values are stored in integer minor units (paisa). Deferred DB triggers and `CHECK` constraints guarantee balanced, non-negative double-entry postings.
- **Authentication & Sessions:** HttpOnly `SameSite=Lax` signed JWT cookies with server-side revocation (`token_version` + `revoked_sessions`), mandatory **Authenticator App 2FA (RFC 6238 TOTP + AES-256-GCM encrypted secrets + 10 one-time recovery codes + replay protection)** for Platform Control Plane operators, per-IP and per-account DB-backed rate limiting, and anti-enumeration login handling.
- **Web Security:** Middleware enforces same-host `Origin` CSRF validation on mutating API calls, strict CSP (no `unsafe-eval`), HSTS, `X-Frame-Options: DENY`, `nosniff`, `Cache-Control: no-store` on API responses, UUID validation on print routes, and CSV formula-injection neutralization.
- **School Timezone:** Date calculations default to `Asia/Karachi` (`PKT`, UTC+5) via `src/core/time`.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16.4 (App Router), React 19, TypeScript 5 |
| Styling | Tailwind CSS v4, Material 3 Expressive (`Bricolage Grotesque`, `Inter`, `JetBrains Mono`) |
| Database | PostgreSQL (Supabase Pooler) + Drizzle ORM + `pg` |
| Validation | Zod v4 |
| CI / Hosting | Vercel (`vercel.json` cron) + GitHub Actions (`.github/workflows/ci.yml`) |

---

## Local Setup

1. **Install dependencies:**
   ```bash
   npm ci
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env.local` and fill in at minimum:
   - `DATABASE_URL` (transaction pooler) & `DATABASE_MIGRATION_URL` (session/direct connection)
   - `JWT_SECRET` (minimum 32 random chars)
   - `PLATFORM_ADMIN_PASSWORD` (minimum 12 chars, used on initial migration bootstrap)
   - `CRON_SECRET` (bearer token for `/api/cron/subscriptions`)

3. **Run database migrations & seed plans:**
   ```bash
   npm run db:migrate
   ```
   Migrations (`drizzle/0000_*.sql` through `0030_*.sql`) run under a PostgreSQL advisory lock with SHA-256 checksum tracking.

4. **Start the development server:**
   ```bash
   npm run dev
   ```

---

## Scripts & Verification

| Command | Description |
|---|---|
| `npm run dev` | Start local Next.js dev server |
| `npm run typecheck` | Run `tsc --noEmit` |
| `npm run build` | Production build (`next build --webpack`) |
| `npm run start` | Start production server |
| `npm run db:generate` | Generate new Drizzle SQL migration |
| `npm run db:migrate` | Apply pending SQL migrations, RLS grants, plans & admin bootstrap |
| `npm run db:verify-rls` | Verify tenant RLS isolation, ledger balance trigger, suspension lock & plan limits |
| `npm run db:verify-exams` | Verify exam papers, grading, positions, remarks & teacher scoping |
| `npm run db:verify-payroll` | Verify staff profiles, attendance deductions, advances, payroll journals & reopen |
| `npm run db:verify-timetable` | Verify bell schedules, clash checks, teacher scope & subject attendance |
| `npm run db:verify-admissions` | Verify inquiries, family vouchers, instalments, advances, fines, deposits & certificates |

---

## Production Deployment Notes

- **Health Check:** `GET /api/health` verifies live database connectivity (`SELECT 1`) and returns `200` / `503` with `Cache-Control: no-store`.
- **Host Separation:** Set `PLATFORM_ADMIN_HOST=admin.<your-domain>` and `NEXT_PUBLIC_ROOT_DOMAIN=<your-domain>` in production so the Platform Control Plane and school workspaces are served on separate hosts.
- **Self-Serve Signup Gate:** Public self-serve signup (`/signup`) is closed by default (`PUBLIC_SIGNUP_ENABLED=false`) and displays a guided onboarding notice until enabled.
- **Daily Lifecycle Cron:** Configured in `vercel.json` to call `/api/cron/subscriptions` daily (marks expired subscriptions `PAST_DUE` / `SUSPENDED` and purges expired rate-limit buckets, revoked sessions, and 30-day idempotency keys).
- **CI:** `.github/workflows/ci.yml` runs `npm ci`, `npm run typecheck`, `npm audit --omit=dev --audit-level=high`, and `npm run build` on pushes and PRs to `main`.
