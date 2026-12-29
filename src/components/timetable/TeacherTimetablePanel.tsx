"use client";

import React, { useMemo } from "react";
import { ClipboardCopy, Printer } from "lucide-react";
import { Button, Card, CompactSelect, EmptyState, StatusChip } from "@/components/ui/m3";
import TimetableGrid from "./TimetableGrid";
import {
  sectionLabel,
  teacherLoad,
  teacherTimetableText,
  type TimetableDetail,
  type TimetableIndex,
} from "./timetable-api";

export default function TeacherTimetablePanel({
  detail,
  ix,
  teacherId,
  onSelectTeacher,
  showWorkload,
  onNotify,
}: {
  detail: TimetableDetail;
  ix: TimetableIndex;
  teacherId: string;
  onSelectTeacher: (id: string) => void;
  showWorkload: boolean;
  onNotify: (msg: string) => void;
}) {
  const load = useMemo(() => teacherLoad(detail), [detail]);
  const mine = detail.slots.filter((s) => s.teacherUserId === teacherId);
  const classTeacherOf = detail.sections.filter((s) => s.classTeacherUserId === teacherId);
  const printUrl = (id: string) => `/print/timetable?timetableId=${detail.timetable.id}&view=teacher&id=${id}`;

  // Periods with no teacher, so the principal can spot gaps.
  const unassigned = detail.slots.filter((s) => !s.teacherUserId).length;

  async function copyText() {
    try {
      await navigator.clipboard.writeText(teacherTimetableText(detail, ix, teacherId));
      onNotify("Timetable copied. Paste it into WhatsApp or SMS.");
    } catch {
      onNotify("Couldn't copy to the clipboard in this browser.");
    }
  }

  if (detail.teachers.length === 0) {
    return <EmptyState title="No teachers yet" subtitle="Onboard teachers with login access under Staff & HR → HR Directory first." />;
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_300px] gap-5 items-start">
      <Card className="space-y-4 min-w-0">
        <div className="flex flex-wrap items-center gap-3 justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <CompactSelect
              value={teacherId}
              onChange={onSelectTeacher}
              prefixLabel="Teacher"
              options={detail.teachers.map((t) => ({ value: t.id, label: t.fullName }))}
            />
            <StatusChip label={`${mine.length} ${mine.length === 1 ? "period" : "periods"} a week`} variant="primary" />
            {classTeacherOf.length > 0 && (
              <span className="text-xs text-md-on-surface-variant">
                Class teacher of <strong className="text-md-on-surface">{classTeacherOf.map(sectionLabel).join(", ")}</strong>
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="tonal" size="sm" icon={<ClipboardCopy className="w-4 h-4" />} onClick={copyText} disabled={mine.length === 0}>
              Copy for WhatsApp
            </Button>
            <Button variant="outlined" size="sm" icon={<Printer className="w-4 h-4" />} onClick={() => window.open(printUrl(teacherId), "_blank", "noopener,noreferrer")}>
              Print
            </Button>
            {showWorkload && (
              <Button variant="outlined" size="sm" icon={<Printer className="w-4 h-4" />} onClick={() => window.open(printUrl("all"), "_blank", "noopener,noreferrer")}>
                Print all teachers
              </Button>
            )}
          </div>
        </div>
        <TimetableGrid
          detail={detail}
          isCellEmpty={(p, d) => !mine.some((s) => s.periodId === p.id && s.dayOfWeek === d)}
          renderCell={(p, d) => {
            const s = mine.find((x) => x.periodId === p.id && x.dayOfWeek === d);
            if (!s) return <span className="text-md-on-surface-variant/70">Free</span>;
            return (
              <div className="leading-tight">
                <div className="font-semibold">
                  {sectionLabel(ix.section.get(s.sectionId))}
                  {s.studyGroupId && <span className="font-normal"> · {ix.groupName.get(s.studyGroupId)}</span>}
                </div>
                <div className="text-[11px] opacity-80">
                  {ix.subjectName.get(s.subjectId)}
                  {s.room ? ` · ${s.room}` : ""}
                </div>
              </div>
            );
          }}
        />
      </Card>

      {showWorkload && (
        <Card className="space-y-3">
          <div>
            <h3 className="text-base font-semibold">Teaching load</h3>
            <p className="text-xs text-md-on-surface-variant">Periods per week in this timetable.</p>
          </div>
          <ul className="divide-y divide-md-divider/60">
            {[...detail.teachers]
              .sort((a, b) => (load.get(b.id) ?? 0) - (load.get(a.id) ?? 0) || a.fullName.localeCompare(b.fullName))
              .map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => onSelectTeacher(t.id)}
                    className={`w-full flex items-center justify-between gap-2 py-2 px-2 rounded-lg text-left text-sm hover:bg-md-surface-container-high ${
                      t.id === teacherId ? "bg-md-secondary-container/60" : ""
                    }`}
                  >
                    <span className="truncate">{t.fullName}</span>
                    <span className={`font-mono text-xs ${load.get(t.id) ? "text-md-on-surface" : "text-md-on-surface-variant"}`}>
                      {load.get(t.id) ?? 0}
                    </span>
                  </button>
                </li>
              ))}
          </ul>
          {unassigned > 0 && (
            <p className="text-xs text-md-error">
              {unassigned} scheduled {unassigned === 1 ? "class has" : "classes have"} no teacher yet.
            </p>
          )}
        </Card>
      )}
    </div>
  );
}
