"use client";

import React, { useState } from "react";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Globe,
  HelpCircle,
  LifeBuoy,
  Mail,
  MessageCircle,
  Sparkles,
  Wrench,
} from "lucide-react";
import { Button, Card, PageHeader, StatusChip } from "@/components/ui/m3";
import { StackLyraLogo } from "@/components/ui/StackLyraLogo";
import {
  EDU_AUTHOR,
  EDU_RELEASES,
  EDU_RELEASE_STAGE,
  EDU_SUPPORT_CONTACT,
  EDU_VERSION_TAG,
} from "@/lib/version";

interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

const FAQS: FaqItem[] = [
  {
    id: "matric-groups",
    question: "How do Pakistan Matric study groups (Biology Science, Computer Science, Arts) work?",
    answer:
      "Any 9th or 10th class automatically gets Biology Science, Computer Science, and Arts study groups. Applicants select their group on the online admission form, and when your office clicks Admit, the chosen group carries directly onto the student's enrollment. You can also customize or add groups anytime under Exams → Setup.",
  },
  {
    id: "fee-structure",
    question: "How do I configure Monthly Tuition, Security Fee, AC Charges, and Admission Fees?",
    answer:
      "Open Fees → Structures to set charges for a single class or choose 'All Classes' to apply school-wide defaults (such as Security Fee, AC Charges, Admission Fee, Registration Fee, or Annual Dues) in one click. Those defaults appear automatically on your online admission form.",
  },
  {
    id: "editable-admission-fees",
    question: "Can our office adjust fees or allow 2–3 installments when admitting a student?",
    answer:
      "Yes. While the online form displays your standard default values, admitting a student from Students or Admissions Inquiries pre-fills all charges (Monthly Tuition, Admission, Registration, Annual Dues, AC Charges, and Refundable Security Fee) as editable fields. You can adjust any amount for scholarships or discounts, split Annual Dues into 1–3 monthly installments (with other charges billed in full on Voucher #1), and choose a custom voucher due date.",
  },
  {
    id: "a4-hardcopy",
    question: "How can applicants get a printable A4 hardcopy of their online admission form?",
    answer:
      "Right after submitting the online admission link (/apply/your-school), the confirmation page displays the full application summary, reference number, passport photo box, subjects, default fee schedule, and signature lines formatted for A4 portrait printing. Clicking 'Print A4 Hardcopy' prints cleanly or saves as a PDF.",
  },
  {
    id: "offline-sync",
    question: "What happens if school internet disconnects during attendance or fee collection?",
    answer:
      "Attendance roll calls and fee collections made while offline are stored safely in your browser's local queue and automatically sync once connectivity returns. Check the top bar's Online / Syncing indicator before signing out on a shared office computer.",
  },
  {
    id: "roles-access",
    question: "How do I limit what Teachers, Accountants, and Principals can see or edit?",
    answer:
      "Manage staff accounts under Settings & Team. Teachers automatically see only the sections and exam papers assigned to them on the timetable/setup, Accountants handle fees and admissions without altering school-wide settings, and Owners/Principals retain administrative approvals.",
  },
  {
    id: "custom-branding",
    question: "Can we display our own school name and logo instead of StackLyra?",
    answer:
      "Yes. School Owners can open Settings & Team → School Branding to upload the school logo and enter the school display name. Your branding appears on the workspace sidebar, sign-in portal, online admission form, PDF fee challans, reports, and certificates.",
  },
  {
    id: "pdf-printing",
    question: "Where do I download hardcopy PDFs for challans, attendance, and student reports?",
    answer:
      "Every operational module has direct PDF export: download 3-copy fee challans and registers under Fees, daily/weekly/monthly attendance registers under Attendance, date sheets and result cards under Exams, payslips under Payroll, and complete Student 360° Dossiers by clicking any student's name.",
  },
];

const TROUBLESHOOTING_ITEMS = [
  {
    title: "Can't sign in or forgot password",
    detail:
      "Double-check your School Workspace Slug (lowercase, no spaces) and username. Staff passwords can be reset by your School Owner under Settings & Team.",
  },
  {
    title: "Payroll or Double-Entry Ledger tab is locked",
    detail:
      "Payroll and Double-Entry Ledger are included on the Growth and Enterprise plans. School Owners can review or upgrade the active plan under Subscription & Billing.",
  },
  {
    title: "Study group or fee missing on the online admission form",
    detail:
      "Confirm the class has study groups under Exams → Setup (use 'Add Matric Groups' for 9th/10th) and verify amounts under Fees → Structures. Reload the public form afterward.",
  },
  {
    title: "Browser print preview cuts off or looks dark on A4",
    detail:
      "In the browser print dialog, set Paper Size to A4, Orientation to Portrait, Scale to Default (100%), and enable 'Background graphics' for crisp headers and tables.",
  },
  {
    title: "Changes didn't appear or sync indicator shows pending",
    detail:
      "Check your internet connection and refresh once the top bar returns to Online. If an error banner persists, copy your support diagnostics below and share it with us.",
  },
];

function GithubGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.11.78-.25.78-.55 0-.27-.01-1.17-.02-2.12-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.47.11-3.06 0 0 .97-.31 3.18 1.18a11.06 11.06 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.77.11 3.06.74.8 1.19 1.83 1.19 3.09 0 4.42-2.7 5.39-5.27 5.68.42.36.79 1.07.79 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.67.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

export default function AboutView() {
  const [openFaqId, setOpenFaqId] = useState<string>(FAQS[0].id);
  const [copiedDiag, setCopiedDiag] = useState(false);

  const recentReleases = EDU_RELEASES.slice(0, 3);
  const whatsappDigits = EDU_SUPPORT_CONTACT.whatsapp.replace(/\D+/g, "");

  async function copyDiagnostics() {
    const info = [
      `App: StackLyra Edu ${EDU_VERSION_TAG} (${EDU_RELEASE_STAGE})`,
      `Host: ${typeof window !== "undefined" ? window.location.host : "—"}`,
      `Time: ${new Date().toISOString()}`,
      `Browser: ${typeof navigator !== "undefined" ? navigator.userAgent : "—"}`,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(info);
      setCopiedDiag(true);
      setTimeout(() => setCopiedDiag(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="About & Help Center"
        subtitle="FAQs, troubleshooting, developer support contact, and recent updates"
        actions={
          <div className="flex items-center gap-2">
            <StatusChip label={EDU_VERSION_TAG} variant="primary" />
            <StatusChip label={EDU_RELEASE_STAGE} variant="neutral" />
          </div>
        }
      />

      {/* Product Summary Banner (no technical stack jargon) */}
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <StackLyraLogo size={56} className="shrink-0 drop-shadow-xs" />
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg sm:text-xl font-bold text-md-on-surface tracking-tight">
                StackLyra Edu — School Management Workspace
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-md-primary-container text-md-on-primary-container text-xs font-mono font-semibold">
                {EDU_VERSION_TAG}
              </span>
            </div>
            <p className="text-sm text-md-on-surface-variant leading-relaxed">
              Built for Pakistani schools to manage admissions, classes &amp; Matric study groups,
              daily and subject attendance, exams &amp; date sheets, fee challans, staff payroll,
              and printable hardcopy records in one dedicated workspace.
            </p>
            <div className="text-xs text-md-on-surface-variant pt-0.5">
              {EDU_AUTHOR.tagline} · Press{" "}
              <kbd className="px-1.5 py-0.5 rounded bg-md-surface-container-high font-mono text-[11px] text-md-on-surface">
                Ctrl+K
              </kbd>{" "}
              /{" "}
              <kbd className="px-1.5 py-0.5 rounded bg-md-surface-container-high font-mono text-[11px] text-md-on-surface">
                Cmd+K
              </kbd>{" "}
              anytime to jump between modules.
            </div>
          </div>
        </div>
      </Card>

      {/* Main Help Grid: FAQs + Contact & Troubleshooting */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left 7 Cols: Interactive FAQs */}
        <Card className="lg:col-span-7 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-md-on-surface">
                Frequently Asked Questions
              </h3>
              <p className="text-xs text-md-on-surface-variant mt-0.5">
                Quick answers for day-to-day admissions, fees, exams, and office workflows
              </p>
            </div>
            <span className="w-10 h-10 rounded-xl bg-md-primary-container text-md-on-primary-container flex items-center justify-center shrink-0">
              <HelpCircle className="w-5 h-5" />
            </span>
          </div>

          <div className="divide-y divide-md-divider border-t border-md-divider">
            {FAQS.map((item) => {
              const isOpen = openFaqId === item.id;
              return (
                <div key={item.id} className="py-2.5">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqId(isOpen ? "" : item.id)}
                    className="w-full flex items-center justify-between gap-3 text-left py-1 cursor-pointer group"
                  >
                    <span className="text-sm font-semibold text-md-on-surface group-hover:text-md-primary transition-colors">
                      {item.question}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-md-on-surface-variant shrink-0 transition-transform duration-200 ${
                        isOpen ? "rotate-180 text-md-primary" : ""
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <p className="text-xs sm:text-sm text-md-on-surface-variant leading-relaxed pt-2 pr-6">
                      {item.answer}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </Card>

        {/* Right 5 Cols: Developer Contact + Troubleshooting */}
        <div className="lg:col-span-5 space-y-5 min-w-0">
          <Card className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-md-on-surface">
                  Developer &amp; Support Contact
                </h3>
                <p className="text-xs text-md-on-surface-variant mt-0.5">
                  {EDU_AUTHOR.name} · {EDU_AUTHOR.role} · {EDU_SUPPORT_CONTACT.hours}
                </p>
              </div>
              <span className="w-10 h-10 rounded-xl bg-md-secondary-container text-md-on-secondary-container flex items-center justify-center shrink-0">
                <LifeBuoy className="w-5 h-5" />
              </span>
            </div>

            <div className="space-y-2.5">
              <a
                href={`mailto:${EDU_SUPPORT_CONTACT.supportEmail}?subject=${encodeURIComponent(
                  `StackLyra Edu Support (${EDU_VERSION_TAG})`
                )}`}
                className="group flex items-center justify-between gap-3 p-3 rounded-xl border border-md-outline-variant bg-md-surface-container-low/60 hover:bg-md-primary-container/35 hover:border-md-primary transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-md-primary text-md-on-primary flex items-center justify-center shrink-0">
                    <Mail className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-md-on-surface">
                      Troubleshooting &amp; Help Desk
                    </div>
                    <div className="text-xs font-mono text-md-on-surface-variant truncate">
                      {EDU_SUPPORT_CONTACT.supportEmail}
                    </div>
                  </div>
                </div>
                <ArrowUpRight className="w-4 h-4 text-md-on-surface-variant group-hover:text-md-primary shrink-0" />
              </a>

              <a
                href={`mailto:${EDU_SUPPORT_CONTACT.developerEmail}?subject=${encodeURIComponent(
                  `StackLyra Edu Feedback / Feature Request (${EDU_VERSION_TAG})`
                )}`}
                className="group flex items-center justify-between gap-3 p-3 rounded-xl border border-md-outline-variant bg-md-surface-container-low/60 hover:bg-md-primary-container/35 hover:border-md-primary transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-md-secondary-container text-md-on-secondary-container flex items-center justify-center shrink-0">
                    <Mail className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-md-on-surface">
                      Direct Developer Contact ({EDU_AUTHOR.name})
                    </div>
                    <div className="text-xs font-mono text-md-on-surface-variant truncate">
                      {EDU_SUPPORT_CONTACT.developerEmail}
                    </div>
                  </div>
                </div>
                <ArrowUpRight className="w-4 h-4 text-md-on-surface-variant group-hover:text-md-primary shrink-0" />
              </a>

              {whatsappDigits && (
                <a
                  href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent(
                    `Assalam-o-Alaikum, I need help with StackLyra Edu (${EDU_VERSION_TAG}).`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center justify-between gap-3 p-3 rounded-xl border border-md-outline-variant bg-md-surface-container-low/60 hover:bg-md-success-container/45 hover:border-md-success transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-md-success-container text-md-on-success-container flex items-center justify-center shrink-0">
                      <MessageCircle className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-md-on-surface">
                        WhatsApp Support
                      </div>
                      <div className="text-xs font-mono text-md-on-surface-variant truncate">
                        {EDU_SUPPORT_CONTACT.whatsapp}
                      </div>
                    </div>
                  </div>
                  <ArrowUpRight className="w-4 h-4 text-md-on-surface-variant group-hover:text-md-success shrink-0" />
                </a>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <a
                  href={EDU_SUPPORT_CONTACT.websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center justify-between gap-2 p-2.5 rounded-xl border border-md-outline-variant bg-md-surface-container-low/60 hover:border-md-primary transition min-w-0"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Globe className="w-4 h-4 text-md-primary shrink-0" />
                    <span className="text-xs font-semibold truncate">
                      {EDU_SUPPORT_CONTACT.websiteLabel}
                    </span>
                  </div>
                  <ArrowUpRight className="w-3.5 h-3.5 text-md-on-surface-variant shrink-0" />
                </a>
                <a
                  href={EDU_SUPPORT_CONTACT.githubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center justify-between gap-2 p-2.5 rounded-xl border border-md-outline-variant bg-md-surface-container-low/60 hover:border-md-primary transition min-w-0"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-md-on-surface shrink-0">
                      <GithubGlyph />
                    </span>
                    <span className="text-xs font-mono font-semibold truncate">
                      {EDU_SUPPORT_CONTACT.githubHandle}
                    </span>
                  </div>
                  <ArrowUpRight className="w-3.5 h-3.5 text-md-on-surface-variant shrink-0" />
                </a>
              </div>
            </div>
          </Card>

          <Card variant="tonal" className="space-y-3.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-md-on-surface">
                  Quick Troubleshooting
                </h3>
                <p className="text-xs text-md-on-surface-variant mt-0.5">
                  Common fixes before reaching out to support
                </p>
              </div>
              <span className="w-10 h-10 rounded-xl bg-md-surface-container-lowest text-md-primary flex items-center justify-center shrink-0">
                <Wrench className="w-5 h-5" />
              </span>
            </div>

            <div className="space-y-2">
              {TROUBLESHOOTING_ITEMS.map((item) => (
                <div
                  key={item.title}
                  className="p-3 rounded-xl bg-md-surface-container-lowest border border-md-outline-variant/60 space-y-1"
                >
                  <div className="text-xs font-semibold text-md-on-surface">{item.title}</div>
                  <p className="text-xs text-md-on-surface-variant leading-relaxed">
                    {item.detail}
                  </p>
                </div>
              ))}
            </div>

            <div className="pt-1 flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] text-md-on-surface-variant">
                Need to report an issue? Include version info:
              </span>
              <Button
                variant="outlined"
                size="sm"
                icon={copiedDiag ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                onClick={() => void copyDiagnostics()}
              >
                {copiedDiag ? "Copied!" : "Copy Support Info"}
              </Button>
            </div>
          </Card>
        </div>
      </div>

      {/* Last 3 Version Updates Only */}
      <Card className="space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-md-primary shrink-0" />
            <div>
              <h3 className="text-base font-semibold text-md-on-surface">
                Recent Updates
              </h3>
              <p className="text-xs text-md-on-surface-variant">
                Latest {recentReleases.length} version releases
              </p>
            </div>
          </div>
          <StatusChip label={`Current: ${EDU_VERSION_TAG}`} variant="primary" />
        </div>

        <div className="space-y-3">
          {recentReleases.map((rel, idx) => (
            <div
              key={rel.version}
              className="p-4 rounded-xl bg-md-surface-container-low border border-md-outline-variant/60 space-y-2.5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <StatusChip
                  label={rel.version}
                  variant={idx === 0 ? "primary" : "neutral"}
                />
                {idx === 0 && <StatusChip label="Latest" variant="success" />}
                <span className="text-sm font-semibold text-md-on-surface">
                  {rel.summary}
                </span>
              </div>
              <ul className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                {rel.highlights.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2 text-xs text-md-on-surface-variant"
                  >
                    <CheckCircle2 className="w-4 h-4 text-md-primary shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
