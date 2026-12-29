"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCheck, ChevronLeft, ChevronRight, Save, Search, X } from "lucide-react";
import { Button, Card, CompactSelect, EmptyState, StatusChip } from "@/components/ui/m3";
import { examApi, isAbortError } from "@/components/exams/exam-api";
import { schoolTodayIso } from "@/core/time";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import { QuickRollCallGrid, shiftIsoDate } from "./QuickRollCallGrid";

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
  slot: {
    id: string;
    periodLabel: string;
    startTime: string;
    endTime: string;
    subjectName: string;
    className: string;
    sectionName: string;
    studyGroupName: string | null;
  };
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
  const [search, setSearch] = useState("");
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
      setSearch("");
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
      const res = await examApi<{ count: number; absent: number }>(
        `/api/tenant/attendance/lectures/${sheet.slot.id}`,
        {
          method: "PUT",
          json: {
            date,
            records: sheet.roster.map((r) => ({
              studentId: r.studentId,
              status: marks[r.studentId] ?? "PRESENT",
            })),
          },
        }
      );
      onNotify(
        `${sheet.slot.subjectName} attendance saved: ${res.count - res.absent} present, ${res.absent} absent.`
      );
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
    return [
      { value: "", label: "All sections" },
      ...data.sections.map((s) => ({
        value: s.id,
        label: `${cls.get(s.classId) ?? "Class"}-${s.name}`,
      })),
    ];
  }, [data.classes, data.sections]);

  if (sheet) {
    const absent = Object.values(marks).filter((m) => m === "ABSENT").length;
    const late = Object.values(marks).filter((m) => m === "LATE").length;
    const q = search.trim().toLowerCase();
    const phoneByStudentId = new Map(data.students.map((s) => [s.id, s.guardianPhone || ""]));
    const visibleRoster = sheet.roster
      .filter(
        (r) =>
          !q ||
          `${r.name} ${r.rollNumber} ${phoneByStudentId.get(r.studentId) ?? ""} ${r.admissionNo}`
            .toLowerCase()
            .includes(q)
      )
      .map((r) => ({
        id: r.studentId,
        name: r.name,
        rollNumber: r.rollNumber,
        guardianPhone: phoneByStudentId.get(r.studentId) ?? "",
      }));

    return (
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Button variant="icon" size="sm" aria-label="Back to classes" onClick={() => setSheet(null)}>
              <ChevronLeft className="w-5 h-5" />
            </Button>
            <div className="min-w-0">
              <h3 className="text-base font-semibold truncate">
                {sheet.slot.subjectName} · {sheet.slot.className}-{sheet.slot.sectionName}
                {sheet.slot.studyGroupName ? ` (${sheet.slot.studyGroupName})` : ""}
              </h3>
              <p className="text-xs text-md-on-surface-variant truncate">
                {sheet.slot.periodLabel}, {sheet.slot.startTime}–{sheet.slot.endTime} · {date}
                {sheet.marked ? " · already marked, saving updates it" : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="h-9 px-3 rounded-full bg-md-surface-container-low border border-md-outline-variant/60 flex items-center gap-1.5 w-full sm:w-48 min-w-0">
              <Search className="w-3.5 h-3.5 text-md-on-surface-variant shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search…"
                className="w-full min-w-0 bg-transparent text-xs outline-none text-md-on-surface"
              />
              {search && (
                <button type="button" aria-label="Clear search" onClick={() => setSearch("")} className="cursor-pointer">
                  <X className="w-3 h-3 text-md-on-surface-variant" />
                </button>
              )}
            </div>
            <StatusChip
              label={`${sheet.roster.length - absent} present · ${absent} absent${late ? ` · ${late} late` : ""}`}
              variant={absent ? "warning" : "success"}
            />
            <Button
              variant="tonal"
              size="sm"
              icon={<CheckCheck className="w-4 h-4" />}
              onClick={() =>
                setMarks(
                  Object.fromEntries(sheet.roster.map((r) => [r.studentId, "PRESENT" as Status]))
                )
              }
            >
              All present
            </Button>
            <Button
              variant="filled"
              size="sm"
              icon={<Save className="w-4 h-4" />}
              disabled={saving || sheet.roster.length === 0 || date > today()}
              onClick={save}
            >
              {saving ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>

        {sheet.roster.length === 0 ? (
          <EmptyState
            title="No students in this class"
            subtitle="Students enrolled in this section (and study group) will appear here."
          />
        ) : (
          <QuickRollCallGrid
            students={visibleRoster}
            marks={marks}
            disabled={date > today()}
            onChange={(id, next) => setMarks((prev) => ({ ...prev, [id]: next }))}
          />
        )}
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center h-9 rounded-full bg-md-surface-container-low border border-md-outline-variant/60 px-1 gap-0.5 shrink-0">
              <button
                type="button"
                aria-label="Previous day"
                onClick={() => setDate((d) => shiftIsoDate(d, -1))}
                className="w-7 h-7 rounded-full hover:bg-md-surface-container-high flex items-center justify-center text-md-on-surface-variant cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <input
                type="date"
                aria-label="Lecture date"
                max={today()}
                value={date}
                onChange={(e) => e.target.value && setDate(e.target.value)}
                className="bg-transparent text-xs font-mono font-medium text-md-on-surface outline-none px-1 cursor-pointer"
              />
              <button
                type="button"
                aria-label="Next day"
                disabled={date >= today()}
                onClick={() => setDate((d) => shiftIsoDate(d, 1))}
                className="w-7 h-7 rounded-full hover:bg-md-surface-container-high flex items-center justify-center text-md-on-surface-variant cursor-pointer disabled:opacity-35"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              {date !== today() && (
                <button
                  type="button"
                  onClick={() => setDate(today())}
                  className="px-2 h-6 rounded-full bg-md-primary-container text-md-on-primary-container text-[11px] font-semibold cursor-pointer"
                >
                  Today
                </button>
              )}
            </div>
            {!isTeacher && (
              <CompactSelect
                value={sectionId}
                onChange={setSectionId}
                prefixLabel="Section"
                options={sectionOptions}
              />
            )}
          </div>
          {list && (
            <StatusChip
              label={`${list.dayName} · ${list.lectures.length} ${list.lectures.length === 1 ? "period" : "periods"}`}
              variant="primary"
            />
          )}
        </div>
      </Card>

      {loading && list === null ? (
        <Card>
          <p className="text-sm text-md-on-surface-variant">Loading scheduled periods…</p>
        </Card>
      ) : loadError && list === null ? (
        <Card className="space-y-2.5">
          <p className="text-sm font-medium text-md-error" role="alert">
            {loadError}
          </p>
          <Button variant="tonal" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </Card>
      ) : !list || list.lectures.length === 0 ? (
        <Card>
          <EmptyState
            title={isTeacher ? "You have no classes on this day" : "No classes on this day"}
            subtitle="Subject-wise attendance follows the active timetable. Set it up under Timetable."
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {list.lectures.map((l) => (
            <Card key={l.slotId} className="flex flex-col justify-between gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-mono font-semibold text-md-primary">
                    {l.periodLabel} · {l.startTime}–{l.endTime}
                  </div>
                  <div className="text-sm font-bold text-md-on-surface truncate mt-0.5">
                    {l.subjectName}
                    {l.studyGroupName ? ` (${l.studyGroupName})` : ""}
                  </div>
                  <div className="text-xs text-md-on-surface-variant truncate">
                    {l.className}-{l.sectionName}
                    {!isTeacher && l.teacherName ? ` · ${l.teacherName}` : ""}
                    {l.room ? ` · Room ${l.room}` : ""}
                  </div>
                </div>
                <StatusChip
                  label={l.marked ? `${l.presentCount}/${l.totalCount} P` : "Pending"}
                  variant={l.marked ? "success" : "neutral"}
                />
              </div>
              <div className="flex justify-end">
                <Button
                  variant={l.marked ? "outlined" : "filled"}
                  size="sm"
                  className="w-full sm:w-auto"
                  disabled={date > today() || openingSlotId === l.slotId}
                  onClick={() => open(l.slotId)}
                >
                  {openingSlotId === l.slotId
                    ? "Opening…"
                    : l.marked
                    ? "Edit Roll Call"
                    : "Take Attendance"}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
