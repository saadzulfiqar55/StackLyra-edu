"use client";

import React, { useEffect, useMemo, useState } from "react";
import { hasTenantPermission } from "@/core/auth/permissions";
import {
  ArrowRightLeft,
  BadgeCheck,
  ClipboardList,
  CreditCard,
  FileDown,
  FileSpreadsheet,
  ListPlus,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import {
  BulkImportModal,
  Button,
  Card,
  Checkbox,
  CompactSelect,
  ConfirmDialog,
  EmptyState,
  FilterChip,
  OutlinedTextField,
  PageHeader,
  PaginationBar,
  StatusChip,
  mapStatusToChipVariant,
} from "@/components/ui/m3";
import { pickField } from "@/lib/csv-import";
import { formatPkr, fromMinorUnits } from "@/core/money";
import { schoolInfoFromBootstrap, withPdfModule } from "@/lib/pdf/school-info";
import type { WorkspaceBootstrapData, WorkspaceTab } from "@/lib/workspace-types";
import StudentExtrasDialog from "./StudentExtrasDialog";
import StudentProfileModal from "./StudentProfileModal";
import AdmissionFeePackageFields, {
  buildAdmissionPackagePayload,
  computeAdmissionPackageTotalPkr,
  defaultAdmissionPackageState,
  type AdmissionFeePackageFormState,
} from "@/components/fees/AdmissionFeePackageFields";

interface BulkClassRow {
  name: string;
  sections: string[];
  monthlyTuitionPkr: number;
  displayOrder: number;
}

interface BulkStudentRow {
  firstName: string;
  lastName: string;
  className: string;
  sectionName: string;
  rollNumber?: string;
  gender?: "MALE" | "FEMALE" | "OTHER";
  bFormNo?: string;
  guardianName: string;
  guardianPhone: string;
  guardianAddress?: string;
}

const PRESET_PAKISTAN_CLASSES = [
  "class_name,sections,monthly_tuition_pkr",
  "Playgroup,A|B,4500",
  "Nursery,A|B,4500",
  "Prep,A|B,5000",
  "Grade 1,A|B,5500",
  "Grade 2,A|B,5500",
  "Grade 3,A|B,6000",
  "Grade 4,A|B,6000",
  "Grade 5,A|B,6500",
  "Grade 6,A|B,7000",
  "Grade 7,A|B,7000",
  "Grade 8,A|B,7500",
  "Grade 9,Science|Arts,8500",
  "Grade 10,Science|Arts,8500",
].join("\n");

export default function StudentsView({
  data,
  onReload,
  onNotify,
  onNavigate,
}: {
  data: WorkspaceBootstrapData;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
  onNavigate: (tab: WorkspaceTab) => void;
}) {
  // Only offer actions the signed-in role can perform (the API enforces the same).
  const role = data.actor.role;
  const canManageAcademics = hasTenantPermission(role, "sis:academics:manage");
  const canWriteStudents = hasTenantPermission(role, "sis:students:write");
  const canTransferStudents = hasTenantPermission(role, "sis:students:transfer");
  const canIssueAdmissionFees = hasTenantPermission(role, "fees:challan:generate");

  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ACTIVE");

  const [showClassModal, setShowClassModal] = useState(false);
  const [editingClass, setEditingClass] = useState<
    WorkspaceBootstrapData["classes"][number] | null
  >(null);
  const [deletingClass, setDeletingClass] = useState<
    WorkspaceBootstrapData["classes"][number] | null
  >(null);

  const [showBulkClasses, setShowBulkClasses] = useState(false);
  const [showBulkStudents, setShowBulkStudents] = useState(false);
  const [autoCreateMissingClasses, setAutoCreateMissingClasses] = useState(true);

  const [showAdmitModal, setShowAdmitModal] = useState(false);
  const [editingStudent, setEditingStudent] = useState<
    WorkspaceBootstrapData["students"][number] | null
  >(null);
  const [deletingStudent, setDeletingStudent] = useState<
    WorkspaceBootstrapData["students"][number] | null
  >(null);

  const [quotaBanner, setQuotaBanner] = useState<string>("");
  const [idCardStudent, setIdCardStudent] = useState<
    WorkspaceBootstrapData["students"][number] | null
  >(null);
  const [transferStudent, setTransferStudent] = useState<
    WorkspaceBootstrapData["students"][number] | null
  >(null);

  // Class form
  const [className, setClassName] = useState("");
  const [classTuitionPkr, setClassTuitionPkr] = useState("0");
  const [classSections, setClassSections] = useState("A, B");
  const [saving, setSaving] = useState(false);

  // Student form (Admit + Edit)
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [classId, setClassId] = useState(data.classes[0]?.id || "");
  const [sectionId, setSectionId] = useState("");
  const [rollNumber, setRollNumber] = useState("");
  const [gender, setGender] = useState<"MALE" | "FEMALE" | "OTHER">("MALE");
  const [bFormNo, setBFormNo] = useState("");
  const [guardianName, setGuardianName] = useState("");
  const [guardianPhone, setGuardianPhone] = useState("");
  const [guardianAddress, setGuardianAddress] = useState("");
  const [extrasStudent, setExtrasStudent] = useState<WorkspaceBootstrapData["students"][number] | null>(null);
  const [profileStudentId, setProfileStudentId] = useState<string | null>(null);
  // Sibling check on admission: families that already use this phone number.
  const [familyMatches, setFamilyMatches] = useState<Array<{ guardianId: string; familyCode: string; fullName: string; children: string[] }>>([]);
  const [joinFamilyId, setJoinFamilyId] = useState("");
  const [enableAdmissionFees, setEnableAdmissionFees] = useState(false);
  const [admissionFeePkg, setAdmissionFeePkg] = useState<AdmissionFeePackageFormState>(() =>
    defaultAdmissionPackageState()
  );

  // Transfer form
  const [transferStatus, setTransferStatus] = useState<
    "TRANSFERRED" | "GRADUATED" | "WITHDRAWN"
  >("TRANSFERRED");
  const [leavingReason, setLeavingReason] = useState("");

  const sectionsForSelectedClass = useMemo(
    () =>
      data.sections.filter(
        (s) => s.classId === (classId || data.classes[0]?.id)
      ),
    [data.sections, data.classes, classId]
  );

  const [studentsPage, setStudentsPage] = useState(1);
  const [studentsPageSize, setStudentsPageSize] = useState(25);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.students.filter((s) => {
      if (statusFilter !== "ALL" && s.status !== statusFilter) return false;
      if (classFilter !== "ALL" && s.classId !== classFilter) return false;
      if (q) {
        const hay = `${s.firstName} ${s.lastName} ${s.admissionNo} ${s.className} ${s.sectionName} ${s.rollNumber} ${s.guardianName} ${s.guardianPhone}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.students, statusFilter, classFilter, search]);

  useEffect(() => {
    setStudentsPage(1);
  }, [statusFilter, classFilter, search]);

  const pagedStudents = useMemo(() => {
    const start = (studentsPage - 1) * studentsPageSize;
    return filteredStudents.slice(start, start + studentsPageSize);
  }, [filteredStudents, studentsPage, studentsPageSize]);

  function openAddClass() {
    setEditingClass(null);
    setClassName("");
    setClassTuitionPkr("0");
    setClassSections("A, B");
    setShowClassModal(true);
  }

  function openEditClass(cls: WorkspaceBootstrapData["classes"][number]) {
    setEditingClass(cls);
    setClassName(cls.name);
    setClassTuitionPkr(String(fromMinorUnits(cls.monthlyTuitionMinor)));
    setShowClassModal(true);
  }

  function openAdmitStudent() {
    if (data.classes.length === 0) {
      openAddClass();
      onNotify("Create or Bulk Import classes first.");
      return;
    }
    const firstClsId = data.classes[0].id;
    setEditingStudent(null);
    setFirstName("");
    setLastName("");
    setClassId(firstClsId);
    setSectionId(data.sections.find((s) => s.classId === firstClsId)?.id || "");
    setRollNumber("");
    setGender("MALE");
    setBFormNo("");
    setGuardianName("");
    setGuardianPhone("");
    setGuardianAddress("");
    setFamilyMatches([]);
    setJoinFamilyId("");
    setEnableAdmissionFees(false);
    setAdmissionFeePkg(defaultAdmissionPackageState());
    setShowAdmitModal(true);
  }

  function openEditStudent(s: WorkspaceBootstrapData["students"][number]) {
    setEditingStudent(s);
    setFirstName(s.firstName);
    setLastName(s.lastName);
    setClassId(s.classId || data.classes[0]?.id || "");
    setSectionId(s.sectionId || "");
    setRollNumber(s.rollNumber === "-" ? "" : s.rollNumber);
    setGender(s.gender || "MALE");
    setBFormNo(s.bFormNo || "");
    setGuardianName(s.guardianName);
    setGuardianPhone(s.guardianPhone);
    setGuardianAddress(s.guardianAddress || "");
    setShowAdmitModal(true);
  }

  async function handleSaveClass(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const url = editingClass
        ? `/api/tenant/classes/${editingClass.id}`
        : "/api/tenant/classes";
      const method = editingClass ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: className,
          monthlyTuitionPkr: Number(classTuitionPkr) || 0,
          ...(editingClass
            ? {}
            : {
                defaultSections: classSections
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
              }),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Failed to save class (HTTP ${res.status}).`);
        return;
      }
      setShowClassModal(false);
      await onReload();
      onNotify(editingClass ? "Class updated." : "Class & sections created.");
    } catch {
      onNotify("Network error while saving class. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteClass() {
    if (!deletingClass) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/tenant/classes/${deletingClass.id}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Failed to delete class (HTTP ${res.status}).`);
        return;
      }
      setDeletingClass(null);
      await onReload();
      onNotify(`Deleted class "${deletingClass.name}".`);
    } catch {
      onNotify("Network error while deleting class. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    if (!showAdmitModal || editingStudent || !canWriteStudents) return;
    const digits = guardianPhone.replace(/\D/g, "");
    if (digits.length < 10) {
      setFamilyMatches([]);
      setJoinFamilyId("");
      return;
    }
    let active = true;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/tenant/families/lookup?phone=${encodeURIComponent(guardianPhone)}`, { cache: "no-store" });
        if (!res.ok || !active) return;
        const json = (await res.json().catch(() => null)) as { families?: typeof familyMatches } | null;
        if (!active || !json?.families) return;
        setFamilyMatches(json.families);
        const sameName = json.families.find((f) => f.fullName.trim().toLowerCase() === guardianName.trim().toLowerCase());
        setJoinFamilyId(sameName?.guardianId ?? "");
      } catch {
        // Offline: no sibling suggestion.
      }
    }, 400);
    return () => {
      active = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guardianPhone, showAdmitModal, editingStudent]);

  async function handleSaveStudent(e: React.FormEvent) {
    e.preventDefault();
    const targetClassId = classId || data.classes[0]?.id;
    const targetSectionId =
      sectionId ||
      data.sections.find((s) => s.classId === targetClassId)?.id ||
      "";

    if (!targetClassId || !targetSectionId) {
      onNotify("Select a valid Class & Section.");
      return;
    }

    setSaving(true);
    setQuotaBanner("");
    try {
      if (editingStudent) {
        const res = await fetch(`/api/tenant/students/${editingStudent.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            firstName,
            lastName,
            classId: targetClassId,
            sectionId: targetSectionId,
            rollNumber: rollNumber || undefined,
            gender,
            bFormNo,
            guardian: {
              fullName: guardianName,
              phone: guardianPhone,
              address: guardianAddress,
            },
          }),
        });
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          onNotify(json.error || `Failed to update student (HTTP ${res.status}).`);
          return;
        }
        setShowAdmitModal(false);
        await onReload();
        onNotify("Student record updated.");
      } else {
        const includePkg =
          canIssueAdmissionFees &&
          enableAdmissionFees &&
          computeAdmissionPackageTotalPkr(admissionFeePkg) > 0;
        const res = await fetch("/api/tenant/students", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            classId: targetClassId,
            sectionId: targetSectionId,
            rollNumber: rollNumber || undefined,
            firstName,
            lastName,
            gender,
            bFormNo,
            existingGuardianId: joinFamilyId || undefined,
            guardian: {
              fullName: guardianName,
              phone: guardianPhone,
              address: guardianAddress,
              relationship: "FATHER",
            },
            ...(includePkg
              ? { admissionFeePackage: buildAdmissionPackagePayload(admissionFeePkg) }
              : {}),
          }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          error?: string;
          student?: { admissionNo?: string };
          feePackage?: {
            installments?: number;
            challan?: { challanNo?: string; dueDate?: string } | null;
          } | null;
        };
        if (res.status === 402) {
          setQuotaBanner(json.error || "Student plan quota reached.");
          setShowAdmitModal(false);
          return;
        }
        if (!res.ok) {
          onNotify(json.error || `Failed to admit student (HTTP ${res.status}).`);
          return;
        }
        setShowAdmitModal(false);
        await onReload();
        const ch = json.feePackage?.challan;
        onNotify(
          ch?.challanNo
            ? `Admitted student (${json.student?.admissionNo}) & issued voucher ${ch.challanNo} (due ${ch.dueDate}).`
            : `Admitted student (${json.student?.admissionNo}).`
        );
      }
    } catch {
      onNotify("Network error while saving student. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteStudent() {
    if (!deletingStudent) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/tenant/students/${deletingStudent.id}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Failed to delete student (HTTP ${res.status}).`);
        return;
      }
      setDeletingStudent(null);
      await onReload();
      onNotify(`Deleted student ${deletingStudent.admissionNo}.`);
    } catch {
      onNotify("Network error while deleting student. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleTransferSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!transferStudent) return;
    setSaving(true);
    try {
      const res = await fetch(
        `/api/tenant/students/${transferStudent.id}/transfer`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: transferStatus,
            leavingReason,
          }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Transfer failed (HTTP ${res.status}).`);
        return;
      }
      setTransferStudent(null);
      setLeavingReason("");
      await onReload();
      onNotify("Student status updated.");
    } catch {
      onNotify("Network error while updating student status. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {extrasStudent && (
        <StudentExtrasDialog student={extrasStudent} canEdit={canWriteStudents} onClose={() => setExtrasStudent(null)} onNotify={onNotify} />
      )}
      <PageHeader
        title="Classes, Admissions & Student SIS"
        subtitle="Bulk import classes & students from CSV/Excel, or manage individual records"
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="outlined"
              size="sm"
              icon={<FileDown className="w-4 h-4" />}
              disabled={filteredStudents.length === 0}
              onClick={async () => {
                const clsName =
                  classFilter === "ALL"
                    ? "All Classes"
                    : data.classes.find((c) => c.id === classFilter)?.name ?? "Selected Class";
                const ok = await withPdfModule(
                  (pdf) =>
                    pdf.downloadStudentDirectoryPdf(
                      schoolInfoFromBootstrap(data),
                      filteredStudents,
                      `${clsName} · Status: ${statusFilter}`
                    ),
                  onNotify
                );
                if (ok) onNotify(`Downloaded Student Roster PDF (${filteredStudents.length} students).`);
              }}
            >
              Roster PDF
            </Button>
            {canManageAcademics && (
              <>
                <Button
                  variant="outlined"
                  size="sm"
                  icon={<FileSpreadsheet className="w-4 h-4" />}
                  onClick={() => setShowBulkClasses(true)}
                >
                  Bulk Import Classes
                </Button>
                <Button
                  variant="tonal"
                  size="sm"
                  icon={<Plus className="w-4 h-4" />}
                  onClick={openAddClass}
                >
                    Add Class
                  </Button>
                </>
              )}
              {canWriteStudents && (
                <>
                  <Button
                    variant="tonal"
                    size="sm"
                    icon={<FileSpreadsheet className="w-4 h-4" />}
                    onClick={() => setShowBulkStudents(true)}
                  >
                    Bulk Import Students
                  </Button>
                  <Button
                    variant="filled"
                    size="sm"
                    icon={<UserPlus className="w-4 h-4" />}
                    onClick={openAdmitStudent}
                  >
                    Admit Student
                  </Button>
                </>
              )}
            </div>
        }
      />

      {quotaBanner && (
        <div className="rounded-2xl bg-md-error-container text-md-on-error-container px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-medium">{quotaBanner}</div>
          <Button variant="filled" size="sm" onClick={() => onNavigate("billing")}>
            Upgrade Plan
          </Button>
        </div>
      )}

      {/* Classes Directory with Inline Edit & Delete */}
      <Card variant="tonal" className="space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <span className="text-sm font-semibold text-md-on-surface">
            Academic Classes &amp; Sections ({data.classes.length})
          </span>
          {data.classes.length === 0 && canManageAcademics && (
            <Button
              variant="text"
              size="sm"
              onClick={() => setShowBulkClasses(true)}
            >
              Quick-import Nursery → Grade 10 →
            </Button>
          )}
        </div>
        {data.classes.length === 0 ? (
          <div className="text-xs text-md-on-surface-variant">
            {canManageAcademics ? (
              <>
                No classes yet. Click <strong>Bulk Import Classes</strong> (includes 1-click Playgroup–Grade 10 preset) or <strong>Add Class</strong>.
              </>
            ) : (
              "No classes have been set up yet. Ask the principal or school owner to add them."
            )}
          </div>
        ) : (
          <div className="flex flex-wrap gap-2.5">
            {data.classes.map((cls) => {
              const secs = data.sections
                .filter((s) => s.classId === cls.id)
                .map((s) => s.name)
                .join(", ");
              return (
                <div
                  key={cls.id}
                  className="pl-3.5 pr-2 py-2 rounded-xl bg-md-surface-container-lowest border border-md-outline-variant/60 text-xs flex items-center gap-2.5"
                >
                  <span className="font-semibold text-md-on-surface">
                    {cls.name}
                  </span>
                  <span className="text-md-on-surface-variant">
                    [{secs || "A"}]
                  </span>
                  <span className="font-mono text-md-primary font-medium">
                    {formatPkr(cls.monthlyTuitionMinor)}/mo
                  </span>
                  {canManageAcademics && (
                  <>
                  <button
                    type="button"
                    aria-label={`Edit ${cls.name}`}
                    onClick={() => openEditClass(cls)}
                    className="p-1 rounded-lg hover:bg-md-secondary-container text-md-on-surface-variant hover:text-md-on-surface"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${cls.name}`}
                    onClick={() => setDeletingClass(cls)}
                    className="p-1 rounded-lg hover:bg-md-error-container text-md-on-surface-variant hover:text-md-error"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Search + Filters + Students Table */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto max-w-full py-1.5 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {(["ACTIVE", "TRANSFERRED", "GRADUATED", "ALL"] as const).map(
              (st) => (
                <FilterChip
                  key={st}
                  label={st}
                  selected={statusFilter === st}
                  onClick={() => setStatusFilter(st)}
                />
              )
            )}
          </div>

          <div className="flex items-center gap-2.5 flex-wrap w-full sm:w-auto">
            <div className="h-9 px-3.5 rounded-full bg-md-surface-container-low border border-md-outline-variant/60 flex items-center gap-2 w-full sm:w-64 min-w-0 flex-1 sm:flex-initial">
              <Search className="w-4 h-4 text-md-on-surface-variant shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student, ADM #, phone…"
                className="w-full min-w-0 bg-transparent text-xs outline-none text-md-on-surface"
              />
            </div>
            <CompactSelect
              value={classFilter}
              onChange={setClassFilter}
              prefixLabel="Class"
              variant="chip"
              options={[
                { value: "ALL", label: "All Classes" },
                ...data.classes.map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
          </div>
        </div>

        {filteredStudents.length === 0 ? (
          <EmptyState
            title="No students match this view"
            subtitle={
              canWriteStudents
                ? "Import hundreds of students in seconds from Excel/CSV or admit an individual student."
                : "No student records to show for this filter."
            }
            action={
              canWriteStudents ? (
              <div className="flex flex-wrap justify-center gap-2">
                <Button
                  variant="tonal"
                  size="sm"
                  icon={<FileSpreadsheet className="w-4 h-4" />}
                  onClick={() => setShowBulkStudents(true)}
                >
                  Bulk Import Students
                </Button>
                <Button
                  variant="filled"
                  size="sm"
                  icon={<UserPlus className="w-4 h-4" />}
                  onClick={openAdmitStudent}
                >
                  Admit Student
                </Button>
              </div>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm md-table">
              <thead>
                <tr className="border-b border-md-divider text-xs text-md-on-surface-variant">
                  <th className="py-3 px-3 font-medium whitespace-nowrap">Admission #</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">Student</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">Class · Roll</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">Guardian</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">Status</th>
                  <th className="py-3 px-3 font-medium text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-md-divider/60">
                {pagedStudents.map((s) => (
                  <tr
                    key={s.id}
                    className="hover:bg-md-surface-container-low/50"
                  >
                    <td className="py-3 px-3 font-mono text-xs font-medium whitespace-nowrap">
                      {s.admissionNo}
                    </td>
                    <td className="py-3 px-3 font-medium text-md-on-surface whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setProfileStudentId(s.id)}
                        className="text-left font-medium text-md-on-surface hover:text-md-primary hover:underline underline-offset-2 transition-colors cursor-pointer"
                        title="Open Student 360° Dossier & Report"
                      >
                        {s.firstName} {s.lastName}
                      </button>
                    </td>
                    <td className="py-3 px-3 text-xs text-md-on-surface-variant whitespace-nowrap">
                      {s.className} · {s.sectionName} (Roll #{s.rollNumber})
                    </td>
                    <td className="py-3 px-3 text-xs whitespace-nowrap">
                      <div>{s.guardianName}</div>
                      <div className="font-mono text-md-on-surface-variant">
                        {s.guardianPhone}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <StatusChip
                        label={s.status}
                        variant={mapStatusToChipVariant(s.status)}
                      />
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          variant="tonal"
                          size="sm"
                          aria-label="Open Student 360° Profile and Report"
                          title="Student 360° Profile & Holistic Report"
                          className="h-8! px-2.5! text-xs!"
                          icon={<ClipboardList className="w-3.5 h-3.5" />}
                          onClick={() => setProfileStudentId(s.id)}
                        >
                          360°
                        </Button>
                        {canWriteStudents && (
                          <Button
                            variant="icon"
                            aria-label="Edit student"
                            title="Edit student"
                            className="w-8! h-8!"
                            onClick={() => openEditStudent(s)}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </Button>
                        )}
                        <Button
                          variant="icon"
                          aria-label="Extra details and family"
                          title="Extra details & family"
                          className="w-8! h-8!"
                          onClick={() => setExtrasStudent(s)}
                        >
                          <ListPlus className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          variant="icon"
                          aria-label="Print ID Card"
                          title="ID Card"
                          className="w-8! h-8!"
                          onClick={() => setIdCardStudent(s)}
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                        </Button>
                        {s.status === "ACTIVE" && canTransferStudents && (
                          <Button
                            variant="icon"
                            aria-label="Transfer or withdraw"
                            title="Transfer / Withdraw"
                            className="w-8! h-8!"
                            onClick={() => setTransferStudent(s)}
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" />
                          </Button>
                        )}
                        {canWriteStudents && (
                          <Button
                            variant="icon"
                            aria-label="Delete student"
                            title="Delete student"
                            className="w-8! h-8! hover:text-md-error!"
                            onClick={() => setDeletingStudent(s)}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {filteredStudents.length > 0 && (
          <PaginationBar
            page={studentsPage}
            pageSize={studentsPageSize}
            total={filteredStudents.length}
            onPageChange={setStudentsPage}
            onPageSizeChange={(next) => {
              setStudentsPageSize(next);
              setStudentsPage(1);
            }}
            itemLabel="students"
          />
        )}
      </Card>

      {/* Bulk Import Classes Modal */}
      <BulkImportModal<BulkClassRow>
        open={showBulkClasses}
        title="Bulk Import Classes & Sections"
        subtitle="Upload a CSV or paste directly from Excel/Sheets (sections separated by | or space)"
        templateFilename="stacklyra-classes-template.csv"
        templateHeaders={["class_name", "sections", "monthly_tuition_pkr"]}
        sampleRows={[
          ["Nursery", "A|B", "4500"],
          ["Grade 1", "A|B|C", "5500"],
        ]}
        presets={[
          {
            label: "Fill Nursery → Grade 10 Preset",
            csvText: PRESET_PAKISTAN_CLASSES,
          },
        ]}
        mapRow={(raw, idx) => {
          const name = pickField(raw, ["class_name", "class", "name", "grade"]);
          if (!name) return { error: "Missing class_name" };
          const secRaw = pickField(raw, ["sections", "section"]) || "A";
          const secs = secRaw
            .split(/[|;/]/)
            .map((s) => s.trim())
            .filter(Boolean);
          const tuition = Number(
            pickField(raw, [
              "monthly_tuition_pkr",
              "tuition",
              "monthly_fee",
              "fee",
            ]) || "0"
          );
          if (Number.isNaN(tuition) || tuition < 0) {
            return { error: `Invalid tuition for "${name}"` };
          }
          return {
            value: {
              name,
              sections: secs.length ? secs : ["A"],
              monthlyTuitionPkr: tuition,
              displayOrder: idx - 1,
            },
          };
        }}
        previewColumns={[
          { label: "Class", render: (r) => r.name },
          { label: "Sections", render: (r) => r.sections.join(", ") },
          {
            label: "Monthly Tuition",
            render: (r) => `PKR ${r.monthlyTuitionPkr.toLocaleString()}`,
          },
        ]}
        onSubmit={async (rows) => {
          const res = await fetch("/api/tenant/classes/bulk", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rows }),
          });
          const json = (await res.json().catch(() => ({}))) as {
            error?: string;
            createdClasses?: number;
            updatedClasses?: number;
            createdSections?: number;
          };
          if (!res.ok) throw new Error(json.error || `Class import failed (HTTP ${res.status}).`);
          await onReload();
          return {
            summaryText: `Imported classes: ${json.createdClasses} created, ${json.updatedClasses} updated, ${json.createdSections} sections added.`,
          };
        }}
        onClose={() => setShowBulkClasses(false)}
      />

      {/* Bulk Import Students Modal */}
      <BulkImportModal<BulkStudentRow>
        open={showBulkStudents}
        title="Bulk Import Students & Guardians"
        subtitle="Upload CSV or copy-paste directly from Excel / Google Sheets"
        templateFilename="stacklyra-students-template.csv"
        templateHeaders={[
          "first_name",
          "last_name",
          "class",
          "section",
          "roll_number",
          "gender",
          "guardian_name",
          "guardian_phone",
          "b_form",
          "address",
        ]}
        sampleRows={[
          [
            "Ali",
            "Raza",
            "Grade 1",
            "A",
            "01",
            "MALE",
            "Muhammad Raza",
            "0300-1234567",
            "35202-0000000-1",
            "Gulberg, Lahore",
          ],
          [
            "Ayesha",
            "Khan",
            "Grade 1",
            "A",
            "02",
            "FEMALE",
            "Tariq Khan",
            "0321-7654321",
            "",
            "Model Town, Lahore",
          ],
        ]}
        extraControls={
          <div className="flex items-center gap-2.5 p-3 rounded-xl bg-md-surface-container-low text-xs">
            <Checkbox
              checked={autoCreateMissingClasses}
              onChange={setAutoCreateMissingClasses}
              ariaLabel="Auto-create missing classes and sections"
            />
            <span>
              Automatically create missing Classes &amp; Sections referenced in the spreadsheet
            </span>
          </div>
        }
        mapRow={(raw) => {
          const fullName = pickField(raw, ["student_name", "full_name", "name"]);
          let fName = pickField(raw, ["first_name", "firstname"]);
          let lName = pickField(raw, ["last_name", "lastname"]);
          if (!fName && fullName) {
            const parts = fullName.split(/\s+/);
            fName = parts[0] || "";
            lName = parts.slice(1).join(" ") || "-";
          }
          if (!fName) return { error: "Missing first_name / student_name" };
          if (!lName) lName = "-";

          const cls = pickField(raw, ["class", "class_name", "grade"]);
          if (!cls) return { error: `Missing class for "${fName}"` };
          const sec = pickField(raw, ["section", "section_name"]) || "A";
          const gName = pickField(raw, [
            "guardian_name",
            "father_name",
            "parent_name",
            "guardian",
          ]);
          const gPhone = pickField(raw, [
            "guardian_phone",
            "phone",
            "mobile",
            "contact",
          ]);
          if (!gName || !gPhone) {
            return { error: `Missing guardian_name or guardian_phone for "${fName}"` };
          }

          const rawGender = pickField(raw, ["gender"]).toUpperCase();
          const genderVal =
            rawGender === "MALE" || rawGender === "M"
              ? "MALE"
              : rawGender === "FEMALE" || rawGender === "F"
              ? "FEMALE"
              : undefined;

          return {
            value: {
              firstName: fName,
              lastName: lName,
              className: cls,
              sectionName: sec,
              rollNumber: pickField(raw, ["roll_number", "roll", "rollno"]) || undefined,
              gender: genderVal,
              bFormNo: pickField(raw, ["b_form", "bform", "cnic"]) || undefined,
              guardianName: gName,
              guardianPhone: gPhone,
              guardianAddress: pickField(raw, ["address"]) || undefined,
            },
          };
        }}
        previewColumns={[
          { label: "Student", render: (r) => `${r.firstName} ${r.lastName}` },
          { label: "Class · Sec", render: (r) => `${r.className} · ${r.sectionName}` },
          { label: "Guardian", render: (r) => `${r.guardianName} (${r.guardianPhone})` },
        ]}
        onSubmit={async (rows) => {
          const res = await fetch("/api/tenant/students/bulk", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rows, autoCreateMissingClasses }),
          });
          const json = (await res.json().catch(() => ({}))) as {
            error?: string;
            imported?: number;
            skipped?: number;
            errors?: string[];
          };
          if (res.status === 402) {
            setQuotaBanner(json.error || "Student plan quota reached.");
          }
          if (!res.ok) throw new Error(json.error || `Student bulk import failed (HTTP ${res.status}).`);
          await onReload();
          return {
            summaryText: `Imported ${json.imported} students (${json.skipped} skipped).`,
            errors: json.errors,
          };
        }}
        onClose={() => setShowBulkStudents(false)}
      />

      {/* Add / Edit Class Modal */}
      {showClassModal && (
        <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 md-anim-fade">
          <Card className="w-full max-w-md space-y-4 rounded-[28px] sm:rounded-[32px] shadow-(--md-elevation-3) md-anim-dialog">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                {editingClass ? `Edit ${editingClass.name}` : "Create Class & Sections"}
              </h3>
              <Button variant="icon" onClick={() => setShowClassModal(false)}>
                <X className="w-4 h-4" />
              </Button>
            </div>
            <form onSubmit={handleSaveClass} className="space-y-4">
              <OutlinedTextField
                label="Class Name"
                required
                value={className}
                onChange={setClassName}
                placeholder="e.g. Grade 5"
              />
              <OutlinedTextField
                label="Default Monthly Tuition (PKR)"
                type="number"
                mono
                value={classTuitionPkr}
                onChange={setClassTuitionPkr}
              />
              {!editingClass && (
                <OutlinedTextField
                  label="Sections (comma-separated)"
                  value={classSections}
                  onChange={setClassSections}
                  placeholder="A, B"
                />
              )}
              <div className="flex justify-end gap-2">
                <Button variant="text" onClick={() => setShowClassModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="filled" disabled={saving}>
                  {saving ? "Saving…" : editingClass ? "Update Class" : "Save Class"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Admit / Edit Student Modal */}
      {showAdmitModal && (
        <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto md-anim-fade">
          <Card className="w-full max-w-xl space-y-4 my-8 rounded-[28px] sm:rounded-[32px] shadow-(--md-elevation-3) md-anim-dialog">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                {editingStudent
                  ? `Edit Student (${editingStudent.admissionNo})`
                  : "Admit New Student"}
              </h3>
              <Button variant="icon" onClick={() => setShowAdmitModal(false)}>
                <X className="w-4 h-4" />
              </Button>
            </div>
            <form onSubmit={handleSaveStudent} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <OutlinedTextField
                  label="First Name"
                  required
                  value={firstName}
                  onChange={setFirstName}
                />
                <OutlinedTextField
                  label="Last Name"
                  required
                  value={lastName}
                  onChange={setLastName}
                />
                <OutlinedTextField
                  label="Class"
                  required
                  value={classId}
                  onChange={(val) => {
                    setClassId(val);
                    const firstSec = data.sections.find((s) => s.classId === val);
                    setSectionId(firstSec?.id || "");
                  }}
                  options={data.classes.map((c) => ({
                    value: c.id,
                    label: c.name,
                  }))}
                />
                <OutlinedTextField
                  label="Section"
                  required
                  value={sectionId}
                  onChange={setSectionId}
                  options={sectionsForSelectedClass.map((s) => ({
                    value: s.id,
                    label: `Section ${s.name}`,
                  }))}
                />
                <OutlinedTextField
                  label="Roll # (optional, auto if empty)"
                  mono
                  value={rollNumber}
                  onChange={setRollNumber}
                />
                <OutlinedTextField
                  label="Gender"
                  value={gender}
                  onChange={(v) => setGender(v as "MALE" | "FEMALE" | "OTHER")}
                  options={[
                    { value: "MALE", label: "Male" },
                    { value: "FEMALE", label: "Female" },
                    { value: "OTHER", label: "Other" },
                  ]}
                />
                <OutlinedTextField
                  label="NADRA B-Form #"
                  mono
                  value={bFormNo}
                  onChange={setBFormNo}
                  placeholder="35202-0000000-1"
                  className="sm:col-span-2"
                />
              </div>
              <div className="border-t border-md-divider pt-3 space-y-3">
                <div className="text-xs font-semibold text-md-on-surface-variant">
                  Primary Guardian / Fee Payer
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <OutlinedTextField
                    label="Guardian Full Name"
                    required
                    value={guardianName}
                    onChange={setGuardianName}
                  />
                  <OutlinedTextField
                    label="Guardian Phone / WhatsApp"
                    required
                    mono
                    value={guardianPhone}
                    onChange={setGuardianPhone}
                    placeholder="0300-1234567"
                  />
                </div>
                {!editingStudent && familyMatches.length > 0 && (
                  <div className="rounded-xl bg-md-primary-container/50 text-md-on-primary-container p-3 text-xs space-y-1.5">
                    <div className="font-semibold">This phone number belongs to an existing family. Is this a sibling?</div>
                    {familyMatches.map((f) => (
                      <label key={f.guardianId} className="flex items-center gap-2">
                        <input type="radio" name="join-family" checked={joinFamilyId === f.guardianId} onChange={() => setJoinFamilyId(f.guardianId)} />
                        Yes, add to {f.familyCode} · {f.fullName}
                        {f.children.length ? ` (${f.children.join(", ")})` : ""}
                      </label>
                    ))}
                    <label className="flex items-center gap-2">
                      <input type="radio" name="join-family" checked={joinFamilyId === ""} onChange={() => setJoinFamilyId("")} />
                      No, this is a new family
                    </label>
                  </div>
                )}
                <OutlinedTextField
                  label="Residential Address"
                  value={guardianAddress}
                  onChange={setGuardianAddress}
                />
              </div>
              {!editingStudent && canIssueAdmissionFees && (
                <div className="border-t border-md-divider pt-3 space-y-3">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-md-on-surface cursor-pointer select-none">
                    <Checkbox
                      checked={enableAdmissionFees}
                      onChange={setEnableAdmissionFees}
                      ariaLabel="Configure admission fee package and voucher"
                    />
                    <span>
                      Configure Admission Fee Package (Admission, Registration, Annual Dues, AC, Security · 1–3 Installments)
                    </span>
                  </label>
                  {enableAdmissionFees && (
                    <AdmissionFeePackageFields
                      compact
                      value={admissionFeePkg}
                      onChange={setAdmissionFeePkg}
                    />
                  )}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <Button variant="text" onClick={() => setShowAdmitModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="filled" disabled={saving}>
                  {saving
                    ? "Saving…"
                    : editingStudent
                    ? "Save Changes"
                    : "Confirm Admission"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Transfer Modal */}
      {transferStudent && (
        <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 md-anim-fade">
          <Card className="w-full max-w-md space-y-4 rounded-[28px] sm:rounded-[32px] shadow-(--md-elevation-3) md-anim-dialog">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                Update Student Status ({transferStudent.admissionNo})
              </h3>
              <Button variant="icon" onClick={() => setTransferStudent(null)}>
                <X className="w-4 h-4" />
              </Button>
            </div>
            <form onSubmit={handleTransferSubmit} className="space-y-4">
              <OutlinedTextField
                label="New Status"
                value={transferStatus}
                onChange={(v) =>
                  setTransferStatus(
                    v as "TRANSFERRED" | "GRADUATED" | "WITHDRAWN"
                  )
                }
                options={[
                  { value: "TRANSFERRED", label: "Transferred (SLC Issued)" },
                  { value: "GRADUATED", label: "Graduated" },
                  { value: "WITHDRAWN", label: "Withdrawn" },
                ]}
              />
              <OutlinedTextField
                label="Reason / Remarks"
                value={leavingReason}
                onChange={setLeavingReason}
              />
              <div className="flex justify-end gap-2">
                <Button variant="text" onClick={() => setTransferStudent(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="filled" disabled={saving}>
                  Confirm Update
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Printable Student ID Card Modal */}
      {idCardStudent && (
        <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 md-anim-fade">
          <Card className="w-full max-w-sm space-y-4 rounded-[28px] sm:rounded-[32px] shadow-(--md-elevation-3) md-anim-dialog">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Student Identity Card</h3>
              <Button variant="icon" onClick={() => setIdCardStudent(null)}>
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div
              id="printable-id-card"
              className="rounded-2xl border-2 border-md-primary p-5 bg-md-surface-container-lowest space-y-3"
            >
              <div className="flex items-center justify-between border-b border-md-divider pb-2.5">
                <div>
                  <div className="text-sm font-bold text-md-on-surface">
                    {data.tenant.name}
                  </div>
                  <div className="text-[11px] text-md-on-surface-variant">
                    Official Student Identity Card
                  </div>
                </div>
                <BadgeCheck className="w-6 h-6 text-md-primary shrink-0" />
              </div>
              <div className="space-y-1 text-xs">
                <div className="text-base font-semibold text-md-on-surface">
                  {idCardStudent.firstName} {idCardStudent.lastName}
                </div>
                <div className="font-mono text-md-primary font-semibold">
                  {idCardStudent.admissionNo}
                </div>
                <div>
                  Class: <strong>{idCardStudent.className}</strong> (Section{" "}
                  {idCardStudent.sectionName}) · Roll #{idCardStudent.rollNumber}
                </div>
                <div>
                  Guardian: {idCardStudent.guardianName} (
                  {idCardStudent.guardianPhone})
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="text" onClick={() => setIdCardStudent(null)}>
                Close
              </Button>
              <Button
                variant="filled"
                icon={<Printer className="w-4 h-4" />}
                onClick={() => window.print()}
              >
                Print ID Card
              </Button>
            </div>
          </Card>
        </div>
      )}

      {profileStudentId && (
        <StudentProfileModal
          studentId={profileStudentId}
          onClose={() => setProfileStudentId(null)}
          onNotify={onNotify}
        />
      )}

      <ConfirmDialog
        open={Boolean(deletingClass)}
        danger
        busy={saving}
        title={`Delete Class "${deletingClass?.name}"?`}
        description="This deletes the class and its sections. Classes with enrolled students cannot be deleted until students are reassigned or transferred."
        confirmLabel="Delete Class"
        onCancel={() => setDeletingClass(null)}
        onConfirm={handleDeleteClass}
      />

      <ConfirmDialog
        open={Boolean(deletingStudent)}
        danger
        busy={saving}
        title={`Delete Student "${deletingStudent?.firstName} ${deletingStudent?.lastName}"?`}
        description="Permanently deletes this student profile and enrollment. Students with existing challans or fee receipts cannot be deleted; transfer or void challans first."
        confirmLabel="Delete Student"
        onCancel={() => setDeletingStudent(null)}
        onConfirm={handleDeleteStudent}
      />
    </div>
  );
}
