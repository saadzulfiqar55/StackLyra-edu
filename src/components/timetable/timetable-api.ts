"use client";

export { examApi as ttApi, inputClass } from "@/components/exams/exam-api";

export const DAY_SHORT = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const DAY_NAMES = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];

export interface TimetableSummary {
  id: string;
  name: string;
  workingDays: number[];
  effectiveFrom: string | null;
  isActive: boolean;
  slotCount: number;
}

export interface Period {
  id: string;
  label: string;
  kind: "PERIOD" | "BREAK";
  startTime: string;
  endTime: string;
  days: number[];
  sortOrder: number;
}

export interface Slot {
  id: string;
  periodId: string;
  dayOfWeek: number;
  sectionId: string;
  studyGroupId: string | null;
  subjectId: string;
  teacherUserId: string | null;
  room: string;
}

export interface TtSection {
  id: string;
  name: string;
  classId: string;
  className: string;
  classOrder: number;
  classTeacherUserId: string | null;
}

export interface TimetableDetail {
  school: { name: string; address: string; phone: string };
  timetable: { id: string; name: string; workingDays: number[]; effectiveFrom: string | null; isActive: boolean };
  periods: Period[];
  slots: Slot[];
  sections: TtSection[];
  subjects: Array<{ id: string; name: string; code: string }>;
  studyGroups: Array<{ id: string; classId: string; name: string }>;
  teachers: Array<{ id: string; fullName: string; role: string }>;
  classSubjects: Array<{ classId: string; subjectId: string; studyGroupId: string | null; teacherUserId: string | null }>;
}

/** Lookup maps built once per loaded timetable. */
export function indexTimetable(d: TimetableDetail) {
  return {
    subjectName: new Map(d.subjects.map((s) => [s.id, s.name])),
    teacherName: new Map(d.teachers.map((t) => [t.id, t.fullName])),
    section: new Map(d.sections.map((s) => [s.id, s])),
    groupName: new Map(d.studyGroups.map((g) => [g.id, g.name])),
  };
}
export type TimetableIndex = ReturnType<typeof indexTimetable>;

export const sectionLabel = (s: { className: string; name: string } | undefined) => (s ? `${s.className}-${s.name}` : "—");

/** Periods that run on at least one working day, in time order. */
export const teachingRows = (d: TimetableDetail) =>
  [...d.periods].sort((a, b) => a.startTime.localeCompare(b.startTime));

/** Teaching periods per week for each teacher. */
export function teacherLoad(d: TimetableDetail) {
  const load = new Map<string, number>();
  for (const s of d.slots) if (s.teacherUserId) load.set(s.teacherUserId, (load.get(s.teacherUserId) ?? 0) + 1);
  return load;
}

/** Plain-text timetable for one teacher, ready to paste into WhatsApp. */
export function teacherTimetableText(d: TimetableDetail, ix: TimetableIndex, teacherId: string) {
  const lines = [`*${ix.teacherName.get(teacherId) ?? "Teacher"}* · ${d.timetable.name}`];
  const periods = teachingRows(d);
  for (const day of d.timetable.workingDays) {
    const todays = d.slots
      .filter((s) => s.teacherUserId === teacherId && s.dayOfWeek === day)
      .map((s) => ({ s, p: periods.find((p) => p.id === s.periodId)! }))
      .filter((x) => x.p)
      .sort((a, b) => a.p.startTime.localeCompare(b.p.startTime));
    lines.push("", `*${DAY_NAMES[day]}*`);
    if (todays.length === 0) lines.push("No classes");
    for (const { s, p } of todays) {
      const group = s.studyGroupId ? ` (${ix.groupName.get(s.studyGroupId)})` : "";
      lines.push(
        `${p.startTime}–${p.endTime} ${p.label}: ${sectionLabel(ix.section.get(s.sectionId))}${group} · ${ix.subjectName.get(s.subjectId) ?? ""}${s.room ? ` · Room ${s.room}` : ""}`
      );
    }
  }
  return lines.join("\n");
}
