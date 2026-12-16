"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Award,
  BookOpen,
  CalendarCheck,
  FileDown,
  FileText,
  GraduationCap,
  Handshake,
  Loader2,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  User,
  Wallet,
  X,
} from "lucide-react";
import {
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  FilterChip,
  M3Select,
  OutlinedTextField,
  SegmentedButton,
  StatusChip,
  mapStatusToChipVariant,
} from "@/components/ui/m3";
import { formatPkr } from "@/core/money";
import { schoolTodayIso } from "@/core/time";
import { withPdfModule } from "@/lib/pdf/school-info";
import type {
  Student360Profile,
  StudentActivityRecord,
  StudentPtmRecord,
} from "@/modules/sis/student-portfolio.service";
import type {
  StudentActivityCategory,
  StudentActivityLevel,
} from "@/db/schema/portfolio";

type ProfileTab = "OVERVIEW" | "ACADEMICS" | "ATTENDANCE" | "PTM" | "ACTIVITIES" | "RECORDS";
type ActivityFilter = "ALL" | StudentActivityCategory;

const ACTIVITY_CATEGORIES: Array<{ value: StudentActivityCategory; label: string }> = [
  { value: "SPORTS", label: "Sports" },
  { value: "EXTRACURRICULAR", label: "Extracurricular" },
  { value: "ACHIEVEMENT", label: "Achievement / Award" },
  { value: "CONDUCT", label: "Conduct & Character" },
];

const ACTIVITY_LEVELS: Array<{ value: StudentActivityLevel; label: string }> = [
  { value: "CLASS", label: "Class Level" },
  { value: "HOUSE", label: "House Level" },
  { value: "SCHOOL", label: "School Level" },
  { value: "DISTRICT", label: "District Level" },
  { value: "PROVINCIAL", label: "Provincial Level" },
  { value: "NATIONAL", label: "National Level" },
];

const CATEGORY_BADGE_MAP: Record<
  StudentActivityCategory,
  { label: string; variant: "primary" | "success" | "warning" | "neutral" }
> = {
  SPORTS: { label: "Sports", variant: "primary" },
  EXTRACURRICULAR: { label: "Extracurricular", variant: "neutral" },
  ACHIEVEMENT: { label: "Achievement", variant: "success" },
  CONDUCT: { label: "Conduct", variant: "warning" },
};

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "ST";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function StudentProfileModal({
  studentId,
  onClose,
  onNotify,
}: {
  studentId: string;
  onClose: () => void;
  onNotify: (msg: string) => void;
}) {
  const [profile, setProfile] = useState<Student360Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<ProfileTab>("OVERVIEW");
  const [includeFeesInPdf, setIncludeFeesInPdf] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  // PTM form state
  const [showPtmForm, setShowPtmForm] = useState(false);
  const [editingPtm, setEditingPtm] = useState<StudentPtmRecord | null>(null);
  const [deletingPtm, setDeletingPtm] = useState<StudentPtmRecord | null>(null);
  const [ptmDate, setPtmDate] = useState(() => schoolTodayIso());
  const [ptmTermLabel, setPtmTermLabel] = useState("");
  const [ptmAttendedBy, setPtmAttendedBy] = useState("");
  const [ptmTeacherName, setPtmTeacherName] = useState("");
  const [ptmAcademicSummary, setPtmAcademicSummary] = useState("");
  const [ptmStrengths, setPtmStrengths] = useState("");
  const [ptmImprovements, setPtmImprovements] = useState("");
  const [ptmActionItems, setPtmActionItems] = useState("");
  const [ptmParentFeedback, setPtmParentFeedback] = useState("");
  const [ptmFollowUpDate, setPtmFollowUpDate] = useState("");

  // Activity form state
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("ALL");
  const [showActivityForm, setShowActivityForm] = useState(false);
  const [editingActivity, setEditingActivity] = useState<StudentActivityRecord | null>(null);
  const [deletingActivity, setDeletingActivity] = useState<StudentActivityRecord | null>(null);
  const [actCategory, setActCategory] = useState<StudentActivityCategory>("SPORTS");
  const [actTitle, setActTitle] = useState("");
  const [actRole, setActRole] = useState("");
  const [actLevel, setActLevel] = useState<StudentActivityLevel>("SCHOOL");
  const [actRating, setActRating] = useState("");
  const [actDate, setActDate] = useState(() => schoolTodayIso());
  const [actSeason, setActSeason] = useState("");
  const [actCoach, setActCoach] = useState("");
  const [actRemarks, setActRemarks] = useState("");

  const [saving, setSaving] = useState(false);
  const reqIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const loadProfile = useCallback(async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const reqId = ++reqIdRef.current;

    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/tenant/students/${studentId}/profile`, {
        cache: "no-store",
        signal: ctrl.signal,
      });
      const json = (await res.json().catch(() => null)) as
        | (Student360Profile & { error?: string; profile?: Student360Profile })
        | null;
      if (reqId !== reqIdRef.current) return;
      if (!res.ok) {
        setError(json?.error || `Could not load student 360° profile (HTTP ${res.status}).`);
        return;
      }
      const nextProfile =
        json && typeof json === "object" && "student" in json && json.student?.id
          ? (json as Student360Profile)
          : json?.profile && json.profile.student?.id
          ? json.profile
          : null;
      if (!nextProfile) {
        setError("Received an incomplete student dossier response. Please try again.");
        return;
      }
      setProfile(nextProfile);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== reqIdRef.current) return;
      setError("Network error while loading student profile. Check your connection and try again.");
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    setProfile(null);
    void loadProfile();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadProfile]);

  const primaryGuardian = useMemo(() => {
    if (!profile) return null;
    return profile.guardians.find((g) => g.isPrimary) ?? profile.guardians[0] ?? null;
  }, [profile]);

  const allActivities = useMemo(() => {
    if (!profile) return [];
    const list = [
      ...profile.activities.sports,
      ...profile.activities.extracurricular,
      ...profile.activities.achievements,
      ...profile.activities.conduct,
    ];
    return list.sort((a, b) => {
      const da = a.activityDate ?? a.createdAt.slice(0, 10);
      const db = b.activityDate ?? b.createdAt.slice(0, 10);
      return db.localeCompare(da);
    });
  }, [profile]);

  const filteredActivities = useMemo(() => {
    if (activityFilter === "ALL") return allActivities;
    return allActivities.filter((a) => a.category === activityFilter);
  }, [allActivities, activityFilter]);

  function openNewPtm() {
    setEditingPtm(null);
    setPtmDate(schoolTodayIso());
    setPtmTermLabel(profile?.academics.terms[0]?.termName ?? "");
    setPtmAttendedBy(
      primaryGuardian
        ? `${primaryGuardian.fullName}${primaryGuardian.relationship ? ` (${primaryGuardian.relationship})` : ""}`
        : ""
    );
    setPtmTeacherName("");
    setPtmAcademicSummary("");
    setPtmStrengths("");
    setPtmImprovements("");
    setPtmActionItems("");
    setPtmParentFeedback("");
    setPtmFollowUpDate("");
    setShowPtmForm(true);
  }

  function openEditPtm(rec: StudentPtmRecord) {
    setEditingPtm(rec);
    setPtmDate(rec.meetingDate);
    setPtmTermLabel(rec.termLabel);
    setPtmAttendedBy(rec.attendedBy);
    setPtmTeacherName(rec.teacherName);
    setPtmAcademicSummary(rec.academicSummary);
    setPtmStrengths(rec.strengths);
    setPtmImprovements(rec.areasOfImprovement);
    setPtmActionItems(rec.actionItems);
    setPtmParentFeedback(rec.parentFeedback);
    setPtmFollowUpDate(rec.followUpDate ?? "");
    setShowPtmForm(true);
  }

  async function handleSavePtm(e: React.FormEvent) {
    e.preventDefault();
    if (!ptmAttendedBy.trim()) {
      onNotify("Enter who attended the PTM (parent/guardian name).");
      return;
    }
    setSaving(true);
    try {
      const url = editingPtm
        ? `/api/tenant/students/${studentId}/ptm/${editingPtm.id}`
        : `/api/tenant/students/${studentId}/ptm`;
      const res = await fetch(url, {
        method: editingPtm ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          meetingDate: ptmDate,
          termLabel: ptmTermLabel,
          attendedBy: ptmAttendedBy,
          teacherName: ptmTeacherName,
          academicSummary: ptmAcademicSummary,
          strengths: ptmStrengths,
          areasOfImprovement: ptmImprovements,
          actionItems: ptmActionItems,
          parentFeedback: ptmParentFeedback,
          followUpDate: ptmFollowUpDate || null,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Failed to save PTM report (HTTP ${res.status}).`);
        return;
      }
      setShowPtmForm(false);
      setEditingPtm(null);
      await loadProfile();
      onNotify(editingPtm ? "PTM report updated." : "PTM report logged.");
    } catch {
      onNotify("Network error while saving PTM report. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeletePtm() {
    if (!deletingPtm) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/tenant/students/${studentId}/ptm/${deletingPtm.id}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Failed to delete PTM report (HTTP ${res.status}).`);
        return;
      }
      setDeletingPtm(null);
      await loadProfile();
      onNotify("PTM report deleted.");
    } catch {
      onNotify("Network error while deleting PTM report. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  function openNewActivity(defaultCategory?: StudentActivityCategory) {
    setEditingActivity(null);
    setActCategory(
      defaultCategory ?? (activityFilter !== "ALL" ? activityFilter : "SPORTS")
    );
    setActTitle("");
    setActRole("");
    setActLevel("SCHOOL");
    setActRating("");
    setActDate(schoolTodayIso());
    setActSeason(profile?.student.academicYearName ?? "");
    setActCoach("");
    setActRemarks("");
    setShowActivityForm(true);
  }

  function openEditActivity(rec: StudentActivityRecord) {
    setEditingActivity(rec);
    setActCategory(rec.category);
    setActTitle(rec.title);
    setActRole(rec.roleOrPosition);
    setActLevel(rec.level);
    setActRating(rec.performanceRating);
    setActDate(rec.activityDate ?? "");
    setActSeason(rec.seasonOrTerm);
    setActCoach(rec.coachOrMentor);
    setActRemarks(rec.remarks);
    setShowActivityForm(true);
  }

  async function handleSaveActivity(e: React.FormEvent) {
    e.preventDefault();
    if (!actTitle.trim()) {
      onNotify("Enter an activity, sport, award, or conduct title.");
      return;
    }
    setSaving(true);
    try {
      const url = editingActivity
        ? `/api/tenant/students/${studentId}/activities/${editingActivity.id}`
        : `/api/tenant/students/${studentId}/activities`;
      const res = await fetch(url, {
        method: editingActivity ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: actCategory,
          title: actTitle,
          roleOrPosition: actRole,
          level: actLevel,
          performanceRating: actRating,
          activityDate: actDate || null,
          seasonOrTerm: actSeason,
          coachOrMentor: actCoach,
          remarks: actRemarks,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Failed to save activity record (HTTP ${res.status}).`);
        return;
      }
      setShowActivityForm(false);
      setEditingActivity(null);
      await loadProfile();
      onNotify(editingActivity ? "Activity record updated." : "Activity record added.");
    } catch {
      onNotify("Network error while saving activity record. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteActivity() {
    if (!deletingActivity) return;
    setSaving(true);
    try {
      const res = await fetch(
        `/api/tenant/students/${studentId}/activities/${deletingActivity.id}`,
        { method: "DELETE" }
      );
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Failed to delete activity record (HTTP ${res.status}).`);
        return;
      }
      setDeletingActivity(null);
      await loadProfile();
      onNotify("Activity record deleted.");
    } catch {
      onNotify("Network error while deleting activity record. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDownloadPdf() {
    if (!profile) return;
    setDownloadingPdf(true);
    try {
      const ok = await withPdfModule(
        (pdf) =>
          pdf.downloadStudent360ReportPdf(profile, {
            includeFees: includeFeesInPdf && Boolean(profile.fees),
          }),
        onNotify
      );
      if (ok) {
        onNotify(`Downloaded 360° report PDF for ${profile.student.fullName}.`);
      }
    } finally {
      setDownloadingPdf(false);
    }
  }

  const canManage = Boolean(profile?.permissions.canManagePortfolio);

  return (
    <div
      className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] md-anim-fade flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Student 360° Profile & Holistic Report"
    >
      <div className="w-full max-w-5xl max-h-[94vh] rounded-3xl bg-md-surface border border-md-outline-variant/60 shadow-2xl flex flex-col overflow-hidden">
        {/* Sticky Header */}
        <div className="px-4 sm:px-6 py-4 bg-md-surface-container-low border-b border-md-divider flex flex-col gap-3 shrink-0">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {profile?.student.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={profile.student.photoUrl}
                  alt={profile.student.fullName}
                  className="w-12 h-12 rounded-2xl object-cover border border-md-outline-variant/60 shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-2xl bg-md-primary-container text-md-on-primary-container flex items-center justify-center font-display font-bold text-base shrink-0">
                  {profile ? initialsOf(profile.student.fullName) : <User className="w-5 h-5" />}
                </div>
              )}

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg sm:text-xl font-bold text-md-on-surface truncate">
                    {profile ? profile.student.fullName : "Student 360° Dossier"}
                  </h2>
                  {profile && (
                    <StatusChip
                      label={profile.student.status}
                      variant={mapStatusToChipVariant(profile.student.status)}
                    />
                  )}
                </div>
                {profile && (
                  <p className="text-xs text-md-on-surface-variant flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                    <span className="font-mono font-semibold text-md-primary">
                      {profile.student.admissionNo}
                    </span>
                    <span>·</span>
                    <span>
                      {profile.student.className || "Unassigned"}
                      {profile.student.sectionName ? ` – ${profile.student.sectionName}` : ""}
                    </span>
                    {profile.student.rollNumber && (
                      <>
                        <span>·</span>
                        <span className="font-mono">Roll #{profile.student.rollNumber}</span>
                      </>
                    )}
                    {profile.student.academicYearName && (
                      <>
                        <span>·</span>
                        <span>{profile.student.academicYearName}</span>
                      </>
                    )}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {profile?.permissions.canViewFees && (
                <label className="inline-flex items-center gap-2 text-xs text-md-on-surface-variant cursor-pointer select-none whitespace-nowrap">
                  <Checkbox
                    checked={includeFeesInPdf}
                    onChange={setIncludeFeesInPdf}
                    ariaLabel="Include fee standing in PDF"
                  />
                  <span>Include Fees</span>
                </label>
              )}
              <Button
                variant="filled"
                size="sm"
                disabled={!profile || downloadingPdf}
                icon={
                  downloadingPdf ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FileDown className="w-4 h-4" />
                  )
                }
                onClick={handleDownloadPdf}
              >
                {downloadingPdf ? "Building PDF…" : "Download 360° PDF"}
              </Button>
              <Button
                variant="icon"
                aria-label="Refresh profile"
                title="Refresh"
                onClick={() => void loadProfile()}
              >
                <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
              </Button>
              <Button variant="icon" aria-label="Close" onClick={onClose}>
                <X className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {profile && (
            <SegmentedButton<ProfileTab>
              value={tab}
              onChange={setTab}
              options={[
                { value: "OVERVIEW", label: "Overview", icon: <Sparkles className="w-3.5 h-3.5" /> },
                {
                  value: "ACADEMICS",
                  label: `Academics (${profile.academics.totalTerms})`,
                  icon: <GraduationCap className="w-3.5 h-3.5" />,
                },
                {
                  value: "ATTENDANCE",
                  label: "Attendance",
                  icon: <CalendarCheck className="w-3.5 h-3.5" />,
                },
                {
                  value: "PTM",
                  label: `PTM (${profile.ptmReports.length})`,
                  icon: <Handshake className="w-3.5 h-3.5" />,
                },
                {
                  value: "ACTIVITIES",
                  label: `Sports & Activities (${allActivities.length})`,
                  icon: <Trophy className="w-3.5 h-3.5" />,
                },
                {
                  value: "RECORDS",
                  label: profile.fees ? "Certs & Fees" : "Certificates",
                  icon: <FileText className="w-3.5 h-3.5" />,
                },
              ]}
            />
          )}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {loading && !profile ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-md-on-surface-variant">
              <Loader2 className="w-7 h-7 animate-spin text-md-primary" />
              <p className="text-sm">Assembling Student 360° Portfolio…</p>
            </div>
          ) : !profile ? (
            <Card className="p-6 text-center space-y-3">
              <p className="text-sm font-medium text-md-error" role="alert">
                {error || "Student dossier could not be displayed."}
              </p>
              <Button variant="tonal" size="sm" onClick={() => void loadProfile()}>
                Try Again
              </Button>
            </Card>
          ) : (
            <>
              {error && (
                <div
                  className="rounded-2xl border border-md-error/30 bg-md-error-container/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-md-error"
                  role="alert"
                >
                  <span>{error}</span>
                  <Button variant="text" size="sm" onClick={() => void loadProfile()}>
                    Retry
                  </Button>
                </div>
              )}
              {/* ===================== OVERVIEW TAB ===================== */}
              {tab === "OVERVIEW" && (
                <div className="space-y-5">
                  {/* KPI Row */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                    <div className="rounded-2xl bg-md-surface-container-low border border-md-outline-variant/50 p-3.5 min-w-0">
                      <div className="text-[11px] font-medium text-md-on-surface-variant uppercase tracking-wide">
                        Academic Avg
                      </div>
                      <div className="mt-1 text-2xl font-display font-bold font-mono text-md-on-surface">
                        {profile.academics.overallAveragePercent !== null
                          ? `${profile.academics.overallAveragePercent}%`
                          : "—"}
                      </div>
                      <div className="text-[11px] text-md-on-surface-variant mt-0.5">
                        {profile.academics.totalTerms} term
                        {profile.academics.totalTerms === 1 ? "" : "s"} graded
                      </div>
                    </div>

                    <div className="rounded-2xl bg-md-surface-container-low border border-md-outline-variant/50 p-3.5 min-w-0">
                      <div className="text-[11px] font-medium text-md-on-surface-variant uppercase tracking-wide">
                        Latest Grade
                      </div>
                      <div className="mt-1 text-2xl font-display font-bold text-md-primary">
                        {profile.academics.latestGrade ?? "—"}
                      </div>
                      <div className="text-[11px] text-md-on-surface-variant mt-0.5">
                        Best:{" "}
                        {profile.academics.bestPercent !== null
                          ? `${profile.academics.bestPercent}%`
                          : "—"}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-md-surface-container-low border border-md-outline-variant/50 p-3.5 min-w-0">
                      <div className="text-[11px] font-medium text-md-on-surface-variant uppercase tracking-wide">
                        Attendance
                      </div>
                      <div className="mt-1 text-2xl font-display font-bold font-mono text-md-on-surface">
                        {profile.attendance.daily.ratePercent !== null
                          ? `${profile.attendance.daily.ratePercent}%`
                          : "—"}
                      </div>
                      <div className="text-[11px] text-md-on-surface-variant mt-0.5">
                        {profile.attendance.daily.present + profile.attendance.daily.late}/
                        {profile.attendance.daily.totalHeld} days present
                      </div>
                    </div>

                    <div className="rounded-2xl bg-md-surface-container-low border border-md-outline-variant/50 p-3.5 min-w-0">
                      <div className="text-[11px] font-medium text-md-on-surface-variant uppercase tracking-wide">
                        Sports & Clubs
                      </div>
                      <div className="mt-1 text-2xl font-display font-bold font-mono text-md-on-surface">
                        {allActivities.length}
                      </div>
                      <div className="text-[11px] text-md-on-surface-variant mt-0.5">
                        {profile.activities.sports.length} sports ·{" "}
                        {profile.activities.achievements.length} awards
                      </div>
                    </div>

                    <div className="rounded-2xl bg-md-surface-container-low border border-md-outline-variant/50 p-3.5 min-w-0">
                      <div className="text-[11px] font-medium text-md-on-surface-variant uppercase tracking-wide">
                        PTM Reports
                      </div>
                      <div className="mt-1 text-2xl font-display font-bold font-mono text-md-on-surface">
                        {profile.ptmReports.length}
                      </div>
                      <div className="text-[11px] text-md-on-surface-variant mt-0.5">
                        {profile.ptmReports[0]
                          ? `Last: ${profile.ptmReports[0].meetingDate}`
                          : "No meetings logged"}
                      </div>
                    </div>
                  </div>

                  {/* Student & Guardian Info Grid */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <Card className="space-y-3">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-xl bg-md-primary-container text-md-on-primary-container flex items-center justify-center shrink-0">
                          <User className="w-4 h-4" />
                        </div>
                        <h3 className="text-sm font-semibold text-md-on-surface">
                          Student Identity & Enrollment
                        </h3>
                      </div>
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                        <div>
                          <dt className="text-md-on-surface-variant">Admission #</dt>
                          <dd className="font-mono font-semibold text-md-on-surface">
                            {profile.student.admissionNo}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-md-on-surface-variant">Class & Section</dt>
                          <dd className="font-medium text-md-on-surface">
                            {profile.student.className || "—"}
                            {profile.student.sectionName ? ` · ${profile.student.sectionName}` : ""}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-md-on-surface-variant">Gender / DOB</dt>
                          <dd className="font-medium text-md-on-surface">
                            {profile.student.gender || "—"} · {profile.student.dateOfBirth || "—"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-md-on-surface-variant">Blood Group</dt>
                          <dd className="font-medium text-md-on-surface">
                            {profile.student.bloodGroup || "—"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-md-on-surface-variant">Admission Date</dt>
                          <dd className="font-mono text-md-on-surface">
                            {profile.student.admissionDate || "—"}
                          </dd>
                        </div>
                        {profile.student.studyGroupName && (
                          <div>
                            <dt className="text-md-on-surface-variant">Study Group</dt>
                            <dd className="font-medium text-md-on-surface">
                              {profile.student.studyGroupName}
                            </dd>
                          </div>
                        )}
                        {profile.student.bFormNo && (
                          <div className="col-span-2">
                            <dt className="text-md-on-surface-variant">B-Form / CNIC</dt>
                            <dd className="font-mono text-md-on-surface">
                              {profile.student.bFormNo}
                            </dd>
                          </div>
                        )}
                        {profile.student.customFields.map((cf) => (
                          <div key={cf.id}>
                            <dt className="text-md-on-surface-variant">{cf.label}</dt>
                            <dd className="font-medium text-md-on-surface">{cf.value}</dd>
                          </div>
                        ))}
                      </dl>
                    </Card>

                    <Card className="space-y-3">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-xl bg-md-secondary-container text-md-on-secondary-container flex items-center justify-center shrink-0">
                          <Phone className="w-4 h-4" />
                        </div>
                        <h3 className="text-sm font-semibold text-md-on-surface">
                          Guardians & Family Contacts
                        </h3>
                      </div>
                      {profile.guardians.length === 0 ? (
                        <p className="text-xs text-md-on-surface-variant">
                          No guardian records linked to this student.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {profile.guardians.map((g) => (
                            <div
                              key={g.id}
                              className="rounded-xl bg-md-surface-container-low p-3 text-xs space-y-1"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-md-on-surface">
                                  {g.fullName}{" "}
                                  <span className="font-normal text-md-on-surface-variant">
                                    ({g.relationship})
                                  </span>
                                </span>
                                {g.isPrimary && <StatusChip label="Primary" variant="primary" />}
                              </div>
                              <div className="font-mono text-md-on-surface-variant">
                                {g.phone}
                                {g.familyCode ? ` · Family ${g.familyCode}` : ""}
                              </div>
                              {g.email && <div className="text-md-on-surface-variant">{g.email}</div>}
                              {g.address && (
                                <div className="text-md-on-surface-variant">{g.address}</div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </Card>
                  </div>

                  {/* Quick Highlights */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <Card className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-md-on-surface">
                          Latest PTM Snapshot
                        </h3>
                        <Button variant="text" size="sm" onClick={() => setTab("PTM")}>
                          View All ({profile.ptmReports.length})
                        </Button>
                      </div>
                      {profile.ptmReports[0] ? (
                        <div className="rounded-xl bg-md-surface-container-low p-3 text-xs space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-md-on-surface">
                              {profile.ptmReports[0].meetingDate}
                              {profile.ptmReports[0].termLabel
                                ? ` · ${profile.ptmReports[0].termLabel}`
                                : ""}
                            </span>
                            <span className="text-md-on-surface-variant">
                              Attended: {profile.ptmReports[0].attendedBy}
                            </span>
                          </div>
                          {profile.ptmReports[0].strengths && (
                            <p className="text-md-on-surface">
                              <strong>Strengths:</strong> {profile.ptmReports[0].strengths}
                            </p>
                          )}
                          {profile.ptmReports[0].actionItems && (
                            <p className="text-md-on-surface-variant">
                              <strong>Action Plan:</strong> {profile.ptmReports[0].actionItems}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-md-on-surface-variant">
                          No parent–teacher meeting reports recorded yet.
                        </p>
                      )}
                    </Card>

                    <Card className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-md-on-surface">
                          Recent Sports, Clubs & Awards
                        </h3>
                        <Button variant="text" size="sm" onClick={() => setTab("ACTIVITIES")}>
                          View All ({allActivities.length})
                        </Button>
                      </div>
                      {allActivities.length > 0 ? (
                        <div className="space-y-2">
                          {allActivities.slice(0, 3).map((act) => (
                            <div
                              key={act.id}
                              className="rounded-xl bg-md-surface-container-low p-2.5 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-md-on-surface truncate">
                                  {act.title}
                                </div>
                                <div className="text-md-on-surface-variant truncate">
                                  {[act.roleOrPosition, act.level, act.performanceRating]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </div>
                              </div>
                              <StatusChip
                                label={CATEGORY_BADGE_MAP[act.category].label}
                                variant={CATEGORY_BADGE_MAP[act.category].variant}
                              />
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-md-on-surface-variant">
                          No sports, extracurricular, or achievement records yet.
                        </p>
                      )}
                    </Card>
                  </div>
                </div>
              )}

              {/* ===================== ACADEMICS TAB ===================== */}
              {tab === "ACADEMICS" && (
                <div className="space-y-4">
                  {profile.academics.terms.length === 0 ? (
                    <EmptyState
                      title="No examination results yet"
                      subtitle="Once exam marks are entered for this student, every term, subject grade, and teacher remark will appear here automatically."
                    />
                  ) : (
                    profile.academics.terms.map((term) => (
                      <Card key={term.termId} className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-md-divider">
                          <div className="min-w-0">
                            <h3 className="text-base font-semibold text-md-on-surface">
                              {term.termName}
                            </h3>
                            <p className="text-xs text-md-on-surface-variant">
                              {term.startDate
                                ? `${term.startDate}${term.endDate ? ` – ${term.endDate}` : ""}`
                                : "Exam Term"}{" "}
                              · {term.obtainedMarks} / {term.totalMarks} marks ({term.percent}%)
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <StatusChip label={`Grade ${term.grade}`} variant="primary" />
                            <StatusChip
                              label={term.resultStatus}
                              variant={
                                term.resultStatus === "PASS"
                                  ? "success"
                                  : term.resultStatus === "FAIL"
                                  ? "error"
                                  : "warning"
                              }
                            />
                          </div>
                        </div>

                        {term.subjects.length > 0 && (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs md-table">
                              <thead>
                                <tr className="border-b border-md-divider text-md-on-surface-variant">
                                  <th className="py-2 px-2.5 font-medium whitespace-nowrap">
                                    Subject
                                  </th>
                                  <th className="py-2 px-2.5 font-medium text-right whitespace-nowrap">
                                    Total
                                  </th>
                                  <th className="py-2 px-2.5 font-medium text-right whitespace-nowrap">
                                    Pass
                                  </th>
                                  <th className="py-2 px-2.5 font-medium text-right whitespace-nowrap">
                                    Obtained
                                  </th>
                                  <th className="py-2 px-2.5 font-medium text-right whitespace-nowrap">
                                    %
                                  </th>
                                  <th className="py-2 px-2.5 font-medium text-center whitespace-nowrap">
                                    Grade
                                  </th>
                                  <th className="py-2 px-2.5 font-medium whitespace-nowrap">
                                    Status
                                  </th>
                                  <th className="py-2 px-2.5 font-medium">Remarks</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-md-divider/60">
                                {term.subjects.map((sub) => (
                                  <tr key={sub.paperId}>
                                    <td className="py-2 px-2.5 font-medium text-md-on-surface whitespace-nowrap">
                                      {sub.subjectName}
                                    </td>
                                    <td className="py-2 px-2.5 text-right font-mono whitespace-nowrap">
                                      {sub.totalMarks}
                                    </td>
                                    <td className="py-2 px-2.5 text-right font-mono text-md-on-surface-variant whitespace-nowrap">
                                      {sub.passMarks}
                                    </td>
                                    <td className="py-2 px-2.5 text-right font-mono font-semibold whitespace-nowrap">
                                      {sub.isAbsent
                                        ? "ABS"
                                        : sub.obtained !== null
                                        ? sub.obtained
                                        : "—"}
                                    </td>
                                    <td className="py-2 px-2.5 text-right font-mono whitespace-nowrap">
                                      {sub.percent !== null ? `${sub.percent}%` : "—"}
                                    </td>
                                    <td className="py-2 px-2.5 text-center font-semibold whitespace-nowrap">
                                      {sub.grade ?? "—"}
                                    </td>
                                    <td className="py-2 px-2.5 whitespace-nowrap">
                                      <StatusChip
                                        label={
                                          sub.isAbsent
                                            ? "ABSENT"
                                            : sub.passed === true
                                            ? "PASS"
                                            : sub.passed === false
                                            ? "FAIL"
                                            : "—"
                                        }
                                        variant={
                                          sub.isAbsent
                                            ? "warning"
                                            : sub.passed === true
                                            ? "success"
                                            : sub.passed === false
                                            ? "error"
                                            : "neutral"
                                        }
                                      />
                                    </td>
                                    <td className="py-2 px-2.5 text-md-on-surface-variant">
                                      {sub.remarks || "—"}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {(term.teacherRemarks || term.principalRemarks) && (
                          <div className="rounded-xl bg-md-surface-container-low p-3 text-xs space-y-1">
                            {term.teacherRemarks && (
                              <p>
                                <strong className="text-md-on-surface">Teacher Remarks:</strong>{" "}
                                <span className="text-md-on-surface-variant">
                                  {term.teacherRemarks}
                                </span>
                              </p>
                            )}
                            {term.principalRemarks && (
                              <p>
                                <strong className="text-md-on-surface">Principal Remarks:</strong>{" "}
                                <span className="text-md-on-surface-variant">
                                  {term.principalRemarks}
                                </span>
                              </p>
                            )}
                          </div>
                        )}
                      </Card>
                    ))
                  )}
                </div>
              )}

              {/* ===================== ATTENDANCE TAB ===================== */}
              {tab === "ATTENDANCE" && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    {[
                      { label: "Days Held", val: profile.attendance.daily.totalHeld },
                      { label: "Present", val: profile.attendance.daily.present },
                      { label: "Late", val: profile.attendance.daily.late },
                      { label: "Absent", val: profile.attendance.daily.absent },
                      {
                        label: "Rate",
                        val:
                          profile.attendance.daily.ratePercent !== null
                            ? `${profile.attendance.daily.ratePercent}%`
                            : "—",
                      },
                    ].map((k) => (
                      <div
                        key={k.label}
                        className="rounded-2xl bg-md-surface-container-low border border-md-outline-variant/50 p-3"
                      >
                        <div className="text-[11px] uppercase text-md-on-surface-variant">
                          {k.label}
                        </div>
                        <div className="text-xl font-display font-bold font-mono text-md-on-surface mt-0.5">
                          {k.val}
                        </div>
                      </div>
                    ))}
                  </div>

                  {profile.attendance.daily.monthlyTrend.length > 0 && (
                    <Card className="space-y-3">
                      <h3 className="text-sm font-semibold text-md-on-surface">
                        Monthly Daily Attendance Trend
                      </h3>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs md-table">
                          <thead>
                            <tr className="border-b border-md-divider text-md-on-surface-variant">
                              <th className="py-2 px-2.5 whitespace-nowrap">Month</th>
                              <th className="py-2 px-2.5 text-right whitespace-nowrap">Held</th>
                              <th className="py-2 px-2.5 text-right whitespace-nowrap">Present</th>
                              <th className="py-2 px-2.5 text-right whitespace-nowrap">Late</th>
                              <th className="py-2 px-2.5 text-right whitespace-nowrap">Absent</th>
                              <th className="py-2 px-2.5 text-right whitespace-nowrap">Excused</th>
                              <th className="py-2 px-2.5 text-right whitespace-nowrap">Rate %</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-md-divider/60">
                            {profile.attendance.daily.monthlyTrend.map((m) => (
                              <tr key={m.month}>
                                <td className="py-2 px-2.5 font-mono font-medium whitespace-nowrap">
                                  {m.month}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono">{m.held}</td>
                                <td className="py-2 px-2.5 text-right font-mono">{m.present}</td>
                                <td className="py-2 px-2.5 text-right font-mono">{m.late}</td>
                                <td className="py-2 px-2.5 text-right font-mono">{m.absent}</td>
                                <td className="py-2 px-2.5 text-right font-mono">{m.excused}</td>
                                <td className="py-2 px-2.5 text-right font-mono font-semibold">
                                  {m.percent !== null ? `${m.percent}%` : "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </Card>
                  )}

                  {profile.attendance.subjects.length > 0 && (
                    <Card className="space-y-3">
                      <div className="flex items-center gap-2">
                        <BookOpen className="w-4 h-4 text-md-primary shrink-0" />
                        <h3 className="text-sm font-semibold text-md-on-surface">
                          Subject-Wise Lecture Attendance
                        </h3>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs md-table">
                          <thead>
                            <tr className="border-b border-md-divider text-md-on-surface-variant">
                              <th className="py-2 px-2.5 whitespace-nowrap">Subject</th>
                              <th className="py-2 px-2.5 text-right whitespace-nowrap">Lectures</th>
                              <th className="py-2 px-2.5 text-right whitespace-nowrap">Present</th>
                              <th className="py-2 px-2.5 text-right whitespace-nowrap">Late</th>
                              <th className="py-2 px-2.5 text-right whitespace-nowrap">Absent</th>
                              <th className="py-2 px-2.5 text-right whitespace-nowrap">Rate %</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-md-divider/60">
                            {profile.attendance.subjects.map((sub) => (
                              <tr key={sub.subjectId}>
                                <td className="py-2 px-2.5 font-medium whitespace-nowrap">
                                  {sub.subjectName}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono">{sub.held}</td>
                                <td className="py-2 px-2.5 text-right font-mono">{sub.present}</td>
                                <td className="py-2 px-2.5 text-right font-mono">{sub.late}</td>
                                <td className="py-2 px-2.5 text-right font-mono">{sub.absent}</td>
                                <td className="py-2 px-2.5 text-right font-mono font-semibold">
                                  {sub.percent !== null ? `${sub.percent}%` : "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </Card>
                  )}

                  {profile.attendance.daily.totalHeld === 0 &&
                    profile.attendance.subjects.length === 0 && (
                      <EmptyState
                        title="No attendance records yet"
                        subtitle="Daily roll-call and subject lecture attendance will populate here once sessions are marked."
                      />
                    )}
                </div>
              )}

              {/* ===================== PTM REPORTS TAB ===================== */}
              {tab === "PTM" && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-md-on-surface">
                        Parent–Teacher Meeting (PTM) Reports
                      </h3>
                      <p className="text-xs text-md-on-surface-variant">
                        Structured parent conference notes, strengths, action items, and follow-up dates.
                      </p>
                    </div>
                    {canManage && !showPtmForm && (
                      <Button
                        variant="filled"
                        size="sm"
                        icon={<Plus className="w-4 h-4" />}
                        onClick={openNewPtm}
                      >
                        Log PTM Report
                      </Button>
                    )}
                  </div>

                  {showPtmForm && canManage && (
                    <Card className="space-y-3 border border-md-primary/40">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-md-on-surface">
                          {editingPtm ? "Edit PTM Report" : "Log New PTM Report"}
                        </h4>
                        <Button
                          variant="icon"
                          aria-label="Cancel PTM form"
                          onClick={() => {
                            setShowPtmForm(false);
                            setEditingPtm(null);
                          }}
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </div>

                      <form onSubmit={handleSavePtm} className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <OutlinedTextField
                            label="Meeting Date *"
                            type="date"
                            required
                            value={ptmDate}
                            onChange={setPtmDate}
                          />
                          <OutlinedTextField
                            label="Term / Period"
                            placeholder="e.g. Mid-Term 2026"
                            value={ptmTermLabel}
                            onChange={setPtmTermLabel}
                          />
                          <OutlinedTextField
                            label="Attended By (Parent/Guardian) *"
                            placeholder="e.g. Tariq Mahmood (Father)"
                            required
                            value={ptmAttendedBy}
                            onChange={setPtmAttendedBy}
                          />
                          <OutlinedTextField
                            label="Teacher Name"
                            placeholder="Defaults to your name"
                            value={ptmTeacherName}
                            onChange={setPtmTeacherName}
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <OutlinedTextField
                            label="Academic & Classroom Summary"
                            placeholder="Overall academic progress, homework consistency, class participation…"
                            value={ptmAcademicSummary}
                            onChange={setPtmAcademicSummary}
                          />
                          <OutlinedTextField
                            label="Key Strengths"
                            placeholder="Strong analytical skills, polite conduct, punctual…"
                            value={ptmStrengths}
                            onChange={setPtmStrengths}
                          />
                          <OutlinedTextField
                            label="Areas of Improvement"
                            placeholder="Needs extra practice in Algebra and reading comprehension…"
                            value={ptmImprovements}
                            onChange={setPtmImprovements}
                          />
                          <OutlinedTextField
                            label="Agreed Action Items"
                            placeholder="Daily 30-min math review at home; weekly quiz check-in…"
                            value={ptmActionItems}
                            onChange={setPtmActionItems}
                          />
                          <OutlinedTextField
                            label="Parent Feedback"
                            placeholder="Notes or concerns shared by parent/guardian…"
                            value={ptmParentFeedback}
                            onChange={setPtmParentFeedback}
                          />
                          <OutlinedTextField
                            label="Follow-up Date (Optional)"
                            type="date"
                            value={ptmFollowUpDate}
                            onChange={setPtmFollowUpDate}
                          />
                        </div>

                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="text"
                            size="sm"
                            onClick={() => {
                              setShowPtmForm(false);
                              setEditingPtm(null);
                            }}
                          >
                            Cancel
                          </Button>
                          <Button type="submit" variant="filled" size="sm" disabled={saving}>
                            {saving
                              ? "Saving…"
                              : editingPtm
                              ? "Update PTM Report"
                              : "Save PTM Report"}
                          </Button>
                        </div>
                      </form>
                    </Card>
                  )}

                  {profile.ptmReports.length === 0 ? (
                    <EmptyState
                      title="No PTM reports logged yet"
                      subtitle="Record parent–teacher conference discussions, action plans, and follow-up dates so they appear in the student's 360° dossier and PDF."
                    />
                  ) : (
                    <div className="space-y-3">
                      {profile.ptmReports.map((p) => (
                        <Card key={p.id} className="space-y-2.5">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-md-primary">
                                  {p.meetingDate}
                                </span>
                                {p.termLabel && (
                                  <StatusChip label={p.termLabel} variant="neutral" />
                                )}
                                {p.followUpDate && (
                                  <StatusChip
                                    label={`Follow-up ${p.followUpDate}`}
                                    variant="warning"
                                  />
                                )}
                              </div>
                              <p className="text-xs text-md-on-surface-variant mt-1">
                                Attended by <strong className="text-md-on-surface">{p.attendedBy}</strong>
                                {p.teacherName ? ` · Teacher: ${p.teacherName}` : ""}
                              </p>
                            </div>
                            {canManage && (
                              <div className="flex items-center gap-1 shrink-0">
                                <Button
                                  variant="icon"
                                  aria-label="Edit PTM report"
                                  className="w-8! h-8!"
                                  onClick={() => openEditPtm(p)}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </Button>
                                <Button
                                  variant="icon"
                                  aria-label="Delete PTM report"
                                  className="w-8! h-8! hover:text-md-error!"
                                  onClick={() => setDeletingPtm(p)}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              </div>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                            {p.academicSummary && (
                              <div className="rounded-xl bg-md-surface-container-low p-2.5">
                                <div className="font-semibold text-md-on-surface mb-0.5">
                                  Academic Summary
                                </div>
                                <div className="text-md-on-surface-variant">
                                  {p.academicSummary}
                                </div>
                              </div>
                            )}
                            {p.strengths && (
                              <div className="rounded-xl bg-md-surface-container-low p-2.5">
                                <div className="font-semibold text-md-on-surface mb-0.5">
                                  Strengths
                                </div>
                                <div className="text-md-on-surface-variant">{p.strengths}</div>
                              </div>
                            )}
                            {p.areasOfImprovement && (
                              <div className="rounded-xl bg-md-surface-container-low p-2.5">
                                <div className="font-semibold text-md-on-surface mb-0.5">
                                  Areas of Improvement
                                </div>
                                <div className="text-md-on-surface-variant">
                                  {p.areasOfImprovement}
                                </div>
                              </div>
                            )}
                            {p.actionItems && (
                              <div className="rounded-xl bg-md-surface-container-low p-2.5">
                                <div className="font-semibold text-md-on-surface mb-0.5">
                                  Agreed Action Plan
                                </div>
                                <div className="text-md-on-surface-variant">{p.actionItems}</div>
                              </div>
                            )}
                            {p.parentFeedback && (
                              <div className="rounded-xl bg-md-surface-container-low p-2.5 sm:col-span-2">
                                <div className="font-semibold text-md-on-surface mb-0.5">
                                  Parent Feedback
                                </div>
                                <div className="text-md-on-surface-variant">{p.parentFeedback}</div>
                              </div>
                            )}
                          </div>
                        </Card>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ===================== SPORTS & ACTIVITIES TAB ===================== */}
              {tab === "ACTIVITIES" && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 overflow-x-auto max-w-full py-1.5 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      {(
                        [
                          { id: "ALL", label: "All", count: allActivities.length },
                          {
                            id: "SPORTS",
                            label: "Sports",
                            count: profile.activities.sports.length,
                          },
                          {
                            id: "EXTRACURRICULAR",
                            label: "Extracurricular",
                            count: profile.activities.extracurricular.length,
                          },
                          {
                            id: "ACHIEVEMENT",
                            label: "Achievements",
                            count: profile.activities.achievements.length,
                          },
                          {
                            id: "CONDUCT",
                            label: "Conduct",
                            count: profile.activities.conduct.length,
                          },
                        ] as const
                      ).map((chip) => (
                        <FilterChip
                          key={chip.id}
                          label={chip.label}
                          count={chip.count}
                          selected={activityFilter === chip.id}
                          onClick={() => setActivityFilter(chip.id)}
                        />
                      ))}
                    </div>

                    {canManage && !showActivityForm && (
                      <Button
                        variant="filled"
                        size="sm"
                        icon={<Plus className="w-4 h-4" />}
                        onClick={() => openNewActivity()}
                      >
                        Add Activity / Award
                      </Button>
                    )}
                  </div>

                  {showActivityForm && canManage && (
                    <Card className="space-y-3 border border-md-primary/40">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-md-on-surface">
                          {editingActivity
                            ? "Edit Activity / Achievement"
                            : "Add Sport, Club, Achievement, or Conduct Note"}
                        </h4>
                        <Button
                          variant="icon"
                          aria-label="Cancel activity form"
                          onClick={() => {
                            setShowActivityForm(false);
                            setEditingActivity(null);
                          }}
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </div>

                      <form onSubmit={handleSaveActivity} className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          <label className="block text-xs space-y-1">
                            <span className="text-md-on-surface-variant">Category *</span>
                            <M3Select
                              ariaLabel="Activity category"
                              value={actCategory}
                              onChange={(v) => setActCategory(v as StudentActivityCategory)}
                              options={ACTIVITY_CATEGORIES}
                            />
                          </label>
                          <OutlinedTextField
                            label="Title / Activity *"
                            placeholder="e.g. Varsity Cricket, Debate Club, Honor Roll…"
                            required
                            value={actTitle}
                            onChange={setActTitle}
                          />
                          <label className="block text-xs space-y-1">
                            <span className="text-md-on-surface-variant">Participation Level</span>
                            <M3Select
                              ariaLabel="Activity level"
                              value={actLevel}
                              onChange={(v) => setActLevel(v as StudentActivityLevel)}
                              options={ACTIVITY_LEVELS}
                            />
                          </label>
                          <OutlinedTextField
                            label="Role / Position"
                            placeholder="e.g. Captain, Vice President, 1st Place…"
                            value={actRole}
                            onChange={setActRole}
                          />
                          <OutlinedTextField
                            label="Rating / Outcome"
                            placeholder="e.g. Outstanding, Gold Medal, Meritorious…"
                            value={actRating}
                            onChange={setActRating}
                          />
                          <OutlinedTextField
                            label="Date (Optional)"
                            type="date"
                            value={actDate}
                            onChange={setActDate}
                          />
                          <OutlinedTextField
                            label="Season / Term"
                            placeholder="e.g. Spring 2026 / Annual Sports Day"
                            value={actSeason}
                            onChange={setActSeason}
                          />
                          <OutlinedTextField
                            label="Coach / Mentor / Supervisor"
                            placeholder="e.g. Coach Kamran"
                            value={actCoach}
                            onChange={setActCoach}
                          />
                          <OutlinedTextField
                            label="Remarks"
                            placeholder="Notable contribution, sportsmanship, or conduct details…"
                            value={actRemarks}
                            onChange={setActRemarks}
                          />
                        </div>

                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="text"
                            size="sm"
                            onClick={() => {
                              setShowActivityForm(false);
                              setEditingActivity(null);
                            }}
                          >
                            Cancel
                          </Button>
                          <Button type="submit" variant="filled" size="sm" disabled={saving}>
                            {saving
                              ? "Saving…"
                              : editingActivity
                              ? "Update Record"
                              : "Save Record"}
                          </Button>
                        </div>
                      </form>
                    </Card>
                  )}

                  {filteredActivities.length === 0 ? (
                    <EmptyState
                      title="No records in this category"
                      subtitle="Track sports teams, extracurricular clubs, honors/awards, and conduct notes to build a complete holistic student profile."
                    />
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {filteredActivities.map((act) => (
                        <Card key={act.id} className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                <StatusChip
                                  label={CATEGORY_BADGE_MAP[act.category].label}
                                  variant={CATEGORY_BADGE_MAP[act.category].variant}
                                />
                                <StatusChip label={act.level} variant="neutral" />
                              </div>
                              <h4 className="text-sm font-semibold text-md-on-surface">
                                {act.title}
                              </h4>
                              <p className="text-xs text-md-on-surface-variant">
                                {[act.roleOrPosition, act.performanceRating, act.seasonOrTerm]
                                  .filter(Boolean)
                                  .join(" · ") || "Active participant"}
                              </p>
                            </div>
                            {canManage && (
                              <div className="flex items-center gap-1 shrink-0">
                                <Button
                                  variant="icon"
                                  aria-label="Edit activity"
                                  className="w-8! h-8!"
                                  onClick={() => openEditActivity(act)}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </Button>
                                <Button
                                  variant="icon"
                                  aria-label="Delete activity"
                                  className="w-8! h-8! hover:text-md-error!"
                                  onClick={() => setDeletingActivity(act)}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              </div>
                            )}
                          </div>
                          {(act.activityDate || act.coachOrMentor || act.remarks) && (
                            <div className="text-xs text-md-on-surface-variant space-y-0.5 pt-1 border-t border-md-divider/60">
                              {(act.activityDate || act.coachOrMentor) && (
                                <div className="flex flex-wrap gap-x-3">
                                  {act.activityDate && (
                                    <span className="font-mono">{act.activityDate}</span>
                                  )}
                                  {act.coachOrMentor && <span>Mentor: {act.coachOrMentor}</span>}
                                </div>
                              )}
                              {act.remarks && <p className="text-md-on-surface">{act.remarks}</p>}
                            </div>
                          )}
                        </Card>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ===================== CERTIFICATES & FEES TAB ===================== */}
              {tab === "RECORDS" && (
                <div className="space-y-4">
                  <Card className="space-y-3">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-xl bg-md-primary-container text-md-on-primary-container flex items-center justify-center shrink-0">
                        <Award className="w-4 h-4" />
                      </div>
                      <h3 className="text-sm font-semibold text-md-on-surface">
                        Certificates Issued ({profile.certificates.length})
                      </h3>
                    </div>
                    {profile.certificates.length === 0 ? (
                      <p className="text-xs text-md-on-surface-variant">
                        No certificates issued to this student yet.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs md-table">
                          <thead>
                            <tr className="border-b border-md-divider text-md-on-surface-variant">
                              <th className="py-2 px-2.5 whitespace-nowrap">Certificate #</th>
                              <th className="py-2 px-2.5">Title</th>
                              <th className="py-2 px-2.5 text-right whitespace-nowrap">Issued On</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-md-divider/60">
                            {profile.certificates.map((c) => (
                              <tr key={c.id}>
                                <td className="py-2 px-2.5 font-mono font-semibold whitespace-nowrap">
                                  {c.certificateNo}
                                </td>
                                <td className="py-2 px-2.5 text-md-on-surface">{c.title}</td>
                                <td className="py-2 px-2.5 text-right font-mono whitespace-nowrap">
                                  {c.issuedAt.slice(0, 10)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Card>

                  {profile.fees ? (
                    <Card className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-xl bg-md-secondary-container text-md-on-secondary-container flex items-center justify-center shrink-0">
                            <Wallet className="w-4 h-4" />
                          </div>
                          <div>
                            <h3 className="text-sm font-semibold text-md-on-surface">
                              Fee Account Standing
                            </h3>
                            <p className="text-[11px] text-md-on-surface-variant">
                              Visible to roles with fee permission. Toggle &ldquo;Include Fees&rdquo;
                              above to include in the PDF.
                            </p>
                          </div>
                        </div>
                        <StatusChip
                          label={
                            profile.fees.totalBalanceMinor === 0
                              ? "CLEAR"
                              : `${profile.fees.openChallansCount} OPEN`
                          }
                          variant={profile.fees.totalBalanceMinor === 0 ? "success" : "warning"}
                        />
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                        {[
                          { label: "Total Billed", val: formatPkr(profile.fees.totalBilledMinor) },
                          { label: "Total Paid", val: formatPkr(profile.fees.totalPaidMinor) },
                          { label: "Balance Due", val: formatPkr(profile.fees.totalBalanceMinor) },
                          { label: "Advance", val: formatPkr(profile.fees.advanceMinor) },
                          { label: "Deposit Held", val: formatPkr(profile.fees.depositHeldMinor) },
                        ].map((f) => (
                          <div
                            key={f.label}
                            className="rounded-xl bg-md-surface-container-low p-2.5"
                          >
                            <div className="text-[10px] uppercase text-md-on-surface-variant">
                              {f.label}
                            </div>
                            <div className="font-mono font-semibold text-md-on-surface mt-0.5">
                              {f.val}
                            </div>
                          </div>
                        ))}
                      </div>

                      {profile.fees.recentChallans.length > 0 && (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs md-table">
                            <thead>
                              <tr className="border-b border-md-divider text-md-on-surface-variant">
                                <th className="py-2 px-2.5 whitespace-nowrap">Challan #</th>
                                <th className="py-2 px-2.5 whitespace-nowrap">Month</th>
                                <th className="py-2 px-2.5 whitespace-nowrap">Due Date</th>
                                <th className="py-2 px-2.5 text-right whitespace-nowrap">Net</th>
                                <th className="py-2 px-2.5 text-right whitespace-nowrap">Paid</th>
                                <th className="py-2 px-2.5 text-right whitespace-nowrap">Balance</th>
                                <th className="py-2 px-2.5 whitespace-nowrap">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-md-divider/60">
                              {profile.fees.recentChallans.map((c) => (
                                <tr key={c.id}>
                                  <td className="py-2 px-2.5 font-mono font-semibold whitespace-nowrap">
                                    {c.challanNo}
                                  </td>
                                  <td className="py-2 px-2.5 font-mono whitespace-nowrap">
                                    {c.billingMonth}
                                  </td>
                                  <td className="py-2 px-2.5 font-mono whitespace-nowrap">
                                    {c.dueDate}
                                  </td>
                                  <td className="py-2 px-2.5 text-right font-mono whitespace-nowrap">
                                    {formatPkr(c.netPayableMinor)}
                                  </td>
                                  <td className="py-2 px-2.5 text-right font-mono whitespace-nowrap">
                                    {formatPkr(c.paidMinor)}
                                  </td>
                                  <td className="py-2 px-2.5 text-right font-mono font-semibold whitespace-nowrap">
                                    {formatPkr(c.balanceMinor)}
                                  </td>
                                  <td className="py-2 px-2.5 whitespace-nowrap">
                                    <StatusChip
                                      label={c.status}
                                      variant={mapStatusToChipVariant(c.status)}
                                    />
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </Card>
                  ) : (
                    <Card className="p-4 flex items-center gap-3 text-xs text-md-on-surface-variant">
                      <ShieldCheck className="w-4 h-4 shrink-0 text-md-primary" />
                      <span>
                        Financial / fee account details are restricted to finance-authorized roles.
                      </span>
                    </Card>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deletingPtm)}
        danger
        busy={saving}
        title="Delete PTM Report?"
        description={`Remove the PTM report from ${deletingPtm?.meetingDate} (${deletingPtm?.attendedBy})? This action is logged in the audit trail.`}
        confirmLabel="Delete Report"
        onCancel={() => setDeletingPtm(null)}
        onConfirm={handleDeletePtm}
      />

      <ConfirmDialog
        open={Boolean(deletingActivity)}
        danger
        busy={saving}
        title={`Delete "${deletingActivity?.title}"?`}
        description="Remove this activity/achievement record from the student's portfolio? This action is logged in the audit trail."
        confirmLabel="Delete Record"
        onCancel={() => setDeletingActivity(null)}
        onConfirm={handleDeleteActivity}
      />
    </div>
  );
}
