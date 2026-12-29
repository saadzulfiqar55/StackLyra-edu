"use client";

import React, { useState } from "react";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Globe,
  Mail,
  MessageCircle,
  Sparkles,
} from "lucide-react";
import { Button, Card, PageHeader, SegmentedButton, StatusChip } from "@/components/ui/m3";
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
    question: "How do Pakistan Matric study groups (Biology, Computer Science, Arts) work?",
    answer:
      "Classes 9th and 10th automatically include Biology Science, Computer Science, and Arts groups. Applicants pick their group on the online admission form, and clicking Admit carries it onto their enrollment. You can also customize groups under Exams → Setup.",
  },
  {
    id: "fee-structure",
    question: "How do I configure Tuition, Security Fee, AC Charges, and Annual Dues?",
    answer:
      "Open Fee Counter → Structures to configure one class or choose 'All Classes' to apply school-wide defaults. Those defaults show automatically on your online admission form, and remain editable during in-office admission (with 1–3 monthly installments for Annual Dues).",
  },
  {
    id: "hr-governance",
    question: "How do Logins & Access, HR Manager, and Owner approvals work?",
    answer:
      "Only the School Owner sees the Logins & Access tab inside Staff & HR to create HR Manager accounts. HR Managers see only the Staff & HR tabs (Directory, Hiring, Attendance, Payroll, Advances). New staff, hires, advances, and monthly payroll runs are submitted by HR and approved or rejected by the School Owner.",
  },
  {
    id: "a4-hardcopy",
    question: "How can applicants print an A4 hardcopy of their online application?",
    answer:
      "Right after submitting the public Admission (/apply/slug) or Hiring (/hire/slug) form, the confirmation screen renders a full A4-ready summary with reference number, photo, details, and signature lines. Click 'Print A4 Copy' to print or save as PDF.",
  },
  {
    id: "offline-sync",
    question: "What happens if school internet disconnects during attendance or fee collection?",
    answer:
      "Attendance roll calls and fee collections saved offline queue safely in your browser and auto-sync when connectivity returns. Check the top bar's Sync indicator before signing out on shared computers.",
  },
  {
    id: "custom-branding",
    question: "Can we show our own school name and logo across the workspace and PDFs?",
    answer:
      "Yes. School Owners can open School Branding to upload the school logo and display name. It applies to the sidebar, sign-in page, public admission/hiring/calendar links, fee challans, reports, and certificates.",
  },
  {
    id: "pdf-printing",
    question: "Where do I download hardcopy PDFs for challans, attendance, and reports?",
    answer:
      "Every module includes direct PDF exports: 3-copy fee challans and defaulter reports under Fees, daily/weekly/monthly registers under Attendance, date sheets and result cards under Exams, payslips and HR appointment records under Staff & HR, and Student 360° Dossiers from any student's name.",
  },
];

const TROUBLESHOOTING_ITEMS = [
  {
    title: "Can't sign in or forgot password",
    detail:
      "Confirm your lowercase workspace slug and username. The School Owner can reset passwords under Staff & HR → Logins & Access.",
  },
  {
    title: "Payroll or Double-Entry Ledger tab is locked",
    detail:
      "Payroll and Ledger require the Growth or Enterprise plan. Owners can upgrade under Plan & Billing.",
  },
  {
    title: "Study group or fee missing on the online admission form",
    detail:
      "Verify study groups under Exams → Setup and amounts under Fee Counter → Structures, then refresh the public form.",
  },
  {
    title: "Print preview looks clipped on A4",
    detail:
      "Use Paper Size A4, Scale 100%, and enable 'Background graphics' in the browser print dialog.",
  },
  {
    title: "Pending sync indicator won't clear",
    detail:
      "Confirm internet connectivity and click Sync in the top bar. If an error persists, copy diagnostics below and share with support.",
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
  const [helpTab, setHelpTab] = useState<"FAQS" | "TROUBLESHOOTING">("FAQS");
  const [openFaqId, setOpenFaqId] = useState<string>("");
  const [openRelease, setOpenRelease] = useState<string>(EDU_RELEASES[0]?.version ?? "");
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
        title="About & Help"
        subtitle="Answers, troubleshooting, developer support, and recent updates"
        actions={<StatusChip label={`${EDU_VERSION_TAG} · ${EDU_RELEASE_STAGE}`} variant="primary" />}
      />

      {/* Slim Product Identity Ribbon */}
      <div className="rounded-2xl bg-md-surface-container-low px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <StackLyraLogo size={34} className="shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-md-on-surface truncate">
              StackLyra Edu — School Management Workspace
            </div>
            <div className="text-xs text-md-on-surface-variant">
              {EDU_AUTHOR.tagline} · Press{" "}
              <kbd className="px-1.5 py-0.5 rounded bg-md-surface-container-high font-mono text-[11px] text-md-on-surface">
                Ctrl+K
              </kbd>{" "}
              to jump between modules
            </div>
          </div>
        </div>
        <Button
          variant="outlined"
          size="sm"
          icon={copiedDiag ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          onClick={() => void copyDiagnostics()}
        >
          {copiedDiag ? "Diagnostics Copied" : "Copy Support Info"}
        </Button>
      </div>

      {/* Main 2-Column Help Area: 8 cols Tabbed FAQs/Troubleshooting + 4 cols Clean Contact List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <Card className="lg:col-span-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-md-on-surface">
                {helpTab === "FAQS" ? "Frequently Asked Questions" : "Quick Troubleshooting"}
              </h3>
              <p className="text-xs text-md-on-surface-variant mt-0.5">
                {helpTab === "FAQS"
                  ? "Click any topic for a concise walkthrough"
                  : "Quick checks before contacting support"}
              </p>
            </div>
            <SegmentedButton
              value={helpTab}
              onChange={setHelpTab}
              options={[
                { value: "FAQS", label: `FAQs (${FAQS.length})` },
                { value: "TROUBLESHOOTING", label: `Troubleshooting (${TROUBLESHOOTING_ITEMS.length})` },
              ]}
            />
          </div>

          {helpTab === "FAQS" ? (
            <div className="divide-y divide-md-divider border-t border-md-divider">
              {FAQS.map((item) => {
                const isOpen = openFaqId === item.id;
                return (
                  <div key={item.id} className="py-3">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaqId(isOpen ? "" : item.id)}
                      className="w-full flex items-center justify-between gap-3 text-left cursor-pointer group"
                    >
                      <span className="text-sm font-medium text-md-on-surface group-hover:text-md-primary transition-colors">
                        {item.question}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-md-on-surface-variant shrink-0 transition-transform duration-200 ${
                          isOpen ? "rotate-180 text-md-primary" : ""
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <p className="text-xs sm:text-sm text-md-on-surface-variant leading-relaxed pt-2 pr-6 max-w-[68ch]">
                        {item.answer}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="divide-y divide-md-divider border-t border-md-divider">
              {TROUBLESHOOTING_ITEMS.map((item, idx) => (
                <div key={item.title} className="py-3 flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-md-surface-container text-md-on-surface-variant text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-sm font-medium text-md-on-surface">{item.title}</div>
                    <p className="text-xs sm:text-sm text-md-on-surface-variant leading-relaxed max-w-[65ch]">
                      {item.detail}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Right 4 Cols: Minimal Support & Developer Contact */}
        <Card className="lg:col-span-4 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-md-on-surface">Support &amp; Developer</h3>
            <p className="text-xs text-md-on-surface-variant mt-0.5">
              {EDU_AUTHOR.name} · {EDU_SUPPORT_CONTACT.hours}
            </p>
          </div>

          <div className="divide-y divide-md-divider border-t border-md-divider">
            <a
              href={`mailto:${EDU_SUPPORT_CONTACT.supportEmail}?subject=${encodeURIComponent(
                `StackLyra Edu Support (${EDU_VERSION_TAG})`
              )}`}
              className="group flex items-center justify-between gap-3 py-3 hover:text-md-primary transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Mail className="w-4 h-4 text-md-primary shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-md-on-surface">Help Desk</div>
                  <div className="text-xs font-mono text-md-on-surface-variant truncate">
                    {EDU_SUPPORT_CONTACT.supportEmail}
                  </div>
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-md-on-surface-variant group-hover:text-md-primary shrink-0" />
            </a>

            <a
              href={`mailto:${EDU_SUPPORT_CONTACT.developerEmail}?subject=${encodeURIComponent(
                `StackLyra Edu Feedback (${EDU_VERSION_TAG})`
              )}`}
              className="group flex items-center justify-between gap-3 py-3 hover:text-md-primary transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Mail className="w-4 h-4 text-md-on-surface-variant shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-md-on-surface">Developer ({EDU_AUTHOR.name})</div>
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
                className="group flex items-center justify-between gap-3 py-3 hover:text-md-success transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <MessageCircle className="w-4 h-4 text-md-success shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-md-on-surface">WhatsApp</div>
                    <div className="text-xs font-mono text-md-on-surface-variant truncate">
                      {EDU_SUPPORT_CONTACT.whatsapp}
                    </div>
                  </div>
                </div>
                <ArrowUpRight className="w-4 h-4 text-md-on-surface-variant group-hover:text-md-success shrink-0" />
              </a>
            )}
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <a
              href={EDU_SUPPORT_CONTACT.websiteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-md-surface-container-low hover:bg-md-secondary-container text-xs font-medium text-md-on-surface transition-colors"
            >
              <Globe className="w-3.5 h-3.5 text-md-primary" />
              <span>{EDU_SUPPORT_CONTACT.websiteLabel}</span>
              <ArrowUpRight className="w-3 h-3 opacity-70" />
            </a>
            <a
              href={EDU_SUPPORT_CONTACT.githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-md-surface-container-low hover:bg-md-secondary-container text-xs font-mono font-medium text-md-on-surface transition-colors"
            >
              <GithubGlyph />
              <span>{EDU_SUPPORT_CONTACT.githubHandle}</span>
              <ArrowUpRight className="w-3 h-3 opacity-70" />
            </a>
          </div>
        </Card>
      </div>

      {/* Last 3 Version Updates — Clean Collapsible List */}
      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-md-primary shrink-0" />
            <h3 className="text-base font-semibold text-md-on-surface">Recent Updates</h3>
          </div>
          <span className="text-xs text-md-on-surface-variant">Last {recentReleases.length} releases</span>
        </div>

        <div className="divide-y divide-md-divider border-t border-md-divider">
          {recentReleases.map((rel, idx) => {
            const expanded = openRelease === rel.version;
            return (
              <div key={rel.version} className="py-3">
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpenRelease(expanded ? "" : rel.version)}
                  className="w-full flex items-center justify-between gap-3 text-left cursor-pointer group"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <StatusChip label={rel.version} variant={idx === 0 ? "primary" : "neutral"} />
                    {idx === 0 && <StatusChip label="Latest" variant="success" />}
                    <span className="text-sm font-medium text-md-on-surface group-hover:text-md-primary transition-colors">
                      {rel.summary}
                    </span>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-md-on-surface-variant shrink-0 transition-transform duration-200 ${
                      expanded ? "rotate-180 text-md-primary" : ""
                    }`}
                  />
                </button>
                {expanded && (
                  <ul className="space-y-1.5 pt-2.5 pl-1">
                    {rel.highlights.map((item) => (
                      <li
                        key={item}
                        className="flex items-start gap-2 text-xs sm:text-sm text-md-on-surface-variant"
                      >
                        <CheckCircle2 className="w-4 h-4 text-md-primary shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
