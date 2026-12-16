"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCheck, ChevronLeft, Save } from "lucide-react";
import { Button, Card, CompactSelect, EmptyState, OutlinedTextField, SegmentedButton, StatusChip } from "@/components/ui/m3";
import { examApi, isAbortError } from "@/components/exams/exam-api";
import { schoolTodayIso } from "@/core/time";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";

type Status = "PRESENT" | "ABSENT" | "LATE" | "EXCUSED";

interface Lecture {
  slotId: string;
  sectionId: string;
  periodLabel: string;
  startTime: string;
  endTime: string;
  subjectName: string;
  sectionName: string;
  className: string;
  studyGroupName: string | null;
  teacherName: string | null;
  teacherUserId: string | null;
  room: string;
  marked: boolean;
  presentCount: number;
  totalCount: number;
}

interface LectureSheet {
  slot: { id: string; periodLabel: string; startTime: string; endTime: string; subjectName: string; className: string; sectionName: string; studyGroupName: string | null };
  date: string;
  roster: Array<{ studentId: string; name: string; admissionNo: string; rollNumber: string }>;
  marked: boolean;
  records: Array<{ studentId: string; status: Status }>;
}

const today = () => schoolTodayIso();

export default function LectureAttendancePanel({
  data,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  onNotify: (msg: string) => void;
}) {
  const isTeacher = data.actor.role === "TEACHER";
  const [date, setDate] = useState(today());
  const [sectionId, setSectionId] = useState("");
  const [list, setList] = useState<{ dayName: string; lectures: Lecture[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [openingSlotId, setOpeningSlotId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<LectureSheet | null>(null);
  const [marks, setMarks] = useState<Record<string, Status>>({});
  const [saving, setSaving] = useState(false);
  const listAbortRef = React.useRef<AbortController | null>(null);
  const openAbortRef = React.useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    listAbortRef.current?.abort();
    const ctrl = new AbortController();
    listAbortRef.current = ctrl;
    setLoading(true);
    setLoadError("");
    try {
      const q = new URLSearchParams({ date });
      if (sectionId) q.set("sectionId", sectionId);
      const dataRes = await examApi<{ dayName: string; lectures: Lecture[] }>(
        `/api/tenant/attendance/lectures?${q}`,
        { signal: ctrl.signal }
      );
      setList(dataRes);
    } catch (e) {
      if (isAbortError(e)) return;
      const msg = (e as Error).message || "Could not load scheduled classes.";
      setLoadError(msg);
      setList(null);
      onNotify(msg);
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, [date, sectionId, onNotify]);

  useEffect(() => {
    setSheet(null);
    void load();
    return () => {
      listAbortRef.current?.abort();
      openAbortRef.current?.abort();
    };
  }, [load]);

  async function open(slotId: string) {
    if (openingSlotId === slotId) return;
    openAbortRef.current?.abort();
    const ctrl = new AbortController();
    openAbortRef.current = ctrl;
    setOpeningSlotId(slotId);
    try {
      const s = await examApi<LectureSheet>(
        `/api/tenant/attendance/lectures/${slotId}?date=${date}`,
        { signal: ctrl.signal }
      );
      const init: Record<string, Status> = {};
      for (const r of s.roster) init[r.studentId] = "PRESENT";
      for (const r of s.records) init[r.studentId] = r.status;
      setMarks(init);
      setSheet(s);
    } catch (e) {
      if (isAbortError(e)) return;
      onNotify((e as Error).message);
    } finally {
      if (!ctrl.signal.aborted) setOpeningSlotId(null);
    }
  }

  async function save() {
    if (!sheet) return;
    setSaving(true);
    try {
      const res = await examApi<{ count: number; absent: number }>(`/api/tenant/attendance/lectures/${sheet.slot.id}`, {
        method: "PUT",
        json: { date, records: sheet.roster.map((r) => ({ studentId: r.studentId, status: marks[r.studentId] ?? "PRESENT" })) },
      });
      onNotify(`${sheet.slot.subjectName} attendance saved: ${res.count - res.absent} present, ${res.absent} absent.`);
      setSheet(null);
      await load();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const sectionOptions = useMemo(() => {
    const cls = new Map(data.classes.map((c) => [c.id, c.name]));
    return [{ value: "", label: "All sections" }, ...data.sections.map((s) => ({ value: s.id, label: `${cls.get(s.classId) ?? "Class"}-${s.name}` }))];
  }, [data.classes, data.sections]);

  if (sheet) {
    const absent = Object.values(marks).filter((m) => m === "ABSENT").length;
    return (
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Button variant="icon" aria-label="Back to classes" onClick={() => setSheet(null)}>
              <ChevronLeft className="w-5 h-5" />
            </Button>
            <div>
              <h3 className="text-base font-semibold">
                {sheet.slot.subjectName} · {sheet.slot.className}-{sheet.slot.sectionName}
                {sheet.slot.studyGroupName ? ` (${sheet.slot.studyGroupName})` : ""}
              </h3>
              <p className="text-xs text-md-on-surface-variant">
                {sheet.slot.periodLabel}, {sheet.slot.startTime}–{sheet.slot.endTime} · {date}
                {sheet.marked ? " · already marked, saving updates it" : ""}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <StatusChip label={`${sheet.roster.length - absent} present · ${absent} absent`} variant={absent ? "warning" : "success"} />
            <Button
              variant="tonal"
              size="sm"
              icon={<CheckCheck className="w-4 h-4" />}
              onClick={() => setMarks(Object.fromEntries(sheet.roster.map((r) => [r.studentId, "PRESENT" as Status])))}
            >
              All present
            </Button>
            <Button variant="filled" size="sm" icon={<Save className="w-4 h-4" />} disabled={saving || sheet.roster.length === 0 || date > today()} onClick={save}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
        {sheet.roster.length === 0 ? (
          <EmptyState title="No students in this class" subtitle="Students enrolled in this section (and study group) will appear here." />
        ) : (
          <div className="divide-y divide-md-divider/60">
            {sheet.roster.map((r) => (
              <div key={r.studentId} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-md-secondary-container text-md-on-secondary-container font-mono text-xs font-semibold flex items-center justify-center shrink-0">
                    #{r.rollNumber}
                  </span>
                  <div>
                    <div className="text-sm font-medium">{r.name}</div>
                    <div className="text-xs font-mono text-md-on-surface-variant">{r.admissionNo}</div>
                  </div>
                </div>
                <SegmentedButton
                  value={marks[r.studentId] ?? "PRESENT"}
                  onChange={(v) => setMarks({ ...marks, [r.studentId]: v })}
                  options={[
                    { value: "PRESENT", label: "Present" },
                    { value: "ABSENT", label: "Absent" },
                    { value: "LATE", label: "Late" },
                    { value: "EXCUSED", label: "Excused" },
                  ]}
                />
              </div>
            ))}
          </div>
        )}
      </Card>
    );
  }

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <div className="w-full sm:w-48">
          <OutlinedTextField label="Date" type="date" value={date} onChange={setDate} />
        </div>
        {!isTeacher && <CompactSelect value={sectionId} onChange={setSectionId} prefixLabel="Section" options={sectionOptions} />}
        {list && <StatusChip label={`${list.dayName}: ${list.lectures.length} ${list.lectures.length === 1 ? "class" : "classes"}`} variant="primary" />}
      </div>

      {loading && list === null ? (
        <p className="text-sm text-md-on-surface-variant">Loading…</p>
      ) : loadError && list === null ? (
        <div className="space-y-2.5">
          <p className="text-sm font-medium text-md-error" role="alert">
            {loadError}
          </p>
          <Button variant="tonal" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : !list || list.lectures.length === 0 ? (
        <EmptyState
          title={isTeacher ? "You have no classes on this day" : "No classes on this day"}
          subtitle="Subject-wise attendance follows the active timetable. Set it up under Timetable."
        />
      ) : (
        <div className="divide-y divide-md-divider/60">
          {list.lectures.map((l) => (
            <div key={l.slotId} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-20 shrink-0">
                  <div className="text-xs font-semibold">{l.periodLabel}</div>
                  <div className="text-[11px] font-mono text-md-on-surface-variant">{l.startTime}–{l.endTime}</div>
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-medium">
                    {l.subjectName} · {l.className}-{l.sectionName}
                    {l.studyGroupName ? ` (${l.studyGroupName})` : ""}
                  </div>
                  <div className="text-xs text-md-on-surface-variant">
                    {!isTeacher && (l.teacherName ?? "No teacher")}
                    {!isTeacher && l.room ? " · " : ""}
                    {l.room ? `Room ${l.room}` : ""}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {l.marked ? (
                  <StatusChip label={`Marked · ${l.presentCount}/${l.totalCount} present`} variant="success" />
                ) : (
                  <StatusChip label="Not marked" variant="neutral" />
                )}
                <Button variant={l.marked ? "outlined" : "filled"} size="sm" disabled={date > today()} onClick={() => open(l.slotId)}>
                  {l.marked ? "Edit" : "Take attendance"}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
