import packageJson from "../../package.json";

export interface ReleaseNoteItem {
  version: string;
  stage: string;
  summary: string;
  highlights: string[];
}

/** Single source of truth derived from package.json. */
export const EDU_VERSION = packageJson.version;
export const EDU_VERSION_TAG = `v${EDU_VERSION}`;
export const EDU_RELEASE_STAGE = "SaaS Beta";

export const EDU_AUTHOR = {
  name: "Saad",
  role: "Creator & Lead Engineer",
  tagline: "Built by Saad at StackLyra",
};

export const EDU_SUPPORT_CONTACT = {
  developerEmail: "saad@stacklyra.com",
  supportEmail: "support@stacklyra.com",
  billingEmail: "billing@stacklyra.com",
  websiteUrl: process.env.NEXT_PUBLIC_MARKETING_SITE_URL || "https://stacklyra.com",
  websiteLabel: "stacklyra.com",
  githubHandle: "@saadzulfiqar55",
  githubUrl: "https://github.com/saadzulfiqar55",
  whatsapp: process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP?.trim() || "",
  hours: "Mon–Sat · 9:00 AM – 8:00 PM PKT",
};

/** Only the last 3 version updates are displayed on the About screen. */
export const EDU_RELEASES: ReleaseNoteItem[] = [
  {
    version: "v0.9.7",
    stage: EDU_RELEASE_STAGE,
    summary:
      "Pakistan Matric study groups, unified class & school-wide fee defaults, A4 printable admission confirmation, and mobile UI polish.",
    highlights: [
      "Default Pakistan Matric study groups (Biology Science, Computer Science, Arts) auto-configured for 9th & 10th classes on the online admission form and carried straight into student enrollment",
      "Unified Fee Structures (Tuition, Security, AC Charges, Admission, Registration, Annual Dues) clearly displayed on the online form and pre-filled as editable charges during in-app admission",
      "Full A4 hardcopy printable admission confirmation sheet with passport photo box, subjects, fee breakdown, and signature block",
      "Streamlined single-screen mobile sign-in layout, responsive pagination across all tables, and verified multi-plan entitlement resolution",
    ],
  },
  {
    version: "v0.9.5",
    stage: EDU_RELEASE_STAGE,
    summary:
      "Security & scale hardening, Authenticator 2FA, Student 360° Portfolio, Date Sheet Studio, Combined Exam Results, and Admission Fee Packages.",
    highlights: [
      "Student 360° Portfolio uniting grades, attendance trends, PTM notes, sports/activities, and printable PDF dossiers",
      "Auto Date Sheet Studio with syllabus planning, elective clash handling, and combined multi-term exam result sheets",
      "Structured admission fee packages (1–3 monthly installments, custom voucher due dates) and high-speed batch monthly challan generation",
      "Mandatory authenticator-app 2FA for platform administration, stricter role & data isolation, and unified Material 3 spacing and tables",
    ],
  },
  {
    version: "v0.9.0",
    stage: EDU_RELEASE_STAGE,
    summary:
      "Admissions & fee depth: public online admission form, sibling families, instalments, advances, refundable deposits, late fines, and certificates.",
    highlights: [
      "Admission inquiries with follow-ups, duplicate detection, one-click admission, and a shareable online admission link",
      "Family codes for siblings, combined family fee vouchers, and single payments automatically split across siblings' challans",
      "Per-student instalment charges, refundable security deposits, advance fee wallets, and automatic/waivable late payment fines",
      "Numbered Leaving, Character, and Bonafide PDF certificates plus custom school-defined student fields",
    ],
  },
];
