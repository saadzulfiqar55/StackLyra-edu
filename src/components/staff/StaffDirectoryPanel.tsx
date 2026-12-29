"use client";

import React, { useMemo, useState } from "react";
import {
  Briefcase,
  Building2,
  CheckCircle2,
  Eye,
  FileDown,
  GraduationCap,
  KeyRound,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  User,
  Users,
  Wallet,
  XCircle,
} from "lucide-react";
import { Button, Card, ConfirmDialog, EmptyState, StatusChip } from "@/components/ui/m3";
import { withPdfModule, type PdfSchoolInfo } from "@/lib/pdf/school-info";
import {
  APPROVAL_STATUS_LABEL,
  CATEGORY_LABEL,
  DEPARTMENT_PRESETS,
  DESIGNATION_PRESETS,
  EMPLOYMENT_TYPE_LABEL,
  MODE_LABEL,
  SHIFT_LABEL,
  fromRupeeInput,
  inputClass,
  pkr,
  staffApi,
  toRupeeInput,
  todayIso,
  type ApprovalStatus,
  type EmploymentType,
  type PaymentMode,
  type StaffCategory,
  type StaffDirectory,
  type StaffEducationEntry,
  type StaffExperienceEntry,
  type StaffGender,
  type StaffLoginRole,
  type StaffMember,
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

interface ProfileDraft {
  employeeCode: string;
  fullName: string;
  fatherName: string;
  gender: StaffGender | "";
  dateOfBirth: string;
  cnic: string;
  phone: string;
  email: string;
  address: string;
  photoUrl: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  staffCategory: StaffCategory;
  employmentType: EmploymentType;
  shift: StaffShift;
  designation: string;
  department: string;
  highestQualification: string;
  subjectsSpecialty: string;
  experienceYears: string;
  educationHistory: StaffEducationEntry[];
  experienceHistory: StaffExperienceEntry[];
  joinDate: string;
  probationEndDate: string;
  contractEndDate: string;
  leaveDate: string;
  status: "ACTIVE" | "LEFT";
  requestedLoginRole: StaffLoginRole | "";
  requestedUsername: string;
  userId: string;
  notes: string;
}

const emptyProfile = (): ProfileDraft => ({
  employeeCode: "",
  fullName: "",
  fatherName: "",
  gender: "",
  dateOfBirth: "",
  cnic: "",
  phone: "",
  email: "",
  address: "",
  photoUrl: "",
  emergencyContactName: "",
  emergencyContactPhone: "",
  staffCategory: "TEACHING",
  employmentType: "FULL_TIME",
  shift: "MORNING",
  designation: "",
  department: "Academics",
  highestQualification: "",
  subjectsSpecialty: "",
  experienceYears: "0",
  educationHistory: [],
  experienceHistory: [],
  joinDate: todayIso(),
  probationEndDate: "",
  contractEndDate: "",
  leaveDate: "",
  status: "ACTIVE",
  requestedLoginRole: "",
  requestedUsername: "",
  userId: "",
  notes: "",
});

const emptySalaryDraft = (): SalaryPackageDraft => ({
  basic: "",
  paymentMode: "CASH",
  bankName: "",
  bankAccount: "",
  amounts: {},
});

const CATEGORY_VARIANT: Record<StaffCategory, "primary" | "warning" | "neutral"> = {
  TEACHING: "primary",
  ADMIN: "warning",
  SUPPORT: "neutral",
};

export default function StaffDirectoryPanel({
  directory,
  school,
  canManageStaff,
  canApproveHr,
  canManagePayroll,
  onReload,
  onNotify,
}: {
  directory: StaffDirectory | null;
  school: PdfSchoolInfo;
  canManageStaff: boolean;
  canApproveHr: boolean;
  canManagePayroll: boolean;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"ALL" | StaffCategory>("ALL");
  const [departmentFilter, setDepartmentFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ACTIVE" | "LEFT" | "PENDING" | "REJECTED" | "ALL">("ACTIVE");
  const [busy, setBusy] = useState(false);

  const [viewing, setViewing] = useState<StaffMember | null>(null);
  const [editing, setEditing] = useState<StaffMember | "NEW" | null>(null);
  const [deleting, setDeleting] = useState<StaffMember | null>(null);
  const [draft, setDraft] = useState<ProfileDraft>(emptyProfile);
  const [includeInitialSalary, setIncludeInitialSalary] = useState(false);
  const [initialSalary, setInitialSalary] = useState<SalaryPackageDraft>(emptySalaryDraft);
  const [directCreateLogin, setDirectCreateLogin] = useState(false);
  const [directLoginDraft, setDirectLoginDraft] = useState<{
    username: string;
    email: string;
    role: StaffLoginRole;
    password: string;
  }>({ username: "", email: "", role: "TEACHER", password: "" });

  const [approvalTarget, setApprovalTarget] = useState<StaffMember | null>(null);
  const [approvalDecision, setApprovalDecision] = useState<"APPROVE" | "REJECT">("APPROVE");
  const [approvalReason, setApprovalReason] = useState("");
  const [provisionLogin, setProvisionLogin] = useState(false);
  const [loginDraft, setLoginDraft] = useState<{ username: string; email: string; role: StaffLoginRole; password: string }>({
    username: "",
    email: "",
    role: "TEACHER",
    password: "",
  });

  const [salaryFor, setSalaryFor] = useState<StaffMember | null>(null);
  const [salDraft, setSalDraft] = useState<SalaryPackageDraft>(emptySalaryDraft);

  const components = directory?.components ?? [];
  const compById = useMemo(() => new Map(components.map((c) => [c.id, c])), [components]);

  const hrSummary = directory?.hrSummary;
  const departments = hrSummary?.departments ?? [];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (directory?.staff ?? []).filter((s) => {
      if (statusFilter === "PENDING" && s.approvalStatus !== "PENDING_APPROVAL") return false;
      if (statusFilter === "REJECTED" && s.approvalStatus !== "REJECTED") return false;
      if (statusFilter === "ACTIVE" && (s.status !== "ACTIVE" || s.approvalStatus === "REJECTED")) return false;
      if (statusFilter === "LEFT" && s.status !== "LEFT") return false;
      if (categoryFilter !== "ALL" && s.staffCategory !== categoryFilter) return false;
      if (departmentFilter !== "ALL") {
        const d = s.department.trim() || "Unassigned";
        if (d !== departmentFilter) return false;
      }
      if (!q) return true;
      return [
        s.fullName,
        s.employeeCode,
        s.designation,
        s.department,
        s.phone,
        s.cnic,
        s.highestQualification,
        s.subjectsSpecialty,
      ].some((v) => v.toLowerCase().includes(q));
    });
  }, [directory, search, categoryFilter, departmentFilter, statusFilter]);

  function openNew() {
    setDraft(emptyProfile());
    setIncludeInitialSalary(canManagePayroll);
    setInitialSalary(emptySalaryDraft());
    setDirectCreateLogin(false);
    setDirectLoginDraft({ username: "", email: "", role: "TEACHER", password: "" });
    setEditing("NEW");
  }

  function openEdit(s: StaffMember) {
    setDraft({
      employeeCode: s.employeeCode,
      fullName: s.fullName,
      fatherName: s.fatherName,
      gender: s.gender ?? "",
      dateOfBirth: s.dateOfBirth ?? "",
      cnic: s.cnic,
      phone: s.phone,
      email: s.email,
      address: s.address,
      photoUrl: s.photoUrl,
      emergencyContactName: s.emergencyContactName,
      emergencyContactPhone: s.emergencyContactPhone,
      staffCategory: s.staffCategory,
      employmentType: s.employmentType,
      shift: s.shift,
      designation: s.designation,
      department: s.department,
      highestQualification: s.highestQualification,
      subjectsSpecialty: s.subjectsSpecialty,
      experienceYears: String(s.experienceYears ?? 0),
      educationHistory: s.educationHistory ?? [],
      experienceHistory: s.experienceHistory ?? [],
      joinDate: s.joinDate ?? "",
      probationEndDate: s.probationEndDate ?? "",
      contractEndDate: s.contractEndDate ?? "",
      leaveDate: s.leaveDate ?? "",
      status: s.status,
      requestedLoginRole: s.requestedLoginRole ?? "",
      requestedUsername: s.requestedUsername ?? "",
      userId: s.userId ?? "",
      notes: s.notes,
    });
    setIncludeInitialSalary(false);
    setEditing(s);
  }

  function openApprovalModal(s: StaffMember, mode: "APPROVE" | "REJECT", forceLogin = false) {
    setApprovalTarget(s);
    setApprovalDecision(mode);
    setApprovalReason("");
    const hasNoLogin = !s.userId && !s.hasLogin;
    const wantsLogin = (forceLogin || Boolean(s.requestedLoginRole)) && hasNoLogin;
    setProvisionLogin(wantsLogin);
    setLoginDraft({
      username:
        s.requestedUsername ||
        s.fullName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, ".")
          .replace(/^\.+|\.+$/g, "")
          .slice(0, 32),
      email: s.email || "",
      role: s.requestedLoginRole || "TEACHER",
      password: "",
    });
  }

  async function submitApproval(e: React.FormEvent) {
    e.preventDefault();
    if (!approvalTarget) return;
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        decision: approvalDecision,
        reason: approvalReason.trim() || undefined,
      };
      if (approvalDecision === "APPROVE" && provisionLogin && !approvalTarget.userId) {
        payload.createLogin = {
          username: loginDraft.username.trim(),
          email: loginDraft.email.trim(),
          role: loginDraft.role,
          password: loginDraft.password,
        };
      }
      const res = await staffApi<{ provisionedLogin: { username: string; role: string } | null }>(
        `/api/tenant/staff/${approvalTarget.id}/approval`,
        { method: "POST", json: payload }
      );
      onNotify(
        approvalDecision === "APPROVE"
          ? `Approved ${approvalTarget.fullName}${res.provisionedLogin ? ` and created ${res.provisionedLogin.role} login @${res.provisionedLogin.username}` : ""}.`
          : `Rejected ${approvalTarget.fullName}.`
      );
      setApprovalTarget(null);
      await onReload();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function openSalary(s: StaffMember) {
    const amounts: Record<string, string> = {};
    for (const it of s.salary?.items ?? []) amounts[it.componentId] = toRupeeInput(it.amountMinor);
    setSalDraft({
      basic: toRupeeInput(s.salary?.basicMinor ?? 0),
      paymentMode: s.salary?.paymentMode ?? "CASH",
      bankName: s.salary?.bankName ?? "",
      bankAccount: s.salary?.bankAccount ?? "",
      amounts,
    });
    setSalaryFor(s);
  }

  function buildSalaryPayload(pkg: SalaryPackageDraft) {
    const basicMinor = fromRupeeInput(pkg.basic);
    if (Number.isNaN(basicMinor)) {
      throw new Error("Enter a valid basic salary amount.");
    }
    const items: Array<{ componentId: string; amountMinor: number }> = [];
    for (const c of components) {
      const minor = fromRupeeInput(pkg.amounts[c.id] ?? "");
      if (Number.isNaN(minor)) throw new Error(`Enter a valid amount for ${c.name}.`);
      if (minor > 0) items.push({ componentId: c.id, amountMinor: minor });
    }
    return {
      basicMinor,
      paymentMode: pkg.paymentMode as PaymentMode,
      bankName: pkg.bankName.trim(),
      bankAccount: pkg.bankAccount.trim(),
      items,
    };
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const expNum = Number(draft.experienceYears);
      const body: Record<string, unknown> = {
        employeeCode: draft.employeeCode.trim() || undefined,
        fullName: draft.fullName.trim(),
        fatherName: draft.fatherName.trim(),
        gender: draft.gender || null,
        dateOfBirth: draft.dateOfBirth || null,
        cnic: draft.cnic.trim(),
        phone: draft.phone.trim(),
        email: draft.email.trim(),
        address: draft.address.trim(),
        photoUrl: draft.photoUrl,
        emergencyContactName: draft.emergencyContactName.trim(),
        emergencyContactPhone: draft.emergencyContactPhone.trim(),
        staffCategory: draft.staffCategory,
        employmentType: draft.employmentType,
        shift: draft.shift,
        designation: draft.designation.trim(),
        department: draft.department.trim(),
        highestQualification: draft.highestQualification.trim(),
        subjectsSpecialty: draft.subjectsSpecialty.trim(),
        experienceYears: Number.isFinite(expNum) && expNum >= 0 ? expNum : 0,
        educationHistory: draft.educationHistory,
        experienceHistory: draft.experienceHistory,
        joinDate: draft.joinDate || null,
        probationEndDate: draft.probationEndDate || null,
        contractEndDate: draft.contractEndDate || null,
        leaveDate: draft.leaveDate || null,
        status: draft.status,
        requestedLoginRole: draft.requestedLoginRole || null,
        requestedUsername: draft.requestedUsername.trim().toLowerCase(),
        userId: canApproveHr ? draft.userId || null : undefined,
        notes: draft.notes.trim(),
      };

      if (editing === "NEW") {
        if (canManagePayroll && includeInitialSalary) {
          const pkg = buildSalaryPayload(initialSalary);
          if (pkg.basicMinor > 0 || pkg.items.length > 0) {
            body.salaryPackage = pkg;
          }
        }
        if (canApproveHr && directCreateLogin) {
          body.createLogin = {
            username: directLoginDraft.username.trim(),
            email: directLoginDraft.email.trim() || draft.email.trim(),
            role: directLoginDraft.role,
            password: directLoginDraft.password,
          };
        }
        await staffApi("/api/tenant/staff", { method: "POST", json: body });
        onNotify(
          canApproveHr
            ? `Added and approved ${draft.fullName.trim()}${directCreateLogin ? " with portal login created" : ""}.`
            : `Submitted ${draft.fullName.trim()} for School Owner approval.`
        );
      } else if (editing) {
        await staffApi(`/api/tenant/staff/${editing.id}`, { method: "PATCH", json: body });
        onNotify(`Updated ${draft.fullName.trim()}'s HR profile.`);
      }
      setEditing(null);
      await onReload();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveSalary(e: React.FormEvent) {
    e.preventDefault();
    if (!salaryFor) return;
    setBusy(true);
    try {
      const payload = buildSalaryPayload(salDraft);
      await staffApi(`/api/tenant/staff/${salaryFor.id}/salary`, { method: "PUT", json: payload });
      onNotify(`Saved salary package for ${salaryFor.fullName}.`);
      setSalaryFor(null);
      await onReload();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmRemove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await staffApi(`/api/tenant/staff/${deleting.id}`, { method: "DELETE" });
      onNotify(`Deleted ${deleting.fullName}.`);
      if (viewing?.id === deleting.id) setViewing(null);
      setDeleting(null);
      await onReload();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function downloadProfilePdf(s: StaffMember) {
    const lines = (s.salary?.items ?? [])
      .map((i) => {
        const comp = compById.get(i.componentId);
        return comp ? { name: comp.name, kind: comp.kind, amountMinor: i.amountMinor } : null;
      })
      .filter((x): x is { name: string; kind: "EARNING" | "DEDUCTION"; amountMinor: number } => Boolean(x));

    const ok = await withPdfModule(
      (pdf) =>
        pdf.downloadStaffHrProfilePdf(school, {
          documentTitle: "Staff HR Profile & Appointment Record",
          referenceNo: s.employeeCode,
          fullName: s.fullName,
          fatherName: s.fatherName,
          gender: s.gender,
          dateOfBirth: s.dateOfBirth,
          cnic: s.cnic,
          phone: s.phone,
          email: s.email,
          address: s.address,
          emergencyContactName: s.emergencyContactName,
          emergencyContactPhone: s.emergencyContactPhone,
          staffCategory: CATEGORY_LABEL[s.staffCategory],
          employmentType: EMPLOYMENT_TYPE_LABEL[s.employmentType],
          shift: SHIFT_LABEL[s.shift],
          designation: s.designation,
          department: s.department,
          subjectsSpecialty: s.subjectsSpecialty,
          joinDate: s.joinDate,
          probationEndDate: s.probationEndDate,
          contractEndDate: s.contractEndDate,
          highestQualification: s.highestQualification,
          experienceYears: s.experienceYears,
          educationHistory: s.educationHistory,
          experienceHistory: s.experienceHistory,
          salaryPackage: s.salary
            ? {
                basicMinor: s.salary.basicMinor,
                paymentMode: s.salary.paymentMode,
                bankName: s.salary.bankName,
                bankAccount: s.salary.bankAccount,
                lines,
              }
            : null,
          notes: s.notes,
        }),
      onNotify
    );
    if (ok) onNotify(`Downloaded HR profile PDF for ${s.fullName}.`);
  }

  const monthlyNet = (s: StaffMember) => {
    if (!s.salary) return null;
    const earnings = s.salary.items
      .filter((i) => compById.get(i.componentId)?.kind === "EARNING")
      .reduce((a, i) => a + i.amountMinor, 0);
    const deds = s.salary.items
      .filter((i) => compById.get(i.componentId)?.kind === "DEDUCTION")
      .reduce((a, i) => a + i.amountMinor, 0);
    return {
      gross: s.salary.basicMinor + earnings,
      net: Math.max(0, s.salary.basicMinor + earnings - deds),
    };
  };

  if (!directory) {
    return (
      <Card>
        <p className="text-sm text-md-on-surface-variant">Loading HR directory…</p>
      </Card>
    );
  }

  const showSalaryCol = directory.staff.some((s) => s.salary !== null) || canManagePayroll;
  const linkedUsers = new Set(
    directory.staff
      .filter((s) => s.userId && (editing === "NEW" || s.id !== editing?.id))
      .map((s) => s.userId!)
  );

  return (
    <div className="space-y-4">
      {/* HR Structure KPI Strip */}
      {hrSummary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <button
            type="button"
            aria-pressed={categoryFilter === "ALL" && departmentFilter === "ALL" && statusFilter === "ACTIVE"}
            onClick={() => {
              setCategoryFilter("ALL");
              setDepartmentFilter("ALL");
              setStatusFilter("ACTIVE");
            }}
            className="text-left rounded-2xl bg-md-surface-container-low border border-md-outline-variant/50 p-3.5 hover:border-md-primary/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs text-md-on-surface-variant">
              <span>Active Workforce</span>
              <Users className="w-4 h-4 text-md-primary" />
            </div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{hrSummary.active}</div>
            <div className="text-[11px] text-md-on-surface-variant">
              {hrSummary.pendingApproval > 0 ? `${hrSummary.pendingApproval} pending Owner · ` : ""}
              {hrSummary.probation} probation
            </div>
          </button>

          <button
            type="button"
            aria-pressed={categoryFilter === "TEACHING"}
            onClick={() => setCategoryFilter(categoryFilter === "TEACHING" ? "ALL" : "TEACHING")}
            className={`text-left rounded-2xl border p-3.5 transition-colors cursor-pointer ${
              categoryFilter === "TEACHING"
                ? "bg-md-primary-container/30 border-md-primary"
                : "bg-md-surface-container-low border-md-outline-variant/50 hover:border-md-primary/60"
            }`}
          >
            <div className="flex items-center justify-between text-xs text-md-on-surface-variant">
              <span>Teaching Faculty</span>
              <GraduationCap className="w-4 h-4 text-md-primary" />
            </div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{hrSummary.teaching}</div>
            <div className="text-[11px] text-md-on-surface-variant">Academic teachers</div>
          </button>

          <button
            type="button"
            aria-pressed={categoryFilter === "ADMIN"}
            onClick={() => setCategoryFilter(categoryFilter === "ADMIN" ? "ALL" : "ADMIN")}
            className={`text-left rounded-2xl border p-3.5 transition-colors cursor-pointer ${
              categoryFilter === "ADMIN"
                ? "bg-md-primary-container/30 border-md-primary"
                : "bg-md-surface-container-low border-md-outline-variant/50 hover:border-md-primary/60"
            }`}
          >
            <div className="flex items-center justify-between text-xs text-md-on-surface-variant">
              <span>Administration</span>
              <Building2 className="w-4 h-4 text-md-warning" />
            </div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{hrSummary.admin}</div>
            <div className="text-[11px] text-md-on-surface-variant">Management & office</div>
          </button>

          <button
            type="button"
            aria-pressed={categoryFilter === "SUPPORT"}
            onClick={() => setCategoryFilter(categoryFilter === "SUPPORT" ? "ALL" : "SUPPORT")}
            className={`text-left rounded-2xl border p-3.5 transition-colors cursor-pointer ${
              categoryFilter === "SUPPORT"
                ? "bg-md-primary-container/30 border-md-primary"
                : "bg-md-surface-container-low border-md-outline-variant/50 hover:border-md-primary/60"
            }`}
          >
            <div className="flex items-center justify-between text-xs text-md-on-surface-variant">
              <span>Support Staff</span>
              <Briefcase className="w-4 h-4 text-md-on-surface-variant" />
            </div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{hrSummary.support}</div>
            <div className="text-[11px] text-md-on-surface-variant">Labs, security, transport</div>
          </button>

          {hrSummary.monthlyPayrollMinor !== null ? (
            <div className="rounded-2xl bg-md-surface-container-low border border-md-outline-variant/50 p-3.5 col-span-2 sm:col-span-1">
              <div className="flex items-center justify-between text-xs text-md-on-surface-variant">
                <span>Monthly Gross</span>
                <Wallet className="w-4 h-4 text-md-success" />
              </div>
              <div className="mt-1 text-xl font-bold tabular-nums truncate">
                {pkr(hrSummary.monthlyPayrollMinor)}
              </div>
              <div className="text-[11px] text-md-on-surface-variant">Active payroll commitment</div>
            </div>
          ) : (
            <div className="rounded-2xl bg-md-surface-container-low border border-md-outline-variant/50 p-3.5 col-span-2 sm:col-span-1">
              <div className="flex items-center justify-between text-xs text-md-on-surface-variant">
                <span>Departments</span>
                <Building2 className="w-4 h-4 text-md-primary" />
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums">{departments.length}</div>
              <div className="text-[11px] text-md-on-surface-variant">{hrSummary.contract} on contract</div>
            </div>
          )}
        </div>
      )}

      {/* Pending Owner Approval Alert Banner */}
      {hrSummary && hrSummary.pendingApproval > 0 && (canApproveHr || canManageStaff) && (
        <Card className="bg-md-warning-container/30 border border-md-warning/40 flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex items-center gap-2.5 text-xs">
            <ShieldAlert className="w-4 h-4 text-md-warning shrink-0" />
            <span>
              <strong>{hrSummary.pendingApproval}</strong> staff profile(s) submitted by HR are awaiting{" "}
              <strong>School Owner approval</strong> before entering attendance or payroll.
            </span>
          </div>
          <Button
            variant="tonal"
            size="sm"
            onClick={() => setStatusFilter("PENDING")}
          >
            Review pending ({hrSummary.pendingApproval})
          </Button>
        </Card>
      )}

      {/* Department Org Structure Chips */}
      {departments.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-md-on-surface-variant mr-1">Departments:</span>
          <button
            type="button"
            onClick={() => setDepartmentFilter("ALL")}
            className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
              departmentFilter === "ALL"
                ? "bg-md-primary text-md-on-primary"
                : "bg-md-surface-container text-md-on-surface-variant hover:text-md-on-surface"
            }`}
          >
            All ({hrSummary?.active ?? 0})
          </button>
          {departments.map((d) => (
            <button
              key={d.name}
              type="button"
              onClick={() => setDepartmentFilter(departmentFilter === d.name ? "ALL" : d.name)}
              className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                departmentFilter === d.name
                  ? "bg-md-primary text-md-on-primary"
                  : "bg-md-surface-container text-md-on-surface-variant hover:text-md-on-surface"
              }`}
            >
              {d.name} ({d.count})
            </button>
          ))}
        </div>
      )}

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-4 h-4 text-md-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, code, role, qualification…"
                className={`${inputClass} pl-9 w-full`}
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as "ALL" | StaffCategory)}
              aria-label="Filter by staff category"
              className={inputClass}
            >
              <option value="ALL">All categories</option>
              <option value="TEACHING">Teaching Faculty</option>
              <option value="ADMIN">Administration</option>
              <option value="SUPPORT">Support Staff</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "ACTIVE" | "LEFT" | "PENDING" | "REJECTED" | "ALL")}
              aria-label="Filter by employment status"
              className={inputClass}
            >
              <option value="ACTIVE">Active</option>
              <option value="PENDING">Pending Owner Approval</option>
              <option value="REJECTED">Rejected</option>
              <option value="LEFT">Left</option>
              <option value="ALL">All statuses</option>
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="tonal"
              size="sm"
              disabled={filtered.length === 0}
              icon={<FileDown className="w-4 h-4" />}
              onClick={async () => {
                const ok = await withPdfModule(
                  (pdf) =>
                    pdf.downloadStaffDirectoryPdf(
                      school,
                      filtered.map((s) => ({
                        employeeCode: s.employeeCode,
                        fullName: s.fullName,
                        staffCategory: CATEGORY_LABEL[s.staffCategory],
                        employmentType: EMPLOYMENT_TYPE_LABEL[s.employmentType],
                        designation: s.designation,
                        department: s.department,
                        highestQualification: s.highestQualification,
                        experienceYears: s.experienceYears,
                        phone: s.phone,
                        joiningDate: s.joinDate,
                        status: s.status,
                      }))
                    ),
                  onNotify
                );
                if (ok) onNotify("Downloaded Staff HR Directory PDF.");
              }}
            >
              Directory PDF
            </Button>
            {canManageStaff && (
              <Button variant="filled" size="sm" icon={<Plus className="w-4 h-4" />} onClick={openNew}>
                {canApproveHr ? "Add / Hire staff" : "Submit new staff"}
              </Button>
            )}
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            title="No staff profiles match"
            subtitle={
              directory.staff.length === 0
                ? "Add teachers, administrators, and support staff with their education, experience, and salary package."
                : "Try clearing the search or category filter."
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm md-table">
              <thead>
                <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Employee</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">HR Role & Dept</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Education & Exp</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Contact</th>
                  {showSalaryCol && <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Salary Pkg</th>}
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-md-divider/60">
                {filtered.map((s) => {
                  const pay = monthlyNet(s);
                  return (
                    <tr key={s.id} className="hover:bg-md-surface-container-low/50">
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-9 h-9 rounded-xl bg-md-surface-container overflow-hidden flex items-center justify-center shrink-0">
                            {s.photoUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={s.photoUrl} alt={s.fullName} className="w-full h-full object-cover" />
                            ) : (
                              <User className="w-4 h-4 text-md-on-surface-variant" />
                            )}
                          </div>
                          <div>
                            <button
                              type="button"
                              onClick={() => setViewing(s)}
                              className="font-semibold text-left hover:text-md-primary transition-colors cursor-pointer"
                            >
                              {s.fullName}
                            </button>
                            <div className="text-xs text-md-on-surface-variant flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono">{s.employeeCode}</span>
                              <StatusChip
                                label={CATEGORY_LABEL[s.staffCategory]}
                                variant={CATEGORY_VARIANT[s.staffCategory]}
                              />
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium">{s.designation || "—"}</div>
                        <div className="text-xs text-md-on-surface-variant">
                          {s.department || "Unassigned"} · {EMPLOYMENT_TYPE_LABEL[s.employmentType]}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="text-xs font-medium">{s.highestQualification || "—"}</div>
                        <div className="text-xs text-md-on-surface-variant">
                          {s.experienceYears > 0 ? `${s.experienceYears} yr exp` : "Fresh / Not set"}
                          {s.subjectsSpecialty ? ` · ${s.subjectsSpecialty}` : ""}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="text-xs">{s.phone || "—"}</div>
                        <div className="text-xs text-md-on-surface-variant font-mono">{s.cnic || s.email || ""}</div>
                      </td>
                      {showSalaryCol && (
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {pay && pay.gross > 0 ? (
                            <>
                              <div className="font-semibold">{pkr(pay.gross)}</div>
                              <div className="text-xs text-md-on-surface-variant">
                                {MODE_LABEL[s.salary!.paymentMode]}
                                {s.salary!.advanceOutstandingMinor > 0
                                  ? ` · Adv ${pkr(s.salary!.advanceOutstandingMinor)}`
                                  : ""}
                              </div>
                            </>
                          ) : (
                            <span className="text-xs text-md-on-surface-variant">Not set</span>
                          )}
                        </td>
                      )}
                      <td className="py-2.5 px-3">
                        <div className="flex flex-col gap-1 items-start">
                          {s.approvalStatus !== "APPROVED" ? (
                            <StatusChip
                              label={APPROVAL_STATUS_LABEL[s.approvalStatus]}
                              variant={s.approvalStatus === "PENDING_APPROVAL" ? "warning" : "error"}
                            />
                          ) : (
                            <StatusChip
                              label={s.status === "ACTIVE" ? "Active" : "Left"}
                              variant={s.status === "ACTIVE" ? "success" : "neutral"}
                            />
                          )}
                          {s.approvalStatus === "REJECTED" && s.rejectionReason && (
                            <span className="text-[11px] text-md-error max-w-[160px] truncate" title={s.rejectionReason}>
                              {s.rejectionReason}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {canApproveHr && s.approvalStatus === "PENDING_APPROVAL" && (
                            <>
                              <Button
                                variant="filled"
                                size="sm"
                                icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                                onClick={() => openApprovalModal(s, "APPROVE")}
                              >
                                Approve
                              </Button>
                              <Button
                                variant="outlined"
                                size="sm"
                                icon={<XCircle className="w-3.5 h-3.5" />}
                                onClick={() => openApprovalModal(s, "REJECT")}
                              >
                                Reject
                              </Button>
                            </>
                          )}
                          {canApproveHr && s.approvalStatus === "APPROVED" && !s.userId && !s.hasLogin && (
                            <Button
                              variant="outlined"
                              size="sm"
                              icon={<KeyRound className="w-3.5 h-3.5" />}
                              onClick={() => openApprovalModal(s, "APPROVE", true)}
                            >
                              Create login
                            </Button>
                          )}
                          <Button variant="text" size="sm" icon={<Eye className="w-3.5 h-3.5" />} onClick={() => setViewing(s)}>
                            Profile
                          </Button>
                          {canManagePayroll && s.approvalStatus !== "REJECTED" && (
                            <Button variant="tonal" size="sm" icon={<Wallet className="w-3.5 h-3.5" />} onClick={() => openSalary(s)}>
                              Salary
                            </Button>
                          )}
                          {canManageStaff && (s.approvalStatus !== "REJECTED" || canApproveHr) && (
                            <>
                              <Button variant="text" size="sm" icon={<Pencil className="w-3.5 h-3.5" />} onClick={() => openEdit(s)}>
                                Edit
                              </Button>
                              {(canApproveHr || s.approvalStatus !== "APPROVED") && (
                                <Button
                                  variant="icon"
                                  size="sm"
                                  aria-label={`Delete ${s.fullName}`}
                                  onClick={() => setDeleting(s)}
                                  className="w-8! h-8! hover:text-md-error!"
                                  icon={<Trash2 className="w-4 h-4" />}
                                />
                              )}
                            </>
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

      {/* HR Profile Dossier Modal */}
      <HrModal
        open={Boolean(viewing)}
        onClose={() => setViewing(null)}
        title={viewing ? `${viewing.fullName} · ${viewing.employeeCode}` : ""}
        maxWidth="max-w-3xl"
      >
        {viewing && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-md-divider">
              <div className="flex items-center gap-3.5">
                <div className="w-16 h-16 rounded-2xl bg-md-surface-container border border-md-outline-variant overflow-hidden flex items-center justify-center shrink-0">
                  {viewing.photoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={viewing.photoUrl} alt={viewing.fullName} className="w-full h-full object-cover" />
                  ) : (
                    <User className="w-7 h-7 text-md-on-surface-variant" />
                  )}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-bold">{viewing.fullName}</h3>
                    <StatusChip label={CATEGORY_LABEL[viewing.staffCategory]} variant={CATEGORY_VARIANT[viewing.staffCategory]} />
                    {viewing.approvalStatus !== "APPROVED" ? (
                      <StatusChip
                        label={APPROVAL_STATUS_LABEL[viewing.approvalStatus]}
                        variant={viewing.approvalStatus === "PENDING_APPROVAL" ? "warning" : "error"}
                      />
                    ) : (
                      <StatusChip label={viewing.status === "ACTIVE" ? "Active" : "Left"} variant={viewing.status === "ACTIVE" ? "success" : "neutral"} />
                    )}
                  </div>
                  {viewing.approvalStatus === "REJECTED" && viewing.rejectionReason && (
                    <p className="text-xs text-md-error mt-1">
                      Rejection reason: {viewing.rejectionReason}
                    </p>
                  )}
                  <p className="text-xs text-md-on-surface-variant mt-0.5">
                    {viewing.designation || "No designation"} · {viewing.department || "Unassigned"} ·{" "}
                    {EMPLOYMENT_TYPE_LABEL[viewing.employmentType]} · {SHIFT_LABEL[viewing.shift]} shift
                  </p>
                  <p className="text-xs text-md-on-surface-variant mt-0.5">
                    Joined: {viewing.joinDate || "—"}
                    {viewing.probationEndDate ? ` · Probation ends: ${viewing.probationEndDate}` : ""}
                    {viewing.contractEndDate ? ` · Contract ends: ${viewing.contractEndDate}` : ""}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {canApproveHr && viewing.approvalStatus === "PENDING_APPROVAL" && (
                  <>
                    <Button
                      variant="filled"
                      size="sm"
                      icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                      onClick={() => {
                        const target = viewing;
                        setViewing(null);
                        openApprovalModal(target, "APPROVE");
                      }}
                    >
                      Approve
                    </Button>
                    <Button
                      variant="outlined"
                      size="sm"
                      icon={<XCircle className="w-3.5 h-3.5" />}
                      onClick={() => {
                        const target = viewing;
                        setViewing(null);
                        openApprovalModal(target, "REJECT");
                      }}
                    >
                      Reject
                    </Button>
                  </>
                )}
                {canApproveHr && viewing.approvalStatus === "APPROVED" && !viewing.userId && !viewing.hasLogin && (
                  <Button
                    variant="outlined"
                    size="sm"
                    icon={<KeyRound className="w-3.5 h-3.5" />}
                    onClick={() => {
                      const target = viewing;
                      setViewing(null);
                      openApprovalModal(target, "APPROVE", true);
                    }}
                  >
                    Create login
                  </Button>
                )}
                <Button
                  variant="tonal"
                  size="sm"
                  icon={<FileDown className="w-4 h-4" />}
                  onClick={() => void downloadProfilePdf(viewing)}
                >
                  Appointment PDF
                </Button>
                {canManageStaff && (
                  <Button
                    variant="outlined"
                    size="sm"
                    icon={<Pencil className="w-3.5 h-3.5" />}
                    onClick={() => {
                      const target = viewing;
                      setViewing(null);
                      openEdit(target);
                    }}
                  >
                    Edit HR
                  </Button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-md-surface-container-low p-3 space-y-1">
                <div className="font-semibold text-md-on-surface mb-1">Personal & Identity</div>
                <div>Father / Husband: <span className="font-medium">{viewing.fatherName || "—"}</span></div>
                <div>CNIC: <span className="font-mono font-medium">{viewing.cnic || "—"}</span></div>
                <div>Gender / DOB: <span className="font-medium">{viewing.gender || "—"} / {viewing.dateOfBirth || "—"}</span></div>
                <div>Phone: <span className="font-medium">{viewing.phone || "—"}</span></div>
                <div>Email: <span className="font-medium">{viewing.email || "—"}</span></div>
                <div>Address: <span className="font-medium">{viewing.address || "—"}</span></div>
              </div>
              <div className="rounded-xl bg-md-surface-container-low p-3 space-y-1">
                <div className="font-semibold text-md-on-surface mb-1">HR & Emergency Details</div>
                <div>Highest Qualification: <span className="font-medium">{viewing.highestQualification || "—"}</span></div>
                <div>Total Experience: <span className="font-medium">{viewing.experienceYears} year(s)</span></div>
                <div>Subjects / Specialty: <span className="font-medium">{viewing.subjectsSpecialty || "—"}</span></div>
                <div>
                  Emergency Contact:{" "}
                  <span className="font-medium">
                    {viewing.emergencyContactName
                      ? `${viewing.emergencyContactName} (${viewing.emergencyContactPhone || "—"})`
                      : "—"}
                  </span>
                </div>
                <div>
                  Portal Login:{" "}
                  <span className="font-medium">
                    {viewing.login?.username ? `@${viewing.login.username} (${viewing.login.role})` : "Not linked"}
                  </span>
                </div>
              </div>
            </div>

            {/* Education History */}
            <div className="space-y-2">
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <GraduationCap className="w-4 h-4 text-md-primary" /> Education History
              </div>
              {viewing.educationHistory.length === 0 ? (
                <p className="text-xs text-md-on-surface-variant">No structured degrees recorded yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {viewing.educationHistory.map((ed, i) => (
                    <div key={i} className="rounded-xl border border-md-outline-variant/50 p-2.5 text-xs">
                      <div className="font-semibold">
                        {ed.degree} {ed.fieldOfStudy ? `(${ed.fieldOfStudy})` : ""}
                      </div>
                      <div className="text-md-on-surface-variant">{ed.institution || "—"}</div>
                      <div className="text-[11px] text-md-on-surface-variant mt-0.5">
                        {ed.year || "—"} {ed.grade ? `· ${ed.grade}` : ""}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Experience History */}
            <div className="space-y-2">
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <Briefcase className="w-4 h-4 text-md-primary" /> Work & Teaching Experience
              </div>
              {viewing.experienceHistory.length === 0 ? (
                <p className="text-xs text-md-on-surface-variant">No previous employment history recorded.</p>
              ) : (
                <div className="space-y-1.5">
                  {viewing.experienceHistory.map((ex, i) => (
                    <div key={i} className="rounded-xl border border-md-outline-variant/50 p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">
                          {ex.role || "Role"} @ {ex.organization || "Organization"}
                        </span>
                        <span className="text-md-on-surface-variant font-mono">
                          {[ex.fromYear, ex.toYear].filter(Boolean).join(" – ") || "—"}
                        </span>
                      </div>
                      {ex.highlights && <p className="text-md-on-surface-variant mt-0.5">{ex.highlights}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Salary Package (if permitted) */}
            {viewing.salary && (
              <div className="rounded-xl bg-md-surface-container-low p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold flex items-center gap-1.5">
                    <Wallet className="w-4 h-4 text-md-primary" /> Active Salary Package
                  </span>
                  {canManagePayroll && (
                    <Button
                      variant="tonal"
                      size="sm"
                      onClick={() => {
                        const target = viewing;
                        setViewing(null);
                        openSalary(target);
                      }}
                    >
                      Edit Package
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <div className="text-md-on-surface-variant">Basic</div>
                    <div className="font-bold tabular-nums">{pkr(viewing.salary.basicMinor)}</div>
                  </div>
                  <div>
                    <div className="text-md-on-surface-variant">Gross</div>
                    <div className="font-bold tabular-nums">{pkr(monthlyNet(viewing)?.gross ?? 0)}</div>
                  </div>
                  <div>
                    <div className="text-md-on-surface-variant">Est. Net</div>
                    <div className="font-bold tabular-nums text-md-primary">{pkr(monthlyNet(viewing)?.net ?? 0)}</div>
                  </div>
                  <div>
                    <div className="text-md-on-surface-variant">Mode</div>
                    <div className="font-medium">
                      {MODE_LABEL[viewing.salary.paymentMode]}
                      {viewing.salary.bankName ? ` (${viewing.salary.bankName})` : ""}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </HrModal>

      {/* Add / Edit HR Profile Modal */}
      <HrModal
        open={editing !== null}
        onClose={() => !busy && setEditing(null)}
        title={editing === "NEW" ? "Add / Onboard Staff Member" : `Edit HR Profile · ${editing?.fullName ?? ""}`}
        maxWidth="max-w-4xl"
      >
        <form onSubmit={saveProfile} className="space-y-4">
          <StaffPhotoPicker
            photoUrl={draft.photoUrl}
            onChange={(url) => setDraft({ ...draft, photoUrl: url })}
            onError={onNotify}
          />

          {/* Section 1: HR Structure & Role */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-md-primary uppercase tracking-wide">
              1. HR Classification & Role
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Staff category *</span>
                <select
                  value={draft.staffCategory}
                  onChange={(e) => {
                    const cat = e.target.value as StaffCategory;
                    setDraft({
                      ...draft,
                      staffCategory: cat,
                      department: DEPARTMENT_PRESETS[cat][0] ?? draft.department,
                    });
                  }}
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
                <span className="text-md-on-surface-variant">Designation</span>
                <input
                  list="hr-designation-presets"
                  value={draft.designation}
                  maxLength={80}
                  placeholder="e.g. Senior Science Teacher"
                  onChange={(e) => setDraft({ ...draft, designation: e.target.value })}
                  className={`${inputClass} w-full`}
                />
                <datalist id="hr-designation-presets">
                  {DESIGNATION_PRESETS[draft.staffCategory].map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Department</span>
                <input
                  list="hr-department-presets"
                  value={draft.department}
                  maxLength={80}
                  placeholder="e.g. Science / Accounts"
                  onChange={(e) => setDraft({ ...draft, department: e.target.value })}
                  className={`${inputClass} w-full`}
                />
                <datalist id="hr-department-presets">
                  {DEPARTMENT_PRESETS[draft.staffCategory].map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">
                  {draft.staffCategory === "TEACHING" ? "Subjects / Grades taught" : "Area / Specialty"}
                </span>
                <input
                  value={draft.subjectsSpecialty}
                  maxLength={200}
                  placeholder={draft.staffCategory === "TEACHING" ? "e.g. Physics, Math (9th-10th)" : "e.g. Fee Desk, Lab Maintenance"}
                  onChange={(e) => setDraft({ ...draft, subjectsSpecialty: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
            </div>
          </div>

          {/* Section 2: Personal & Identity */}
          <div className="space-y-2.5 pt-2 border-t border-md-divider/60">
            <div className="text-xs font-semibold text-md-primary uppercase tracking-wide">
              2. Personal, Contact & Employment Dates
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block text-xs space-y-1 sm:col-span-2">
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
                <span className="text-md-on-surface-variant">Employee code (blank = auto)</span>
                <input
                  value={draft.employeeCode}
                  maxLength={30}
                  placeholder="EMP-001"
                  onChange={(e) => setDraft({ ...draft, employeeCode: e.target.value })}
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
                <span className="text-md-on-surface-variant">Phone</span>
                <input
                  value={draft.phone}
                  maxLength={30}
                  placeholder="0300-1234567"
                  onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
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
              <label className="block text-xs space-y-1 sm:col-span-2">
                <span className="text-md-on-surface-variant">Address</span>
                <input
                  value={draft.address}
                  maxLength={300}
                  onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              {!canApproveHr ? (
                <>
                  <label className="block text-xs space-y-1">
                    <span className="text-md-on-surface-variant">Requested portal access (Owner provisions)</span>
                    <select
                      value={draft.requestedLoginRole}
                      onChange={(e) => setDraft({ ...draft, requestedLoginRole: e.target.value as StaffLoginRole | "" })}
                      className={`${inputClass} w-full`}
                    >
                      <option value="">No portal login needed</option>
                      <option value="TEACHER">Teacher login</option>
                      <option value="PRINCIPAL">Principal login</option>
                      <option value="ACCOUNTANT">Accountant login</option>
                    </select>
                  </label>
                  {draft.requestedLoginRole && (
                    <label className="block text-xs space-y-1">
                      <span className="text-md-on-surface-variant">Preferred username</span>
                      <input
                        value={draft.requestedUsername}
                        maxLength={40}
                        placeholder="e.g. ayesha.physics"
                        onChange={(e) => setDraft({ ...draft, requestedUsername: e.target.value })}
                        className={`${inputClass} w-full font-mono`}
                      />
                    </label>
                  )}
                </>
              ) : (
                directory.loginUsers.length > 0 && (
                  <label className="block text-xs space-y-1">
                    <span className="text-md-on-surface-variant">Link existing login (Owner only)</span>
                    <select
                      value={draft.userId}
                      onChange={(e) => setDraft({ ...draft, userId: e.target.value })}
                      className={`${inputClass} w-full`}
                    >
                      <option value="">No linked login</option>
                      {directory.loginUsers.map((u) => (
                        <option key={u.id} value={u.id} disabled={linkedUsers.has(u.id)}>
                          {u.fullName} (@{u.username}, {u.role})
                        </option>
                      ))}
                    </select>
                  </label>
                )
              )}
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Emergency contact name</span>
                <input
                  value={draft.emergencyContactName}
                  maxLength={120}
                  onChange={(e) => setDraft({ ...draft, emergencyContactName: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Emergency phone</span>
                <input
                  value={draft.emergencyContactPhone}
                  maxLength={30}
                  onChange={(e) => setDraft({ ...draft, emergencyContactPhone: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Joining date</span>
                <input
                  type="date"
                  value={draft.joinDate}
                  onChange={(e) => setDraft({ ...draft, joinDate: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Probation end (optional)</span>
                <input
                  type="date"
                  value={draft.probationEndDate}
                  onChange={(e) => setDraft({ ...draft, probationEndDate: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Contract end (optional)</span>
                <input
                  type="date"
                  value={draft.contractEndDate}
                  onChange={(e) => setDraft({ ...draft, contractEndDate: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              {editing !== "NEW" && canApproveHr && (
                <label className="block text-xs space-y-1">
                  <span className="text-md-on-surface-variant">Employment status</span>
                  <select
                    value={draft.status}
                    onChange={(e) => setDraft({ ...draft, status: e.target.value as "ACTIVE" | "LEFT" })}
                    className={`${inputClass} w-full`}
                  >
                    <option value="ACTIVE">Active</option>
                    <option value="LEFT">Left</option>
                  </select>
                </label>
              )}
              {draft.status === "LEFT" && canApproveHr && (
                <label className="block text-xs space-y-1">
                  <span className="text-md-on-surface-variant">Leave date</span>
                  <input
                    type="date"
                    value={draft.leaveDate}
                    onChange={(e) => setDraft({ ...draft, leaveDate: e.target.value })}
                    className={`${inputClass} w-full`}
                  />
                </label>
              )}
            </div>
          </div>

          {/* Section 3: Education & Experience */}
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
                  placeholder="e.g. M.Phil Physics / BS CS / M.A English + B.Ed"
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

          {/* Section 4: Initial Salary Package (on New Staff if payroll permitted) */}
          {editing === "NEW" && canManagePayroll && (
            <div className="space-y-2.5 pt-2 border-t border-md-divider/60">
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeInitialSalary}
                  onChange={(e) => setIncludeInitialSalary(e.target.checked)}
                  className="w-4 h-4 accent-md-primary"
                />
                Configure initial monthly salary package now
              </label>
              {includeInitialSalary && (
                <SalaryPackageEditor
                  value={initialSalary}
                  components={components}
                  onChange={setInitialSalary}
                />
              )}
            </div>
          )}

          {/* Section 5: Direct Login Provisioning for Owner on New Staff */}
          {editing === "NEW" && canApproveHr && !draft.userId && (
            <div className="space-y-3 pt-2 border-t border-md-divider/60">
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={directCreateLogin}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setDirectCreateLogin(next);
                    if (next && !directLoginDraft.username && draft.fullName.trim()) {
                      setDirectLoginDraft((prev) => ({
                        ...prev,
                        username: draft.fullName
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, ".")
                          .replace(/^\.+|\.+$/g, "")
                          .slice(0, 32),
                        email: prev.email || draft.email,
                      }));
                    }
                  }}
                  className="w-4 h-4 accent-md-primary"
                />
                Also create a school portal login for this staff member
              </label>
              {directCreateLogin && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl bg-md-surface-container-low p-3">
                  <label className="block text-xs space-y-1">
                    <span className="text-md-on-surface-variant">Portal role</span>
                    <select
                      value={directLoginDraft.role}
                      onChange={(e) =>
                        setDirectLoginDraft({ ...directLoginDraft, role: e.target.value as StaffLoginRole })
                      }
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
                      value={directLoginDraft.username}
                      onChange={(e) => setDirectLoginDraft({ ...directLoginDraft, username: e.target.value })}
                      className={`${inputClass} w-full font-mono`}
                    />
                  </label>
                  <label className="block text-xs space-y-1">
                    <span className="text-md-on-surface-variant">Email *</span>
                    <input
                      required
                      type="email"
                      value={directLoginDraft.email}
                      onChange={(e) => setDirectLoginDraft({ ...directLoginDraft, email: e.target.value })}
                      className={`${inputClass} w-full`}
                    />
                  </label>
                  <label className="block text-xs space-y-1">
                    <span className="text-md-on-surface-variant">Temporary password (min 8) *</span>
                    <input
                      required
                      minLength={8}
                      type="password"
                      value={directLoginDraft.password}
                      onChange={(e) => setDirectLoginDraft({ ...directLoginDraft, password: e.target.value })}
                      className={`${inputClass} w-full`}
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          <label className="block text-xs space-y-1">
            <span className="text-md-on-surface-variant">HR Notes</span>
            <textarea
              rows={2}
              maxLength={1000}
              value={draft.notes}
              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              className={`${inputClass} w-full`}
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="text" onClick={() => setEditing(null)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="filled" disabled={busy}>
              {busy
                ? "Saving…"
                : editing === "NEW"
                ? canApproveHr
                  ? "Add & Approve Staff"
                  : "Submit for Owner Approval"
                : "Save Changes"}
            </Button>
          </div>
        </form>
      </HrModal>

      {/* Edit Salary Package Modal */}
      <HrModal
        open={Boolean(salaryFor)}
        onClose={() => !busy && setSalaryFor(null)}
        title={salaryFor ? `Salary Package · ${salaryFor.fullName}` : ""}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={saveSalary} className="space-y-4">
          <SalaryPackageEditor
            value={salDraft}
            components={components}
            onChange={setSalDraft}
            title="Monthly Salary Structure"
          />
          {components.length === 0 && (
            <p className="text-xs text-md-on-surface-variant">
              Tip: Add allowances (House Rent, Conveyance, Medical) or deductions (Tax, EOBI) under the <strong>Salary heads</strong> tab.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="text" onClick={() => setSalaryFor(null)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="filled" disabled={busy}>
              {busy ? "Saving…" : "Save Salary Package"}
            </Button>
          </div>
        </form>
      </HrModal>

      {/* Owner Approval / Rejection Modal */}
      <HrModal
        open={Boolean(approvalTarget)}
        onClose={() => !busy && setApprovalTarget(null)}
        title={
          approvalTarget
            ? approvalTarget.approvalStatus === "APPROVED"
              ? `Create Portal Login · ${approvalTarget.fullName}`
              : `${approvalDecision === "APPROVE" ? "Approve" : "Reject"} Staff · ${approvalTarget.fullName}`
            : ""
        }
        maxWidth="max-w-lg"
      >
        {approvalTarget && (
          <form onSubmit={submitApproval} className="space-y-4">
            <div className="rounded-xl bg-md-surface-container-low p-3 text-xs space-y-1">
              <div className="font-semibold">
                {approvalTarget.fullName} ({approvalTarget.employeeCode})
              </div>
              <div className="text-md-on-surface-variant">
                {CATEGORY_LABEL[approvalTarget.staffCategory]} · {approvalTarget.designation || "—"} ·{" "}
                {approvalTarget.department || "—"}
              </div>
              {approvalTarget.highestQualification && (
                <div className="text-md-on-surface-variant">
                  {approvalTarget.highestQualification} · {approvalTarget.experienceYears} yr exp
                </div>
              )}
            </div>

            {approvalDecision === "APPROVE" ? (
              !approvalTarget.userId && (
                <div className="space-y-3 rounded-xl border border-md-outline-variant/60 p-3">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={provisionLogin}
                      onChange={(e) => setProvisionLogin(e.target.checked)}
                    />
                    Also create a school portal login for this staff member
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
              )
            ) : (
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Reason for rejection *</span>
                <textarea
                  required
                  rows={3}
                  maxLength={400}
                  value={approvalReason}
                  placeholder="Explain why HR's request is rejected…"
                  onChange={(e) => setApprovalReason(e.target.value)}
                  className={`${inputClass} w-full`}
                />
              </label>
            )}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="text" onClick={() => setApprovalTarget(null)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" variant="filled" disabled={busy}>
                {busy
                  ? "Saving…"
                  : approvalTarget.approvalStatus === "APPROVED"
                  ? "Create Portal Login"
                  : approvalDecision === "APPROVE"
                  ? "Approve Staff Member"
                  : "Reject Staff Member"}
              </Button>
            </div>
          </form>
        )}
      </HrModal>

      <ConfirmDialog
        open={Boolean(deleting)}
        danger
        busy={busy}
        title={`Delete ${deleting?.fullName ?? ""}'s staff profile?`}
        description="Profiles with existing payroll or advance history cannot be deleted; mark them as Left instead."
        confirmLabel="Delete Profile"
        onCancel={() => setDeleting(null)}
        onConfirm={confirmRemove}
      />
    </div>
  );
}
