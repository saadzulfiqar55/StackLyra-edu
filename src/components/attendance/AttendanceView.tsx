"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  FileDown,
  MessageSquareText,
  Phone,
  Save,
  Search,
  X,
} from "lucide-react";
import {
  Button,
  Card,
  CompactSelect,
  EmptyState,
  FilterChip,
  PageHeader,
  SegmentedButton,
  StatusChip,
} from "@/components/ui/m3";
import type { AttendanceStatus } from "@/db/schema/attendance";
import { formatStudentName } from "@/lib/student-name";
import {
  readDurableTenantSnapshotAsync,
  tenantStorageKeys,
  writeDurableTenantSnapshot,
} from "@/lib/crash-safe-store";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import type { AttendanceReportPayload } from "@/modules/attendance/attendance.service";
import { schoolTodayIso } from "@/core/time";
import { withPdfModule } from "@/lib/pdf/school-info";
import AttendanceReportsPanel from "./AttendanceReportsPanel";
import LectureAttendancePanel from "./LectureAttendancePanel";
import SubjectReportPanel from "./SubjectReportPanel";
import { QuickRollCallGrid, shiftIsoDate } from "./QuickRollCallGrid";

type StatusFilter = "ALL" | AttendanceStatus;

function DailyAttendance({
  data,
  onReload,
  onNotify,
  onEnqueueOffline,
}: {
  data: WorkspaceBootstrapData;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
  onEnqueueOffline: (item: {
    url: string;
    method: "POST";
    payload: Record<string, unknown>;
    idempotencyKey: string;
    label: string;
  }) => void;
}) {
  const [sectionId, setSectionId] = useState(data.sections[0]?.id || "");
  const [date, setDate] = useState(() => schoolTodayIso());
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({});
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [loadingSection, setLoadingSection] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [savingRemarks, setSavingRemarks] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const remarksCardRef = useRef<HTMLDivElement | null>(null);

  const today = schoolTodayIso();

  const sectionStudents = useMemo(
    () =>
      data.students
        .filter((s) => s.status === "ACTIVE" && s.sectionId === sectionId)
        .sort((a, b) =>
          (a.rollNumber || "").localeCompare(b.rollNumber || "", undefined, { numeric: true })
        ),
    [data.students, sectionId]
  );
  const sectionStudentsRef = useRef(sectionStudents);
  sectionStudentsRef.current = sectionStudents;

  // Hydrate crash-safe local draft or server state for selected section & date
  useEffect(() => {
    if (!sectionId) return;
    const ctrl = new AbortController();
    let active = true;

    async function loadSection() {
      setLoadingSection(true);
      setLoadError("");
      const { attendanceDraftKey } = tenantStorageKeys(data.tenant.id, data.actor.id);
      const draft = await readDurableTenantSnapshotAsync<{
        sectionId: string;
        date: string;
        marks: Record<string, AttendanceStatus>;
        remarks?: Record<string, string>;
      }>(data.tenant.id, attendanceDraftKey);

      const hasMatchingDraft = Boolean(
        draft && draft.sectionId === sectionId && draft.date === date
      );
      if (active) {
        if (hasMatchingDraft && draft) {
          setMarks(draft.marks);
          setRemarks(draft.remarks ?? {});
        } else {
          const init: Record<string, AttendanceStatus> = {};
          for (const s of sectionStudentsRef.current) init[s.id] = "PRESENT";
          setMarks(init);
          setRemarks({});
        }
      }

      try {
        const res = await fetch(
          `/api/tenant/attendance?sectionId=${encodeURIComponent(
            sectionId
          )}&date=${encodeURIComponent(date)}`,
          { signal: ctrl.signal }
        );
        const json = (await res.json().catch(() => null)) as {
          error?: string;
          records?: Array<{ studentId: string; status: AttendanceStatus; remarks?: string }>;
        } | null;
        if (!active) return;
        if (!res.ok) {
          setLoadError(json?.error || `Could not load saved roll call (HTTP ${res.status}).`);
          return;
        }
        if (json?.records && json.records.length > 0) {
          const next: Record<string, AttendanceStatus> = {};
          const nextRemarks: Record<string, string> = {};
          for (const r of json.records) {
            next[r.studentId] = r.status;
            if (r.remarks) nextRemarks[r.studentId] = r.remarks;
          }
          setMarks(next);
          setRemarks(nextRemarks);
          setIsSubmitted(true);
        } else if (!hasMatchingDraft) {
          const init: Record<string, AttendanceStatus> = {};
          for (const s of sectionStudentsRef.current) init[s.id] = "PRESENT";
          setMarks(init);
          setRemarks({});
          setIsSubmitted(false);
        } else {
          setIsSubmitted(false);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (active) {
          setLoadError(
            hasMatchingDraft
              ? "Offline: showing local draft for this section."
              : "Offline: could not check server roll call. Marks will queue when saved."
          );
        }
      } finally {
        if (active) setLoadingSection(false);
      }
    }

    void loadSection();
    return () => {
      active = false;
      ctrl.abort();
    };
  }, [sectionId, date, data.tenant.id, data.actor.id]);

  const updateStudentMark = useCallback(
    (studentId: string, status: AttendanceStatus) => {
      setMarks((prev) => {
        const next = { ...prev, [studentId]: status };
        const { attendanceDraftKey } = tenantStorageKeys(data.tenant.id, data.actor.id);
        writeDurableTenantSnapshot(data.tenant.id, attendanceDraftKey, {
          sectionId,
          date,
          marks: next,
          remarks,
        });
        return next;
      });
    },
    [data.tenant.id, data.actor.id, sectionId, date, remarks]
  );

  const updateStudentRemark = useCallback(
    (studentId: string, nextRemark: string) => {
      setRemarks((prev) => {
        const next = { ...prev, [studentId]: nextRemark };
        const { attendanceDraftKey } = tenantStorageKeys(data.tenant.id, data.actor.id);
        writeDurableTenantSnapshot(data.tenant.id, attendanceDraftKey, {
          sectionId,
          date,
          marks,
          remarks: next,
        });
        return next;
      });
    },
    [data.tenant.id, data.actor.id, sectionId, date, marks]
  );

  function markAllPresent() {
    const next: Record<string, AttendanceStatus> = {};
    for (const s of sectionStudents) next[s.id] = "PRESENT";
    setMarks(next);
    const { attendanceDraftKey } = tenantStorageKeys(data.tenant.id, data.actor.id);
    writeDurableTenantSnapshot(data.tenant.id, attendanceDraftKey, {
      sectionId,
      date,
      marks: next,
      remarks,
    });
  }

  const handleSave = useCallback(async () => {
    if (!sectionId || sectionStudents.length === 0 || saving) return;
    const payload = {
      sectionId,
      attendanceDate: date,
      records: sectionStudents.map((s) => ({
        studentId: s.id,
        status: marks[s.id] || "PRESENT",
        remarks: remarks[s.id]?.trim() || "",
      })),
    };
    const idempotencyKey = `att-${sectionId}-${date}`;
    setSaving(true);
    try {
      let res: Response;
      try {
        res = await fetch("/api/tenant/attendance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      } catch {
        onEnqueueOffline({
          url: "/api/tenant/attendance",
          method: "POST",
          payload,
          idempotencyKey,
          label: `Attendance ${date} (${sectionStudents.length} students)`,
        });
        onNotify("Offline: roll call saved to tenant outbox and will sync automatically.");
        return;
      }

      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Failed to save attendance (HTTP ${res.status}).`);
        return;
      }
      setIsSubmitted(true);
      await onReload();
      const nonPresentCount = sectionStudents.filter(
        (s) => (marks[s.id] || "PRESENT") !== "PRESENT"
      ).length;
      if (nonPresentCount > 0) {
        onNotify(
          `Attendance submitted (${nonPresentCount} absent/late/excused). Add parent follow-up remarks below.`
        );
        setTimeout(() => {
          remarksCardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }, 120);
      } else {
        onNotify(`Attendance saved for ${sectionStudents.length} students.`);
      }
    } finally {
      setSaving(false);
    }
  }, [sectionId, sectionStudents, saving, date, marks, remarks, onEnqueueOffline, onNotify, onReload]);

  const handleSaveRemarks = useCallback(async () => {
    if (!sectionId || savingRemarks) return;
    const targetStudents = sectionStudents.filter(
      (s) => (marks[s.id] || "PRESENT") !== "PRESENT" || Boolean(remarks[s.id]?.trim())
    );
    if (targetStudents.length === 0) return;
    setSavingRemarks(true);
    try {
      const res = await fetch("/api/tenant/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sectionId,
          attendanceDate: date,
          records: targetStudents.map((s) => ({
            studentId: s.id,
            status: marks[s.id] || "PRESENT",
            remarks: remarks[s.id]?.trim() || "",
          })),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Failed to save remarks (HTTP ${res.status}).`);
        return;
      }
      await onReload();
      onNotify(`Saved follow-up remarks for ${targetStudents.length} student(s).`);
    } catch {
      onNotify("Could not save remarks. Check your connection and try again.");
    } finally {
      setSavingRemarks(false);
    }
  }, [sectionId, sectionStudents, savingRemarks, date, marks, remarks, onNotify, onReload]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSave]);

  async function handleDownloadDailyPdf() {
    if (!sectionId) return;
    setExportingPdf(true);
    try {
      const res = await fetch(
        `/api/tenant/attendance/reports?period=DAILY&date=${encodeURIComponent(
          date
        )}&sectionId=${encodeURIComponent(sectionId)}`
      );
      const json = (await res.json().catch(() => ({}))) as AttendanceReportPayload & {
        error?: string;
      };
      if (!res.ok) {
        onNotify(json.error || `Failed to generate daily attendance PDF (HTTP ${res.status}).`);
        return;
      }
      const ok = await withPdfModule((pdf) => pdf.downloadAttendanceReportPdf(json), onNotify);
      if (ok) onNotify(`Downloaded daily attendance PDF (${date}).`);
    } catch {
      onNotify("Could not generate PDF. Check your connection.");
    } finally {
      setExportingPdf(false);
    }
  }

  const sectionOptions = useMemo(() => {
    const clsMap = new Map(data.classes.map((c) => [c.id, c.name]));
    return data.sections.map((sec) => ({
      value: sec.id,
      label: `${clsMap.get(sec.classId) || "Class"} · Section ${sec.name}`,
    }));
  }, [data.classes, data.sections]);

  const counts = useMemo(() => {
    const c = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 };
    for (const s of sectionStudents) {
      const st = marks[s.id] || "PRESENT";
      c[st] += 1;
    }
    return c;
  }, [sectionStudents, marks]);

  const visibleStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sectionStudents
      .filter((s) => {
        const st = marks[s.id] || "PRESENT";
        if (statusFilter !== "ALL" && st !== statusFilter) return false;
        if (q) {
          const hay = `${formatStudentName(s.firstName, s.lastName, "")} ${s.rollNumber} ${s.guardianPhone} ${s.admissionNo}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((s) => ({
        id: s.id,
        name: formatStudentName(s.firstName, s.lastName),
        rollNumber: s.rollNumber,
        guardianPhone: s.guardianPhone || "",
      }));
  }, [sectionStudents, marks, statusFilter, search]);

  const followUpStudents = useMemo(
    () =>
      sectionStudents.filter((s) => {
        const st = marks[s.id] || "PRESENT";
        return st === "ABSENT" || st === "EXCUSED" || st === "LATE";
      }),
    [sectionStudents, marks]
  );

  return (
    <div className="space-y-4">
      {loadError && (
        <div
          className="rounded-2xl border border-md-warning/40 bg-md-warning-container/40 px-4 py-2 text-xs text-md-on-warning-container"
          role="status"
        >
          {loadError}
        </div>
      )}

      <Card className="space-y-4">
        {/* Controls & Primary Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
            <CompactSelect
              value={sectionId}
              onChange={(v) => {
                setSectionId(v);
                setStatusFilter("ALL");
                setSearch("");
              }}
              prefixLabel="Section"
              options={sectionOptions}
              placeholder="Select class section"
            />

            <div className="inline-flex items-center h-9 rounded-full bg-md-surface-container-low border border-md-outline-variant/60 px-1 gap-0.5 shrink-0">
              <button
                type="button"
                aria-label="Previous day"
                onClick={() => setDate((d) => shiftIsoDate(d, -1))}
                className="w-7 h-7 rounded-full hover:bg-md-surface-container-high flex items-center justify-center text-md-on-surface-variant hover:text-md-on-surface cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <input
                type="date"
                aria-label="Attendance date"
                max={today}
                value={date}
                onChange={(e) => e.target.value && setDate(e.target.value)}
                className="bg-transparent text-xs font-mono font-medium text-md-on-surface outline-none px-1 cursor-pointer"
              />
              <button
                type="button"
                aria-label="Next day"
                disabled={date >= today}
                onClick={() => setDate((d) => shiftIsoDate(d, 1))}
                className="w-7 h-7 rounded-full hover:bg-md-surface-container-high flex items-center justify-center text-md-on-surface-variant hover:text-md-on-surface cursor-pointer disabled:opacity-35"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              {date !== today && (
                <button
                  type="button"
                  onClick={() => setDate(today)}
                  className="px-2 h-6 rounded-full bg-md-primary-container text-md-on-primary-container text-[11px] font-semibold cursor-pointer"
                >
                  Today
                </button>
              )}
            </div>

            <div className="h-9 px-3 rounded-full bg-md-surface-container-low border border-md-outline-variant/60 flex items-center gap-2 w-full sm:w-56 min-w-0">
              <Search className="w-3.5 h-3.5 text-md-on-surface-variant shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student or roll…"
                className="w-full min-w-0 bg-transparent text-xs outline-none text-md-on-surface"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear filter"
                  onClick={() => setSearch("")}
                  className="text-md-on-surface-variant hover:text-md-on-surface cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {loadingSection && (
              <StatusChip label="Syncing…" variant="neutral" />
            )}
            <Button
              variant="outlined"
              size="sm"
              icon={<FileDown className="w-4 h-4" />}
              onClick={handleDownloadDailyPdf}
              disabled={exportingPdf || !sectionId}
            >
              {exportingPdf ? "Exporting…" : "Daily PDF"}
            </Button>
            <Button
              variant="tonal"
              size="sm"
              icon={<CheckCheck className="w-4 h-4" />}
              onClick={markAllPresent}
              disabled={sectionStudents.length === 0}
            >
              Mark All Present
            </Button>
            <Button
              variant="filled"
              size="sm"
              icon={<Save className="w-4 h-4" />}
              onClick={() => void handleSave()}
              disabled={saving || sectionStudents.length === 0}
              title="Submit roll call (Ctrl+S)"
            >
              {saving ? "Saving…" : "Submit Roll Call"}
            </Button>
          </div>
        </div>

        {/* Status Summary Filter Chips */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-md-divider/70">
          <div className="flex items-center gap-2 overflow-x-auto max-w-full py-1 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <FilterChip
              label="All"
              count={sectionStudents.length}
              selected={statusFilter === "ALL"}
              onClick={() => setStatusFilter("ALL")}
            />
            <FilterChip
              label="Present"
              count={counts.PRESENT}
              selected={statusFilter === "PRESENT"}
              onClick={() => setStatusFilter("PRESENT")}
            />
            <FilterChip
              label="Absent"
              count={counts.ABSENT}
              selected={statusFilter === "ABSENT"}
              onClick={() => setStatusFilter("ABSENT")}
            />
            <FilterChip
              label="Late"
              count={counts.LATE}
              selected={statusFilter === "LATE"}
              onClick={() => setStatusFilter("LATE")}
            />
            <FilterChip
              label="Excused"
              count={counts.EXCUSED}
              selected={statusFilter === "EXCUSED"}
              onClick={() => setStatusFilter("EXCUSED")}
            />
          </div>
          <span className="text-xs text-md-on-surface-variant hidden md:inline">
            Click a student to toggle Present / Absent · Ctrl+S to submit
          </span>
        </div>

        {data.sections.length === 0 && data.actor.role === "TEACHER" ? (
          <EmptyState
            title="You aren't assigned to a section"
            subtitle="Ask your Principal to make you a class teacher or add you to the timetable."
          />
        ) : sectionStudents.length === 0 ? (
          <EmptyState
            title="No students in this section yet"
            subtitle="Create classes and admit students under Classes & Students first."
          />
        ) : visibleStudents.length === 0 ? (
          <div className="py-6 text-center space-y-2">
            <p className="text-sm text-md-on-surface-variant">
              No students match the current filter.
            </p>
            <Button
              variant="text"
              size="sm"
              onClick={() => {
                setStatusFilter("ALL");
                setSearch("");
              }}
            >
              Show all {sectionStudents.length} students
            </Button>
          </div>
        ) : (
          <QuickRollCallGrid
            students={visibleStudents}
            marks={marks}
            onChange={updateStudentMark}
          />
        )}
      </Card>

      {/* Post-Submission Follow-Up & Remarks Panel for Absent / Excused / Late Students */}
      {isSubmitted && followUpStudents.length > 0 && (
        <div ref={remarksCardRef}>
          <Card className="space-y-4 border border-md-primary/25">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-md-error-container text-md-on-error-container flex items-center justify-center shrink-0">
                  <MessageSquareText className="w-4.5 h-4.5" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-md-on-surface">
                    Absent, Excused &amp; Late — Parent Follow-Up &amp; Remarks ({followUpStudents.length})
                  </h3>
                  <p className="text-xs text-md-on-surface-variant">
                    Call parents and record remarks below. Saved remarks appear automatically in the Daily Attendance PDF.
                  </p>
                </div>
              </div>
              <div className="flex items-center flex-wrap gap-2 shrink-0">
                <Button
                  variant="outlined"
                  size="sm"
                  icon={<FileDown className="w-4 h-4" />}
                  onClick={handleDownloadDailyPdf}
                  disabled={exportingPdf || !sectionId}
                >
                  {exportingPdf ? "Exporting…" : "Download Daily PDF"}
                </Button>
                <Button
                  variant="filled"
                  size="sm"
                  icon={<Save className="w-4 h-4" />}
                  onClick={() => void handleSaveRemarks()}
                  disabled={savingRemarks}
                >
                  {savingRemarks ? "Saving…" : "Save Remarks"}
                </Button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm md-table">
                <thead>
                  <tr className="border-b border-md-divider text-xs text-md-on-surface-variant">
                    <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Roll #</th>
                    <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Student</th>
                    <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Parent Contact</th>
                    <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap min-w-[260px]">
                      Remarks
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-md-divider/60">
                  {followUpStudents.map((s) => {
                    const st = marks[s.id] || "PRESENT";
                    return (
                      <tr key={s.id}>
                        <td className="py-2.5 px-3 font-mono text-xs whitespace-nowrap">
                          #{s.rollNumber || "—"}
                        </td>
                        <td className="py-2.5 px-3 font-medium whitespace-nowrap">
                          {formatStudentName(s.firstName, s.lastName)}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs whitespace-nowrap">
                          {s.guardianPhone ? (
                            <a
                              href={`tel:${s.guardianPhone}`}
                              className="inline-flex items-center gap-1.5 text-md-primary hover:underline"
                            >
                              <Phone className="w-3.5 h-3.5 shrink-0" />
                              <span>{s.guardianPhone}</span>
                            </a>
                          ) : (
                            <span className="text-md-on-surface-variant">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <StatusChip
                            label={st}
                            variant={st === "ABSENT" ? "error" : "warning"}
                          />
                        </td>
                        <td className="py-2 px-3 min-w-[260px]">
                          <input
                            type="text"
                            maxLength={240}
                            value={remarks[s.id] ?? ""}
                            onChange={(e) => updateStudentRemark(s.id, e.target.value)}
                            placeholder="Reason / parent call note (e.g. fever, leave app, no answer)…"
                            className="w-full h-9 px-3 rounded-xl bg-md-surface-container-lowest border border-md-outline-variant focus:border-md-primary focus:ring-2 focus:ring-md-primary/15 text-xs text-md-on-surface placeholder:text-md-on-surface-variant/65 outline-none"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

type AttendanceMode = "DAILY" | "REPORTS" | "SUBJECT" | "REPORT";

/** Attendance hub: unified header + 2-column daily roll call, reports, subject-wise roll call, and subject report. */
export default function AttendanceView(props: React.ComponentProps<typeof DailyAttendance>) {
  const [mode, setMode] = useState<AttendanceMode>("DAILY");
  return (
    <div className="space-y-5">
      <PageHeader
        title="Attendance"
        subtitle="Daily roll call, subject-wise attendance, and official PDF registers"
        actions={
          <SegmentedButton
            value={mode}
            onChange={setMode}
            options={[
              { value: "DAILY", label: "Daily roll call" },
              { value: "REPORTS", label: "Reports & PDF" },
              { value: "SUBJECT", label: "Subject-wise" },
              { value: "REPORT", label: "Subject report" },
            ]}
          />
        }
      />
      {mode === "DAILY" && <DailyAttendance {...props} />}
      {mode === "REPORTS" && <AttendanceReportsPanel data={props.data} onNotify={props.onNotify} />}
      {mode === "SUBJECT" && <LectureAttendancePanel data={props.data} onNotify={props.onNotify} />}
      {mode === "REPORT" && <SubjectReportPanel data={props.data} onNotify={props.onNotify} />}
    </div>
  );
}
