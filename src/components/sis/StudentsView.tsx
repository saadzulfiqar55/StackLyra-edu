"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { hasTenantPermission } from "@/core/auth/permissions";
import {
  ArrowRightLeft,
  BadgeCheck,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  CreditCard,
  FileDown,
  FileSpreadsheet,
  FolderOpen,
  GraduationCap,
  Layers,
  ListPlus,
  MoreHorizontal,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  Avatar,
  BulkImportModal,
  Button,
  Card,
  Checkbox,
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
import { formatStudentName, studentInitials } from "@/lib/student-name";
import { formatPkr, fromMinorUnits } from "@/core/money";
import { schoolInfoFromBootstrap, withPdfModule } from "@/lib/pdf/school-info";
import type { WorkspaceBootstrapData, WorkspaceTab } from "@/lib/workspace-types";
import StudentExtrasDialog from "./StudentExtrasDialog";
import StudentProfileModal from "./StudentProfileModal";
import AdmissionFeePackageFields, {
  buildAdmissionPackagePayload,
  computeAdmissionPackageTotalPkr,
  defaultAdmissionPackageForClass,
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
  const [sectionFilter, setSectionFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ACTIVE");
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [openRowMenuId, setOpenRowMenuId] = useState<string | null>(null);
  const toolsMenuRef = useRef<HTMLDivElement | null>(null);

  // Add / Delete Section modal state
  const [showSectionModal, setShowSectionModal] = useState(false);
  const [newSectionName, setNewSectionName] = useState("");
  const [newSectionCapacity, setNewSectionCapacity] = useState("40");
  const [deletingSection, setDeletingSection] = useState<
    WorkspaceBootstrapData["sections"][number] | null
  >(null);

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
  const [fullName, setFullName] = useState("");
  const [classId, setClassId] = useState(data.classes[0]?.id || "");
  const [sectionId, setSectionId] = useState("");
  const [studyGroupId, setStudyGroupId] = useState("");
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

  const studyGroupsForSelectedClass = useMemo(
    () =>
      (data.studyGroups ?? []).filter(
        (g) => g.classId === (classId || data.classes[0]?.id)
      ),
    [data.studyGroups, data.classes, classId]
  );

  const [studentsPage, setStudentsPage] = useState(1);
  const [studentsPageSize, setStudentsPageSize] = useState(25);

  // Close popovers on outside click
  useEffect(() => {
    if (!toolsMenuOpen && !openRowMenuId) return;
    const onDocClick = (ev: MouseEvent) => {
      if (toolsMenuOpen && toolsMenuRef.current && !toolsMenuRef.current.contains(ev.target as Node)) {
        setToolsMenuOpen(false);
      }
      if (openRowMenuId) {
        const target = ev.target as HTMLElement | null;
        if (!target?.closest("[data-row-menu]")) setOpenRowMenuId(null);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [toolsMenuOpen, openRowMenuId]);

  const activeClass = useMemo(
    () => (classFilter === "ALL" ? null : data.classes.find((c) => c.id === classFilter) ?? null),
    [data.classes, classFilter]
  );

  const activeClassSections = useMemo(
    () => (activeClass ? data.sections.filter((s) => s.classId === activeClass.id) : []),
    [data.sections, activeClass]
  );

  const activeSection = useMemo(
    () =>
      sectionFilter === "ALL"
        ? null
        : activeClassSections.find((s) => s.id === sectionFilter) ?? null,
    [activeClassSections, sectionFilter]
  );

  // Reset section filter when switching class (or if selected section no longer exists)
  useEffect(() => {
    if (classFilter === "ALL") {
      setSectionFilter("ALL");
    } else if (sectionFilter !== "ALL" && !activeClassSections.some((s) => s.id === sectionFilter)) {
      setSectionFilter("ALL");
    }
  }, [classFilter, activeClassSections, sectionFilter]);

  // Active student counts per class & per section for clean hierarchy badges
  const activeCountByClass = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of data.students) {
      if (s.status !== "ACTIVE" || !s.classId) continue;
      map.set(s.classId, (map.get(s.classId) ?? 0) + 1);
    }
    return map;
  }, [data.students]);

  const activeCountBySection = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of data.students) {
      if (s.status !== "ACTIVE" || !s.sectionId) continue;
      map.set(s.sectionId, (map.get(s.sectionId) ?? 0) + 1);
    }
    return map;
  }, [data.students]);

  const totalActiveCount = useMemo(
    () => data.students.filter((s) => s.status === "ACTIVE").length,
    [data.students]
  );

  // Students scoped to the currently selected Class -> Section (before status & search)
  const scopedStudents = useMemo(
    () =>
      data.students.filter((s) => {
        if (classFilter !== "ALL" && s.classId !== classFilter) return false;
        if (sectionFilter !== "ALL" && s.sectionId !== sectionFilter) return false;
        return true;
      }),
    [data.students, classFilter, sectionFilter]
  );

  const statusCounts = useMemo(() => {
    const counts = { ACTIVE: 0, TRANSFERRED: 0, GRADUATED: 0, ALL: scopedStudents.length };
    for (const s of scopedStudents) {
      if (s.status === "ACTIVE") counts.ACTIVE += 1;
      else if (s.status === "TRANSFERRED") counts.TRANSFERRED += 1;
      else if (s.status === "GRADUATED") counts.GRADUATED += 1;
    }
    return counts;
  }, [scopedStudents]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedStudents.filter((s) => {
      if (statusFilter !== "ALL" && s.status !== statusFilter) return false;
      if (q) {
        const hay = `${formatStudentName(s.firstName, s.lastName, "")} ${s.admissionNo} ${s.className} ${s.sectionName} ${s.rollNumber} ${s.guardianName} ${s.guardianPhone}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedStudents, statusFilter, search]);

  useEffect(() => {
    setStudentsPage(1);
  }, [statusFilter, classFilter, sectionFilter, search]);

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

  function openAdmitStudent(preferredClassId?: string, preferredSectionId?: string) {
    if (data.classes.length === 0) {
      openAddClass();
      onNotify("Create or Bulk Import classes first.");
      return;
    }
    const targetClsId =
      preferredClassId ||
      (classFilter !== "ALL" ? classFilter : data.classes[0].id);
    const targetSecId =
      preferredSectionId ||
      (sectionFilter !== "ALL" &&
      data.sections.some((s) => s.id === sectionFilter && s.classId === targetClsId)
        ? sectionFilter
        : data.sections.find((s) => s.classId === targetClsId)?.id || "");
    setEditingStudent(null);
    setFullName("");
    setClassId(targetClsId);
    setSectionId(targetSecId);
    setStudyGroupId("");
    setRollNumber("");
    setGender("MALE");
    setBFormNo("");
    setGuardianName("");
    setGuardianPhone("");
    setGuardianAddress("");
    setFamilyMatches([]);
    setJoinFamilyId("");
    const prefilledPkg = defaultAdmissionPackageForClass(data, targetClsId);
    setEnableAdmissionFees(
      canIssueAdmissionFees && computeAdmissionPackageTotalPkr(prefilledPkg) > 0
    );
    setAdmissionFeePkg(prefilledPkg);
    setShowAdmitModal(true);
  }

  async function handleCreateSection(e: React.FormEvent) {
    e.preventDefault();
    if (!activeClass || !newSectionName.trim()) return;
    setSaving(true);
    try {
      const cap = Number(newSectionCapacity);
      const res = await fetch("/api/tenant/sections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classId: activeClass.id,
          name: newSectionName.trim(),
          ...(Number.isInteger(cap) && cap >= 1 && cap <= 500 ? { capacity: cap } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; section?: { id: string } };
      if (!res.ok) {
        onNotify(json.error || `Failed to create section (HTTP ${res.status}).`);
        return;
      }
      setShowSectionModal(false);
      setNewSectionName("");
      setNewSectionCapacity("40");
      await onReload();
      if (json.section?.id) setSectionFilter(json.section.id);
      onNotify(`Added Section "${newSectionName.trim()}" to ${activeClass.name}.`);
    } catch {
      onNotify("Network error while creating section.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteSection() {
    if (!deletingSection) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/tenant/sections/${deletingSection.id}`, { method: "DELETE" });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Could not delete section (HTTP ${res.status}).`);
        return;
      }
      if (sectionFilter === deletingSection.id) setSectionFilter("ALL");
      setDeletingSection(null);
      await onReload();
      onNotify(`Removed Section "${deletingSection.name}".`);
    } catch {
      onNotify("Network error while deleting section.");
    } finally {
      setSaving(false);
    }
  }

  function openEditStudent(s: WorkspaceBootstrapData["students"][number]) {
    setEditingStudent(s);
    setFullName(formatStudentName(s.firstName, s.lastName, ""));
    setClassId(s.classId || data.classes[0]?.id || "");
    setSectionId(s.sectionId || "");
    setStudyGroupId(s.studyGroupId || "");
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
            firstName: fullName.trim(),
            lastName: "",
            classId: targetClassId,
            sectionId: targetSectionId,
            studyGroupId: studyGroupId || null,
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
            studyGroupId: studyGroupId || null,
            rollNumber: rollNumber || undefined,
            firstName: fullName.trim(),
            lastName: "",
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
    <div className="space-y-5">
      {extrasStudent && (
        <StudentExtrasDialog student={extrasStudent} canEdit={canWriteStudents} onClose={() => setExtrasStudent(null)} onNotify={onNotify} />
      )}
      <PageHeader
        title="Classes & Students"
        subtitle="Browse by Class → Section → Students, manage rosters, and admit new students"
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative" ref={toolsMenuRef}>
              <Button
                variant="outlined"
                size="sm"
                icon={<FileSpreadsheet className="w-4 h-4" />}
                onClick={() => setToolsMenuOpen((v) => !v)}
              >
                <span className="inline-flex items-center gap-1">
                  Import / Export
                  <ChevronDown className="w-3.5 h-3.5" />
                </span>
              </Button>
              {toolsMenuOpen && (
                <div className="absolute right-0 mt-1.5 z-40 w-56 rounded-2xl bg-md-surface-container-lowest border border-md-outline-variant/60 shadow-(--md-elevation-3) p-1.5 text-sm md-anim-fade">
                  <button
                    type="button"
                    disabled={filteredStudents.length === 0}
                    onClick={async () => {
                      setToolsMenuOpen(false);
                      const scopeLabel = activeClass
                        ? activeSection
                          ? `${activeClass.name} · Section ${activeSection.name}`
                          : activeClass.name
                        : "All Classes";
                      const ok = await withPdfModule(
                        (pdf) =>
                          pdf.downloadStudentDirectoryPdf(
                            schoolInfoFromBootstrap(data),
                            filteredStudents,
                            `${scopeLabel} · Status: ${statusFilter}`
                          ),
                        onNotify
                      );
                      if (ok) onNotify(`Downloaded Student Roster PDF (${filteredStudents.length} students).`);
                    }}
                    className="w-full px-3 py-2 text-left rounded-xl hover:bg-md-surface-container-low text-md-on-surface flex items-center gap-2.5 text-xs font-medium disabled:opacity-40"
                  >
                    <FileDown className="w-4 h-4 text-md-primary shrink-0" />
                    Download Roster PDF ({filteredStudents.length})
                  </button>
                  {canManageAcademics && (
                    <button
                      type="button"
                      onClick={() => {
                        setToolsMenuOpen(false);
                        setShowBulkClasses(true);
                      }}
                      className="w-full px-3 py-2 text-left rounded-xl hover:bg-md-surface-container-low text-md-on-surface flex items-center gap-2.5 text-xs font-medium"
                    >
                      <Layers className="w-4 h-4 text-md-primary shrink-0" />
                      Bulk Import Classes (CSV)
                    </button>
                  )}
                  {canWriteStudents && (
                    <button
                      type="button"
                      onClick={() => {
                        setToolsMenuOpen(false);
                        setShowBulkStudents(true);
                      }}
                      className="w-full px-3 py-2 text-left rounded-xl hover:bg-md-surface-container-low text-md-on-surface flex items-center gap-2.5 text-xs font-medium"
                    >
                      <Users className="w-4 h-4 text-md-primary shrink-0" />
                      Bulk Import Students (CSV)
                    </button>
                  )}
                </div>
              )}
            </div>
            {canManageAcademics && (
              <Button
                variant="tonal"
                size="sm"
                icon={<Plus className="w-4 h-4" />}
                onClick={openAddClass}
              >
                Add Class
              </Button>
            )}
            {canWriteStudents && (
              <Button
                variant="filled"
                size="sm"
                icon={<UserPlus className="w-4 h-4" />}
                onClick={() => openAdmitStudent()}
              >
                Admit Student
              </Button>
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

      {/* Structured 2-Panel Explorer: Classes -> Sections -> Students */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT RAIL: Classes Hierarchy */}
        <Card className="lg:col-span-3 space-y-3 lg:sticky lg:top-20">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 min-w-0">
              <GraduationCap className="w-4 h-4 text-md-primary shrink-0" />
              <span className="text-xs font-bold uppercase tracking-wider text-md-on-surface-variant truncate">
                Classes ({data.classes.length})
              </span>
            </div>
            {canManageAcademics && (
              <button
                type="button"
                onClick={openAddClass}
                title="Add new class"
                className="h-7 px-2 rounded-lg text-xs font-semibold text-md-primary hover:bg-md-primary-container/60 inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                New
              </button>
            )}
          </div>

          {data.classes.length === 0 ? (
            <div className="p-3.5 rounded-2xl bg-md-surface-container-low text-xs text-md-on-surface-variant space-y-2.5">
              <p>
                {canManageAcademics
                  ? "No classes set up yet. Import the Playgroup–Grade 10 preset or add a class."
                  : "No classes have been set up yet."}
              </p>
              {canManageAcademics && (
                <Button
                  variant="tonal"
                  size="sm"
                  className="w-full"
                  onClick={() => setShowBulkClasses(true)}
                >
                  Quick-import classes
                </Button>
              )}
            </div>
          ) : (
            <div className="space-y-1 max-h-[65vh] overflow-y-auto -mx-1 px-1">
              {/* All Classes Overview Item */}
              <button
                type="button"
                onClick={() => {
                  setClassFilter("ALL");
                  setSectionFilter("ALL");
                }}
                className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                  classFilter === "ALL"
                    ? "bg-md-nav-active-bg text-md-nav-active-text shadow-(--md-nav-active-shadow)"
                    : "hover:bg-md-surface-container-low text-md-on-surface"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <FolderOpen
                    className={`w-4 h-4 shrink-0 ${
                      classFilter === "ALL" ? "text-md-nav-active-icon" : "text-md-on-surface-variant"
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">All Classes</div>
                    <div
                      className={`text-[11px] truncate ${
                        classFilter === "ALL" ? "opacity-75" : "text-md-on-surface-variant"
                      }`}
                    >
                      {data.classes.length} classes · {data.sections.length} sections
                    </div>
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold tabular-nums shrink-0 ${
                    classFilter === "ALL"
                      ? "bg-white/15 text-md-nav-active-text"
                      : "bg-md-surface-container-high text-md-on-surface-variant"
                  }`}
                >
                  {totalActiveCount}
                </span>
              </button>

              <div className="my-1.5 border-t border-md-divider/70" />

              {data.classes.map((cls) => {
                const isSelected = classFilter === cls.id;
                const secCount = data.sections.filter((s) => s.classId === cls.id).length;
                const stuCount = activeCountByClass.get(cls.id) ?? 0;
                return (
                  <div
                    key={cls.id}
                    className={`group rounded-xl flex items-center justify-between gap-1.5 px-2.5 py-2 transition ${
                      isSelected
                        ? "bg-md-primary-container/80 text-md-on-primary-container"
                        : "hover:bg-md-surface-container-low text-md-on-surface"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setClassFilter(cls.id);
                        setSectionFilter("ALL");
                      }}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <div className="text-sm font-semibold truncate">{cls.name}</div>
                      <div
                        className={`text-[11px] flex items-center gap-1.5 truncate ${
                          isSelected ? "opacity-80" : "text-md-on-surface-variant"
                        }`}
                      >
                        <span>
                          {secCount} {secCount === 1 ? "sec" : "secs"}
                        </span>
                        <span>·</span>
                        <span className="font-mono">{formatPkr(cls.monthlyTuitionMinor)}</span>
                      </div>
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {canManageAcademics && (
                        <div className="flex items-center gap-0.5 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                          <button
                            type="button"
                            aria-label={`Edit ${cls.name}`}
                            title={`Edit ${cls.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditClass(cls);
                            }}
                            className="p-1 rounded-lg hover:bg-md-surface-container-lowest/80 text-md-on-surface-variant hover:text-md-on-surface cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${cls.name}`}
                            title={`Delete ${cls.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeletingClass(cls);
                            }}
                            className="p-1 rounded-lg hover:bg-md-error-container text-md-on-surface-variant hover:text-md-error cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold tabular-nums ${
                          isSelected
                            ? "bg-md-primary text-md-on-primary"
                            : "bg-md-surface-container-high text-md-on-surface-variant"
                        }`}
                      >
                        {stuCount}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {/* RIGHT WORKSPACE: Breadcrumb -> Sections Bar -> Students Table */}
        <div className="lg:col-span-9 space-y-4 min-w-0">
          {/* Context Header & Sections Drilldown Bar */}
          {activeClass && (
            <Card variant="tonal" className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5 text-xs text-md-on-surface-variant flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        setClassFilter("ALL");
                        setSectionFilter("ALL");
                      }}
                      className="hover:text-md-primary hover:underline cursor-pointer"
                    >
                      All Classes
                    </button>
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                    <button
                      type="button"
                      onClick={() => setSectionFilter("ALL")}
                      className={`cursor-pointer ${
                        !activeSection
                          ? "font-semibold text-md-on-surface"
                          : "hover:text-md-primary hover:underline"
                      }`}
                    >
                      {activeClass.name}
                    </button>
                    {activeSection && (
                      <>
                        <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                        <span className="font-semibold text-md-on-surface">
                          Section {activeSection.name}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="font-display text-lg sm:text-xl font-bold text-md-on-surface">
                      {activeClass.name}
                      {activeSection ? ` · Section ${activeSection.name}` : ""}
                    </h2>
                    <StatusChip
                      label={`${formatPkr(activeClass.monthlyTuitionMinor)} / mo`}
                      variant="primary"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap max-w-full">
                  {canManageAcademics && (
                    <Button
                      variant="outlined"
                      size="sm"
                      icon={<Pencil className="w-3.5 h-3.5" />}
                      onClick={() => openEditClass(activeClass)}
                    >
                      Edit Class
                    </Button>
                  )}
                  {canWriteStudents && (
                    <Button
                      variant="tonal"
                      size="sm"
                      icon={<UserPlus className="w-3.5 h-3.5" />}
                      onClick={() => openAdmitStudent(activeClass.id, activeSection?.id)}
                    >
                      Admit to {activeClass.name}
                      {activeSection ? ` (${activeSection.name})` : ""}
                    </Button>
                  )}
                </div>
              </div>

              {/* Sections Strip */}
              <div className="flex items-center justify-between flex-wrap gap-2 pt-1 border-t border-md-divider/70">
                <div className="flex items-center gap-2 overflow-x-auto max-w-full py-1.5 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  <FilterChip
                    label="All Sections"
                    count={activeCountByClass.get(activeClass.id) ?? 0}
                    selected={sectionFilter === "ALL"}
                    onClick={() => setSectionFilter("ALL")}
                  />
                  {activeClassSections.map((sec) => (
                    <FilterChip
                      key={sec.id}
                      label={`Section ${sec.name}`}
                      count={activeCountBySection.get(sec.id) ?? 0}
                      selected={sectionFilter === sec.id}
                      onClick={() => setSectionFilter(sec.id)}
                    />
                  ))}
                  {canManageAcademics && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewSectionName("");
                        setNewSectionCapacity("40");
                        setShowSectionModal(true);
                      }}
                      className="h-9 px-3 rounded-xl border border-dashed border-md-outline-variant hover:border-md-primary hover:bg-md-primary-container/30 text-xs font-semibold text-md-on-surface-variant hover:text-md-primary inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Section
                    </button>
                  )}
                </div>

                {activeSection && canManageAcademics && activeClassSections.length > 1 && (
                  <Button
                    variant="text"
                    size="sm"
                    className="text-md-error! hover:bg-md-error-container!"
                    icon={<Trash2 className="w-3.5 h-3.5" />}
                    onClick={() => setDeletingSection(activeSection)}
                  >
                    Remove Section {activeSection.name}
                  </Button>
                )}
              </div>
            </Card>
          )}

          {/* Search + Status Filters + Students Table */}
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 overflow-x-auto max-w-full py-1.5 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {(
                  [
                    ["ACTIVE", "Active", statusCounts.ACTIVE],
                    ["TRANSFERRED", "Transferred", statusCounts.TRANSFERRED],
                    ["GRADUATED", "Graduated", statusCounts.GRADUATED],
                    ["ALL", "All", statusCounts.ALL],
                  ] as const
                ).map(([st, lbl, cnt]) => (
                  <FilterChip
                    key={st}
                    label={lbl}
                    count={cnt}
                    selected={statusFilter === st}
                    onClick={() => setStatusFilter(st)}
                  />
                ))}
              </div>

              <div className="h-9 px-3.5 rounded-full bg-md-surface-container-low border border-md-outline-variant/60 flex items-center gap-2 w-full sm:w-72 min-w-0">
                <Search className="w-4 h-4 text-md-on-surface-variant shrink-0" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, ADM #, roll, phone…"
                  className="w-full min-w-0 bg-transparent text-xs outline-none text-md-on-surface"
                />
                {search && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearch("")}
                    className="text-md-on-surface-variant hover:text-md-on-surface cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {filteredStudents.length === 0 ? (
              <EmptyState
                title={
                  activeClass
                    ? `No students in ${activeClass.name}${activeSection ? ` · Section ${activeSection.name}` : ""}`
                    : "No students match this view"
                }
                subtitle={
                  canWriteStudents
                    ? "Admit a student directly into this class/section or bulk import from CSV/Excel."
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
                        onClick={() => openAdmitStudent(activeClass?.id, activeSection?.id)}
                      >
                        Admit Student
                      </Button>
                    </div>
                  ) : undefined
                }
              />
            ) : (
              <div className={`overflow-x-auto ${openRowMenuId ? "min-h-[220px]" : ""}`}>
                <table className="w-full text-left text-sm md-table">
                  <thead>
                    <tr className="border-b border-md-divider text-xs text-md-on-surface-variant">
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Student</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">
                        {activeSection ? "Roll #" : activeClass ? "Section · Roll" : "Class · Section"}
                      </th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Guardian</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Status</th>
                      <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-md-divider/60">
                    {pagedStudents.map((s, rowIdx) => {
                      const displayName = formatStudentName(s.firstName, s.lastName);
                      const initials = studentInitials(s.firstName, s.lastName);
                      const openUpward = pagedStudents.length > 2 && rowIdx >= pagedStudents.length - 2;
                      return (
                        <tr key={s.id}>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-2.5">
                              <Avatar initials={initials} size="sm" variant="primary" />
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => setProfileStudentId(s.id)}
                                  className="text-left font-semibold text-md-on-surface hover:text-md-primary hover:underline underline-offset-2 transition-colors cursor-pointer block"
                                  title="Open Student 360° Dossier & Report"
                                >
                                  {displayName}
                                </button>
                                <div className="font-mono text-[11px] text-md-on-surface-variant">
                                  {s.admissionNo}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-xs whitespace-nowrap">
                            {activeSection ? (
                              <span className="font-mono font-semibold text-md-on-surface">
                                Roll #{s.rollNumber}
                              </span>
                            ) : activeClass ? (
                              <div className="flex items-center gap-1.5">
                                <span className="px-2 py-0.5 rounded-lg bg-md-surface-container-low font-semibold text-md-on-surface">
                                  Sec {s.sectionName}
                                </span>
                                <span className="font-mono text-md-on-surface-variant">
                                  #{s.rollNumber}
                                </span>
                              </div>
                            ) : (
                              <div>
                                <div className="font-medium text-md-on-surface">
                                  {s.className} · {s.sectionName}
                                </div>
                                <div className="font-mono text-[11px] text-md-on-surface-variant">
                                  Roll #{s.rollNumber}
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-xs whitespace-nowrap">
                            <div className="font-medium text-md-on-surface">{s.guardianName}</div>
                            <div className="font-mono text-[11px] text-md-on-surface-variant">
                              {s.guardianPhone}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <StatusChip
                              label={s.status}
                              variant={mapStatusToChipVariant(s.status)}
                            />
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1 relative" data-row-menu>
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
                                  size="sm"
                                  aria-label="Edit student"
                                  title="Edit student"
                                  onClick={() => openEditStudent(s)}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </Button>
                              )}
                              <Button
                                variant="icon"
                                size="sm"
                                aria-label={`More actions for ${displayName}`}
                                title="More actions"
                                onClick={() =>
                                  setOpenRowMenuId((cur) => (cur === s.id ? null : s.id))
                                }
                              >
                                <MoreHorizontal className="w-4 h-4" />
                              </Button>

                              {openRowMenuId === s.id && (
                                <div
                                  className={`absolute right-0 ${
                                    openUpward ? "bottom-9" : "top-9"
                                  } z-40 w-48 rounded-2xl bg-md-surface-container-lowest border border-md-outline-variant/60 shadow-(--md-elevation-3) p-1.5 text-left md-anim-fade`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenRowMenuId(null);
                                      setExtrasStudent(s);
                                    }}
                                    className="w-full px-3 py-2 rounded-xl hover:bg-md-surface-container-low text-xs font-medium text-md-on-surface flex items-center gap-2 cursor-pointer"
                                  >
                                    <ListPlus className="w-3.5 h-3.5 text-md-primary shrink-0" />
                                    Extra Details &amp; Family
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenRowMenuId(null);
                                      setIdCardStudent(s);
                                    }}
                                    className="w-full px-3 py-2 rounded-xl hover:bg-md-surface-container-low text-xs font-medium text-md-on-surface flex items-center gap-2 cursor-pointer"
                                  >
                                    <CreditCard className="w-3.5 h-3.5 text-md-primary shrink-0" />
                                    Print Student ID Card
                                  </button>
                                  {s.status === "ACTIVE" && canTransferStudents && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenRowMenuId(null);
                                        setTransferStudent(s);
                                      }}
                                      className="w-full px-3 py-2 rounded-xl hover:bg-md-surface-container-low text-xs font-medium text-md-on-surface flex items-center gap-2 cursor-pointer"
                                    >
                                      <ArrowRightLeft className="w-3.5 h-3.5 text-md-on-surface-variant shrink-0" />
                                      Transfer / Withdraw
                                    </button>
                                  )}
                                  {canWriteStudents && (
                                    <>
                                      <div className="my-1 border-t border-md-divider" />
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOpenRowMenuId(null);
                                          setDeletingStudent(s);
                                        }}
                                        className="w-full px-3 py-2 rounded-xl hover:bg-md-error-container text-xs font-medium text-md-error flex items-center gap-2 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                        Delete Student
                                      </button>
                                    </>
                                  )}
                                </div>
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
        </div>
      </div>

      {/* Add Section Modal */}
      {showSectionModal && activeClass && (
        <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 md-anim-fade">
          <Card className="w-full max-w-sm max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Add Section to {activeClass.name}</h3>
              <Button variant="icon" size="sm" onClick={() => setShowSectionModal(false)}>
                <X className="w-4 h-4" />
              </Button>
            </div>
            <form onSubmit={handleCreateSection} className="space-y-3.5">
              <OutlinedTextField
                label="Section Name"
                required
                value={newSectionName}
                onChange={setNewSectionName}
                placeholder="e.g. C or Science"
              />
              <OutlinedTextField
                label="Room Capacity"
                type="number"
                mono
                value={newSectionCapacity}
                onChange={setNewSectionCapacity}
              />
              <div className="flex justify-end gap-2 pt-1">
                <Button variant="text" onClick={() => setShowSectionModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="filled" disabled={saving || !newSectionName.trim()}>
                  {saving ? "Adding…" : "Add Section"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deletingSection)}
        danger
        busy={saving}
        title={`Remove Section "${deletingSection?.name}"?`}
        description="Only sections without enrolled students can be removed. Reassign students first if needed."
        confirmLabel="Remove Section"
        onCancel={() => setDeletingSection(null)}
        onConfirm={handleDeleteSection}
      />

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
          "student_name",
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
            "Ali Raza",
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
            "Ayesha Khan",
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
          const fullNameCol = pickField(raw, ["student_name", "full_name", "name"]);
          let fName = fullNameCol || pickField(raw, ["first_name", "firstname"]);
          let lName = fullNameCol ? "" : pickField(raw, ["last_name", "lastname"]);
          if (lName === "-") lName = "";
          if (!fName) return { error: "Missing student_name / first_name" };

          const cls = pickField(raw, ["class", "class_name", "grade"]);
          if (!cls) return { error: `Missing class for "${fName}"` };
          const sec = pickField(raw, ["section", "section_name"]) || "A";
          const gName = pickField(raw, [
            "guardian_name",
            "father_name",
            "parent_name",
            "guardian",
          ]);
          // Guard against spreadsheets that duplicated Father Name into last_name.
          if (lName && gName && lName.trim().toLowerCase() === gName.trim().toLowerCase()) {
            lName = "";
          }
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
          { label: "Student", render: (r) => formatStudentName(r.firstName, r.lastName) },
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
          <Card className="w-full max-w-md max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] sm:rounded-[32px] shadow-(--md-elevation-3) md-anim-dialog">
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
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 md-anim-fade">
          <Card className="w-full max-w-xl max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] sm:rounded-[32px] shadow-(--md-elevation-3) md-anim-dialog">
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
                <div className="sm:col-span-2">
                  <OutlinedTextField
                    label="Student Full Name"
                    required
                    placeholder="e.g. Muhammad Ali"
                    value={fullName}
                    onChange={setFullName}
                  />
                </div>
                <OutlinedTextField
                  label="Class"
                  required
                  value={classId}
                  onChange={(val) => {
                    setClassId(val);
                    const firstSec = data.sections.find((s) => s.classId === val);
                    setSectionId(firstSec?.id || "");
                    setStudyGroupId("");
                    if (!editingStudent) {
                      const nextPkg = defaultAdmissionPackageForClass(data, val, admissionFeePkg);
                      setAdmissionFeePkg(nextPkg);
                      if (canIssueAdmissionFees && computeAdmissionPackageTotalPkr(nextPkg) > 0) {
                        setEnableAdmissionFees(true);
                      }
                    }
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
                {studyGroupsForSelectedClass.length > 0 && (
                  <div className="sm:col-span-2">
                    <OutlinedTextField
                      label="Study Group (Matric / Science / Arts)"
                      value={studyGroupId}
                      onChange={setStudyGroupId}
                      options={[
                        { value: "", label: "None / Assign later" },
                        ...studyGroupsForSelectedClass.map((g) => ({
                          value: g.id,
                          label: g.name,
                        })),
                      ]}
                    />
                  </div>
                )}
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
                      Admission &amp; Monthly Fee Charges (Tuition, Admission, Registration, Annual Dues, AC, Security — editable)
                    </span>
                  </label>
                  {enableAdmissionFees && (
                    <AdmissionFeePackageFields
                      compact
                      value={admissionFeePkg}
                      onChange={setAdmissionFeePkg}
                      defaultsLabel={`Pre-filled from ${
                        data.classes.find((c) => c.id === classId)?.name ?? "class"
                      } defaults — edit any charge for this student.`}
                      onResetDefaults={() =>
                        setAdmissionFeePkg(
                          defaultAdmissionPackageForClass(data, classId, admissionFeePkg)
                        )
                      }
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
          <Card className="w-full max-w-md max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] sm:rounded-[32px] shadow-(--md-elevation-3) md-anim-dialog">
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
          <Card className="w-full max-w-sm max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] sm:rounded-[32px] shadow-(--md-elevation-3) md-anim-dialog">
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
                  {formatStudentName(idCardStudent.firstName, idCardStudent.lastName)}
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
        title={`Delete Student "${formatStudentName(deletingStudent?.firstName, deletingStudent?.lastName)}"?`}
        description="Permanently deletes this student profile and enrollment. Students with existing challans or fee receipts cannot be deleted; transfer or void challans first."
        confirmLabel="Delete Student"
        onCancel={() => setDeletingStudent(null)}
        onConfirm={handleDeleteStudent}
      />
    </div>
  );
}
