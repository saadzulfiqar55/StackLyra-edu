# StackLyra Edu — Software Engineering Documentation (SRS & SDD)

> **Living Document Notice:** This specification is the canonical engineering source of truth for **StackLyra Edu**. Per the repository rule in [GEMINI.md](../GEMINI.md), every feature addition, schema migration, API endpoint change, RBAC/security update, architectural decision, or version bump **must** update the corresponding sections and Revision History in this document.

| Metadata Field | Value |
| :--- | :--- |
| **Product Name** | StackLyra Edu — Multi-Tenant SaaS School Operating System |
| **Current Version** | `0.9.7` |
| **Standards Alignment** | IEEE 830 / ISO/IEC/IEEE 29148 (SRS) & IEEE 1016 (SDD) |
| **Production Domain** | `https://edu.stacklyra.com` (Subdomains & Custom Domains supported) |
| **Architecture Style** | Multi-Tenant Modular Monolith (Next.js App Router + PostgreSQL `FORCE RLS`) |
| **Primary Target Domain** | K–12 & Pakistani Matriculation (BISE) Schools (`PKR` minor units, `Asia/Karachi` PKT) |
| **Database Scale** | `68` PostgreSQL tables · `11` schema modules · `31` SQL migrations (`0000`–`0030`) |
| **API & UI Scale** | `140` REST API routes · `18` App/Public/Print pages · `11` domain service modules |
| **Last Synchronized** | `2026-12-30` |

---

## Table of Contents

1. [Executive Summary, Scope & Stakeholders](#1-executive-summary-scope--stakeholders)
2. [Use-Case Model & Functional Requirements (FR-01 – FR-15)](#2-use-case-model--functional-requirements)
3. [Non-Functional Requirements (NFR-01 – NFR-10)](#3-non-functional-requirements)
4. [Technology Stack & Architecture Decision Records (ADRs)](#4-technology-stack--architecture-decision-records)
5. [System & Deployment Architecture Diagrams](#5-system--deployment-architecture-diagrams)
6. [Modules, Core Infrastructure, UI Design System & RBAC Matrix](#6-modules-core-infrastructure-ui-design-system--rbac-matrix)
7. [UML Class Diagrams](#7-uml-class-diagrams)
8. [Data Architecture, 68-Table Data Dictionary, ERDs & Migration Log](#8-data-architecture-68-table-data-dictionary-erds--migration-log)
9. [Behavioral, Data Flow (DFD) & State Machine Diagrams](#9-behavioral-data-flow--state-machine-diagrams)
10. [Interface, REST API & Print Specifications](#10-interface-rest-api--print-specifications)
11. [Security Architecture & STRIDE Threat Model](#11-security-architecture--stride-threat-model)
12. [Testing, Verification, Deployment Operations & Revision History](#12-testing-verification-deployment-operations--revision-history)

---

## 1. Executive Summary, Scope & Stakeholders

### 1.1 Product Purpose & Vision
**StackLyra Edu** is a multi-tenant SaaS School ERP engineered to run end-to-end academic, administrative, financial, and human-resource operations for K–12 institutions and Pakistani Matriculation schools. Every subscribing school operates in a strictly isolated logical workspace enforced directly inside PostgreSQL via `FORCE ROW LEVEL SECURITY` and a restricted `NOBYPASSRLS` application role (`stacklyra_app`).

### 1.2 System Boundaries
- **In Scope**:
  - Multi-tenant school provisioning, custom domains/subdomains, white-label school branding, and SaaS subscription billing (Manual IBFT proof review, Stripe, Paddle).
  - Student Information System (SIS), Admissions pipeline, Public Online Admission Form (`/apply/[slug]`), Custom Student Fields, Printable Certificates, and Student 360° Holistic Dossiers.
  - Fee Structures, Admission Fee Packages (1–3 installments on Annual Dues), Monthly Challans, Counter POS Collection with Bank Receipt Attachment, Family Consolidated Billing, Advance Wallets, Late Fines, Categorized Defaulter Analytics, and 80mm Thermal + A4 3-Copy Challan Printouts.
  - Immutable Double-Entry General Ledger with Chart of Accounts, Fiscal Period Locking, Trial Balance, and Reversing Entries.
  - Daily Section Attendance (with post-submission remarks), Period-Wise Lecture Attendance, Timetable Studio with Clash Detection, Academic Calendar Studio with Public Routes (`/calendar/[slug]`), and Exams + Auto Date Sheet & Syllabus Studio + Multi-Term Combined Result Cards.
  - Staff & HR Management (Teaching/Admin/Support), Education/Experience/Salary Packages, Public Hiring Form (`/hire/[slug]`), Dedicated HR Role with Owner Approval Workflows, Staff Attendance, Salary Advances, Monthly Payroll Runs, and Consolidated Owner-only `Logins & Access` inside `Staff & HR`.
  - Offline-resilient mutation outbox for attendance & fee collections and a dedicated Platform Super-Admin Control Plane with mandatory RFC 6238 TOTP 2FA.
- **Out of Scope (Current Version `0.9.7`)**:
  - Dedicated authenticated Parent/Student mobile self-service portal (`PARENT` role currently carries zero workspace permissions until scoped guardian portal views are introduced).
  - Native SMS/WhatsApp gateway dispatch (copy-to-WhatsApp text templates are provided instead).
  - External biometric hardware attendance integrations.

### 1.3 Stakeholders & Actors

| Actor | Role Identifier | Scope | Core Responsibilities |
| :--- | :--- | :--- | :--- |
| **Platform Super Admin** | `SUPER_ADMIN` | Cross-Tenant Control Plane | Provisions/suspends schools, verifies IBFT billing proofs, sets entitlement overrides, reviews platform audit logs; requires TOTP 2FA. |
| **School Owner** | `TENANT_OWNER` | Single Tenant | Full school authority; only role with `users:manage` (provisions HR Manager logins inside `Staff & HR -> Logins & Access`) and `hr:approve` (approves/rejects HR staff, hires, advances, payroll); manages billing, branding, and fiscal periods. |
| **HR Manager** | `HR` | Single Tenant (HR-only) | Sees exclusively `Staff & HR` tabs (`HR Directory`, `Hiring`, `Attendance`, `Payroll`, `Advances`, `Salary heads`); prepares hires, advances, and payroll drafts for Owner approval; cannot self-approve, manage logins, or disburse salaries. |
| **Principal** | `PRINCIPAL` | Single Tenant | Oversees SIS, Admissions, Exams, Date Sheets, Timetable, Academic Calendar, Attendance, Branding, and views staff directory (with salaries redacted). |
| **Accountant** | `ACCOUNTANT` | Single Tenant | Manages Fee Structures, Challans, Fee Counter POS, Defaulters, Double-Entry Ledger, Fiscal Periods, and Payroll disbursement (`payroll:pay`). |
| **Teacher** | `TEACHER` | Single Tenant (Section-Scoped) | Scoped dynamically to timetable-assigned sections (`teacher-scope.ts`); marks daily/lecture attendance, enters marks for assigned papers, views results and timetables. |
| **General Public / Applicants** | Unauthenticated | Public Slugs | Submits online admission applications (`/apply/[slug]`), submits job applications (`/hire/[slug]`), and reads published school calendars (`/calendar/[slug]`). |

### 1.4 Domain Glossary

| Term | Definition |
| :--- | :--- |
| **Minor Units (`paisa`)** | Integer currency representation (`1 PKR = 100 paisa`) used across all DB columns and calculations to eliminate floating-point drift. |
| **Challan** | Numbered Pakistani school fee voucher (`CHL-YYYY-NNNN`) printed in 3 copies (Bank / School / Student) on A4. |
| **Matric Study Group** | BISE Pakistan 9th/10th stream classification (`Biology Science`, `Computer Science`, `Arts`) determining elective subjects and exam papers. |
| **FORCE RLS** | PostgreSQL `ALTER TABLE ... FORCE ROW LEVEL SECURITY` ensuring row policies apply unconditionally to `stacklyra_app`. |
| **Idempotency Key** | Client-generated UUID header (`Idempotency-Key`) stored per tenant in `idempotency_keys` to guarantee exactly-once processing on retries and offline syncs. |
| **IBFT** | Inter-Bank Funds Transfer — Pakistani bank transfer method supported for both SaaS tenant billing and student fee receipts. |

---

## 2. Use-Case Model & Functional Requirements

### 2.1 System Use-Case Overview

```mermaid
flowchart LR
    Owner(["School Owner"])
    HR(["HR Manager"])
    Principal(["Principal"])
    Accountant(["Accountant"])
    Teacher(["Teacher"])
    Public(["Public / Applicant"])
    SuperAdmin(["Platform Super Admin"])

    subgraph Platform["Platform Control Plane"]
        UC_Prov["Provision & Suspend Tenants"]
        UC_IBFT["Verify IBFT Billing & Overrides"]
        UC_2FA["Authenticate via TOTP 2FA"]
    end

    subgraph Academics["SIS, Admissions & Academics"]
        UC_SIS["Manage Classes, Students & 360 Dossier"]
        UC_Adm["Manage Admissions, Inquiries & Certificates"]
        UC_Att["Mark Daily & Lecture Attendance + PDFs"]
        UC_Exam["Run Exams, Date Sheet Studio & Result Cards"]
        UC_Time["Build Timetables & Academic Calendar"]
    end

    subgraph Finance["Fees & Double-Entry Accounting"]
        UC_Fee["Generate Challans, Collect Fees & Defaulters"]
        UC_Ledger["Post & Audit Double-Entry Journals"]
    end

    subgraph StaffHR["Unified Staff & HR Workspace"]
        UC_HRDir["Manage Staff, Hiring, Attendance & Draft Payroll"]
        UC_HRApp["Approve/Reject Hires, Staff, Advances & Payroll"]
        UC_Logins["Provision HR Logins & Manage Access"]
    end

    subgraph PublicPortals["Public Unauthenticated Portals"]
        UC_Apply["Submit Online Admission (/apply/slug)"]
        UC_Hire["Submit Job Application (/hire/slug)"]
        UC_Cal["View Public Academic Calendar (/calendar/slug)"]
    end

    SuperAdmin --> UC_2FA
    SuperAdmin --> UC_Prov
    SuperAdmin --> UC_IBFT

    Owner --> UC_SIS
    Owner --> UC_Adm
    Owner --> UC_Fee
    Owner --> UC_Ledger
    Owner --> UC_Exam
    Owner --> UC_HRDir
    Owner --> UC_HRApp
    Owner --> UC_Logins

    HR --> UC_HRDir
    Principal --> UC_SIS
    Principal --> UC_Adm
    Principal --> UC_Att
    Principal --> UC_Exam
    Principal --> UC_Time
    Accountant --> UC_Fee
    Accountant --> UC_Ledger
    Teacher --> UC_Att
    Teacher --> UC_Exam
    Public --> UC_Apply
    Public --> UC_Hire
    Public --> UC_Cal
```

### 2.2 Detailed Functional Requirements (FR-01 – FR-15)

| ID | Domain | Functional Requirement & Acceptance Criteria | Priority | Primary Code Traceability |
| :--- | :--- | :--- | :--- | :--- |
| **FR-01** | SaaS Provisioning & Multi-Tenancy | Schools can be provisioned by Platform Admin (or via `/signup` when `PUBLIC_SIGNUP_ENABLED=true`). Provisioning atomically creates tenant record, subscription (`TRIALING`/`ACTIVE`), primary campus, current academic year, default COA accounts, standard fee heads (`TUITION`, `ADMISSION`, `REGISTRATION`, `ANNUAL_DUES`, `AC_CHARGES`, `SECURITY`), default salary heads, and initial `TENANT_OWNER` login. Host header resolver binds `[slug].edu.stacklyra.com` and verified custom domains. | Critical | `src/core/saas/provision.service.ts`, `src/core/saas/tenant-host.ts` |
| **FR-02** | Authentication, Sessions & 2FA | Tenant sign-in verifies slug, lowercase username, and `scrypt` password hash, issuing a signed `HttpOnly` JWT cookie (`stacklyra_edu_session`). Platform admin sign-in requires TOTP RFC 6238 verification (with AES-256-GCM encrypted secret, QR setup, replay protection, and 10 one-time recovery codes). Password changes increment `token_version`; sign-out writes `sid` to `revoked_sessions`. | Critical | `src/core/auth/jwt.ts`, `src/core/auth/password.ts`, `src/core/auth/totp.ts`, `src/core/auth/session.ts` |
| **FR-03** | RBAC & Consolidated Access Control | System enforces 32 `EduPermission` grants across 6 roles (`TENANT_OWNER`, `HR`, `PRINCIPAL`, `ACCOUNTANT`, `TEACHER`, `PARENT`). `Logins & Access` is consolidated as an Owner-only tab inside `Staff & HR` (`users:manage`). Creating logins from `Logins & Access` is restricted to `HR` role; dynamic role filter pills show only populated roles with live counts (zero empty tabs). | Critical | `src/core/auth/permissions.ts`, `src/components/users/StaffUsersView.tsx`, `src/components/staff/StaffView.tsx` |
| **FR-04** | SIS & Student 360° Portfolio | Full CRUD for classes, sections, Matric study groups (`Biology Science`, `Computer Science`, `Arts` auto-seeded for 9th/10th), guardians (with `FAM-YYYY-NNNN` family codes), and students (stored with full name without forced father-name concatenation). Supports bulk CSV/Excel import, transfers/graduations/withdrawals, custom extra fields, printable ID cards, PTM reports, sports/extra-curricular activities, and unified 360° Student Dossier modal + branded PDF export. | Critical | `src/modules/sis/sis.service.ts`, `src/modules/sis/student-portfolio.service.ts`, `src/lib/pdf/student-report.ts` |
| **FR-05** | Admissions Pipeline & Public Apply | Track inquiries (`WALK_IN`, `PHONE`, `ONLINE`, `REFERRAL`, `SOCIAL`, `OTHER`) with follow-up notes, sibling phone match detection, and one-click conversion to active enrolled student. Public form `/apply/[slug]` supports class/section/Matric study-group selection, live default fee structure display (Tuition, Security, AC Charges, Annual Dues, Admission, Registration), photo upload/live webcam capture, and an A4 printable confirmation hardcopy with all submitted details. | High | `src/modules/admissions/admissions.service.ts`, `src/app/apply/[slug]/page.tsx` |
| **FR-06** | Numbered Certificates | Manage reusable certificate templates with dynamic student placeholders (`{{student_name}}`, `{{admission_no}}`, `{{class_name}}`, etc.), preview rendered text, issue sequentially numbered certificates (`CERT-YYYY-NNNN`), and print A4 watermarked certificates. | Medium | `src/modules/admissions/admissions.service.ts`, `src/app/print/certificate/page.tsx` |
| **FR-07** | Fee Billing, Installments & POS | Configure per-class or school-wide fee structures, student discounts, extra student fee items, student advance wallets & refunds, and automated late fines (fixed or per-day with grace period & cap + waiver workflow). Supports editable admission fee charges with Annual Dues splittable across 1–3 monthly installments and custom voucher due dates. Collect partial/full payments via Cash/Bank/Cheque/Wallet with optional bank receipt image/PDF attachment (`bank_receipt_url`), family consolidated collection, payment reversals, 80mm thermal receipts (`72mm` safe print area), and 3-copy A4 challan PDFs. | Critical | `src/modules/fees/fees.service.ts`, `src/modules/fees/fee-extras.service.ts`, `src/lib/pdf/challans.ts`, `src/lib/print/thermal-receipt.ts` |
| **FR-08** | Categorized Defaulter Analytics | Produce separate defaulter views and exports broken down by fee head category (Tuition, Admission/Registration, Annual Dues, AC Charges, Security, Late Fines, Chronic Multi-Month Defaulters) with class/month/search filters, multi-sheet Excel export, and branded PDF reports. | High | `src/modules/fees/defaulters.service.ts`, `src/components/fees/DefaultersPanel.tsx` |
| **FR-09** | Double-Entry Accounting Ledger | Maintain Chart of Accounts (Assets `1xxx`, Liabilities `2xxx`, Equity `3xxx`, Revenue `4xxx`, Expenses `5xxx`), fiscal periods with lock/unlock controls, automatic balanced journal postings from fees, fines, advances, and payroll, manual vouchers, reversing entries, trial balance, and paginated ledger & audit log queries (Growth+ feature gate). | Critical | `src/modules/accounting/accounting.service.ts`, `drizzle/0002_ledger_immutability.sql` |
| **FR-10** | Daily & Lecture Attendance | Single-column fast daily roll-call per section (`PRESENT`, `ABSENT`, `LATE`, `EXCUSED`) with post-submission remarks for absent/excused/late students; period-wise lecture attendance linked to active timetable slots; offline mutation queuing; Daily/Weekly/Monthly PDF attendance registers featuring guardian phone/contact and expanded remarks column. | High | `src/modules/attendance/attendance.service.ts`, `src/modules/timetable/lecture-attendance.service.ts`, `src/lib/pdf/attendance.ts` |
| **FR-11** | Exams, Marks, Results & Date Sheet Studio | Define subjects, class-subject allocations, custom grading bands, exam terms, and per-subject papers. Server & client validation enforces `0 <= obtainedMarks <= paper.totalMarks`. Provides class-wide spreadsheet marks grid, bulk max-marks setter, single & combined multi-term rankings, smart auto-remarks + Principal remarks, 3-theme A4 Result Cards, and Auto Date Sheet Studio (exam/test-series modes, heavy-subject gaps, holiday skipping, syllabus unit splitting, 1-click apply to exam term, themed A4 print). | High | `src/modules/exams/exams.service.ts`, `src/modules/exams/datesheet-scheduler.ts`, `src/modules/exams/datesheet-plans.service.ts` |
| **FR-12** | Timetable & Teacher Scoping | Manage versioned timetables, day-specific bell periods/breaks, section/study-group slots with DB-enforced teacher and room clash checks, day copy/clear tools, activation, A4 printouts, and dynamic teacher section scoping across SIS/Attendance/Exams. | Medium | `src/modules/timetable/timetable.service.ts`, `src/modules/timetable/teacher-scope.ts` |
| **FR-13** | Academic Calendar Studio & Public Routes | Create national holidays, festivals, vacations, PTMs, public notices, and private internal items (`TEACHER_MEETING`, `INTERNAL_EVENT` DB-locked to `is_public = false`). Automatically overlays scheduled exam papers. Public unauthenticated routes at `/calendar/[slug]` and `/calendar/[slug]/[year]` expose only `is_public = true` events + published exams. | Medium | `src/modules/calendar/calendar.service.ts`, `src/app/calendar/[slug]/page.tsx` |
| **FR-14** | Staff, HR Hiring & Payroll Governance | Complete HR lifecycle for `TEACHING`, `ADMIN`, and `SUPPORT` staff: education history, experience history, structured salary packages, daily/monthly staff attendance, public hiring portal `/hire/[slug]` (with A4 printable confirmation), recruitment pipeline (`APPLIED -> SHORTLISTED -> INTERVIEW -> DEMO_CLASS -> OFFERED -> PENDING_APPROVAL -> HIRED/REJECTED`), salary advances with FIFO recovery, monthly payroll runs (`DRAFT -> PENDING_APPROVAL -> FINALIZED -> PAID`), partial/full disbursements, reopen reversals, and A4 payslips/salary sheets. HR submissions lock (`OWNER_REVIEW_LOCKED`) until Owner approves or rejects. | Critical | `src/modules/payroll/staff.service.ts`, `src/modules/payroll/hr-hiring.service.ts`, `src/modules/payroll/payroll.service.ts` |
| **FR-15** | School Branding, Plans & Platform Admin | White-label custom school logo & name applied globally; SaaS plan quotas (`max_students`, `max_staff`, `max_campuses`, `features.ledger`, `features.payroll`, `features.multiCampus`) with per-tenant overrides; IBFT invoice submission & Super-Admin verification; daily subscription lifecycle cron; paginated platform audit logs. | High | `src/core/branding/index.ts`, `src/core/saas/entitlements.ts`, `src/modules/platform/platform.service.ts` |

---

## 3. Non-Functional Requirements

| ID | Quality Attribute | Target / Constraint | Enforcement & Verification |
| :--- | :--- | :--- | :--- |
| **NFR-01** | **Multi-Tenant Isolation** | `0` cross-tenant read or write leaks under any SQL query pattern. | `ENABLE` + `FORCE ROW LEVEL SECURITY` on all 59 tenant tables; `stacklyra_app` (`NOBYPASSRLS`) role; transaction-local `set_config('app.current_tenant', ..., true)` with `NULLIF(..., '')::uuid`; verified by `npm run db:verify-rls` (`10/10`). |
| **NFR-02** | **Financial & Ledger Integrity** | `0` floating-point drift; `0` unbalanced journal vouchers; `0` silent mutation of posted entries. | Integer minor units (`bigint` paisa); deferred DB balance trigger (`SUM(debit) = SUM(credit)`); DB immutability triggers blocking `UPDATE`/`DELETE` on `journal_entries` & `journal_lines`; `CHECK` constraints on non-negative amounts. |
| **NFR-03** | **Security & Privacy** | Defense-in-depth against OWASP Top 10, brute force, CSRF, XSS, enumeration, and privilege escalation. | Parameterized Drizzle SQL; Zod v4 input schemas; same-host `Origin` CSRF validation; strict CSP (no `unsafe-eval`), HSTS, `X-Frame-Options: DENY`, `nosniff`, `Cache-Control: no-store`; `scrypt` password hashes; RFC 6238 TOTP 2FA; uniform `404` on disabled public slugs; PII stripped from offline browser cache. |
| **NFR-04** | **Performance & Scalability** | Serverless API payloads well under Vercel 4.5 MB limit; fast initial workspace load; zero N+1 hotspots. | `next/dynamic` lazy loading for all 14 workspace modules; single-transaction `/api/tenant/bootstrap`; inline base64 photos omitted from bulk student & inquiry list queries; composite B-tree indexes (`0009`, `0018`, `0026`, `0030`); batched sequence allocation (`nextDocumentNumbers`); server-side pagination on ledger & audit logs. |
| **NFR-05** | **Offline Resilience & Reliability** | Attendance & fee collections survive internet loss without data loss or duplicate receipts. | Durable client snapshot cache + per-user mutation outbox (`crash-safe-store.ts`) + UUID `Idempotency-Key` server replay (`idempotency_keys`). |
| **NFR-06** | **Usability, Accessibility & Theming** | Material Design 3 Expressive with AA contrast across Light and Graphite Dark modes (`#16171A` / `#202226` / `#F5F6F8` / `#FF5B1F`) on desktop, tablet, and mobile. | Unified `Card` (axis-independent padding), `AlertBanner` (`-on-*-container` tokens), `FilterChip`/`Button` (consistent pill & border box model), `textareaClass` (multi-line safe), `max-h-[90vh] overflow-y-auto` modals, semantic ARIA roles, keyboard shortcuts (`Ctrl+K`, `Esc`). |
| **NFR-07** | **Print & Hardcopy Quality** | Every operational document prints cleanly in light ink on A4 or 80mm thermal rolls regardless of UI theme. | `@media print` light-token override block in `globals.css`; `72mm` thermal safe width; jsPDF + AutoTable generators; 9 dedicated `/print/*` pages. |
| **NFR-08** | **Auditability** | 100% of state-changing tenant and platform operations produce an attributable audit record. | Transactional `tenant_audit_logs` & `platform_audit_logs`; HR module audit logs redacted for actors lacking `staff:manage`. |
| **NFR-09** | **Localization** | Native Pakistani academic & financial defaults. | `PKR` (`Rs.`), `Asia/Karachi` (`PKT`, UTC+5) date calculations, Matric BISE study groups, CNIC/B-Form, Pakistan province/city dataset. |
| **NFR-10** | **Maintainability & CI Quality** | Zero TypeScript errors, clean production builds, and automated DB regression gates. | Strict `tsc --noEmit`; GitHub Actions CI (`typecheck`, `npm audit --omit=dev --audit-level=high`, `build`); 5 automated DB verification suites; living `docs/SOFTWARE_ENGINEERING_SPEC.md` rule. |

---

## 4. Technology Stack & Architecture Decision Records

### 4.1 Technology Matrix

| Layer | Technology | Version | Purpose |
| :--- | :--- | :---: | :--- |
| **Application Framework** | Next.js (App Router, Webpack) | `16.4.6` | SSR/RSC pages, 140 API route handlers, edge middleware/proxy |
| **UI Library** | React / React DOM | `19.0.0` | Component architecture, lazy dynamic workspace shell |
| **Language** | TypeScript | `5.7.2` | Strict static typing across schema, services, routes, UI |
| **Styling & Design System** | Tailwind CSS + PostCSS | `4.3.5` | `@theme` M3 Expressive tokens, Light & Graphite Dark themes |
| **Typography & Icons** | Bricolage Grotesque, Inter, JetBrains Mono, Lucide React | `0.468.0` | Display headings, UI copy, tabular numeric figures, icons |
| **Database & Hosting** | PostgreSQL (Supabase Pooler) + Vercel | PG 16+ | Transaction pooler (`DATABASE_URL`) + direct migrations (`DATABASE_MIGRATION_URL`) |
| **ORM & SQL Driver** | Drizzle ORM + `pg` + Drizzle Kit | `0.45.4` / `8.14.1` / `0.31.11` | Type-safe queries, schema definitions, pooling |
| **Validation** | Zod | `4.6.7` | Runtime JSON payload, query, and env validation |
| **PDF & QR Generation** | jsPDF + jsPDF-AutoTable + QRCode | `4.2.1` / `5.0.9` / `1.5.4` | Branded A4 PDFs, 3-copy challans, dossiers, TOTP QR codes |
| **Cryptography** | Node.js `crypto` | Node 22+ | `scrypt`, HMAC-SHA256 JWTs, AES-256-GCM TOTP secrets |
| **Scripting & CI** | `tsx`, `dotenv`, GitHub Actions | `4.19.3` / `16.4.7` | Migration runner, 5 DB verification scripts, CI pipeline |

### 4.2 Architecture Decision Records (ADRs)

| ADR | Decision | Context & Rationale | Consequences / Guardrails |
| :--- | :--- | :--- | :--- |
| **ADR-01** | Shared-schema multi-tenancy with PostgreSQL `FORCE RLS` + `stacklyra_app` (`NOBYPASSRLS`) | Avoids operational overhead of per-tenant schemas while guaranteeing DB-enforced tenant isolation. | Tenant services must never query revoked platform tables (`tenants`, `platform_users`, `revoked_sessions`); pass `tenant.slug` from authenticated route context. |
| **ADR-02** | Integer minor units (`paisa`) for all financial amounts | Prevents floating-point rounding drift in fees, partial settlements, tax deductions, and trial balance. | All rupee inputs convert via `core/money` / `fromRupeeInput` at API/UI boundaries. |
| **ADR-03** | Append-only double-entry ledger enforced by PostgreSQL triggers | Guarantees accounting integrity even against service bugs or concurrent writes. | Posted journals cannot be edited/deleted; corrections post explicit reversing vouchers. |
| **ADR-04** | Single-transaction `/api/tenant/bootstrap` + `next/dynamic` module splitting | Keeps connection pool usage to 1 slot per load and prevents oversized initial JS bundles. | Bulk list/bootstrap queries must omit inline base64 photos (`photoUrl`); photos load on demand in detail modals. |
| **ADR-05** | Consolidate Owner `Logins & Access` inside `Staff & HR` | Removes duplicate navigation and empty role tabs while preserving Owner-only HR login provisioning and HR-only workspace isolation. | `users:manage` gates the `LOGINS` sub-tab inside `StaffView`; legacy `"users"` navigation routes directly to `staff` (`LOGINS`). |
| **ADR-06** | Tailwind CSS v4 component layer discipline (`@layer components`) + unified `Card` / `AlertBanner` primitives | Prevents unlayered custom CSS rules from overriding Tailwind utilities and eliminates partial-padding (`py-3` wiping `px`) regressions. | All custom component classes in `globals.css` live inside `@layer components`; banners use `<AlertBanner>`. |

---

## 5. System & Deployment Architecture Diagrams

### 5.1 High-Level Deployment & System Context Architecture

```mermaid
flowchart TB
    subgraph Clients["Clients & Output Devices"]
        StaffUI["School Workspace Browser (Desktop / Mobile PWA)"]
        PublicUI["Public Portals (/apply, /hire, /calendar)"]
        AdminUI["Platform Admin Console (TOTP 2FA)"]
        Printers["A4 Laser & 80mm Thermal Printers"]
    end

    subgraph Vercel["Vercel / Next.js 16 Application Runtime"]
        Middleware["Edge Proxy / Middleware (Host Resolver, Origin CSRF, CSP/HSTS)"]
        SSR["Public & Print Pages (18 Routes)"]
        Shell["Dynamic Workspace Shell (14 Lazy Modules + Offline Outbox)"]
        API["REST API Layer (140 Route Handlers + Zod + Rate Limit)"]
        Core["Core Kernel (Auth, RBAC, Entitlements, Billing, TenantDb)"]
        Services["11 Domain Service Modules"]
    end

    subgraph Database["PostgreSQL (Supabase Pooler)"]
        PlatformDB["9 Platform Tables (Superuser / Control Plane)"]
        TenantDB["59 Tenant Tables (FORCE RLS + stacklyra_app)"]
        Triggers["Deferred Balance, Immutability & CHECK Triggers"]
    end

    subgraph External["External Integrations"]
        Cron["Vercel Daily Cron (/api/cron/subscriptions)"]
        Gateways["IBFT Proofs / Stripe / Paddle Webhooks"]
    end

    StaffUI --> Middleware
    PublicUI --> Middleware
    AdminUI --> Middleware
    StaffUI --> Printers
    SSR --> Printers

    Middleware --> SSR
    Middleware --> Shell
    Middleware --> API
    Cron --> API
    Gateways --> API

    Shell --> API
    SSR --> API
    API --> Core
    Core --> Services
    Core --> PlatformDB
    Services --> TenantDB
    TenantDB --> Triggers
```

### 5.2 Authenticated Tenant Request & RLS Security Sequence

```mermaid
sequenceDiagram
    autonumber
    participant Client as Browser Client
    participant Mid as Edge Middleware
    participant Route as API Route (tenantRoute)
    participant Auth as Auth & RBAC Guard
    participant DB as PostgreSQL (withTenantDb)

    Client->>Mid: HTTPS Request + Cookie (+ Idempotency-Key)
    Mid->>Mid: Validate Host/Origin CSRF & attach CSP/HSTS headers
    Mid->>Route: Forward request
    Route->>Auth: Verify HMAC-SHA256 JWT, expiry, token_version & revoked_sessions
    Auth->>Auth: Assert EduPermission & check SUSPENDED read-only lock
    Route->>Route: Enforce rate limit & parse body with Zod (byte-capped)
    Route->>DB: BEGIN TRANSACTION
    Route->>DB: SELECT set_config('app.current_tenant', tenantId, true), set_config('role', 'stacklyra_app', true)
    Route->>DB: Execute Domain Service queries/mutations
    DB->>DB: Evaluate FORCE RLS USING/WITH CHECK & Deferred Triggers
    Route->>DB: Insert tenant_audit_logs + COMMIT
    DB-->>Route: Typed domain result
    Route-->>Client: JSON response (Cache-Control: no-store)
```

### 5.3 Offline-Resilient Outbox & Replay Architecture

```mermaid
flowchart LR
    Action["User Action (Fee Payment or Attendance Save)"]
    Check{"Online?"}
    Direct["POST API with UUID Idempotency-Key"]
    Queue["Persist to Per-User Outbox (crash-safe-store.ts)"]
    Reconnect["Browser 'online' Event / Manual Sync"]
    Replay["Replay Queued Mutations Sequentially"]
    ServerIdem["PostgreSQL idempotency_keys Table"]
    Success["Mark Synced & Refresh Bootstrap"]
    Failed["Surface Dismissible Error Banner"]

    Action --> Check
    Check -->|Yes| Direct
    Check -->|No| Queue
    Queue --> Reconnect
    Reconnect --> Replay
    Direct --> ServerIdem
    Replay --> ServerIdem
    ServerIdem -->|2xx / Replay Hit| Success
    ServerIdem -->|4xx Domain Rejection| Failed
```

---

## 6. Modules, Core Infrastructure, UI Design System & RBAC Matrix

### 6.1 Domain Service Modules (`src/modules/`)

| Module | Files | Responsibilities |
| :--- | :--- | :--- |
| **Platform & SaaS** | `platform.service.ts`, `subscription-lifecycle.ts` | Tenant CRUD, usage summary RPC, IBFT approval, overrides, trial/grace/suspension lifecycle. |
| **SIS & Portfolio** | `sis.service.ts`, `student-portfolio.service.ts` | Classes, sections, Matric study groups, guardians, students, bulk import, PTM reports, activities, 360° dossier. |
| **Admissions** | `admissions.service.ts` | Inquiries, follow-ups, sibling phone lookup, inquiry-to-student conversion, custom fields, certificate templates & issuance. |
| **Fees & Defaulters** | `fees.service.ts`, `fee-extras.service.ts`, `defaulters.service.ts` | Fee heads, structures, discounts, Annual Dues installments, wallets, late fines & waivers, challans, payments, reversals, family billing, categorized defaulters. |
| **Accounting** | `accounting.service.ts` | Chart of accounts, fiscal period locks, balanced double-entry journals, reversals, trial balance. |
| **Attendance** | `attendance.service.ts`, `lecture-attendance.service.ts` | Daily section roll-call & post-save remarks, period-wise lecture attendance, daily/weekly/monthly/subject reports. |
| **Academics & Exams** | `academics.service.ts`, `grade-bands.ts`, `exams.service.ts`, `results.ts` | Subjects, class-subjects, grade bands, exam terms/papers/marks, single & combined term rankings, auto-remarks. |
| **Date Sheet Studio** | `datesheet-plans.service.ts`, `datesheet-scheduler.ts` | Automated exam/test-series scheduler, heavy-subject prep gaps, holiday skipping, syllabus unit splitting, apply-to-term. |
| **Timetable** | `timetable.service.ts`, `teacher-scope.ts` | Versioned timetables, bell periods, clash-guarded slots, teacher section scoping. |
| **Academic Calendar** | `calendar.service.ts` | Holidays, festivals, PTMs, public notices, DB-enforced private internal meetings, merged exam schedule, public feed. |
| **Staff, HR & Payroll** | `staff.service.ts`, `hr-hiring.service.ts`, `payroll.service.ts`, `payslip-calc.ts` | Staff profiles (Teaching/Admin/Support), education/experience/salary packages, hiring pipeline, Owner approvals, staff attendance, advances, payroll runs, salary disbursement, reopen reversals. |

### 6.2 UI Design System & Theme Specification (`src/components/ui/` & `src/app/globals.css`)

| Design Element | Light Mode Anchor | Graphite Dark Mode (`[data-theme="dark"]`) | Implementation Notes |
| :--- | :--- | :--- | :--- |
| **Primary Accent** | `#FF5B1F` (Flame Orange) | `#FF5B1F` (`#FF7340` strong) | Primary actions, active chips, brand anchor |
| **Page Canvas (`--md-surface`)** | `#FAF8F3` (Warm Ivory) | `#16171A` (Graphite Black) | Base workspace canvas |
| **Card Surface (`--md-surface-container-lowest`)** | `#FFFFFF` | `#202226` | Elevated card containers |
| **Subtle Surface (`--md-surface-container-low`)** | `#F1EDE3` (Warm Sand) | `#1C1D21` | Sidebar drawer, table headers, input wells |
| **Chip Surface (`--md-surface-container`)** | `#ECE6D9` | `#26282E` | Default `FilterChip` elevated pill background |
| **Primary Ink (`--md-on-surface`)** | `#0E1B3D` (Deep Navy) | `#F5F6F8` (Crisp White) | High-contrast body & headings |
| **Secondary Ink (`--md-on-surface-variant`)** | `#5B6479` | `#A6ABB6` | Subtitles, table metadata, helper labels |
| **Core Primitives** | `Card`, `AlertBanner`, `Button`, `FilterChip`, `SegmentedButton`, `StatusChip`, `M3Select`, `CompactSelect`, `OutlinedTextField`, `ConfirmDialog`, `PaginationBar`, `BulkImportModal` | Identical semantic tokens across both modes | `Card` preserves independent `px`/`py`; `AlertBanner` enforces AA `-on-*-container` ink; `textareaClass` prevents single-line collapse; modals cap height at `max-h-[90vh] overflow-y-auto`. |

### 6.3 Complete RBAC Permission Matrix (32 Permissions × 6 Roles)

| Permission Group | Specific `EduPermission` Keys | `TENANT_OWNER` | `HR` | `PRINCIPAL` | `ACCOUNTANT` | `TEACHER` | `PARENT` |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **SIS & Academics** | `sis:students:view` | ✓ | — | ✓ | ✓ | ✓ (Scoped) | — |
| | `sis:students:write`, `sis:students:transfer`, `sis:academics:manage` | ✓ | — | ✓ | — | — | — |
| **Admissions** | `admissions:manage` | ✓ | — | ✓ | ✓ | — | — |
| **Fees & Billing** | `fees:challan:view`, `fees:challan:generate`, `fees:structure:manage` | ✓ | — | ✓ | ✓ | — | — |
| | `fees:discount:manage` | ✓ | — | ✓ | — | — | — |
| | `fees:payment:collect`, `fees:payment:reverse` | ✓ | — | — | ✓ | — | — |
| **Accounting** | `accounting:ledger:view` | ✓ | — | ✓ | ✓ | — | — |
| | `accounting:journal:post`, `accounting:journal:reverse`, `accounting:period:close` | ✓ | — | — | ✓ | — | — |
| **Attendance** | `attendance:view`, `attendance:mark` | ✓ | — | ✓ | — | ✓ (Scoped) | — |
| **Exams** | `exams:manage` | ✓ | — | ✓ | — | — | — |
| | `exams:marks:enter`, `exams:results:view` | ✓ | — | ✓ | — | ✓ (Scoped) | — |
| **Timetable** | `timetable:view` | ✓ | — | ✓ | — | ✓ | — |
| | `timetable:manage` | ✓ | — | ✓ | — | — | — |
| **Staff & HR** | `staff:view` | ✓ | ✓ | ✓ (No Salary) | ✓ | — | — |
| | `staff:manage`, `staff:attendance:mark` | ✓ | ✓ | — | — | — | — |
| | `hr:approve` | ✓ | — | — | — | — | — |
| **Payroll** | `payroll:view`, `payroll:manage` | ✓ | ✓ | — | ✓ | — | — |
| | `payroll:pay` | ✓ | — | — | ✓ | — | — |
| **Governance & Settings** | `users:manage`, `billing:manage` | ✓ | — | — | — | — | — |
| | `settings:manage` | ✓ | — | ✓ | — | — | — |

---

## 7. UML Class Diagrams

### 7.1 Tenant, SIS & Academic Domain Model

```mermaid
classDiagram
    class Tenant {
        +UUID id
        +String slug
        +String name
        +TenantStatus status
        +String currency
        +JSONB settings
    }
    class Campus {
        +UUID id
        +String code
        +String name
        +Boolean isPrimary
        +Boolean isActive
    }
    class User {
        +UUID id
        +String username
        +String email
        +String fullName
        +TenantRole role
        +Boolean isActive
        +Int tokenVersion
    }
    class AcademicYear {
        +UUID id
        +String name
        +Date startDate
        +Date endDate
        +Boolean isCurrent
    }
    class SchoolClass {
        +UUID id
        +String name
        +Int displayOrder
        +Int monthlyTuitionMinor
    }
    class Section {
        +UUID id
        +String name
        +Int capacity
    }
    class StudyGroup {
        +UUID id
        +String name
    }
    class Student {
        +UUID id
        +String admissionNo
        +String firstName
        +String lastName
        +String bFormNo
        +StudentStatus status
        +JSONB customFields
    }
    class Guardian {
        +UUID id
        +String familyCode
        +String fullName
        +String phone
        +String cnic
    }
    class Enrollment {
        +UUID id
        +String rollNumber
        +EnrollmentStatus status
    }
    class ExamTerm {
        +UUID id
        +String name
        +ExamTermStatus status
        +Boolean marksLocked
    }
    class ExamPaper {
        +UUID id
        +Date examDate
        +Numeric totalMarks
        +Numeric passMarks
        +String syllabus
    }
    class ExamMark {
        +UUID id
        +Numeric obtainedMarks
        +Boolean isAbsent
    }

    Tenant "1" --> "*" Campus
    Tenant "1" --> "*" User
    Tenant "1" --> "*" AcademicYear
    Campus "1" --> "*" SchoolClass
    SchoolClass "1" --> "*" Section
    SchoolClass "1" --> "*" StudyGroup
    Student "*" -- "*" Guardian : StudentGuardian
    Student "1" --> "*" Enrollment
    AcademicYear "1" --> "*" Enrollment
    Section "1" --> "*" Enrollment
    StudyGroup "0..1" --> "*" Enrollment
    AcademicYear "1" --> "*" ExamTerm
    ExamTerm "1" --> "*" ExamPaper
    ExamPaper "1" --> "*" ExamMark
    Student "1" --> "*" ExamMark
```

### 7.2 Finance, Double-Entry Ledger & HR Payroll Domain Model

```mermaid
classDiagram
    class Account {
        +UUID id
        +String code
        +String name
        +AccountType type
        +Boolean isSystem
    }
    class FiscalPeriod {
        +UUID id
        +String periodKey
        +Boolean isLocked
    }
    class JournalEntry {
        +UUID id
        +String voucherNo
        +Date entryDate
        +String sourceType
        +Boolean isReversed
    }
    class JournalLine {
        +UUID id
        +BigInt debitMinor
        +BigInt creditMinor
        +String memo
    }
    class FeeChallan {
        +UUID id
        +String challanNo
        +String billingMonth
        +Date dueDate
        +BigInt netPayableMinor
        +BigInt paidMinor
        +BigInt balanceMinor
        +ChallanStatus status
    }
    class FeePayment {
        +UUID id
        +String receiptNo
        +BigInt amountMinor
        +PaymentMode paymentMode
        +String bankReceiptUrl
        +Boolean isReversed
    }
    class StaffMember {
        +UUID id
        +String employeeCode
        +String fullName
        +StaffCategory staffCategory
        +String designation
        +BigInt basicSalaryMinor
        +StaffStatus status
        +ApprovalStatus approvalStatus
    }
    class StaffApplication {
        +UUID id
        +String applicationNo
        +String fullName
        +HiringStatus status
        +BigInt offeredBasicMinor
        +OwnerDecision ownerDecision
    }
    class PayrollRun {
        +UUID id
        +String periodKey
        +PayrollRunStatus status
        +Int daysInPeriod
        +Boolean deductAbsences
    }
    class Payslip {
        +UUID id
        +BigInt basicMinor
        +BigInt absenceDeductionMinor
        +BigInt advanceRecoveryMinor
        +BigInt netMinor
        +PayslipStatus status
    }
    class StaffAdvance {
        +UUID id
        +BigInt amountMinor
        +BigInt monthlyInstallmentMinor
        +BigInt recoveredMinor
        +ApprovalStatus approvalStatus
    }
    class SalaryPayment {
        +UUID id
        +BigInt amountMinor
        +SalaryPaymentMode paymentMode
        +Date paidOn
    }

    FiscalPeriod "1" --> "*" JournalEntry
    JournalEntry "1" *-- "2..*" JournalLine
    Account "1" --> "*" JournalLine
    FeeChallan "1" --> "*" FeePayment
    FeePayment "1" --> "1" JournalEntry
    StaffApplication "0..1" --> "0..1" StaffMember
    StaffMember "1" --> "*" StaffAdvance
    StaffAdvance "0..1" --> "0..1" JournalEntry
    PayrollRun "1" *-- "*" Payslip
    StaffMember "1" --> "*" Payslip
    PayrollRun "0..1" --> "0..1" JournalEntry
    Payslip "1" --> "*" SalaryPayment
    SalaryPayment "1" --> "1" JournalEntry
```

### 7.3 Service Layer Architecture Class Diagram

```mermaid
classDiagram
    class TenantRouteKernel {
        +tenantRoute(permission, mode, handler)
        +withAuthenticatedTenantDb(opts, fn)
        +withTenantDb(tenantId, fn, opts)
        +readJson(req, maxBytes)
    }
    class SisService {
        +listDirectory(tx, tenantId, opts)
        +createClass(tx, tenantId, input, actor)
        +admitStudent(tx, tenantId, input, actor)
        +bulkImportStudents(tx, tenantId, input, actor)
    }
    class FeesService {
        +generateMonthlyChallans(tx, tenantId, input, actor)
        +collectPayment(tx, tenantId, input, actor)
        +reversePayment(tx, tenantId, id, reason, actor)
        +createAdmissionPackage(tx, tenantId, input, actor)
    }
    class AccountingService {
        +postBalancedJournal(tx, tenantId, input, actor)
        +reverseJournal(tx, tenantId, entryId, reason, actor)
        +getTrialBalance(tx, tenantId)
    }
    class ExamsService {
        +createTerm(tx, tenantId, input, actor)
        +saveMarks(tx, tenantId, paperId, entries, actor)
        +computeClassResults(tx, tenantId, termId, classId)
        +computeCombinedResults(tx, tenantId, termIds, classId)
    }
    class StaffService {
        +listStaff(tx, tenantId, opts)
        +createStaff(tx, tenantId, input, actor)
        +decideStaffApproval(tx, tenantId, id, decision, actor)
        +saveAttendance(tx, tenantId, date, entries, actor)
        +issueAdvance(tx, tenantId, input, actor)
        +decideAdvance(tx, tenantId, id, decision, actor)
    }
    class HrHiringService {
        +listApplications(tx, tenantId, opts)
        +createApplication(tx, tenantId, input, actor)
        +hireApplication(tx, tenantId, id, input, actor)
        +approveApplicationByOwner(tx, tenantId, id, actor)
        +rejectApplicationByOwner(tx, tenantId, id, reason, actor)
    }
    class PayrollService {
        +createRun(tx, tenantId, input, actor)
        +submitRun(tx, tenantId, runId, actor)
        +rejectRun(tx, tenantId, runId, reason, actor)
        +finalizeRun(tx, tenantId, runId, actor)
        +paySalaries(tx, tenantId, input, actor)
        +reopenRun(tx, tenantId, runId, reason, actor)
    }

    TenantRouteKernel --> SisService
    TenantRouteKernel --> FeesService
    TenantRouteKernel --> ExamsService
    TenantRouteKernel --> StaffService
    TenantRouteKernel --> HrHiringService
    TenantRouteKernel --> PayrollService
    FeesService --> AccountingService
    StaffService --> AccountingService
    PayrollService --> AccountingService
    HrHiringService --> StaffService
```

---

## 8. Data Architecture, 68-Table Data Dictionary, ERDs & Migration Log

### 8.1 Complete 68-Table Data Dictionary

#### A. Platform Control Plane (`src/db/schema/platform.ts` — 9 Tables)
| Table | Key Columns | RLS / Security Scope | Purpose |
| :--- | :--- | :--- | :--- |
| `plans` | `id`, `code`, `name`, `max_students`, `max_staff`, `max_campuses`, `features` (JSONB), `is_active` | RLS read-only policy for `stacklyra_app` (`0020`) | SaaS plan catalog (`STARTER`, `GROWTH`, `ENTERPRISE`). |
| `tenants` | `id`, `slug` (UNIQUE), `name`, `custom_domain`, `status`, `timezone`, `currency`, `settings` | Superuser only (revoked from `stacklyra_app`) | Subscribing school registry & status. |
| `subscriptions` | `id`, `tenant_id`, `plan_id`, `billing_cycle`, `provider`, `status`, `current_period_end` | Tenant-scoped read RLS | Active subscription state per school. |
| `platform_users` | `id`, `username`, `email`, `password_hash`, `role`, `token_version`, `totp_enabled`, `totp_secret_enc`, `recovery_codes` | Superuser only | Platform Super Admin operators with TOTP 2FA. |
| `billing_invoices` | `id`, `tenant_id`, `invoice_no`, `provider`, `status`, `ibft_reference_no`, `ibft_bank_name`, `ibft_receipt_url`, `review_notes` | Tenant-scoped read/IBFT submit RLS | SaaS subscription invoices & IBFT proof records. |
| `tenant_entitlement_overrides` | `id`, `tenant_id`, `override_key`, `override_value`, `reason` | Tenant-scoped read RLS | Per-school quota or feature flag overrides. |
| `platform_audit_logs` | `id`, `actor_platform_user_id`, `target_tenant_id`, `action`, `entity_type`, `metadata`, `ip_address` | Superuser only | Control plane security & billing audit trail. |
| `billing_webhook_events` | `id`, `provider`, `external_event_id`, `event_type`, `payload` | Superuser only | Idempotent Stripe/Paddle webhook log. |
| `revoked_sessions` | `sid` (PK), `expires_at` | Superuser only | Server-side JWT logout revocation list. |

#### B. Tenant Core (`src/db/schema/tenant.ts` — 6 Tables, `FORCE RLS`)
| Table | Key Columns | Purpose |
| :--- | :--- | :--- |
| `campuses` | `id`, `tenant_id`, `code`, `name`, `address`, `phone`, `is_primary`, `is_active` | Physical school campuses. |
| `users` | `id`, `tenant_id`, `campus_id`, `username`, `email`, `full_name`, `phone`, `password_hash`, `role`, `is_active`, `token_version` | Authenticated tenant logins. |
| `invitations` | `id`, `tenant_id`, `campus_id`, `email`, `role`, `token_hash`, `invited_by_user_id` | Pending staff email invitations. |
| `idempotency_keys` | `id`, `tenant_id`, `scope`, `key`, `response_status`, `response_body` | Exactly-once replay store for financial/offline mutations. |
| `document_sequences` | `id`, `tenant_id`, `doc_type`, `prefix`, `fiscal_year`, `last_number` | Atomic per-tenant sequential numbering (`ADM`, `CHL`, `RCP`, `JV`, `EMP`, `HR`, `CERT`, `FAM`). |
| `tenant_audit_logs` | `id`, `tenant_id`, `actor_user_id`, `actor_name`, `actor_role`, `module`, `action`, `entity_type`, `entity_id`, `summary`, `metadata` | Immutable per-school operational audit log. |

#### C. Student Information System & Portfolio (`sis.ts` + `portfolio.ts` — 10 Tables, `FORCE RLS`)
| Table | Key Columns | Purpose |
| :--- | :--- | :--- |
| `academic_years` | `id`, `tenant_id`, `name`, `start_date`, `end_date`, `is_current` | School sessions (e.g. `2026-2027`). |
| `classes` | `id`, `tenant_id`, `campus_id`, `name`, `display_order`, `monthly_tuition_minor` | Grade levels (Playgroup – 10th / Matric). |
| `sections` | `id`, `tenant_id`, `campus_id`, `class_id`, `name`, `capacity`, `class_teacher_user_id` | Class sections (`A`, `B`, etc.) & class teacher link. |
| `study_groups` | `id`, `tenant_id`, `class_id`, `name` | Matric elective streams (`Biology Science`, `Computer Science`, `Arts`). |
| `guardians` | `id`, `tenant_id`, `family_code`, `full_name`, `cnic`, `phone`, `whatsapp_phone`, `email`, `occupation`, `address`, `portal_user_id` | Parents/guardians & shared family accounts for sibling billing. |
| `students` | `id`, `tenant_id`, `campus_id`, `admission_no`, `first_name`, `last_name`, `date_of_birth`, `gender`, `b_form_no`, `blood_group`, `photo_url`, `status`, `admission_date`, `leaving_date`, `leaving_reason`, `custom_fields` | Master student identity records. |
| `student_guardians` | `tenant_id`, `student_id`, `guardian_id`, `relationship`, `is_primary`, `is_fee_payer` | Many-to-many student-guardian join table. |
| `enrollments` | `id`, `tenant_id`, `campus_id`, `student_id`, `academic_year_id`, `class_id`, `section_id`, `study_group_id`, `roll_number`, `status` | Annual student placement records. |
| `student_ptm_reports` | `id`, `tenant_id`, `student_id`, `academic_year_id`, `meeting_date`, `term_label`, `attended_by`, `teacher_name`, `academic_summary`, `strengths`, `areas_of_improvement`, `action_items`, `parent_feedback`, `follow_up_date` | Parent–Teacher Meeting records in Student 360° Dossier. |
| `student_activities` | `id`, `tenant_id`, `student_id`, `academic_year_id`, `category`, `title`, `role_or_position`, `level`, `performance_rating`, `activity_date`, `season_or_term`, `coach_or_mentor`, `remarks` | Sports, clubs, awards & conduct entries in Student 360° Dossier. |

#### D. Admissions, Certificates & Preferences (`admissions.ts` — 8 Tables, `FORCE RLS`)
| Table | Key Columns | Purpose |
| :--- | :--- | :--- |
| `school_preferences` | `tenant_id` (PK), `late_fine_mode`, `late_fine_amount_minor`, `late_fine_grace_days`, `late_fine_max_minor`, `online_admission_enabled`, `online_hiring_enabled`, `public_calendar_enabled`, `use_custom_branding`, `brand_name`, `brand_logo_url` | School-wide fee fine rules, public form toggles, and white-label branding. |
| `admission_inquiries` | `id`, `tenant_id`, `inquiry_no`, `student_name`, `gender`, `date_of_birth`, `b_form_no`, `class_id`, `section_id`, `study_group_id`, `photo_url`, `guardian_name`, `guardian_phone`, `province`, `city`, `source`, `status`, `next_follow_up`, `admitted_student_id` | Walk-in and public `/apply/[slug]` admission inquiries. |
| `inquiry_followups` | `id`, `tenant_id`, `inquiry_id`, `note`, `created_by_user_id` | Chronological admissions follow-up notes. |
| `student_fee_items` | `id`, `tenant_id`, `student_id`, `fee_head_id`, `billing_month`, `amount_minor`, `description`, `challan_id` | Scheduled per-student charges (e.g. Annual Dues 1–3 installments, lab fees). |
| `student_wallet_entries` | `id`, `tenant_id`, `student_id`, `kind`, `amount_minor`, `payment_mode`, `challan_id`, `fee_payment_id`, `journal_entry_id`, `note` | Student advance balances & refundable security deposit ledger. |
| `custom_field_defs` | `id`, `tenant_id`, `label`, `field_type`, `options`, `display_order`, `is_active` | School-defined extra fields on student profiles. |
| `certificate_templates` | `id`, `tenant_id`, `name`, `title`, `body`, `left_signature`, `right_signature`, `show_watermark` | Reusable templates for SLC, Character, Bonafide certificates. |
| `certificates_issued` | `id`, `tenant_id`, `certificate_no`, `template_id`, `student_id`, `title`, `body`, `issued_by_user_id`, `issued_at` | Permanent archive of issued numbered certificates. |

#### E. Finance, Fees & Double-Entry Accounting (`finance.ts` — 10 Tables, `FORCE RLS`)
| Table | Key Columns | Purpose |
| :--- | :--- | :--- |
| `accounts` | `id`, `tenant_id`, `code`, `name`, `type`, `is_system`, `is_active` | Chart of Accounts (`1010` Cash, `1020` Bank, `1200` Fee Rec., `1300` Staff Adv., `2010` Sal. Payable, `2020` Withholdings, `4010` Tuition Rev., `5010` Salaries Exp., etc.). |
| `fiscal_periods` | `id`, `tenant_id`, `period_key`, `label`, `is_locked`, `locked_by_user_id` | Monthly accounting periods preventing backdated postings once locked. |
| `fee_heads` | `id`, `tenant_id`, `code`, `name`, `revenue_account_id`, `is_recurring`, `is_active` | Fee categories (`TUITION`, `ADMISSION`, `REGISTRATION`, `ANNUAL_DUES`, `AC_CHARGES`, `SECURITY`, `LATE_FINE`). |
| `class_fee_structures` | `id`, `tenant_id`, `campus_id`, `academic_year_id`, `class_id`, `fee_head_id`, `amount_minor`, `frequency` | Default class fee schedules (monthly, annual, one-time). |
| `student_fee_discounts` | `id`, `tenant_id`, `student_id`, `fee_head_id`, `discount_type`, `value`, `valid_from`, `valid_to`, `is_active` | Percentage or flat scholarships & sibling concessions. |
| `journal_entries` | `id`, `tenant_id`, `campus_id`, `voucher_no`, `entry_date`, `fiscal_period_key`, `description`, `source_type`, `source_id`, `is_reversed`, `reversed_by_entry_id` | Append-only double-entry voucher headers. |
| `journal_lines` | `id`, `tenant_id`, `journal_entry_id`, `account_id`, `debit_minor`, `credit_minor`, `memo` | Immutable debit/credit lines verified balanced by deferred trigger. |
| `fee_challans` | `id`, `tenant_id`, `campus_id`, `student_id`, `enrollment_id`, `challan_no`, `billing_month`, `issue_date`, `due_date`, `gross_minor`, `discount_minor`, `late_fee_minor`, `net_payable_minor`, `paid_minor`, `balance_minor`, `status`, `journal_entry_id` | Monthly & admission fee vouchers. |
| `fee_challan_lines` | `id`, `tenant_id`, `challan_id`, `fee_head_id`, `description`, `amount_minor` | Itemized fee heads inside each challan (powers categorized defaulter reports). |
| `fee_payments` | `id`, `tenant_id`, `campus_id`, `challan_id`, `student_id`, `receipt_no`, `amount_minor`, `payment_mode`, `reference_no`, `bank_receipt_url`, `bank_receipt_name`, `journal_entry_id`, `is_reversed`, `idempotency_key` | Fee payment receipts with MIME-validated bank slip attachments. |

#### F. Academics, Exams, Timetable, Attendance & Calendar (`academics.ts`, `timetable.ts`, `attendance.ts`, `calendar.ts` — 16 Tables, `FORCE RLS`)
| Table | Key Columns | Purpose |
| :--- | :--- | :--- |
| `subjects` | `id`, `tenant_id`, `name`, `code`, `display_order`, `is_active` | School subject catalog. |
| `class_subjects` | `id`, `tenant_id`, `class_id`, `subject_id`, `study_group_id`, `teacher_user_id` | Maps subjects & teachers to classes/study groups. |
| `exam_terms` | `id`, `tenant_id`, `academic_year_id`, `name`, `start_date`, `end_date`, `status`, `marks_locked` | Term definitions (Monthly, Mid-Term, Final). |
| `exam_papers` | `id`, `tenant_id`, `term_id`, `class_id`, `subject_id`, `study_group_id`, `total_marks`, `pass_marks`, `exam_date`, `start_time`, `end_time`, `teacher_user_id`, `syllabus` | Scheduled papers per class/subject with max marks & syllabus. |
| `exam_marks` | `id`, `tenant_id`, `paper_id`, `student_id`, `obtained_marks`, `is_absent`, `remarks`, `entered_by_user_id` | Student marks validated against `exam_papers.total_marks`. |
| `grade_bands` | `id`, `tenant_id`, `label`, `min_percent`, `remark`, `is_fail`, `display_order` | Configurable grade thresholds (`A+`, `A`, `B`, etc.). |
| `exam_result_remarks` | `id`, `tenant_id`, `term_id`, `student_id`, `teacher_remarks`, `principal_remarks` | Result card teacher & Principal comments. |
| `date_sheet_plans` | `id`, `tenant_id`, `academic_year_id`, `class_id`, `term_id`, `name`, `mode`, `config` (JSONB), `rows` (JSONB) | Saved Auto Date Sheet & Syllabus Studio schedules. |
| `timetables` | `id`, `tenant_id`, `name`, `working_days`, `effective_from`, `is_active` | School timetable versions. |
| `timetable_periods` | `id`, `tenant_id`, `timetable_id`, `label`, `kind`, `start_time`, `end_time`, `days`, `sort_order` | Bell schedule periods & breaks. |
| `timetable_slots` | `id`, `tenant_id`, `timetable_id`, `period_id`, `day_of_week`, `section_id`, `study_group_id`, `subject_id`, `teacher_user_id`, `room` | Clash-guarded weekly timetable allocations. |
| `lecture_attendance_sessions` | `id`, `tenant_id`, `attendance_date`, `section_id`, `study_group_id`, `subject_id`, `period_id`, `teacher_user_id` | Subject-wise lecture attendance headers. |
| `lecture_attendance_records` | `id`, `tenant_id`, `session_id`, `student_id`, `status` | Per-student lecture attendance marks. |
| `attendance_sessions` | `id`, `tenant_id`, `campus_id`, `section_id`, `attendance_date`, `taken_by_user_id` | Daily section roll-call sessions. |
| `attendance_records` | `id`, `tenant_id`, `session_id`, `student_id`, `status`, `remarks` | Daily student attendance marks & post-save remarks. |
| `academic_calendar_events` | `id`, `tenant_id`, `academic_year_id`, `title`, `category`, `start_date`, `end_date`, `is_day_off`, `description`, `is_public` | Holidays, PTMs, public notices, and DB-enforced private internal meetings. |

#### G. Staff, HR Hiring & Payroll (`payroll.ts` — 9 Tables, `FORCE RLS`)
| Table | Key Columns | Purpose |
| :--- | :--- | :--- |
| `staff_members` | `id`, `tenant_id`, `campus_id`, `user_id`, `employee_code`, `full_name`, `cnic`, `phone`, `staff_category`, `employment_type`, `shift`, `designation`, `department`, `education_history` (JSONB), `experience_history` (JSONB), `status`, `approval_status`, `approved_by_user_id`, `requested_login_role`, `basic_salary_minor`, `salary_payment_mode` | Master HR directory (Teaching/Admin/Support) with Owner onboarding approval. |
| `staff_applications` | `id`, `tenant_id`, `application_no`, `full_name`, `phone`, `staff_category`, `applied_designation`, `education_history`, `experience_history`, `expected_salary_minor`, `offered_basic_minor`, `offered_allowances`, `source`, `status`, `owner_decision`, `owner_decision_note`, `hired_staff_id` | Walk-in & public `/hire/[slug]` recruitment pipeline with Owner review lock. |
| `salary_components` | `id`, `tenant_id`, `name`, `kind` (`EARNING`/`DEDUCTION`), `is_active` | Reusable allowances & withholdings (House Rent, Conveyance, Tax, EOBI). |
| `staff_salary_items` | `id`, `tenant_id`, `staff_id`, `component_id`, `amount_minor` | Recurring monthly allowances/deductions per staff member. |
| `staff_attendance` | `id`, `tenant_id`, `staff_id`, `attendance_date`, `status`, `remarks` | Daily staff attendance (`PRESENT`, `ABSENT`, `LATE`, `HALF_DAY`, `LEAVE`). |
| `staff_advances` | `id`, `tenant_id`, `staff_id`, `issued_on`, `amount_minor`, `monthly_installment_minor`, `recovered_minor`, `payment_mode`, `approval_status`, `journal_entry_id` | Staff salary loans/advances with Owner approval & FIFO recovery. |
| `payroll_runs` | `id`, `tenant_id`, `period_key`, `status`, `days_in_period`, `deduct_absences`, `posting_date`, `submitted_at`, `approved_by_user_id`, `rejection_reason`, `journal_entry_id`, `finalized_at` | Monthly payroll batch headers (`DRAFT -> PENDING_APPROVAL -> FINALIZED`). |
| `payslips` | `id`, `tenant_id`, `run_id`, `staff_id`, `basic_minor`, `allowances_minor`, `unpaid_days`, `absence_deduction_minor`, `bonus_minor`, `withholdings_minor`, `advance_recovery_minor`, `gross_minor`, `net_minor`, `paid_minor`, `status`, `attendance` (JSONB), `lines` (JSONB), `advance_allocations` (JSONB) | Computed individual monthly payslips with attendance & recovery breakdown. |
| `salary_payments` | `id`, `tenant_id`, `payslip_id`, `staff_id`, `amount_minor`, `payment_mode`, `reference_no`, `paid_on`, `journal_entry_id`, `paid_by_user_id` | Partial/full salary disbursement receipts posted to ledger. |

### 8.2 Entity-Relationship Diagrams (ERDs)

#### ERD 1 — Platform, Tenant, SIS & Admissions
```mermaid
erDiagram
    PLANS ||--o{ SUBSCRIPTIONS : defines
    TENANTS ||--|| SUBSCRIPTIONS : subscribes
    TENANTS ||--o{ BILLING_INVOICES : billed_by
    TENANTS ||--o{ TENANT_ENTITLEMENT_OVERRIDES : overrides
    TENANTS ||--o{ CAMPUSES : owns
    TENANTS ||--o{ USERS : authenticates
    TENANTS ||--|| SCHOOL_PREFERENCES : configures
    TENANTS ||--o{ ACADEMIC_YEARS : schedules
    CAMPUSES ||--o{ CLASSES : hosts
    CLASSES ||--o{ SECTIONS : contains
    CLASSES ||--o{ STUDY_GROUPS : offers
    STUDENTS ||--o{ ENROLLMENTS : holds
    ACADEMIC_YEARS ||--o{ ENROLLMENTS : scopes
    SECTIONS ||--o{ ENROLLMENTS : assigns
    STUDY_GROUPS ||--o{ ENROLLMENTS : groups
    STUDENTS ||--o{ STUDENT_GUARDIANS : links
    GUARDIANS ||--o{ STUDENT_GUARDIANS : parent_of
    ADMISSION_INQUIRIES ||--o{ INQUIRY_FOLLOWUPS : tracks
    ADMISSION_INQUIRIES }o--o| STUDENTS : converts_to
    STUDENTS ||--o{ STUDENT_PTM_REPORTS : has_ptms
    STUDENTS ||--o{ STUDENT_ACTIVITIES : participates_in
    CERTIFICATE_TEMPLATES ||--o{ CERTIFICATES_ISSUED : renders
    STUDENTS ||--o{ CERTIFICATES_ISSUED : receives
```

#### ERD 2 — Finance, Fees & Double-Entry Accounting
```mermaid
erDiagram
    ACCOUNTS ||--o{ JOURNAL_LINES : classifies
    FISCAL_PERIODS ||--o{ JOURNAL_ENTRIES : locks
    JOURNAL_ENTRIES ||--|{ JOURNAL_LINES : balances
    FEE_HEADS ||--o{ CLASS_FEE_STRUCTURES : prices
    CLASSES ||--o{ CLASS_FEE_STRUCTURES : applies_to
    STUDENTS ||--o{ STUDENT_FEE_DISCOUNTS : granted
    STUDENTS ||--o{ STUDENT_FEE_ITEMS : extra_charges
    STUDENTS ||--o{ STUDENT_WALLET_ENTRIES : wallet_ledger
    STUDENTS ||--o{ FEE_CHALLANS : billed_via
    FEE_CHALLANS ||--|{ FEE_CHALLAN_LINES : itemizes
    FEE_HEADS ||--o{ FEE_CHALLAN_LINES : categorizes
    FEE_CHALLANS ||--o{ FEE_PAYMENTS : settled_by
    JOURNAL_ENTRIES ||--o| FEE_CHALLANS : receivable_voucher
    JOURNAL_ENTRIES ||--o| FEE_PAYMENTS : receipt_voucher
```

#### ERD 3 — Academics, Exams, Timetable, Attendance & Calendar
```mermaid
erDiagram
    SUBJECTS ||--o{ CLASS_SUBJECTS : mapped_to
    CLASSES ||--o{ CLASS_SUBJECTS : studies
    STUDY_GROUPS ||--o{ CLASS_SUBJECTS : optional_group
    ACADEMIC_YEARS ||--o{ EXAM_TERMS : contains
    EXAM_TERMS ||--o{ EXAM_PAPERS : schedules
    CLASSES ||--o{ EXAM_PAPERS : examined_for
    SUBJECTS ||--o{ EXAM_PAPERS : tests
    EXAM_PAPERS ||--o{ EXAM_MARKS : scores
    STUDENTS ||--o{ EXAM_MARKS : obtains
    EXAM_TERMS ||--o{ EXAM_RESULT_REMARKS : comments
    CLASSES ||--o{ DATE_SHEET_PLANS : plans
    TIMETABLES ||--o{ TIMETABLE_PERIODS : defines_slots
    TIMETABLES ||--o{ TIMETABLE_SLOTS : allocates
    TIMETABLE_SLOTS ||--o{ LECTURE_ATTENDANCE_SESSIONS : tracks
    LECTURE_ATTENDANCE_SESSIONS ||--o{ LECTURE_ATTENDANCE_RECORDS : marks
    SECTIONS ||--o{ ATTENDANCE_SESSIONS : daily_rollcall
    ATTENDANCE_SESSIONS ||--o{ ATTENDANCE_RECORDS : marks
    ACADEMIC_YEARS ||--o{ ACADEMIC_CALENDAR_EVENTS : publishes
```

#### ERD 4 — Staff, HR Hiring, Attendance & Payroll
```mermaid
erDiagram
    USERS ||--o| STAFF_MEMBERS : optional_login
    STAFF_APPLICATIONS }o--o| STAFF_MEMBERS : onboarded_as
    SALARY_COMPONENTS ||--o{ STAFF_SALARY_ITEMS : structures
    STAFF_MEMBERS ||--o{ STAFF_SALARY_ITEMS : assigned_package
    STAFF_MEMBERS ||--o{ STAFF_ATTENDANCE : daily_status
    STAFF_MEMBERS ||--o{ STAFF_ADVANCES : borrows
    JOURNAL_ENTRIES ||--o| STAFF_ADVANCES : advance_voucher
    PAYROLL_RUNS ||--|{ PAYSLIPS : computes
    STAFF_MEMBERS ||--o{ PAYSLIPS : earns
    JOURNAL_ENTRIES ||--o| PAYROLL_RUNS : payroll_voucher
    PAYSLIPS ||--o{ SALARY_PAYMENTS : disbursed_by
    JOURNAL_ENTRIES ||--o| SALARY_PAYMENTS : disbursement_voucher
```

### 8.3 Complete Database Migration Registry (`drizzle/0000` – `0030`)

| Migration | Summary of Schema / Security / Index Changes |
| :--- | :--- |
| `0000_initial_schema.sql` | Initial platform, tenant, SIS, finance, and attendance tables. |
| `0001_rls_and_triggers.sql` | `FORCE ROW LEVEL SECURITY`, `stacklyra_app` role, double-entry balance trigger, usage RPC. |
| `0002_ledger_immutability.sql` | Append-only DB triggers blocking `UPDATE`/`DELETE` on `journal_entries` & `journal_lines`. |
| `0003_hardening.sql` | Rate-limit buckets, challan uniqueness, tenant read policies on billing tables. |
| `0004_academics_exams.sql` | `subjects`, `class_subjects`, `study_groups`, `exam_terms`, `exam_papers`, `exam_marks`, `grade_bands`, `exam_result_remarks` with RLS. |
| `0005_staff_payroll.sql` | `staff_members`, `salary_components`, `staff_salary_items`, `staff_attendance`, `staff_advances`, `payroll_runs`, `payslips`, `salary_payments` with RLS. |
| `0006_timetable.sql` | `timetables`, `timetable_periods`, `timetable_slots` (clash guards), `lecture_attendance_sessions`, `lecture_attendance_records` with RLS. |
| `0007_admissions_fee_depth.sql` | `school_preferences`, `admission_inquiries`, `inquiry_followups`, `student_fee_items`, `student_wallet_entries`, `custom_field_defs`, `certificate_templates`, `certificates_issued`. |
| `0008_phase2_security_hardening.sql` | `token_version`, `revoked_sessions`, hardened `ledger_purge_allowed()`. |
| `0009_phase3_scale_and_integrity.sql` | Scale indexes & monetary/exam `CHECK` constraints (`NOT VALID -> VALIDATE`). |
| `0010_tenant_branding.sql` | Custom `use_custom_branding`, `brand_name`, `brand_logo_url` on `school_preferences`. |
| `0011_admission_form_depth.sql` | Rich online admission fields (B-Form, study group, photo, province/city, occupation). |
| `0012_datesheet_studio.sql` | `date_sheet_plans` table with JSONB config/rows under `FORCE RLS`. |
| `0013_architecture_cleanup.sql` | Cleanup of stale usage summary function. |
| `0014_align_platform_usage_summary.sql` | Restored zero-PII `SECURITY DEFINER` `platform_tenant_usage_summary()` aligned with `staff_members`. |
| `0015_student_portfolio.sql` | `student_ptm_reports` & `student_activities` under `FORCE RLS`. |
| `0016_admission_fee_heads.sql` | Standard admission & campus fee heads backfill (`REGISTRATION`, `ANNUAL_DUES`, `AC_CHARGES`, `ADMISSION`, `SECURITY`). |
| `0017_platform_2fa.sql` | Platform admin TOTP 2FA columns (`totp_enabled`, `totp_secret_enc`, `recovery_codes`). |
| `0018_audit_hardening_and_indexes.sql` | RLS on platform tables, revoke `PUBLIC` grants, composite performance indexes. |
| `0019_grant_stacklyra_app_trigger_functions.sql` | Grants `EXECUTE` on 4 ledger trigger functions to `stacklyra_app`. |
| `0020_plans_rls_policy.sql` | Read-only RLS policy on `public.plans` for `stacklyra_app`. |
| `0021_matric_default_study_groups.sql` | Seeds `Biology Science`, `Computer Science`, `Arts` on Matric classes. |
| `0022_academic_calendar.sql` | `academic_calendar_events` + `public_calendar_enabled` under `FORCE RLS`. |
| `0023_academic_calendar_studio.sql` | Adds `PUBLIC_NOTICE`, `TEACHER_MEETING`, `INTERNAL_EVENT` + DB `CHECK` preventing private categories from becoming public. |
| `0024_student_full_name_cleanup.sql` | Allows single full name in `first_name` with empty `last_name`. |
| `0025_fee_payment_bank_receipt.sql` | `bank_receipt_url` & `bank_receipt_name` on `fee_payments`. |
| `0026_hardening_and_indexes.sql` | Bank receipt MIME/size `CHECK` constraints, grants, hot-query indexes. |
| `0027_hr_staff_hiring.sql` | HR classification/education/experience columns on `staff_members` + `staff_applications` table with RLS & photo MIME `CHECK`. |
| `0028_hr_governance_approvals.sql` | Owner approval columns & statuses across `staff_members`, `staff_applications`, `staff_advances`, `payroll_runs`. |
| `0029_hr_rls_nullif.sql` | Normalizes `staff_applications` RLS policy with `NULLIF(..., '')::uuid`. |
| `0030_hr_indexes_and_usage_sync.sql` | Syncs `platform_tenant_usage_summary()` `total_staff` to `ACTIVE + APPROVED` staff; adds 4 composite HR/payroll indexes. |

---

## 9. Behavioral, Data Flow & State Machine Diagrams

### 9.1 Data Flow Diagram (DFD Level 1)

```mermaid
flowchart LR
    Public["Public Applicants & Parents"]
    Staff["School Staff & Owner"]
    Admin["Platform Super Admin"]

    P1(("1.0 Auth & Tenant Resolver"))
    P2(("2.0 SIS & Admissions"))
    P3(("3.0 Fee Billing & Double-Entry Ledger"))
    P4(("4.0 Academics, Attendance & Calendar"))
    P5(("5.0 Staff, HR & Payroll Engine"))
    P6(("6.0 PDF & Hardcopy Renderer"))

    D1[("D1 Platform & Sessions DB")]
    D2[("D2 SIS & Admissions Tables")]
    D3[("D3 Finance & Ledger Tables")]
    D4[("D4 Academics & Attendance Tables")]
    D5[("D5 HR & Payroll Tables")]

    Public -->|Online Admission & Job Form| P2
    Public -->|View Public Calendar| P4
    Staff -->|Credentials & Actions| P1
    Admin -->|2FA Login & Oversight| P1

    P1 -->|Verified Tenant Context| P2
    P1 -->|Verified Tenant Context| P3
    P1 -->|Verified Tenant Context| P4
    P1 -->|Verified Tenant Context| P5
    P1 <--> D1

    P2 <--> D2
    P2 -->|Admission Fee Package| P3
    P3 <--> D3
    P4 <--> D4
    P5 <--> D5
    P5 -->|Approved Advances & Finalized Payroll| P3

    D2 --> P6
    D3 --> P6
    D4 --> P6
    D5 --> P6
    P6 -->|A4 PDFs & 80mm Thermal| Staff
    P6 -->|A4 Application Hardcopy| Public
```

### 9.2 Sequence Diagram — Fee Collection, Idempotency & Ledger Posting

```mermaid
sequenceDiagram
    autonumber
    participant Cashier as Accountant / Owner UI
    participant Outbox as Offline Outbox Store
    participant API as POST /api/tenant/fees/payments
    participant FeeSvc as FeesService.collectPayment
    participant AcctSvc as AccountingService
    participant PG as PostgreSQL (RLS + Triggers)

    Cashier->>API: Submit Payment (challanId, amountMinor, mode, bankReceipt, Idempotency-Key)
    alt Browser Offline
        Cashier->>Outbox: Queue mutation with UUID Idempotency-Key
        Outbox->>API: Auto-replay on Reconnect
    end
    API->>PG: BEGIN + SET LOCAL role=stacklyra_app, tenant_id
    API->>PG: Lookup idempotency_keys
    alt Duplicate Key Found
        PG-->>API: Return cached receipt response
    else Fresh Payment
        API->>FeeSvc: Lock challan FOR UPDATE & verify balanceMinor >= amountMinor
        FeeSvc->>PG: Allocate RCP-YYYY-NNNN & INSERT fee_payments
        FeeSvc->>AcctSvc: Post Journal (Dr 1010 Cash / 1020 Bank, Cr 1200 Fee Receivable)
        AcctSvc->>PG: INSERT journal_entries + journal_lines
        FeeSvc->>PG: UPDATE fee_challans (paidMinor, balanceMinor, status)
        FeeSvc->>PG: INSERT tenant_audit_logs + SAVE idempotency_keys + COMMIT
        PG->>PG: Deferred Trigger asserts SUM(debit) == SUM(credit)
    end
    API-->>Cashier: Return Receipt JSON (Ready for 80mm / A4 Print)
```

### 9.3 Sequence Diagram — HR Governance Approval Workflow

```mermaid
sequenceDiagram
    autonumber
    participant Applicant as Public Applicant (/hire/slug)
    participant HR as HR Manager (Staff & HR)
    participant Owner as School Owner (hr:approve)
    participant Svc as HrHiring / Staff / Payroll Service
    participant Ledger as Accounting Ledger (PG)

    Applicant->>Svc: Submit Public Hiring Form (/api/public/hiring/slug)
    Svc-->>HR: Application HR-YYYY-NNNN created (status=APPLIED)
    HR->>Svc: Review, Interview & Submit Hire Package
    Svc->>Svc: Lock application (status=PENDING_APPROVAL)
    Note over HR,Svc: HR edit/re-hire/delete rejected with 403 OWNER_REVIEW_LOCKED
    Owner->>Svc: Approve Application (POST /decision -> APPROVE)
    Svc->>Svc: Create ACTIVE + APPROVED StaffMember + optional User Login
    HR->>Svc: Create Draft Payroll Run & Submit for Owner Approval
    Svc-->>Owner: Run status=PENDING_APPROVAL (Owner Pending Approvals Banner)
    Owner->>Svc: Approve & Finalize Payroll Run
    Svc->>Ledger: Post Journal (Dr 5010 Salaries, Cr 2010 Payable, Cr 2020 Tax, Cr 1300 Advances)
    Owner->>Svc: Disburse Salaries (payroll:pay — Owner or Accountant only)
    Svc->>Ledger: Post Disbursement Journal (Dr 2010 Payable, Cr 1010 Cash / 1020 Bank)
```

### 9.4 Core Lifecycle State Machines

#### A. Tenant Subscription Lifecycle
```mermaid
stateDiagram-v2
    [*] --> TRIALING : School Provisioned
    TRIALING --> ACTIVE : IBFT Approved / Gateway Paid
    TRIALING --> PAST_DUE : Trial Expired
    ACTIVE --> PAST_DUE : Renewal Overdue
    PAST_DUE --> ACTIVE : Invoice Settled
    PAST_DUE --> SUSPENDED : Grace Elapsed (Read-Only Write Lock)
    SUSPENDED --> ACTIVE : Admin Reactivation
    ACTIVE --> CANCELLED : Cancelled
    SUSPENDED --> CANCELLED : Terminated
```

#### B. Fee Challan Lifecycle
```mermaid
stateDiagram-v2
    [*] --> UNPAID : Challan Generated
    UNPAID --> PARTIAL : Partial Payment
    UNPAID --> PAID : Full Payment
    PARTIAL --> PAID : Balance Settled
    PARTIAL --> UNPAID : Payment Reversed
    PAID --> PARTIAL : Partial Reversal
    PAID --> UNPAID : Full Reversal
    UNPAID --> VOID : Challan Voided (No Payments)
```

#### C. Payroll Run Governance Lifecycle
```mermaid
stateDiagram-v2
    [*] --> DRAFT : Create Monthly Run
    DRAFT --> PENDING_APPROVAL : HR Submits for Owner Review
    PENDING_APPROVAL --> REJECTED : Owner Rejects with Reason
    REJECTED --> PENDING_APPROVAL : HR Adjusts & Resubmits
    PENDING_APPROVAL --> FINALIZED : Owner Approves & Posts Journal
    DRAFT --> FINALIZED : Owner Direct Finalize
    FINALIZED --> DRAFT : Owner Reopens (No Payments, Reverses Journal)
    FINALIZED --> PAID : All Payslips Disbursed
```

---

## 10. Interface, REST API & Print Specifications

### 10.1 API Contract Conventions
- **Media Type**: `application/json; charset=utf-8` with `Cache-Control: no-store`.
- **Error Envelope**: `{ "error": string, "code": string }` using consistent HTTP statuses (`400` validation/domain error, `401` unauthenticated, `402` SaaS quota/feature limit, `403` RBAC/write-lock/owner-lock, `404` not found, `409` duplicate/conflict, `429` rate limited, `500` server error with correlation ref).
- **Pagination Convention**: `?page=1&limit=25` returning `{ items/entries/logs, pagination: { page, limit, total, totalPages } }`.

### 10.2 Complete API Route Namespace Summary (`140` Endpoints)

| Namespace | Count | Representative Endpoints & Methods |
| :--- | :---: | :--- |
| **Auth & Health** | 3 | `POST/DELETE /api/auth/tenant/login`, `POST/DELETE /api/auth/platform/login`, `GET /api/health` |
| **SaaS, Webhooks & Cron** | 5 | `GET /api/saas/plans`, `GET /api/saas/check-slug`, `POST /api/saas/provision`, `POST /api/webhooks/billing/[provider]`, `POST /api/cron/subscriptions` |
| **Platform Admin** | 6 | `GET /api/platform/overview`, `GET /api/platform/audit-logs`, `POST /api/platform/billing/ibft`, `GET/POST /api/platform/tenants`, `PATCH/DELETE /api/platform/tenants/[id]`, `POST /api/platform/tenants/[id]/action` |
| **Public Unauthenticated** | 3 | `GET/POST /api/public/admissions/[slug]`, `GET/POST /api/public/hiring/[slug]`, `GET /api/public/calendar/[slug]` |
| **Workspace Core & Users** | 7 | `GET /api/tenant/bootstrap`, `GET/PUT /api/tenant/branding`, `GET/POST /api/tenant/billing`, `GET /api/tenant/audit-logs`, `GET/POST /api/tenant/users`, `PATCH/DELETE /api/tenant/users/[id]`, `POST /api/tenant/users/bulk` |
| **SIS & Student 360°** | 15 | `/api/tenant/classes/*`, `/api/tenant/sections/*`, `/api/tenant/students/*` (CRUD, bulk, transfer, extras, profile, PTM, activities) |
| **Admissions & Certificates** | 14 | `/api/tenant/admissions/inquiries/*` (CRUD, follow-up, admit), `/api/tenant/admissions/settings`, `/api/tenant/certificates/*`, `/api/tenant/custom-fields/*`, `/api/tenant/families/lookup` |
| **Fees & Accounting** | 24 | `/api/tenant/fees/*` (structures, discounts, challans, export, waive-fine, defaulters, payments, receipt, reverse, families, fines, items, student admission-package/advance/refund), `/api/tenant/ledger`, `/api/tenant/fiscal-periods` |
| **Attendance** | 5 | `/api/tenant/attendance`, `/api/tenant/attendance/reports`, `/api/tenant/attendance/lectures`, `/api/tenant/attendance/lectures/[slotId]`, `/api/tenant/attendance/subject-report` |
| **Academics, Exams & Studio** | 21 | `/api/tenant/academics/*` (subjects, class-subjects, study-groups, grading), `/api/tenant/exams/*` (terms, papers, bulk-max, marks, class-sheet, date-sheet, remarks, results, combined-results, date-sheet-plans + apply) |
| **Timetable & Calendar** | 10 | `/api/tenant/timetable/*` (versions, periods, slots, activate, copy-day, clear-section), `/api/tenant/calendar/*` |
| **Staff, HR & Payroll** | 27 | `/api/tenant/staff/*` (directory, approval, salary, attendance, import-logins, hiring CRUD/decision/hire/settings), `/api/tenant/payroll/*` (components, advances + decision, runs + submit/reject/recalculate/finalize/reopen, payslips, pay) |

### 10.3 Pages, Public Portals & Hardcopy Exports (`18` Pages)

| Category | Routes / Generators | Format & Key Features |
| :--- | :--- | :--- |
| **App Portals** | `/`, `/login`, `/signup`, `/workspace`, `/platform-admin` | Host-aware school login, dynamic 14-module workspace, 2FA Platform Control Plane |
| **Public Portals** | `/apply/[slug]`, `/hire/[slug]`, `/calendar/[slug]`, `/calendar/[slug]/[year]` | Unauthenticated forms with A4 printable confirmation sheets & public school calendar |
| **A4 Print Pages** | `/print/certificate`, `/print/family-voucher`, `/print/timetable`, `/print/exams/award-list`, `/print/exams/date-sheet`, `/print/exams/result-cards`, `/print/exams/studio`, `/print/payroll/payslips`, `/print/payroll/salary-sheet` | Dedicated light-mode print shells with direct Print & PDF download toolbar |
| **Client PDF / Thermal / Excel** | `src/lib/pdf/*`, `src/lib/print/thermal-receipt.ts`, `src/lib/excel-export.ts` | 3-copy A4 challans, 80mm (`72mm` safe) thermal fee receipts, daily/weekly/monthly attendance registers, Student 360° dossiers, categorized defaulter reports, HR profiles, native Excel `.xls` & CSV |

---

## 11. Security Architecture & STRIDE Threat Model

| STRIDE Category | Concrete Threat | Implemented Technical Control |
| :--- | :--- | :--- |
| **Spoofing** | Forged session cookies, credential stuffing, or admin hijacking | HMAC-SHA256 `HttpOnly` JWTs; per-user salted `scrypt` password hashes; mandatory RFC 6238 TOTP 2FA + AES-256-GCM secrets + replay protection for Platform Super Admins; DB-backed sliding-window rate limits. |
| **Tampering** | Mutating posted ledger lines, HR bypassing Owner approval, or marks inflation | Append-only DB triggers & deferred balance trigger on ledger; `OWNER_REVIEW_LOCKED` & `APPLICATION_REJECTED` locks on HR hiring; server-side `0 <= obtainedMarks <= totalMarks` check; CSV formula-injection neutralization. |
| **Repudiation** | Disputed fee reversals, salary approvals, or tenant status changes | Transactional `tenant_audit_logs` & `platform_audit_logs` capturing actor, role, entity, summary, and timestamp inside the same ACID transaction. |
| **Information Disclosure** | Cross-tenant SQL leak, teacher accessing other sections, HR accessing finance/SIS, or slug enumeration | PostgreSQL `FORCE RLS` + `NOBYPASSRLS` (`stacklyra_app`); dynamic `teacher-scope.ts`; salary redaction without `payroll:view`; HR audit log scoping; uniform `404` on disabled public form slugs; PII stripped from offline browser snapshot. |
| **Denial of Service** | Oversized base64 uploads, public form spam, or pool saturation | `readJson(req, maxBytes)` caps; MIME & length `CHECK` constraints on photos/logos/bank slips; `200/day` per-school daily submission caps on `/apply` & `/hire`; single-slot bootstrap; bulk photo omission; composite DB indexes. |
| **Elevation of Privilege** | HR self-approving payroll, HR creating non-HR logins, or Accountant modifying users | Strict `EduPermission` checks in `tenantRoute`; `users:manage` & `hr:approve` exclusively on `TENANT_OWNER`; `CreateUserSchema` locked to `role: "HR"`; `payroll:pay` restricted to Owner & Accountant; `FORBIDDEN_LOGIN_LINK` prevents HR linking `userId`. |

---

## 12. Testing, Verification, Deployment Operations & Revision History

### 12.1 Automated Verification Commands

| Command | Scope | Pass Requirement |
| :--- | :--- | :--- |
| `npm run typecheck` | Full TypeScript strict check (`tsc --noEmit`) | `0` errors |
| `npm run build` | Production Next.js 16 webpack compilation | All routes build cleanly (`81/81`) |
| `npm run db:migrate` | Advisory-locked sequential execution of `0000`–`0030` | `0` failed migrations |
| `npm run db:verify-rls` | Cross-tenant RLS isolation, ledger balance trigger, SUSPENDED lock, 402 plan quotas, `plans` catalog, host parser, calendar & hiring DB checks | `10/10` PASS |
| `npm run db:verify-payroll` | Salary calc, absences, FIFO advance recovery, RBAC redaction, HR governance locks (`OWNER_REVIEW_LOCKED`, `APPLICATION_REJECTED`, `FORBIDDEN_LOGIN_LINK`), payroll journals, disbursements, reopen reversals, RLS isolation | `53/53` PASS |
| `npm run db:verify-exams` | Exam terms, per-subject max marks, grade bands, rankings, remarks, teacher scoping | All PASS |
| `npm run db:verify-timetable` | Bell periods, teacher/room clash checks, teacher scope, lecture attendance | All PASS |
| `npm run db:verify-admissions` | Inquiries, family vouchers, installments, advances, late fines, deposits, certificates | All PASS |

### 12.2 Production Environment & Operations
- **Required Env Vars**: `DATABASE_URL` (transaction pooler), `DATABASE_MIGRATION_URL` (direct session connection), `JWT_SECRET` (≥32 chars), `PLATFORM_TOTP_ENCRYPTION_KEY`, `PLATFORM_ADMIN_PASSWORD` (initial bootstrap), `NEXT_PUBLIC_ROOT_DOMAIN=edu.stacklyra.com`, `PLATFORM_ADMIN_HOST`, `CRON_SECRET`, `PUBLIC_SIGNUP_ENABLED` (`false` by default).
- **Daily Lifecycle Cron**: `vercel.json` invokes `/api/cron/subscriptions` daily (Bearer `CRON_SECRET`) to transition overdue subscriptions (`PAST_DUE` / `SUSPENDED`) and prune expired rate limits, revoked sessions, and 30-day idempotency keys.
- **CI Pipeline**: `.github/workflows/ci.yml` executes `npm ci`, `npm run typecheck`, `npm audit --omit=dev --audit-level=high`, and `npm run build` on pushes and PRs to `main`.

### 12.3 Document Revision History

| Version | Date | Author / Scope | Summary of Changes |
| :--- | :---: | :--- | :--- |
| `1.0.0` (`App v0.9.7`) | `2026-12-30` | Initial Full IEEE 830/1016 Specification | Documented complete `v0.9.7` architecture: 68 PostgreSQL tables (`0000`–`0030`), 140 REST API endpoints, 11 domain modules, 32 RBAC permissions, consolidated `Staff & HR -> Logins & Access`, unified `Card`/`AlertBanner`/`FilterChip`/`Button` M3 Expressive + Graphite Dark design system, UML class/ERD/DFD/sequence/state diagrams, STRIDE threat model, and verification suite. |
| `1.0.1` (`App v0.9.7`) | `2026-12-30` | Repository & UI Dead-Code Cleanup | Removed unused `.claude/launch.json`, unused barrel `src/components/ui/index.ts`, and dead UI exports (`CompactField`, `ThemeSelector`); verified zero unused npm dependencies and zero orphan public assets. |
