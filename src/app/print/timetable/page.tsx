"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PrintShell, SchoolHeader, isPrintUuid } from "@/components/exams/PrintShell";
import {
  DAY_NAMES,
  indexTimetable,
  sectionLabel,
  teacherLoad,
  teachingRows,
  ttApi,
  type Slot,
  type TimetableDetail,
} from "@/components/timetable/timetable-api";

/** Class or teacher timetables, one per landscape page. `id=all` prints every class or teacher. */
function TimetablePrintInner() {
  const params = useSearchParams();
  const view = params.get("view") === "teacher" ? "teacher" : "class";
  const id = params.get("id") ?? "all";
  const [data, setData] = useState<TimetableDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const timetableId = params.get("timetableId");
    if (!isPrintUuid(timetableId)) {
      setError("Invalid or missing timetable ID.");
      return;
    }
    ttApi<TimetableDetail>(`/api/tenant/timetable/${encodeURIComponent(timetableId)}`)
      .then(setData)
      .catch((e) => setError((e as Error).message));
  }, [params]);

  const ix = data ? indexTimetable(data) : null;
  const load = data ? teacherLoad(data) : new Map<string, number>();
  const entities = !data
    ? []
    : view === "class"
    ? data.sections
        .filter((s) => id === "all" ? data.slots.some((x) => x.sectionId === s.id) : s.id === id)
        .map((s) => ({ id: s.id, title: `Class ${sectionLabel(s)}`, note: s.classTeacherUserId ? `Class teacher: ${ix!.teacherName.get(s.classTeacherUserId) ?? ""}` : "" }))
    : data.teachers
        .filter((t) => (id === "all" ? (load.get(t.id) ?? 0) > 0 : t.id === id))
        .map((t) => ({ id: t.id, title: t.fullName, note: `${load.get(t.id) ?? 0} ${load.get(t.id) === 1 ? "period" : "periods"} a week` }));

  const slotsFor = (entityId: string, periodId: string, day: number): Slot[] =>
    data!.slots.filter(
      (s) => s.periodId === periodId && s.dayOfWeek === day && (view === "class" ? s.sectionId === entityId : s.teacherUserId === entityId)
    );

  return (
    <PrintShell
      title={`${view === "class" ? "Class" : "Teacher"} timetable${data ? ` · ${data.timetable.name}` : ""}`}
      loading={!data && !error}
      error={error}
      landscape
    >
      {data && ix && (
        <>
          <style>{`
            .print-root table.tt { table-layout: fixed; }
            .print-root td.tt-cell { height: 46px; vertical-align: top; font-size: 11px; word-wrap: break-word; }
            .print-root td.tt-break { background: #f1f1f1; text-align: center; font-style: italic; font-size: 11px; }
          `}</style>
          {entities.length === 0 && <p className="text-sm">Nothing is scheduled yet.</p>}
          {entities.map((e, i) => (
            <div key={e.id} className={i < entities.length - 1 ? "page-break mb-10" : ""}>
              <SchoolHeader school={data.school} subtitle={`${view === "class" ? "Class Timetable" : "Teacher Timetable"} · ${data.timetable.name}`} />
              <div className="flex justify-between items-baseline mb-2">
                <div className="text-lg font-bold">{e.title}</div>
                <div className="text-xs">{e.note}</div>
              </div>
              <table className="tt">
                <thead>
                  <tr>
                    <th style={{ width: "12%" }}>Period</th>
                    {data.timetable.workingDays.map((d) => (
                      <th key={d}>{DAY_NAMES[d]}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {teachingRows(data).map((p) => (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.label}</strong>
                        <div style={{ fontSize: 10 }}>
                          {p.startTime}–{p.endTime}
                        </div>
                      </td>
                      {data.timetable.workingDays.map((d) => {
                        if (!p.days.includes(d)) return <td key={d} className="tt-break">—</td>;
                        if (p.kind === "BREAK") return <td key={d} className="tt-break">{p.label}</td>;
                        const cell = slotsFor(e.id, p.id, d);
                        return (
                          <td key={d} className="tt-cell">
                            {cell.map((s) => (
                              <div key={s.id}>
                                <strong>
                                  {view === "class" ? ix.subjectName.get(s.subjectId) : sectionLabel(ix.section.get(s.sectionId))}
                                </strong>
                                {s.studyGroupId ? ` (${ix.groupName.get(s.studyGroupId)})` : ""}
                                <div style={{ fontSize: 10 }}>
                                  {view === "class"
                                    ? s.teacherUserId
                                      ? ix.teacherName.get(s.teacherUserId)
                                      : ""
                                    : ix.subjectName.get(s.subjectId)}
                                  {s.room ? ` · Room ${s.room}` : ""}
                                </div>
                              </div>
                            ))}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex justify-end mt-10 text-xs">
                <div className="border-t border-black pt-1 w-56 text-center">Principal</div>
              </div>
            </div>
          ))}
        </>
      )}
    </PrintShell>
  );
}

export default function TimetablePrintPage() {
  return (
    <Suspense fallback={null}>
      <TimetablePrintInner />
    </Suspense>
  );
}
