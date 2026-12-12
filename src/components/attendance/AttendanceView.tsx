"use client";

import React, { useEffect, useMemo, useState } from "react";
import { CalendarCheck2, CheckCheck, FileDown, Save } from "lucide-react";
import {
  Button,
  Card,
  CompactSelect,
  EmptyState,
  OutlinedTextField,
  PageHeader,
  SegmentedButton,
  StatusChip,
} from "@/components/ui/m3";
import type { AttendanceStatus } from "@/db/schema/attendance";
import {
  readDurableTenantSnapshotAsync,
  tenantStorageKeys,
  writeDurableTenantSnapshot,
} from "@/lib/crash-safe-store";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import type { AttendanceReportPayload } from "@/modules/attendance/attendance.service";
import { schoolTodayIso } from "@/core/time";
import AttendanceReportsPanel from "./AttendanceReportsPanel";
import LectureAttendancePanel from "./LectureAttendancePanel";
import SubjectReportPanel from "./SubjectReportPanel";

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
  const [saving, setSaving] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  async function handleDownloadDailyPdf() {
    if (!sectionId) return;
    setExportingPdf(true);
    try {
      const res = await fetch(
        `/api/tenant/attendance/reports?period=DAILY&date=${encodeURIComponent(
          date
        )}&sectionId=${encodeURIComponent(sectionId)}`
      );
      const json = await res.json();
      if (!res.ok) {
        onNotify(json.error || "Failed to generate daily attendance PDF.");
        return;
      }
      const { downloadAttendanceReportPdf } = await import("@/lib/pdf");
      downloadAttendanceReportPdf(json as AttendanceReportPayload);
      onNotify(`Downloaded daily attendance PDF (${date}).`);
    } catch {
      onNotify("Could not generate PDF. Check your connection.");
    } finally {
      setExportingPdf(false);
    }
  }

  const sectionStudents = useMemo(
    () =>
      data.students.filter(
        (s) => s.status === "ACTIVE" && s.sectionId === sectionId
      ),
    [data.students, sectionId]
  );

  // Hydrate crash-safe local draft or server state for selected section & date
  useEffect(() => {
    if (!sectionId) return;
    let active = true;

    async function loadSection() {
      const { attendanceDraftKey } = tenantStorageKeys(data.tenant.id);
      const draft = await readDurableTenantSnapshotAsync<{
        sectionId: string;
        date: string;
        marks: Record<string, AttendanceStatus>;
      }>(data.tenant.id, attendanceDraftKey);

      if (active && draft && draft.sectionId === sectionId && draft.date === date) {
        setMarks(draft.marks);
      }

      try {
        const res = await fetch(
          `/api/tenant/attendance?sectionId=${encodeURIComponent(
            sectionId
          )}&date=${encodeURIComponent(date)}`
        );
        if (res.ok && active) {
          const json = (await res.json()) as {
            records: Array<{ studentId: string; status: AttendanceStatus }>;
          };
          if (json.records.length > 0) {
            const next: Record<string, AttendanceStatus> = {};
            for (const r of json.records) {
              next[r.studentId] = r.status;
            }
            setMarks(next);
          } else if (!draft || draft.sectionId !== sectionId || draft.date !== date) {
            const init: Record<string, AttendanceStatus> = {};
            for (const s of sectionStudents) init[s.id] = "PRESENT";
            setMarks(init);
          }
        }
      } catch {
        // Offline: keep draft
      }
    }

    void loadSection();
    return () => {
      active = false;
    };
  }, [sectionId, date, data.tenant.id, sectionStudents]);

  function updateStudentMark(studentId: string, status: AttendanceStatus) {
    const next = { ...marks, [studentId]: status };
    setMarks(next);
    const { attendanceDraftKey } = tenantStorageKeys(data.tenant.id);
    writeDurableTenantSnapshot(data.tenant.id, attendanceDraftKey, {
      sectionId,
      date,
      marks: next,
    });
  }

  function markAllPresent() {
    const next: Record<string, AttendanceStatus> = {};
    for (const s of sectionStudents) next[s.id] = "PRESENT";
    setMarks(next);
    const { attendanceDraftKey } = tenantStorageKeys(data.tenant.id);
    writeDurableTenantSnapshot(data.tenant.id, attendanceDraftKey, {
      sectionId,
      date,
      marks: next,
    });
  }

  async function handleSave() {
    if (!sectionId || sectionStudents.length === 0) return;
    const payload = {
      sectionId,
      attendanceDate: date,
      records: sectionStudents.map((s) => ({
        studentId: s.id,
        status: marks[s.id] || "PRESENT",
      })),
    };
    const idempotencyKey = `att-${sectionId}-${date}`;
    setSaving(true);
    try {
      const res = await fetch("/api/tenant/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        onNotify(json.error || "Failed to save attendance.");
        return;
      }
      await onReload();
      onNotify(`Attendance saved for ${sectionStudents.length} students.`);
    } catch {
      onEnqueueOffline({
        url: "/api/tenant/attendance",
        method: "POST",
        payload,
        idempotencyKey,
        label: `Attendance ${date} (${sectionStudents.length} students)`,
      });
      onNotify("Offline: roll call saved to tenant outbox and will sync automatically.");
    } finally {
      setSaving(false);
    }
  }

  const sectionOptions = useMemo(() => {
    const clsMap = new Map(data.classes.map((c) => [c.id, c.name]));
    return data.sections.map((sec) => ({
      value: sec.id,
      label: `${clsMap.get(sec.classId) || "Class"} · Section ${sec.name}`,
    }));
  }, [data.classes, data.sections]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Daily Class Attendance"
        subtitle="Fast roll call with automatic IndexedDB + localStorage crash-safe draft & offline outbox"
        actions={
          <div className="flex items-center gap-2.5 flex-wrap">
            <Button
              variant="outlined"
              icon={<FileDown className="w-4 h-4" />}
              onClick={handleDownloadDailyPdf}
              disabled={exportingPdf || !sectionId}
            >
              {exportingPdf ? "Exporting…" : "Daily PDF"}
            </Button>
            <Button
              variant="tonal"
              icon={<CheckCheck className="w-4 h-4" />}
              onClick={markAllPresent}
              disabled={sectionStudents.length === 0}
            >
              Mark All Present
            </Button>
            <Button
              variant="filled"
              icon={<Save className="w-4 h-4" />}
              onClick={handleSave}
              disabled={saving || sectionStudents.length === 0}
            >
              {saving ? "Saving…" : "Submit Roll Call"}
            </Button>
          </div>
        }
      />

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center gap-4">
          <CompactSelect
            value={sectionId}
            onChange={setSectionId}
            prefixLabel="Section"
            options={sectionOptions}
            placeholder="Select class section"
          />
          <div className="w-full sm:w-48">
            <OutlinedTextField
              label="Attendance Date"
              type="date"
              value={date}
              onChange={setDate}
            />
          </div>
          <StatusChip
            label={`${sectionStudents.length} active students`}
            variant="primary"
          />
        </div>

        {data.sections.length === 0 && data.actor.role === "TEACHER" ? (
          <EmptyState
            title="You aren't assigned to a section"
            subtitle="Ask your Principal to make you a class teacher or add you to the timetable."
          />
        ) : sectionStudents.length === 0 ? (
          <EmptyState
            title="No students in this section yet"
            subtitle="Create classes and admit students under Students & SIS first."
          />
        ) : (
          <div className="divide-y divide-md-divider/60">
            {sectionStudents.map((s) => {
              const status = marks[s.id] || "PRESENT";
              return (
                <div
                  key={s.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-md-secondary-container text-md-on-secondary-container font-mono text-xs font-semibold flex items-center justify-center shrink-0">
                      #{s.rollNumber}
                    </span>
                    <div>
                      <div className="text-sm font-medium text-md-on-surface">
                        {s.firstName} {s.lastName}
                      </div>
                      <div className="text-xs font-mono text-md-on-surface-variant">
                        {s.admissionNo}
                      </div>
                    </div>
                  </div>
                  <SegmentedButton
                    value={status}
                    onChange={(next) => updateStudentMark(s.id, next)}
                    options={[
                      { value: "PRESENT", label: "Present" },
                      { value: "ABSENT", label: "Absent" },
                      { value: "LATE", label: "Late" },
                      { value: "EXCUSED", label: "Excused" },
                    ]}
                  />
                </div>
              );
            })}
          </div>
        )}
      </Card>
      <div className="text-xs text-md-on-surface-variant flex items-center gap-1.5">
        <CalendarCheck2 className="w-3.5 h-3.5 text-md-primary shrink-0" />
        <span>
          Every tap is durably mirrored to{" "}
          <code className="font-mono">stacklyra_{data.tenant.id}_db</code> before network sync.
        </span>
      </div>
    </div>
  );
}

type AttendanceMode = "DAILY" | "REPORTS" | "SUBJECT" | "REPORT";

/** Attendance hub: daily class roll call, daily/weekly/monthly PDF reports, subject-wise roll call, and subject report. */
export default function AttendanceView(props: React.ComponentProps<typeof DailyAttendance>) {
  const [mode, setMode] = useState<AttendanceMode>("DAILY");
  return (
    <div className="space-y-4">
      <SegmentedButton
        value={mode}
        onChange={setMode}
        options={[
          { value: "DAILY", label: "Daily roll call" },
          { value: "REPORTS", label: "Daily / Weekly / Monthly Reports" },
          { value: "SUBJECT", label: "Subject-wise" },
          { value: "REPORT", label: "Subject report" },
        ]}
      />
      {mode === "DAILY" && <DailyAttendance {...props} />}
      {mode === "REPORTS" && <AttendanceReportsPanel data={props.data} onNotify={props.onNotify} />}
      {mode === "SUBJECT" && <LectureAttendancePanel data={props.data} onNotify={props.onNotify} />}
      {mode === "REPORT" && <SubjectReportPanel data={props.data} onNotify={props.onNotify} />}
    </div>
  );
}
