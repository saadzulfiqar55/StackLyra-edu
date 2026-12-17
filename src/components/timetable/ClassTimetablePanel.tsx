"use client";

import React, { useMemo, useState } from "react";
import { CopyPlus, Eraser, Printer } from "lucide-react";
import { Button, Card, CompactSelect, ConfirmDialog, EmptyState, M3Select, StatusChip } from "@/components/ui/m3";
import TimetableGrid from "./TimetableGrid";
import {
  DAY_NAMES,
  DAY_SHORT,
  inputClass,
  sectionLabel,
  ttApi,
  type Period,
  type Slot,
  type TimetableDetail,
  type TimetableIndex,
} from "./timetable-api";

export default function ClassTimetablePanel({
  detail,
  ix,
  canManage,
  sectionId,
  onSelectSection,
  onChanged,
  onNotify,
}: {
  detail: TimetableDetail;
  ix: TimetableIndex;
  canManage: boolean;
  sectionId: string;
  onSelectSection: (id: string) => void;
  onChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [editing, setEditing] = useState<{ period: Period; day: number } | null>(null);
  const [copyOpen, setCopyOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);

  const section = ix.section.get(sectionId);
  const sectionSlots = useMemo(() => detail.slots.filter((s) => s.sectionId === sectionId), [detail.slots, sectionId]);
  const cellSlots = (periodId: string, day: number) =>
    sectionSlots.filter((s) => s.periodId === periodId && s.dayOfWeek === day);

  const teachingCells = detail.periods
    .filter((p) => p.kind === "PERIOD")
    .reduce((n, p) => n + p.days.filter((d) => detail.timetable.workingDays.includes(d)).length, 0);
  const filledCells = new Set(sectionSlots.map((s) => `${s.periodId}|${s.dayOfWeek}`)).size;

  const printUrl = (id: string) => `/print/timetable?timetableId=${detail.timetable.id}&view=class&id=${id}`;

  async function clearSection() {
    setBusy(true);
    try {
      const res = await ttApi<{ removed: number }>(`/api/tenant/timetable/${detail.timetable.id}/clear-section`, {
        method: "POST",
        json: { sectionId },
      });
      onNotify(`Removed ${res.removed} classes from ${sectionLabel(section)}.`);
      setConfirmClear(false);
      await onChanged();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (detail.sections.length === 0) {
    return <EmptyState title="No sections yet" subtitle="Create classes and sections under Students & SIS first." />;
  }

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <CompactSelect
            value={sectionId}
            onChange={onSelectSection}
            prefixLabel="Section"
            options={detail.sections.map((s) => ({ value: s.id, label: sectionLabel(s) }))}
          />
          {section && (
            <StatusChip
              label={`${filledCells} of ${teachingCells} periods filled`}
              variant={filledCells === teachingCells && teachingCells > 0 ? "success" : "primary"}
            />
          )}
          {section?.classTeacherUserId && (
            <span className="text-xs text-md-on-surface-variant">
              Class teacher: <strong className="text-md-on-surface">{ix.teacherName.get(section.classTeacherUserId) ?? "—"}</strong>
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && (
            <>
              <Button variant="tonal" size="sm" icon={<CopyPlus className="w-4 h-4" />} onClick={() => setCopyOpen(true)} disabled={sectionSlots.length === 0}>
                Copy a day
              </Button>
              <Button variant="text" size="sm" icon={<Eraser className="w-4 h-4" />} onClick={() => setConfirmClear(true)} disabled={sectionSlots.length === 0}>
                Clear
              </Button>
            </>
          )}
          <Button variant="outlined" size="sm" icon={<Printer className="w-4 h-4" />} onClick={() => window.open(printUrl(sectionId), "_blank", "noopener,noreferrer")}>
            Print
          </Button>
          <Button variant="outlined" size="sm" icon={<Printer className="w-4 h-4" />} onClick={() => window.open(printUrl("all"), "_blank", "noopener,noreferrer")}>
            Print all classes
          </Button>
        </div>
      </div>

      {canManage && (
        <p className="text-xs text-md-on-surface-variant">
          Click a period to set the subject, teacher and room. A teacher or room can&apos;t be booked twice in the same period.
        </p>
      )}

      <TimetableGrid
        detail={detail}
        isCellEmpty={(p, d) => cellSlots(p.id, d).length === 0}
        onCellClick={canManage ? (period, day) => setEditing({ period, day }) : undefined}
        renderCell={(p, d) => {
          const entries = cellSlots(p.id, d);
          if (entries.length === 0) return canManage ? <span className="text-md-on-surface-variant/70">+ Add</span> : null;
          return (
            <div className="space-y-1">
              {entries.map((s) => (
                <div key={s.id} className="leading-tight">
                  <div className="font-semibold">
                    {ix.subjectName.get(s.subjectId)}
                    {s.studyGroupId && <span className="font-normal"> · {ix.groupName.get(s.studyGroupId)}</span>}
                  </div>
                  <div className="text-[11px] opacity-80">
                    {s.teacherUserId ? ix.teacherName.get(s.teacherUserId) : <em>No teacher</em>}
                    {s.room ? ` · ${s.room}` : ""}
                  </div>
                </div>
              ))}
            </div>
          );
        }}
      />

      {editing && section && (
        <SlotDialog
          detail={detail}
          ix={ix}
          sectionId={sectionId}
          period={editing.period}
          day={editing.day}
          existing={cellSlots(editing.period.id, editing.day)}
          onClose={() => setEditing(null)}
          onSaved={async (msg) => {
            setEditing(null);
            onNotify(msg);
            await onChanged();
          }}
        />
      )}
      {copyOpen && section && (
        <CopyDayDialog
          detail={detail}
          sectionId={sectionId}
          sectionName={sectionLabel(section)}
          daysWithClasses={new Set(sectionSlots.map((s) => s.dayOfWeek))}
          onClose={() => setCopyOpen(false)}
          onDone={async (msg) => {
            setCopyOpen(false);
            onNotify(msg);
            await onChanged();
          }}
        />
      )}
      <ConfirmDialog
        open={confirmClear}
        danger
        busy={busy}
        title={`Clear ${sectionLabel(section)}?`}
        description={`All ${sectionSlots.length} classes of this section will be removed from "${detail.timetable.name}". Other sections are not affected.`}
        confirmLabel="Clear section"
        onConfirm={clearSection}
        onCancel={() => setConfirmClear(false)}
      />
    </Card>
  );
}

function SlotDialog({
  detail,
  ix,
  sectionId,
  period,
  day,
  existing,
  onClose,
  onSaved,
}: {
  detail: TimetableDetail;
  ix: TimetableIndex;
  sectionId: string;
  period: Period;
  day: number;
  existing: Slot[];
  onClose: () => void;
  onSaved: (msg: string) => Promise<void>;
}) {
  const section = ix.section.get(sectionId)!;
  const groups = detail.studyGroups.filter((g) => g.classId === section.classId);
  const [groupId, setGroupId] = useState(existing[0]?.studyGroupId ?? "");
  const current = existing.find((s) => (s.studyGroupId ?? "") === groupId) ?? null;
  const [form, setForm] = useState({
    subjectId: current?.subjectId ?? "",
    teacherUserId: current?.teacherUserId ?? "",
    room: current?.room ?? "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function pickGroup(g: string) {
    setGroupId(g);
    const s = existing.find((x) => (x.studyGroupId ?? "") === g);
    setForm({ subjectId: s?.subjectId ?? "", teacherUserId: s?.teacherUserId ?? "", room: s?.room ?? "" });
    setError("");
  }

  // Subjects taught in this class (and group) first, with their usual teacher.
  const classSubjectRows = detail.classSubjects.filter(
    (cs) => cs.classId === section.classId && (!cs.studyGroupId || cs.studyGroupId === groupId)
  );
  const classSubjectIds = new Set(classSubjectRows.map((cs) => cs.subjectId));
  const subjectOptions = [
    { value: "", label: "Choose a subject…" },
    ...detail.subjects.filter((s) => classSubjectIds.has(s.id)).map((s) => ({ value: s.id, label: s.name })),
    ...detail.subjects.filter((s) => !classSubjectIds.has(s.id)).map((s) => ({ value: s.id, label: `${s.name} (not in class subjects)` })),
  ];

  function pickSubject(subjectId: string) {
    const usual = classSubjectRows.find((cs) => cs.subjectId === subjectId && cs.studyGroupId === (groupId || null))
      ?? classSubjectRows.find((cs) => cs.subjectId === subjectId);
    setForm((f) => ({ ...f, subjectId, teacherUserId: f.teacherUserId || usual?.teacherUserId || "" }));
    setError("");
  }

  // Who and what is already booked in this period on this day, elsewhere in the school.
  const elsewhere = detail.slots.filter(
    (s) => s.periodId === period.id && s.dayOfWeek === day && s.id !== current?.id
  );
  const busyTeacher = new Map(elsewhere.filter((s) => s.teacherUserId).map((s) => [s.teacherUserId!, s]));
  const teacherOptions = [
    { value: "", label: "No teacher yet" },
    ...detail.teachers.map((t) => {
      const b = busyTeacher.get(t.id);
      return { value: t.id, label: b ? `${t.fullName} — busy with ${sectionLabel(ix.section.get(b.sectionId))}` : t.fullName };
    }),
  ];
  const teacherClash = form.teacherUserId ? busyTeacher.get(form.teacherUserId) : undefined;
  const roomClash = form.room.trim()
    ? elsewhere.find((s) => s.room.toLowerCase() === form.room.trim().toLowerCase())
    : undefined;

  async function save() {
    if (!form.subjectId) {
      setError("Choose a subject.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await ttApi(`/api/tenant/timetable/${detail.timetable.id}/slots`, {
        method: "PUT",
        json: {
          periodId: period.id,
          dayOfWeek: day,
          sectionId,
          studyGroupId: groupId || null,
          subjectId: form.subjectId,
          teacherUserId: form.teacherUserId || null,
          room: form.room.trim(),
        },
      });
      await onSaved(`${ix.subjectName.get(form.subjectId)} set for ${sectionLabel(section)}, ${period.label} on ${DAY_NAMES[day]}.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!current) return;
    setBusy(true);
    try {
      await ttApi(`/api/tenant/timetable/slots/${current.id}`, { method: "DELETE" });
      await onSaved(`Removed ${ix.subjectName.get(current.subjectId)} from ${period.label} on ${DAY_NAMES[day]}.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] md-anim-fade flex items-center justify-center p-4" role="dialog" aria-modal="true" onClick={() => !busy && onClose()}>
      <div className="w-full max-w-md" onClick={(e) => e.stopPropagation()}>
      <Card className="w-full max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog">
        <div>
          <h3 className="text-base font-semibold">
            {sectionLabel(section)} · {DAY_NAMES[day]}
          </h3>
          <p className="text-xs text-md-on-surface-variant">
            {period.label}, {period.startTime}–{period.endTime}
          </p>
        </div>
        <div className="space-y-3">
          {groups.length > 0 && (
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">For</span>
              <M3Select
                ariaLabel="Whole section or study group"
                value={groupId}
                onChange={pickGroup}
                options={[{ value: "", label: "Whole section" }, ...groups.map((g) => ({ value: g.id, label: `${g.name} group only` }))]}
              />
            </label>
          )}
          <label className="block text-xs space-y-1">
            <span className="text-md-on-surface-variant">Subject</span>
            <M3Select ariaLabel="Subject" value={form.subjectId} onChange={pickSubject} options={subjectOptions} />
          </label>
          <label className="block text-xs space-y-1">
            <span className="text-md-on-surface-variant">Teacher</span>
            <M3Select
              ariaLabel="Teacher"
              value={form.teacherUserId}
              onChange={(v) => {
                setForm({ ...form, teacherUserId: v });
                setError("");
              }}
              options={teacherOptions}
            />
            {teacherClash && (
              <span className="text-md-error">
                Already teaching {sectionLabel(ix.section.get(teacherClash.sectionId))} ({ix.subjectName.get(teacherClash.subjectId)}) in this period.
              </span>
            )}
          </label>
          <label className="block text-xs space-y-1">
            <span className="text-md-on-surface-variant">Room (optional)</span>
            <input
              value={form.room}
              maxLength={30}
              placeholder="e.g. 12, Lab 1"
              onChange={(e) => {
                setForm({ ...form, room: e.target.value });
                setError("");
              }}
              className={`${inputClass} w-full`}
            />
            {roomClash && (
              <span className="text-md-error">Room {roomClash.room} is used by {sectionLabel(ix.section.get(roomClash.sectionId))} in this period.</span>
            )}
          </label>
          {subjectOptions.length === 1 && (
            <p className="text-xs text-md-on-surface-variant">No subjects yet. Add them under Exams &amp; Results → Setup.</p>
          )}
          {error && <p className="text-sm text-md-error font-medium" role="alert">{error}</p>}
        </div>
        <div className="flex items-center justify-between gap-2">
          <div>
            {current && (
              <Button variant="text" size="sm" disabled={busy} onClick={remove}>
                Remove
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="text" size="sm" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button variant="filled" size="sm" disabled={busy || Boolean(teacherClash) || Boolean(roomClash)} onClick={save}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      </Card>
      </div>
    </div>
  );
}

function CopyDayDialog({
  detail,
  sectionId,
  sectionName,
  daysWithClasses,
  onClose,
  onDone,
}: {
  detail: TimetableDetail;
  sectionId: string;
  sectionName: string;
  daysWithClasses: Set<number>;
  onClose: () => void;
  onDone: (msg: string) => Promise<void>;
}) {
  const days = detail.timetable.workingDays;
  const firstWithClasses = days.find((d) => daysWithClasses.has(d)) ?? days[0];
  const [fromDay, setFromDay] = useState(firstWithClasses);
  const [toDays, setToDays] = useState<number[]>(days.filter((d) => d !== firstWithClasses && !daysWithClasses.has(d)));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ copied: number; skipped: string[] } | null>(null);
  const [error, setError] = useState("");

  const overwriting = toDays.filter((d) => daysWithClasses.has(d));

  async function run() {
    setBusy(true);
    setError("");
    try {
      const res = await ttApi<{ copied: number; skipped: string[] }>(`/api/tenant/timetable/${detail.timetable.id}/copy-day`, {
        method: "POST",
        json: { sectionId, fromDay, toDays },
      });
      if (res.skipped.length) setResult(res);
      else await onDone(`Copied ${DAY_NAMES[fromDay]} to ${toDays.map((d) => DAY_SHORT[d]).join(", ")} (${res.copied} classes).`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] md-anim-fade flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <Card className="w-full max-w-md max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog">
        <div>
          <h3 className="text-base font-semibold">Copy a day · {sectionName}</h3>
          <p className="text-xs text-md-on-surface-variant">Repeat one day&apos;s classes on other days. Classes that would double-book a teacher or room are skipped.</p>
        </div>
        {result ? (
          <div className="space-y-3">
            <p className="text-sm">
              Copied <strong>{result.copied}</strong> classes. <strong>{result.skipped.length}</strong> skipped:
            </p>
            <ul className="text-xs space-y-1 max-h-48 overflow-y-auto list-disc pl-5 text-md-on-surface-variant">
              {result.skipped.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
            <div className="flex justify-end">
              <Button variant="filled" size="sm" onClick={() => onDone(`Copied ${result.copied} classes; ${result.skipped.length} skipped because of clashes.`)}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Copy from</span>
              <M3Select
                ariaLabel="Copy from day"
                value={String(fromDay)}
                onChange={(v) => {
                  const d = Number(v);
                  setFromDay(d);
                  setToDays((t) => t.filter((x) => x !== d));
                }}
                options={days.map((d) => ({ value: String(d), label: `${DAY_NAMES[d]}${daysWithClasses.has(d) ? "" : " (empty)"}` }))}
              />
            </label>
            <div className="text-xs space-y-1.5">
              <span className="text-md-on-surface-variant">To</span>
              <div className="flex flex-wrap gap-2">
                {days
                  .filter((d) => d !== fromDay)
                  .map((d) => {
                    const on = toDays.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setToDays(on ? toDays.filter((x) => x !== d) : [...toDays, d].sort())}
                        className={`px-3 py-1.5 rounded-full border text-xs font-medium ${
                          on ? "bg-md-secondary-container border-transparent text-md-on-secondary-container" : "border-md-outline-variant text-md-on-surface-variant"
                        }`}
                      >
                        {DAY_SHORT[d]}
                      </button>
                    );
                  })}
              </div>
            </div>
            {overwriting.length > 0 && (
              <p className="text-xs text-md-error">
                {overwriting.map((d) => DAY_NAMES[d]).join(", ")} already {overwriting.length === 1 ? "has" : "have"} classes; they will be replaced.
              </p>
            )}
            {error && <p className="text-sm text-md-error font-medium" role="alert">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="text" size="sm" disabled={busy} onClick={onClose}>
                Cancel
              </Button>
              <Button variant="filled" size="sm" disabled={busy || toDays.length === 0 || !daysWithClasses.has(fromDay)} onClick={run}>
                {busy ? "Copying…" : "Copy"}
              </Button>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
