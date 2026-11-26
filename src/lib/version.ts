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
export const EDU_RELEASE_STAGE = "Phase 1 MVP · SaaS Beta";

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
