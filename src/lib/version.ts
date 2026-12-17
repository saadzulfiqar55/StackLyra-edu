import packageJson from "../../package.json";

export interface SocialLinkItem {
  id: "github" | "linkedin" | "x" | "instagram";
  label: string;
  handle: string;
  href: string;
  isConfigured: boolean;
}

export interface ReleaseNoteItem {
  version: string;
  stage: string;
  summary: string;
  highlights: string[];
}

/** Single source of truth derived from package.json ("0.5.0" baseline). */
export const EDU_VERSION = packageJson.version;
export const EDU_VERSION_TAG = `v${EDU_VERSION}`;
export const EDU_RELEASE_STAGE = "SaaS Beta";

export const EDU_AUTHOR = {
  name: "Saad",
  role: "Owner, Creator & Lead Engineer",
  tagline: "Designed & Engineered by Saad",
};

export const EDU_SOCIAL_LINKS: SocialLinkItem[] = [
  {
    id: "github",
    label: "GitHub",
    handle: "@saadzulfiqar55",
    href: "https://github.com/saadzulfiqar55",
    isConfigured: true,
  },
  {
    id: "linkedin",
    label: "LinkedIn",
    handle: "LinkedIn Home",
    href: "https://www.linkedin.com",
    isConfigured: false,
  },
  {
    id: "x",
    label: "X (Twitter)",
    handle: "X Home",
    href: "https://x.com",
    isConfigured: false,
  },
  {
    id: "instagram",
    label: "Instagram",
    handle: "Instagram Home",
    href: "https://www.instagram.com",
    isConfigured: false,
  },
];

export const EDU_VERSION_POLICY = {
  minorStep: "+0.0.1",
  majorStep: "+0.1.0",
  baseline: "v0.5.0",
  note: "Pre-1.0 versioning while undergoing real-world school validation: +0.0.1 for patches/minor updates (0.5.0 → 0.5.1), +0.1.0 for major milestones (0.5.x → 0.6.0), reserving v1.0.0 for verified live production.",
};

export const EDU_RELEASES: ReleaseNoteItem[] = [
  {
    version: "v0.9.7",
    stage: EDU_RELEASE_STAGE,
    summary:
      "Post-audit RLS entitlement & multi-host session regression fixes, strict CSRF port normalization, and clean production readiness sign-off.",
    highlights: [
      "Added tenant read-only RLS policy on public.plans (migration 0020) so Growth & Enterprise entitlements and billing plan catalogs resolve accurately under stacklyra_app",
      "Fixed tenant session host-binding on shared/Vercel preview hosts while preserving strict cross-tenant isolation on subdomains and verified custom domains",
      "Normalized default HTTP/HTTPS ports in proxy CSRF origin validation and synchronized DB trigger function grants in db-migrate.ts",
      "Expanded live RLS integration test coverage to verify Growth-plan entitlement resolution, plan catalog reads, and shared host parsing",
    ],
  },
  {
    version: "v0.9.5",
    stage: EDU_RELEASE_STAGE,
    summary:
      "Production security & scale hardening, Platform 2FA, Student 360° Portfolio, Date Sheet Studio, Combined Exam Results, Admission Fee Packages, and Material 3 Expressive UI unification.",
    highlights: [
      "Platform Control Plane RLS lockdown (PostgREST-safe), hardened TOTP 2FA with AAD encryption, keyed recovery codes, nonce-bound challenges, and persistent 2FA audit logs",
      "Anti-spoofing & rate-limiting overhaul: rightmost proxy IP extraction, safe Host header parsing, fail-closed CSRF checks, streaming body caps, and webhook amount/subscription verification",
      "High-scale DB performance: batched monthly challan generation (50x–100x faster), 14 new composite indexes, batched staff attendance/users import, and paginated platform/workspace logs",
      "Strict RBAC/PII isolation across Exam Class Sheets & Student 360° Portfolio, school-local timezone accounting, React error boundaries, and unified M3 Expressive spacing, tables & dialogs",
    ],
  },
  {
    version: "v0.9.0",
    stage: EDU_RELEASE_STAGE,
    summary:
      "Admissions & fee depth: inquiries with an online admission form, families and family payments, instalments, advances, deposits, late fines, certificates and custom fields.",
    highlights: [
      "Admission inquiries with follow-ups, duplicate checks and one-click admit; a public online form schools can share by link",
      "Family codes for siblings, a family fee voucher and one payment split across siblings' challans",
      "Per-student charges in monthly instalments, refundable security deposits, advance fee payments and refunds",
      "Automatic late fines (fixed or per day, with grace days and a cap) that can be waived; numbered leaving, character and bonafide certificates; extra student fields",
    ],
  },
  {
    version: "v0.8.0",
    stage: EDU_RELEASE_STAGE,
    summary:
      "Timetable with clash checks, subject-wise attendance, and teachers limited to the sections they teach.",
    highlights: [
      "Bell schedule with periods, breaks and day-wise variations (e.g. a shorter Friday); several timetables with one active",
      "Class and teacher timetables: a teacher or room can't be booked twice in the same period; copy a day to other days",
      "Teaching load per teacher, printable class and teacher timetables, and copy-for-WhatsApp",
      "Subject-wise attendance per period with a monthly per-subject report; teachers only see their own sections",
    ],
  },
  {
    version: "v0.7.0",
    stage: EDU_RELEASE_STAGE,
    summary: "Staff & Payroll: staff profiles, staff attendance, salary heads, advances and monthly payroll posted to the ledger.",
    highlights: [
      "Staff profiles separate from logins, with CNIC, designation, bank details and one-click import from logins",
      "Daily staff attendance; absences and half days deducted from salary",
      "Allowances and withholdings (income tax, EOBI, provident fund); advances recovered in monthly instalments",
      "Payroll runs with finalise, partial and full salary payments, payslips and a printable salary sheet",
    ],
  },
  {
    version: "v0.6.0",
    stage: EDU_RELEASE_STAGE,
    summary: "Exams & Results: subjects, study groups, exam terms, marks entry, grading and printable result cards.",
    highlights: [
      "Subjects per class with a teacher per subject, and study groups such as Science and Arts",
      "Exam terms with papers, date sheets, award lists and marks entry restricted to the paper's teacher",
      "Configurable grading, class and section positions, teacher and principal remarks",
      "Printable result cards and class result sheets; marks locking per term",
    ],
  },
  {
    version: "v0.5.3",
    stage: EDU_RELEASE_STAGE,
    summary: "Security and speed hardening.",
    highlights: [
      "Separate sign-in for schools and the platform admin, with strict host separation",
      "Login rate limits, billing integrity checks and unique challan numbers",
      "Clear permission messages that say which role can do an action",
      "Faster workspace loading by fetching independent data in parallel",
    ],
  },
  {
    version: "v0.5.2",
    stage: EDU_RELEASE_STAGE,
    summary: "Reliability fixes after the first release.",
    highlights: [
      "Parent logins blocked from school-wide data until the parent portal exists",
      "Verified TLS connection to the database",
      "Faster, non-blocking password hashing",
      "Stronger form validation and clearer error messages",
    ],
  },
  {
    version: "v0.5.1",
    stage: EDU_RELEASE_STAGE,
    summary:
      "Bulk CSV/Excel importers, full Edit/Delete CRUD across school modules, and streamlined app-first entry flow.",
    highlights: [
      "Bulk CSV & Excel/Sheets paste import for Classes, Students/Guardians, and Teachers/Faculty",
      "Full Edit & Delete lifecycle controls with M3 confirmation dialogs and accounting-safe challan reversals",
      "Direct Sign In / Workspace entry on root URL with plan discovery & purchase anchored to stacklyra.com",
      "Platform Admin school provisioning modal so Saad can onboard or manage schools directly",
    ],
  },
  {
    version: "v0.5.0",
    stage: EDU_RELEASE_STAGE,
    summary:
      "Initial Multi-Tenant SaaS School Management System release with PostgreSQL RLS isolation, Integer-Paisa Double-Entry Fee Ledger, and Material Design 3 workspace.",
    highlights: [
      "Pooled PostgreSQL + Drizzle ORM with strict FORCE ROW LEVEL SECURITY via withTenantDb()",
      "Two-tier HS256 JWT + scrypt auth separating Platform Super Admin (Saad) and Tenant Roles",
      "Self-serve school signup with 14-day trial, zero demo data provisioning, and IBFT/Stripe/Paddle billing",
      "Admissions/SIS, Challans, Fee Counter POS, Double-Entry Ledger, and offline-resilient Attendance",
    ],
  },
];
