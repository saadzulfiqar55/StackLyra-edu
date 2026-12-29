"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  FileDown,
  Link2,
  Pencil,
  Plus,
  Save,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  User,
  UserCheck,
  XCircle,
} from "lucide-react";
import { Button, Card, ConfirmDialog, EmptyState, FilterChip, StatusChip, Switch } from "@/components/ui/m3";
import { withPdfModule, type PdfSchoolInfo } from "@/lib/pdf/school-info";
import {
  CATEGORY_LABEL,
  DEPARTMENT_PRESETS,
  DESIGNATION_PRESETS,
  EMPLOYMENT_TYPE_LABEL,
  HIRING_SOURCE_LABEL,
  HIRING_STATUS_LABEL,
  SHIFT_LABEL,
  fromRupeeInput,
  inputClass,
  pkr,
  staffApi,
  toRupeeInput,
  todayIso,
  type EmploymentType,
  type HiringSource,
  type HiringStatus,
  type HiringWorkspace,
  type PaymentMode,
  type StaffApplication,
  type StaffCategory,
  type StaffEducationEntry,
  type StaffExperienceEntry,
  type StaffGender,
  type StaffLoginRole,
  type StaffShift,
} from "./staff-api";
import {
  EducationHistoryEditor,
  ExperienceHistoryEditor,
  HrModal,
  SalaryPackageEditor,
  StaffPhotoPicker,
  type SalaryPackageDraft,
} from "./HrFormFields";

interface ApplicationDraft {
  fullName: string;
  fatherName: string;
  gender: StaffGender | "";
  dateOfBirth: string;
  cnic: string;
  phone: string;
  alternatePhone: string;
  email: string;
  address: string;
  photoUrl: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  staffCategory: StaffCategory;
  appliedDesignation: string;
  department: string;
  employmentType: EmploymentType;
  shift: StaffShift;
  subjectsSpecialty: string;
  availableFrom: string;
  highestQualification: string;
  educationHistory: StaffEducationEntry[];
  experienceYears: string;
  experienceHistory: StaffExperienceEntry[];
  expectedSalary: string;
  source: HiringSource;
  status: HiringStatus;
  interviewDate: string;
  interviewNotes: string;
  notes: string;
  offeredSalary: SalaryPackageDraft;
}

const emptyApplication = (): ApplicationDraft => ({
  fullName: "",
  fatherName: "",
  gender: "",
  dateOfBirth: "",
  cnic: "",
  phone: "",
  alternatePhone: "",
  email: "",
  address: "",
  photoUrl: "",
  emergencyContactName: "",
  emergencyContactPhone: "",
  staffCategory: "TEACHING",
  appliedDesignation: "",
  department: "Academics",
  employmentType: "FULL_TIME",
  shift: "MORNING",
  subjectsSpecialty: "",
  availableFrom: todayIso(),
  highestQualification: "",
  educationHistory: [],
  experienceYears: "0",
  experienceHistory: [],
  expectedSalary: "",
  source: "WALK_IN",
  status: "APPLIED",
  interviewDate: "",
  interviewNotes: "",
  notes: "",
  offeredSalary: { basic: "", paymentMode: "CASH", bankName: "", bankAccount: "", amounts: {} },
});

const STATUS_BADGE: Record<HiringStatus, "neutral" | "primary" | "warning" | "success" | "error"> = {
  APPLIED: "neutral",
  SHORTLISTED: "primary",
  INTERVIEW: "warning",
  DEMO_CLASS: "warning",
  OFFERED: "primary",
  PENDING_APPROVAL: "warning",
  HIRED: "success",
  REJECTED: "error",
};

const PIPELINE_STAGES: HiringStatus[] = [
  "APPLIED",
  "SHORTLISTED",
  "INTERVIEW",
  "DEMO_CLASS",
  "OFFERED",
  "PENDING_APPROVAL",
  "HIRED",
  "REJECTED",
];

export default function StaffHiringPanel({
  school,
  canManageStaff,
  canApproveHr,
  canManagePayroll,
  onHired,
  onNotify,
}: {
  school: PdfSchoolInfo;
  canManageStaff: boolean;
  canApproveHr: boolean;
  canManagePayroll: boolean;
  onHired: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [data, setData] = useState<HiringWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);

  const [stageFilter, setStageFilter] = useState<"ALL" | HiringStatus>("ALL");
  const [catFilter, setCatFilter] = useState<"ALL" | StaffCategory>("ALL");
  const [search, setSearch] = useState("");

  const [showLinkPanel, setShowLinkPanel] = useState(false);
  const [linkDraft, setLinkDraft] = useState({ enabled: false, note: "" });

  const [editing, setEditing] = useState<StaffApplication | "NEW" | null>(null);
  const [draft, setDraft] = useState<ApplicationDraft>(emptyApplication);

  const [hiringTarget, setHiringTarget] = useState<StaffApplication | null>(null);
  const [rejectTarget, setRejectTarget] = useState<StaffApplication | null>(null);
  const [deletingApp, setDeletingApp] = useState<StaffApplication | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [provisionLogin, setProvisionLogin] = useState(false);
  const [loginDraft, setLoginDraft] = useState<{ username: string; email: string; role: StaffLoginRole; password: string }>({
    username: "",
    email: "",
    role: "TEACHER",
    password: "",
  });
  const [hireDraft, setHireDraft] = useState({
    employeeCode: "",
    staffCategory: "TEACHING" as StaffCategory,
    designation: "",
    department: "",
    employmentType: "FULL_TIME" as EmploymentType,
    shift: "MORNING" as StaffShift,
    joinDate: todayIso(),
    probationEndDate: "",
    contractEndDate: "",
    requestedLoginRole: "" as StaffLoginRole | "",
    requestedUsername: "",
    notes: "",
    salary: { basic: "", paymentMode: "CASH" as PaymentMode, bankName: "", bankAccount: "", amounts: {} as Record<string, string> },
  });

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const res = await staffApi<HiringWorkspace>("/api/tenant/staff/hiring");
      setData(res);
      setLinkDraft({
        enabled: res.settings.onlineHiringEnabled,
        note: res.settings.onlineHiringNote,
      });
    } catch (e) {
      const msg = (e as Error).message || "Could not load hiring applications.";
      setLoadError(msg);
      onNotify(msg);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const components = data?.components ?? [];
  const publicLink =
    data?.settings.slug && typeof window !== "undefined"
      ? `${window.location.origin}/hire/${data.settings.slug}`
      : "";

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.applications ?? []).filter((a) => {
      if (stageFilter !== "ALL" && a.status !== stageFilter) return false;
      if (catFilter !== "ALL" && a.staffCategory !== catFilter) return false;
      if (!q) return true;
      return [
        a.fullName,
        a.applicationNo,
        a.appliedDesignation,
        a.department,
        a.phone,
        a.highestQualification,
        a.subjectsSpecialty,
      ].some((v) => v.toLowerCase().includes(q));
    });
  }, [data, stageFilter, catFilter, search]);

  function openNew() {
    setDraft(emptyApplication());
    setEditing("NEW");
  }

  function openEdit(a: StaffApplication) {
    const amounts: Record<string, string> = {};
    for (const item of a.offeredAllowances) {
      if (item.componentId) amounts[item.componentId] = toRupeeInput(item.amountMinor);
    }
    setDraft({
      fullName: a.fullName,
      fatherName: a.fatherName,
      gender: a.gender ?? "",
      dateOfBirth: a.dateOfBirth ?? "",
      cnic: a.cnic,
      phone: a.phone,
      alternatePhone: a.alternatePhone,
      email: a.email,
      address: a.address,
      photoUrl: a.photoUrl,
      emergencyContactName: a.emergencyContactName,
      emergencyContactPhone: a.emergencyContactPhone,
      staffCategory: a.staffCategory,
      appliedDesignation: a.appliedDesignation,
      department: a.department,
      employmentType: a.employmentType,
      shift: a.shift,
      subjectsSpecialty: a.subjectsSpecialty,
      availableFrom: a.availableFrom ?? "",
      highestQualification: a.highestQualification,
      educationHistory: a.educationHistory ?? [],
      experienceYears: String(a.experienceYears ?? 0),
      experienceHistory: a.experienceHistory ?? [],
      expectedSalary: toRupeeInput(a.expectedSalaryMinor),
      source: a.source,
      status: a.status,
      interviewDate: a.interviewDate ?? "",
      interviewNotes: a.interviewNotes,
      notes: a.notes,
      offeredSalary: {
        basic: toRupeeInput(a.offeredBasicMinor),
        paymentMode: a.offeredPaymentMode,
        bankName: a.offeredBankName,
        bankAccount: a.offeredBankAccount,
        amounts,
      },
    });
    setEditing(a);
  }

  function openHireModal(a: StaffApplication) {
    const amounts: Record<string, string> = {};
    for (const item of a.offeredAllowances) {
      if (item.componentId) amounts[item.componentId] = toRupeeInput(item.amountMinor);
    }
    const defaultBasic = a.offeredBasicMinor > 0 ? a.offeredBasicMinor : a.expectedSalaryMinor;
    setHireDraft({
      employeeCode: "",
      staffCategory: a.staffCategory,
      designation: a.appliedDesignation,
      department: a.department,
      employmentType: a.employmentType,
      shift: a.shift,
      joinDate: a.availableFrom || todayIso(),
      probationEndDate: "",
      contractEndDate: "",
      requestedLoginRole: a.requestedLoginRole ?? (a.staffCategory === "TEACHING" ? "TEACHER" : ""),
      requestedUsername:
        a.requestedUsername ||
        a.fullName.toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "").slice(0, 32),
      notes: a.notes,
      salary: {
        basic: toRupeeInput(defaultBasic),
        paymentMode: a.offeredPaymentMode,
        bankName: a.offeredBankName,
        bankAccount: a.offeredBankAccount,
        amounts,
      },
    });
    setProvisionLogin(Boolean(a.requestedLoginRole));
    setLoginDraft({
      username:
        a.requestedUsername ||
        a.fullName.toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "").slice(0, 32),
      email: a.email || "",
      role: a.requestedLoginRole || "TEACHER",
      password: "",
    });
    setHiringTarget(a);
  }

  async function saveApplication(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const expectedMinor = fromRupeeInput(draft.expectedSalary);
      const offeredBasicMinor = fromRupeeInput(draft.offeredSalary.basic);
      if (Number.isNaN(expectedMinor) || Number.isNaN(offeredBasicMinor)) {
        throw new Error("Enter valid PKR amounts for expected and offered salary.");
      }
      const offeredAllowances = components
        .map((c) => {
          const amountMinor = fromRupeeInput(draft.offeredSalary.amounts[c.id] ?? "");
          if (Number.isNaN(amountMinor)) throw new Error(`Invalid amount for ${c.name}.`);
          return amountMinor > 0
            ? { componentId: c.id, name: c.name, kind: c.kind, amountMinor }
            : null;
        })
        .filter((x): x is { componentId: string; name: string; kind: "EARNING" | "DEDUCTION"; amountMinor: number } => Boolean(x));

      const expNum = Number(draft.experienceYears);
      const payload: Record<string, unknown> = {
        fullName: draft.fullName.trim(),
        fatherName: draft.fatherName.trim(),
        gender: draft.gender || null,
        dateOfBirth: draft.dateOfBirth || null,
        cnic: draft.cnic.trim(),
        phone: draft.phone.trim(),
        alternatePhone: draft.alternatePhone.trim(),
        email: draft.email.trim(),
        address: draft.address.trim(),
        photoUrl: draft.photoUrl,
        emergencyContactName: draft.emergencyContactName.trim(),
        emergencyContactPhone: draft.emergencyContactPhone.trim(),
        staffCategory: draft.staffCategory,
        appliedDesignation: draft.appliedDesignation.trim(),
        department: draft.department.trim(),
        employmentType: draft.employmentType,
        shift: draft.shift,
        subjectsSpecialty: draft.subjectsSpecialty.trim(),
        availableFrom: draft.availableFrom || null,
        highestQualification: draft.highestQualification.trim(),
        educationHistory: draft.educationHistory,
        experienceYears: Number.isFinite(expNum) && expNum >= 0 ? expNum : 0,
        experienceHistory: draft.experienceHistory,
        expectedSalaryMinor: expectedMinor,
        source: draft.source,
        ...(draft.status !== "HIRED" && draft.status !== "PENDING_APPROVAL"
          ? { status: draft.status }
          : {}),
        interviewDate: draft.interviewDate || null,
        interviewNotes: draft.interviewNotes.trim(),
        notes: draft.notes.trim(),
      };

      if (canManagePayroll) {
        payload.offeredBasicMinor = offeredBasicMinor;
        payload.offeredAllowances = offeredAllowances;
        payload.offeredPaymentMode = draft.offeredSalary.paymentMode;
        payload.offeredBankName = draft.offeredSalary.bankName.trim();
        payload.offeredBankAccount = draft.offeredSalary.bankAccount.trim();
      }
      if (editing === "NEW") {
        await staffApi("/api/tenant/staff/hiring", { method: "POST", json: payload });
        onNotify(`Created hiring application for ${draft.fullName.trim()}.`);
      } else if (editing) {
        await staffApi(`/api/tenant/staff/hiring/${editing.id}`, { method: "PATCH", json: payload });
        onNotify(`Updated application ${editing.applicationNo}.`);
      }
      setEditing(null);
      await Promise.all([load(), onHired()]);
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function quickStatus(a: StaffApplication, status: HiringStatus) {
    setBusy(true);
    try {
      await staffApi(`/api/tenant/staff/hiring/${a.id}`, { method: "PATCH", json: { status } });
      onNotify(`Moved ${a.fullName} to ${HIRING_STATUS_LABEL[status]}.`);
      await load();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmHire(e: React.FormEvent) {
    e.preventDefault();
    if (!hiringTarget) return;
    setBusy(true);
    try {
      let salaryPackage:
        | {
            basicMinor: number;
            paymentMode: PaymentMode;
            bankName: string;
            bankAccount: string;
            items: Array<{ componentId: string; amountMinor: number }>;
          }
        | undefined;

      if (canManagePayroll) {
        const basicMinor = fromRupeeInput(hireDraft.salary.basic);
        if (Number.isNaN(basicMinor)) throw new Error("Enter a valid basic salary.");
        const items: Array<{ componentId: string; amountMinor: number }> = [];
        for (const c of components) {
          const m = fromRupeeInput(hireDraft.salary.amounts[c.id] ?? "");
          if (Number.isNaN(m)) throw new Error(`Invalid amount for ${c.name}.`);
          if (m > 0) items.push({ componentId: c.id, amountMinor: m });
        }
        if (basicMinor > 0 || items.length > 0) {
          salaryPackage = {
            basicMinor,
            paymentMode: hireDraft.salary.paymentMode,
            bankName: hireDraft.salary.bankName.trim(),
            bankAccount: hireDraft.salary.bankAccount.trim(),
            items,
          };
        }
      }

      const payload: Record<string, unknown> = {
        employeeCode: hireDraft.employeeCode.trim() || undefined,
        staffCategory: hireDraft.staffCategory,
        designation: hireDraft.designation.trim(),
        department: hireDraft.department.trim(),
        employmentType: hireDraft.employmentType,
        shift: hireDraft.shift,
        joinDate: hireDraft.joinDate || null,
        probationEndDate: hireDraft.probationEndDate || null,
        contractEndDate: hireDraft.contractEndDate || null,
        requestedLoginRole: hireDraft.requestedLoginRole || null,
        requestedUsername: hireDraft.requestedUsername.trim().toLowerCase(),
        notes: hireDraft.notes.trim(),
        salaryPackage,
      };
      if (canApproveHr && provisionLogin) {
        payload.createLogin = {
          username: loginDraft.username.trim(),
          email: loginDraft.email.trim(),
          role: loginDraft.role,
          password: loginDraft.password,
        };
      }

      const res = await staffApi<{
        submittedForApproval?: boolean;
        staff?: { employeeCode: string; fullName: string } | null;
        salaryApplied?: boolean;
      }>(`/api/tenant/staff/hiring/${hiringTarget.id}/hire`, {
        method: "POST",
        json: payload,
      });
      if (res.submittedForApproval) {
        onNotify(`Submitted ${hiringTarget.fullName} for School Owner hiring approval.`);
      } else if (res.staff) {
        onNotify(
          `Approved & hired ${res.staff.fullName} as ${res.staff.employeeCode}${
            res.salaryApplied ? " with salary package configured." : "."
          }`
        );
      }
      setHiringTarget(null);
      await Promise.all([load(), onHired()]);
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmOwnerReject(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectTarget) return;
    setBusy(true);
    try {
      await staffApi(`/api/tenant/staff/hiring/${rejectTarget.id}/decision`, {
        method: "POST",
        json: { decision: "REJECT", reason: rejectReason.trim() },
      });
      onNotify(`Rejected application ${rejectTarget.applicationNo} (${rejectTarget.fullName}).`);
      setRejectTarget(null);
      setRejectReason("");
      await Promise.all([load(), onHired()]);
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmRemoveApplication() {
    if (!deletingApp) return;
    setBusy(true);
    try {
      await staffApi(`/api/tenant/staff/hiring/${deletingApp.id}`, { method: "DELETE" });
      onNotify(`Deleted application ${deletingApp.applicationNo}.`);
      setDeletingApp(null);
      await Promise.all([load(), onHired()]);
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveLinkSettings() {
    setBusy(true);
    try {
      await staffApi("/api/tenant/staff/hiring/settings", {
        method: "PUT",
        json: { onlineHiringEnabled: linkDraft.enabled, onlineHiringNote: linkDraft.note },
      });
      onNotify(linkDraft.enabled ? "Public hiring form is now open." : "Public hiring form is closed.");
      await load();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(`${label} copied.`);
    } catch {
      onNotify("Could not copy in this browser.");
    }
  }

  async function downloadApplicationPdf(a: StaffApplication) {
    const ok = await withPdfModule(
      (pdf) =>
        pdf.downloadStaffHrProfilePdf(school, {
          documentTitle: "Staff & Teacher Hiring Application Form",
          referenceNo: a.applicationNo,
          fullName: a.fullName,
          fatherName: a.fatherName,
          gender: a.gender,
          dateOfBirth: a.dateOfBirth,
          cnic: a.cnic,
          phone: a.phone,
          email: a.email,
          address: a.address,
          emergencyContactName: a.emergencyContactName,
          emergencyContactPhone: a.emergencyContactPhone,
          staffCategory: CATEGORY_LABEL[a.staffCategory],
          employmentType: EMPLOYMENT_TYPE_LABEL[a.employmentType],
          shift: SHIFT_LABEL[a.shift],
          designation: a.appliedDesignation,
          department: a.department,
          subjectsSpecialty: a.subjectsSpecialty,
          joinDate: a.availableFrom,
          highestQualification: a.highestQualification,
          experienceYears: a.experienceYears,
          educationHistory: a.educationHistory,
          experienceHistory: a.experienceHistory,
          expectedSalaryMinor: a.expectedSalaryMinor,
          salaryPackage:
            a.offeredBasicMinor > 0 || a.offeredAllowances.length > 0
              ? {
                  basicMinor: a.offeredBasicMinor,
                  paymentMode: a.offeredPaymentMode,
                  bankName: a.offeredBankName,
                  bankAccount: a.offeredBankAccount,
                  lines: a.offeredAllowances.map((o) => ({
                    name: o.name,
                    kind: o.kind,
                    amountMinor: o.amountMinor,
                  })),
                }
              : null,
          notes: a.notes,
        }),
      onNotify
    );
    if (ok) onNotify(`Downloaded hiring form PDF (${a.applicationNo}).`);
  }

  if (loading && !data) {
    return (
      <Card>
        <p className="text-sm text-md-on-surface-variant">Loading hiring pipeline…</p>
      </Card>
    );
  }
  if (!data) {
    return (
      <Card className="space-y-2.5">
        <p className="text-sm font-medium text-md-error" role="alert">
          {loadError || "Could not load hiring applications."}
        </p>
        <Button variant="tonal" size="sm" onClick={() => void load()}>
          Retry
        </Button>
      </Card>
    );
  }

  const linkDirty =
    linkDraft.enabled !== data.settings.onlineHiringEnabled ||
    linkDraft.note !== data.settings.onlineHiringNote;

  const showSalaryCol = data.canViewSalary !== false;
  const pendingApprovalCount = data.pipelineCounts.PENDING_APPROVAL ?? 0;

  return (
    <div className="space-y-4">
      {/* Pending Owner Approval Banner */}
      {pendingApprovalCount > 0 && (canApproveHr || canManageStaff) && (
        <Card className="bg-md-warning-container/30 border border-md-warning/40 flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex items-center gap-2.5 text-xs">
            <ShieldAlert className="w-4 h-4 text-md-warning shrink-0" />
            <span>
              <strong>{pendingApprovalCount}</strong> hiring candidate{pendingApprovalCount === 1 ? "" : "s"} awaiting{" "}
              <strong>School Owner approval</strong> to onboard.
            </span>
          </div>
          <Button variant="tonal" size="sm" onClick={() => setStageFilter("PENDING_APPROVAL")}>
            Review awaiting ({pendingApprovalCount})
          </Button>
        </Card>
      )}

      {/* Pipeline Stage Filter Bar (clean wrap, zero clipped cards or orphan rows) */}
      <div className="flex flex-wrap items-center gap-2">
        <FilterChip
          label="All Applicants"
          count={data.applications.length}
          selected={stageFilter === "ALL"}
          onClick={() => setStageFilter("ALL")}
        />
        {PIPELINE_STAGES.map((st) => (
          <FilterChip
            key={st}
            label={HIRING_STATUS_LABEL[st]}
            count={data.pipelineCounts[st] ?? 0}
            selected={stageFilter === st}
            onClick={() => setStageFilter(stageFilter === st ? "ALL" : st)}
          />
        ))}
      </div>

      {/* Shareable Online Hiring Form Panel */}
      {showLinkPanel && (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold">Online Teacher &amp; Staff Hiring Form</h3>
              <p className="text-xs text-md-on-surface-variant">
                Share this public job application link so teachers and staff can apply online with their education, experience, and expected salary package.
              </p>
            </div>
            <StatusChip
              label={data.settings.onlineHiringEnabled ? "Open" : "Closed"}
              variant={data.settings.onlineHiringEnabled ? "success" : "neutral"}
            />
          </div>

          <div className={`grid grid-cols-1 ${canManageStaff ? "lg:grid-cols-2" : ""} gap-4`}>
            {canManageStaff && (
              <div className="space-y-3">
                <Switch
                  label="Accept online job applications"
                  checked={linkDraft.enabled}
                  onChange={(v) => setLinkDraft({ ...linkDraft, enabled: v })}
                />
                <label className="block text-xs space-y-1">
                  <span className="text-md-on-surface-variant">Open vacancies / instructions shown on form</span>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={linkDraft.note}
                    placeholder="e.g. Hiring Physics, Mathematics & Montessori teachers plus Front Desk Officer. Demo classes on Saturdays."
                    onChange={(e) => setLinkDraft({ ...linkDraft, note: e.target.value })}
                    className={`${inputClass} w-full`}
                  />
                </label>
                <Button
                  variant="filled"
                  size="sm"
                  disabled={busy || !linkDirty}
                  icon={<Save className="w-4 h-4" />}
                  onClick={saveLinkSettings}
                >
                  Save form settings
                </Button>
              </div>
            )}
            <div className="space-y-3">
              <div className="rounded-xl bg-md-surface-container-low p-3 font-mono text-xs break-all">
                {publicLink}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="tonal"
                  size="sm"
                  icon={<ClipboardCopy className="w-4 h-4" />}
                  onClick={() => void copyText(publicLink, "Hiring form link")}
                >
                  Copy link
                </Button>
                <Button
                  variant="outlined"
                  size="sm"
                  icon={<ClipboardCopy className="w-4 h-4" />}
                  onClick={() =>
                    void copyText(
                      `We are hiring teachers & staff at ${school.name}! Apply online here: ${publicLink}`,
                      "WhatsApp job post"
                    )
                  }
                >
                  Copy WhatsApp post
                </Button>
                <Button
                  variant="text"
                  size="sm"
                  disabled={!data.settings.onlineHiringEnabled}
                  icon={<ExternalLink className="w-4 h-4" />}
                  onClick={() => window.open(publicLink, "_blank", "noopener,noreferrer")}
                >
                  Open form
                </Button>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Main Applicants Table */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-4 h-4 text-md-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search applicant, ref #, role, qualification…"
                className={`${inputClass} pl-9 w-full`}
              />
            </div>
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value as "ALL" | StaffCategory)}
              aria-label="Filter applicants by category"
              className={inputClass}
            >
              <option value="ALL">All categories</option>
              <option value="TEACHING">Teaching Faculty</option>
              <option value="ADMIN">Administration</option>
              <option value="SUPPORT">Support Staff</option>
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outlined"
              size="sm"
              icon={<Link2 className="w-4 h-4" />}
              onClick={() => setShowLinkPanel((v) => !v)}
            >
              Public Hiring Link {data.settings.onlineHiringEnabled ? "(Open)" : "(Closed)"}
            </Button>
            {canManageStaff && (
              <Button variant="filled" size="sm" icon={<Plus className="w-4 h-4" />} onClick={openNew}>
                New Hiring Form
              </Button>
            )}
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            title="No hiring applications yet"
            subtitle="Record walk-in teacher/staff applications with Education, Experience, and Salary Package — or enable the shareable public hiring form."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm md-table">
              <thead>
                <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Applicant</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Applied Role</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Education &amp; Exp</th>
                  {showSalaryCol && <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Salary Pkg</th>}
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Stage</th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-md-divider/60">
                {filtered.map((a) => {
                  const offeredTotal =
                    a.offeredBasicMinor +
                    a.offeredAllowances
                      .filter((o) => o.kind === "EARNING")
                      .reduce((s, o) => s + o.amountMinor, 0);
                  return (
                    <tr key={a.id} className="hover:bg-md-surface-container-low/50">
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-9 h-9 rounded-xl bg-md-surface-container overflow-hidden flex items-center justify-center shrink-0">
                            {a.photoUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={a.photoUrl} alt={a.fullName} className="w-full h-full object-cover" />
                            ) : (
                              <User className="w-4 h-4 text-md-on-surface-variant" />
                            )}
                          </div>
                          <div>
                            <div className="font-semibold">{a.fullName}</div>
                            <div className="text-xs text-md-on-surface-variant">
                              <span className="font-mono">{a.applicationNo}</span> · {a.phone} ·{" "}
                              {HIRING_SOURCE_LABEL[a.source]}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium">{a.appliedDesignation || CATEGORY_LABEL[a.staffCategory]}</div>
                        <div className="text-xs text-md-on-surface-variant">
                          {CATEGORY_LABEL[a.staffCategory]} · {a.department || "Unassigned"} ·{" "}
                          {EMPLOYMENT_TYPE_LABEL[a.employmentType]}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="text-xs font-medium">{a.highestQualification || "—"}</div>
                        <div className="text-xs text-md-on-surface-variant">
                          {a.experienceYears > 0 ? `${a.experienceYears} yr exp` : "Fresh"}
                          {a.subjectsSpecialty ? ` · ${a.subjectsSpecialty}` : ""}
                        </div>
                      </td>
                      {showSalaryCol && (
                        <td className="py-2.5 px-3 text-right tabular-nums text-xs">
                          {offeredTotal > 0 ? (
                            <>
                              <div className="font-semibold text-md-primary">Offered {pkr(offeredTotal)}</div>
                              {a.expectedSalaryMinor > 0 && (
                                <div className="text-md-on-surface-variant">Exp. {pkr(a.expectedSalaryMinor)}</div>
                              )}
                            </>
                          ) : a.expectedSalaryMinor > 0 ? (
                            <div className="font-medium">Exp. {pkr(a.expectedSalaryMinor)}</div>
                          ) : (
                            <span className="text-md-on-surface-variant">—</span>
                          )}
                        </td>
                      )}
                      <td className="py-2.5 px-3">
                        {a.status === "HIRED" ? (
                          <div className="space-y-0.5">
                            <StatusChip label="Hired" variant="success" />
                            {a.hiredEmployeeCode && (
                              <div className="text-[11px] font-mono text-md-on-surface-variant">
                                {a.hiredEmployeeCode}
                              </div>
                            )}
                          </div>
                        ) : a.status === "PENDING_APPROVAL" ? (
                          <StatusChip label="Awaiting Owner" variant="warning" />
                        ) : canManageStaff ? (
                          <div className="space-y-1">
                            <select
                              value={a.status}
                              disabled={busy}
                              aria-label={`Hiring stage for ${a.fullName}`}
                              onChange={(e) => void quickStatus(a, e.target.value as HiringStatus)}
                              className={`${inputClass} text-xs py-1`}
                            >
                              {PIPELINE_STAGES.filter((s) => s !== "HIRED" && s !== "PENDING_APPROVAL").map((st) => (
                                <option key={st} value={st}>
                                  {HIRING_STATUS_LABEL[st]}
                                </option>
                              ))}
                            </select>
                            {a.status === "REJECTED" && a.ownerDecisionNote && (
                              <div className="text-[11px] text-md-error max-w-[150px] truncate" title={a.ownerDecisionNote}>
                                {a.ownerDecisionNote}
                              </div>
                            )}
                          </div>
                        ) : (
                          <StatusChip label={HIRING_STATUS_LABEL[a.status]} variant={STATUS_BADGE[a.status]} />
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="text"
                            size="sm"
                            icon={<FileDown className="w-3.5 h-3.5" />}
                            onClick={() => void downloadApplicationPdf(a)}
                          >
                            PDF
                          </Button>
                          {canApproveHr && a.status === "PENDING_APPROVAL" && (
                            <>
                              <Button
                                variant="filled"
                                size="sm"
                                icon={<UserCheck className="w-3.5 h-3.5" />}
                                onClick={() => openHireModal(a)}
                              >
                                Approve &amp; Hire
                              </Button>
                              <Button
                                variant="outlined"
                                size="sm"
                                icon={<XCircle className="w-3.5 h-3.5" />}
                                onClick={() => {
                                  setRejectTarget(a);
                                  setRejectReason("");
                                }}
                              >
                                Reject
                              </Button>
                            </>
                          )}
                          {canManageStaff &&
                            a.status !== "HIRED" &&
                            a.status !== "REJECTED" &&
                            a.status !== "PENDING_APPROVAL" && (
                              <Button
                                variant="filled"
                                size="sm"
                                icon={canApproveHr ? <UserCheck className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
                                onClick={() => openHireModal(a)}
                              >
                                {canApproveHr ? "Approve & Hire" : "Submit to Owner"}
                              </Button>
                            )}
                          {canManageStaff &&
                            a.status !== "HIRED" &&
                            (canApproveHr || (a.status !== "PENDING_APPROVAL" && a.ownerDecision !== "REJECTED")) && (
                              <Button variant="tonal" size="sm" icon={<Pencil className="w-3.5 h-3.5" />} onClick={() => openEdit(a)}>
                                Edit
                              </Button>
                            )}
                          {canManageStaff &&
                            a.status !== "HIRED" &&
                            (canApproveHr || (a.status !== "PENDING_APPROVAL" && a.ownerDecision !== "REJECTED")) && (
                              <Button
                                variant="icon"
                                size="sm"
                                aria-label={`Delete ${a.fullName}`}
                                onClick={() => setDeletingApp(a)}
                                className="w-8! h-8! hover:text-md-error!"
                                icon={<Trash2 className="w-4 h-4" />}
                              />
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Dedicated Staff & Teacher Hiring Form Modal */}
      <HrModal
        open={editing !== null}
        onClose={() => !busy && setEditing(null)}
        title={
          editing === "NEW"
            ? "Staff & Teacher Hiring Form"
            : `Hiring Application · ${editing?.applicationNo ?? ""}`
        }
        maxWidth="max-w-4xl"
      >
        <form onSubmit={saveApplication} className="space-y-4">
          <StaffPhotoPicker
            photoUrl={draft.photoUrl}
            onChange={(photoUrl) => setDraft({ ...draft, photoUrl })}
            onError={onNotify}
            label="Applicant Photo (optional)"
          />

          {/* 1. Position & Category */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-md-primary uppercase tracking-wide">
              1. Position & HR Classification
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Category *</span>
                <select
                  value={draft.staffCategory}
                  onChange={(e) => {
                    const cat = e.target.value as StaffCategory;
                    setDraft({ ...draft, staffCategory: cat, department: DEPARTMENT_PRESETS[cat][0] ?? "" });
                  }}
                  className={`${inputClass} w-full`}
                >
                  <option value="TEACHING">Teaching Faculty</option>
                  <option value="ADMIN">Administration</option>
                  <option value="SUPPORT">Support Staff</option>
                </select>
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Applied designation</span>
                <input
                  list="hire-designation-presets"
                  value={draft.appliedDesignation}
                  maxLength={80}
                  placeholder="e.g. Mathematics Teacher"
                  onChange={(e) => setDraft({ ...draft, appliedDesignation: e.target.value })}
                  className={`${inputClass} w-full`}
                />
                <datalist id="hire-designation-presets">
                  {DESIGNATION_PRESETS[draft.staffCategory].map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Department</span>
                <input
                  list="hire-department-presets"
                  value={draft.department}
                  maxLength={80}
                  onChange={(e) => setDraft({ ...draft, department: e.target.value })}
                  className={`${inputClass} w-full`}
                />
                <datalist id="hire-department-presets">
                  {DEPARTMENT_PRESETS[draft.staffCategory].map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Employment type</span>
                <select
                  value={draft.employmentType}
                  onChange={(e) => setDraft({ ...draft, employmentType: e.target.value as EmploymentType })}
                  className={`${inputClass} w-full`}
                >
                  <option value="FULL_TIME">Full-time</option>
                  <option value="PART_TIME">Part-time</option>
                  <option value="CONTRACT">Contract</option>
                  <option value="VISITING">Visiting</option>
                  <option value="PROBATION">Probation</option>
                </select>
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Shift</span>
                <select
                  value={draft.shift}
                  onChange={(e) => setDraft({ ...draft, shift: e.target.value as StaffShift })}
                  className={`${inputClass} w-full`}
                >
                  <option value="MORNING">Morning</option>
                  <option value="EVENING">Evening</option>
                  <option value="FLEXIBLE">Flexible</option>
                </select>
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Available to join</span>
                <input
                  type="date"
                  value={draft.availableFrom}
                  onChange={(e) => setDraft({ ...draft, availableFrom: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1 sm:col-span-2">
                <span className="text-md-on-surface-variant">
                  {draft.staffCategory === "TEACHING" ? "Subjects / Grades specialty" : "Skills / Operational specialty"}
                </span>
                <input
                  value={draft.subjectsSpecialty}
                  maxLength={200}
                  placeholder={draft.staffCategory === "TEACHING" ? "e.g. Biology, Chemistry (Matric)" : "e.g. Tally, Excel, Front Desk"}
                  onChange={(e) => setDraft({ ...draft, subjectsSpecialty: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Source</span>
                <select
                  value={draft.source}
                  onChange={(e) => setDraft({ ...draft, source: e.target.value as HiringSource })}
                  className={`${inputClass} w-full`}
                >
                  <option value="WALK_IN">Walk-in / HR Form</option>
                  <option value="ONLINE">Online Form</option>
                  <option value="REFERRAL">Referral</option>
                  <option value="JOB_BOARD">Job Board</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
            </div>
          </div>

          {/* 2. Personal Information */}
          <div className="space-y-2.5 pt-2 border-t border-md-divider/60">
            <div className="text-xs font-semibold text-md-primary uppercase tracking-wide">
              2. Personal & Contact Details
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Full name *</span>
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={draft.fullName}
                  onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Father / Husband name</span>
                <input
                  value={draft.fatherName}
                  maxLength={120}
                  onChange={(e) => setDraft({ ...draft, fatherName: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Phone *</span>
                <input
                  required
                  value={draft.phone}
                  maxLength={30}
                  placeholder="0300-1234567"
                  onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">CNIC</span>
                <input
                  value={draft.cnic}
                  maxLength={20}
                  placeholder="12345-1234567-1"
                  onChange={(e) => setDraft({ ...draft, cnic: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Email</span>
                <input
                  type="email"
                  value={draft.email}
                  maxLength={120}
                  onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Gender</span>
                <select
                  value={draft.gender}
                  onChange={(e) => setDraft({ ...draft, gender: e.target.value as StaffGender | "" })}
                  className={`${inputClass} w-full`}
                >
                  <option value="">Not specified</option>
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Date of birth</span>
                <input
                  type="date"
                  value={draft.dateOfBirth}
                  onChange={(e) => setDraft({ ...draft, dateOfBirth: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1 sm:col-span-2">
                <span className="text-md-on-surface-variant">Address</span>
                <input
                  value={draft.address}
                  maxLength={300}
                  onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
            </div>
          </div>

          {/* 3. Education & Experience */}
          <div className="space-y-3 pt-2 border-t border-md-divider/60">
            <div className="text-xs font-semibold text-md-primary uppercase tracking-wide">
              3. Education & Work Experience
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Highest qualification</span>
                <input
                  value={draft.highestQualification}
                  maxLength={120}
                  placeholder="e.g. M.Sc Mathematics / B.Ed"
                  onChange={(e) => setDraft({ ...draft, highestQualification: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Total experience (years)</span>
                <input
                  type="number"
                  min="0"
                  max="70"
                  step="0.5"
                  value={draft.experienceYears}
                  onChange={(e) => setDraft({ ...draft, experienceYears: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
            </div>
            <EducationHistoryEditor
              entries={draft.educationHistory}
              onChange={(educationHistory) => setDraft({ ...draft, educationHistory })}
            />
            <ExperienceHistoryEditor
              entries={draft.experienceHistory}
              onChange={(experienceHistory) => setDraft({ ...draft, experienceHistory })}
            />
          </div>

          {/* 4. Salary Package & Evaluation */}
          <div className="space-y-3 pt-2 border-t border-md-divider/60">
            <div className="text-xs font-semibold text-md-primary uppercase tracking-wide">
              4. Salary Package & Interview Notes
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Applicant expected salary (PKR)</span>
                <input
                  type="number"
                  min="0"
                  step="500"
                  value={draft.expectedSalary}
                  placeholder="e.g. 50000"
                  onChange={(e) => setDraft({ ...draft, expectedSalary: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Interview / Demo date</span>
                <input
                  type="date"
                  value={draft.interviewDate}
                  onChange={(e) => setDraft({ ...draft, interviewDate: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Pipeline stage</span>
                <select
                  value={draft.status}
                  disabled={draft.status === "HIRED" || draft.status === "PENDING_APPROVAL"}
                  onChange={(e) => setDraft({ ...draft, status: e.target.value as HiringStatus })}
                  className={`${inputClass} w-full`}
                >
                  {PIPELINE_STAGES.filter(
                    (s) => (s !== "HIRED" && s !== "PENDING_APPROVAL") || s === draft.status
                  ).map((st) => (
                    <option key={st} value={st}>
                      {HIRING_STATUS_LABEL[st]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {canManagePayroll && (
              <SalaryPackageEditor
                value={draft.offeredSalary}
                components={components}
                onChange={(offeredSalary) => setDraft({ ...draft, offeredSalary })}
                title="Proposed / Offered Salary Package"
              />
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Interview / Demo class remarks</span>
                <textarea
                  rows={2}
                  maxLength={1500}
                  value={draft.interviewNotes}
                  onChange={(e) => setDraft({ ...draft, interviewNotes: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">General HR notes</span>
                <textarea
                  rows={2}
                  maxLength={1500}
                  value={draft.notes}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="text" onClick={() => setEditing(null)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="filled" disabled={busy}>
              {busy ? "Saving…" : editing === "NEW" ? "Save Hiring Application" : "Update Application"}
            </Button>
          </div>
        </form>
      </HrModal>

      {/* 1-Click Hire & Onboard / Submit to Owner Modal */}
      <HrModal
        open={Boolean(hiringTarget)}
        onClose={() => !busy && setHiringTarget(null)}
        title={
          hiringTarget
            ? canApproveHr
              ? `Approve & Hire · ${hiringTarget.fullName}`
              : `Submit for Owner Approval · ${hiringTarget.fullName}`
            : ""
        }
        maxWidth="max-w-3xl"
      >
        {hiringTarget && (
          <form onSubmit={confirmHire} className="space-y-4">
            <div className="rounded-xl bg-md-success-container/30 border border-md-success/30 p-3 text-xs flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-md-success shrink-0 mt-0.5" />
              <div>
                {canApproveHr ? (
                  <>
                    Approving <strong>{hiringTarget.fullName}</strong> ({hiringTarget.applicationNo}) will activate their staff profile with{" "}
                    <strong>{hiringTarget.educationHistory.length} education record(s)</strong>,{" "}
                    <strong>{hiringTarget.experienceHistory.length} experience record(s)</strong>, and their salary package.
                  </>
                ) : (
                  <>
                    Submitting <strong>{hiringTarget.fullName}</strong> ({hiringTarget.applicationNo}) sends the proposed role, salary package, and requested portal access to the{" "}
                    <strong>School Owner</strong> to approve or reject.
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Employee code (blank = auto)</span>
                <input
                  value={hireDraft.employeeCode}
                  maxLength={30}
                  placeholder="Auto (EMP-xxx)"
                  onChange={(e) => setHireDraft({ ...hireDraft, employeeCode: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Category</span>
                <select
                  value={hireDraft.staffCategory}
                  onChange={(e) => setHireDraft({ ...hireDraft, staffCategory: e.target.value as StaffCategory })}
                  className={`${inputClass} w-full`}
                >
                  <option value="TEACHING">Teaching Faculty</option>
                  <option value="ADMIN">Administration</option>
                  <option value="SUPPORT">Support Staff</option>
                </select>
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Employment type</span>
                <select
                  value={hireDraft.employmentType}
                  onChange={(e) => setHireDraft({ ...hireDraft, employmentType: e.target.value as EmploymentType })}
                  className={`${inputClass} w-full`}
                >
                  <option value="FULL_TIME">Full-time</option>
                  <option value="PART_TIME">Part-time</option>
                  <option value="CONTRACT">Contract</option>
                  <option value="VISITING">Visiting</option>
                  <option value="PROBATION">Probation</option>
                </select>
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Final designation</span>
                <input
                  value={hireDraft.designation}
                  maxLength={80}
                  onChange={(e) => setHireDraft({ ...hireDraft, designation: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Department</span>
                <input
                  value={hireDraft.department}
                  maxLength={80}
                  onChange={(e) => setHireDraft({ ...hireDraft, department: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Shift</span>
                <select
                  value={hireDraft.shift}
                  onChange={(e) => setHireDraft({ ...hireDraft, shift: e.target.value as StaffShift })}
                  className={`${inputClass} w-full`}
                >
                  <option value="MORNING">Morning</option>
                  <option value="EVENING">Evening</option>
                  <option value="FLEXIBLE">Flexible</option>
                </select>
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Joining date</span>
                <input
                  type="date"
                  value={hireDraft.joinDate}
                  onChange={(e) => setHireDraft({ ...hireDraft, joinDate: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Probation end (optional)</span>
                <input
                  type="date"
                  value={hireDraft.probationEndDate}
                  onChange={(e) => setHireDraft({ ...hireDraft, probationEndDate: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Contract end (optional)</span>
                <input
                  type="date"
                  value={hireDraft.contractEndDate}
                  onChange={(e) => setHireDraft({ ...hireDraft, contractEndDate: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
            </div>

            {canManagePayroll ? (
              <SalaryPackageEditor
                value={hireDraft.salary}
                components={components}
                onChange={(salary) => setHireDraft({ ...hireDraft, salary })}
                title={canApproveHr ? "Final Appointment Salary Package" : "Proposed Monthly Salary Package (for Owner Review)"}
              />
            ) : (
              <p className="text-xs text-md-on-surface-variant rounded-xl bg-md-surface-container-low p-3">
                The staff profile will be created immediately. An Owner or Accountant with payroll access can finalize the live salary package under the Staff tab.
              </p>
            )}

            {/* Portal Login Request (HR) or Provisioning (Owner) */}
            {!canApproveHr ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-md-surface-container-low p-3">
                <label className="block text-xs space-y-1">
                  <span className="text-md-on-surface-variant">Requested school login role (optional)</span>
                  <select
                    value={hireDraft.requestedLoginRole}
                    onChange={(e) => setHireDraft({ ...hireDraft, requestedLoginRole: e.target.value as StaffLoginRole | "" })}
                    className={`${inputClass} w-full`}
                  >
                    <option value="">No portal login needed</option>
                    <option value="TEACHER">Teacher login</option>
                    <option value="PRINCIPAL">Principal login</option>
                    <option value="ACCOUNTANT">Accountant login</option>
                  </select>
                </label>
                {hireDraft.requestedLoginRole && (
                  <label className="block text-xs space-y-1">
                    <span className="text-md-on-surface-variant">Suggested username</span>
                    <input
                      value={hireDraft.requestedUsername}
                      maxLength={40}
                      onChange={(e) => setHireDraft({ ...hireDraft, requestedUsername: e.target.value })}
                      className={`${inputClass} w-full font-mono`}
                    />
                  </label>
                )}
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border border-md-outline-variant/60 p-3">
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={provisionLogin}
                    onChange={(e) => setProvisionLogin(e.target.checked)}
                  />
                  Provision a school portal login upon hiring approval
                </label>
                {provisionLogin && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="block text-xs space-y-1">
                      <span className="text-md-on-surface-variant">Portal role</span>
                      <select
                        value={loginDraft.role}
                        onChange={(e) => setLoginDraft({ ...loginDraft, role: e.target.value as StaffLoginRole })}
                        className={`${inputClass} w-full`}
                      >
                        <option value="TEACHER">Teacher</option>
                        <option value="PRINCIPAL">Principal</option>
                        <option value="ACCOUNTANT">Accountant</option>
                      </select>
                    </label>
                    <label className="block text-xs space-y-1">
                      <span className="text-md-on-surface-variant">Username *</span>
                      <input
                        required
                        value={loginDraft.username}
                        onChange={(e) => setLoginDraft({ ...loginDraft, username: e.target.value })}
                        className={`${inputClass} w-full font-mono`}
                      />
                    </label>
                    <label className="block text-xs space-y-1">
                      <span className="text-md-on-surface-variant">Email *</span>
                      <input
                        required
                        type="email"
                        value={loginDraft.email}
                        onChange={(e) => setLoginDraft({ ...loginDraft, email: e.target.value })}
                        className={`${inputClass} w-full`}
                      />
                    </label>
                    <label className="block text-xs space-y-1">
                      <span className="text-md-on-surface-variant">Temporary password (min 8) *</span>
                      <input
                        required
                        minLength={8}
                        type="password"
                        value={loginDraft.password}
                        onChange={(e) => setLoginDraft({ ...loginDraft, password: e.target.value })}
                        className={`${inputClass} w-full`}
                      />
                    </label>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="text" onClick={() => setHiringTarget(null)} disabled={busy}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="filled"
                disabled={busy}
                icon={canApproveHr ? <UserCheck className="w-4 h-4" /> : <Send className="w-4 h-4" />}
              >
                {busy
                  ? "Processing…"
                  : canApproveHr
                  ? "Approve & Onboard Staff"
                  : "Submit for Owner Approval"}
              </Button>
            </div>
          </form>
        )}
      </HrModal>

      {/* Owner Reject Application Modal */}
      <HrModal
        open={Boolean(rejectTarget)}
        onClose={() => !busy && setRejectTarget(null)}
        title={rejectTarget ? `Reject Application · ${rejectTarget.fullName}` : ""}
        maxWidth="max-w-md"
      >
        <form onSubmit={confirmOwnerReject} className="space-y-4">
          <label className="block text-xs space-y-1">
            <span className="text-md-on-surface-variant">Reason for rejection *</span>
            <textarea
              required
              rows={3}
              maxLength={400}
              value={rejectReason}
              placeholder="Explain why this hiring request is rejected…"
              onChange={(e) => setRejectReason(e.target.value)}
              className={`${inputClass} w-full`}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="text" onClick={() => setRejectTarget(null)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="filled" disabled={busy}>
              {busy ? "Rejecting…" : "Reject Application"}
            </Button>
          </div>
        </form>
      </HrModal>

      <ConfirmDialog
        open={Boolean(deletingApp)}
        danger
        busy={busy}
        title={`Delete application ${deletingApp?.applicationNo ?? ""} (${deletingApp?.fullName ?? ""})?`}
        description="This permanently deletes the hiring application record."
        confirmLabel="Delete Application"
        onCancel={() => setDeletingApp(null)}
        onConfirm={confirmRemoveApplication}
      />
    </div>
  );
}
