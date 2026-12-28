"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Plus, Save, Trash2, X } from "lucide-react";
import { Button, Card, M3Select, StatusChip } from "@/components/ui/m3";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import { formatStudentName } from "@/lib/student-name";
import { examApi, inputClass, type AcademicsOverview, type GradeBand } from "./exam-api";

export default function SetupPanel({
  data,
  overview,
  onChanged,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  overview: AcademicsOverview;
  onChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  return (
    <div className="space-y-6">
      <SubjectsCard overview={overview} onChanged={onChanged} onNotify={onNotify} />
      <ClassSubjectsCard data={data} overview={overview} onChanged={onChanged} onNotify={onNotify} />
      {overview.studyGroups.length > 0 && (
        <StudyGroupStudentsCard data={data} overview={overview} onChanged={onChanged} onNotify={onNotify} />
      )}
      <GradingCard overview={overview} onChanged={onChanged} onNotify={onNotify} />
    </div>
  );
}

// ------------------------------------------------------------------ subjects
function SubjectsCard({
  overview,
  onChanged,
  onNotify,
}: {
  overview: AcademicsOverview;
  onChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [names, setNames] = useState("");
  const [busy, setBusy] = useState(false);
  const missingCommon = overview.commonSubjects.filter(
    (c) => !overview.subjects.some((s) => s.name.toLowerCase() === c.toLowerCase())
  );

  async function add(list: string[]) {
    if (list.length === 0) return;
    setBusy(true);
    try {
      const res = await examApi<{ created: unknown[]; skipped: number }>("/api/tenant/academics/subjects", {
        method: "POST",
        json: { names: list },
      });
      onNotify(`Added ${res.created.length} subject(s)${res.skipped ? `, ${res.skipped} already existed` : ""}.`);
      setNames("");
      await onChanged();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string, name: string) {
    if (busy || !window.confirm(`Delete the subject "${name}"?`)) return;
    setBusy(true);
    try {
      await examApi(`/api/tenant/academics/subjects/${id}`, { method: "DELETE" });
      onNotify(`Deleted "${name}".`);
      await onChanged();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-4">
      <div>
        <h3 className="text-base font-semibold">Subjects</h3>
        <p className="text-xs text-md-on-surface-variant">
          The school-wide subject list. Assign them to classes below.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {overview.subjects.length === 0 && (
          <span className="text-sm text-md-on-surface-variant">No subjects yet.</span>
        )}
        {overview.subjects.map((s) => (
          <span
            key={s.id}
            className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full bg-md-surface-container-low border border-md-outline-variant/60 text-sm"
          >
            {s.name}
            <button
              type="button"
              aria-label={`Delete ${s.name}`}
              onClick={() => remove(s.id, s.name)}
              className="p-0.5 rounded-full hover:bg-md-error-container hover:text-md-error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </span>
        ))}
      </div>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add(names.split(",").map((n) => n.trim()).filter(Boolean));
        }}
      >
        <input
          className={`${inputClass} flex-1 min-w-[220px]`}
          placeholder="Add subjects, separated by commas (e.g. Drawing, Ethics)"
          value={names}
          onChange={(e) => setNames(e.target.value)}
          aria-label="New subject names"
        />
        <Button type="submit" variant="tonal" size="sm" disabled={busy || !names.trim()} icon={<Plus className="w-4 h-4" />}>
          Add
        </Button>
        {missingCommon.length > 0 && (
          <Button type="button" variant="outlined" size="sm" disabled={busy} onClick={() => add(missingCommon)}>
            Add common subjects ({missingCommon.length})
          </Button>
        )}
      </form>
    </Card>
  );
}

// ------------------------------------------------------------ class subjects
interface Row {
  subjectId: string;
  include: boolean;
  teacherUserId: string;
  studyGroupId: string;
}

function ClassSubjectsCard({
  data,
  overview,
  onChanged,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  overview: AcademicsOverview;
  onChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [classId, setClassId] = useState(data.classes[0]?.id ?? "");
  const [rows, setRows] = useState<Row[]>([]);
  const [groupName, setGroupName] = useState("");
  const [busy, setBusy] = useState(false);
  const groups = useMemo(
    () => overview.studyGroups.filter((g) => g.classId === classId),
    [overview.studyGroups, classId]
  );

  useEffect(() => {
    const current = overview.classSubjects.filter((c) => c.classId === classId);
    setRows(
      overview.subjects
        .filter((s) => s.isActive)
        .map((s) => {
          const cs = current.find((c) => c.subjectId === s.id);
          return {
            subjectId: s.id,
            include: Boolean(cs),
            teacherUserId: cs?.teacherUserId ?? "",
            studyGroupId: cs?.studyGroupId ?? "",
          };
        })
    );
  }, [classId, overview]);

  async function save() {
    setBusy(true);
    try {
      const items = rows
        .filter((r) => r.include)
        .map((r) => ({
          subjectId: r.subjectId,
          teacherUserId: r.teacherUserId || null,
          studyGroupId: r.studyGroupId || null,
        }));
      await examApi("/api/tenant/academics/class-subjects", { method: "PUT", json: { classId, items } });
      onNotify(`Saved ${items.length} subject(s) for ${data.classes.find((c) => c.id === classId)?.name}.`);
      await onChanged();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function addGroup() {
    if (busy || !groupName.trim()) return;
    setBusy(true);
    try {
      await examApi("/api/tenant/academics/study-groups", { method: "POST", json: { classId, name: groupName.trim() } });
      setGroupName("");
      onNotify("Study group added.");
      await onChanged();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function addMatricGroups() {
    if (busy || !classId) return;
    const existingLower = new Set(groups.map((g) => g.name.trim().toLowerCase()));
    const missing = ["Biology Science", "Computer Science", "Arts"].filter(
      (name) => !existingLower.has(name.toLowerCase())
    );
    if (missing.length === 0) return;
    setBusy(true);
    try {
      for (const name of missing) {
        await examApi("/api/tenant/academics/study-groups", {
          method: "POST",
          json: { classId, name },
        });
      }
      onNotify(`Added Matric study groups (${missing.join(", ")}).`);
      await onChanged();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function removeGroup(id: string, name: string) {
    if (busy || !window.confirm(`Delete study group "${name}"? Its students move to "no group".`)) return;
    setBusy(true);
    try {
      await examApi(`/api/tenant/academics/study-groups/${id}`, { method: "DELETE" });
      onNotify(`Deleted "${name}".`);
      await onChanged();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (data.classes.length === 0) {
    return (
      <Card>
        <h3 className="text-base font-semibold">Class subjects</h3>
        <p className="text-sm text-md-on-surface-variant mt-1">Add classes on the Students page first.</p>
      </Card>
    );
  }

  const teacherOptions = [
    { value: "", label: "No teacher" },
    ...overview.teachers.map((t) => ({ value: t.id, label: t.fullName })),
  ];
  const groupOptions = [{ value: "", label: "Whole class" }, ...groups.map((g) => ({ value: g.id, label: g.name }))];

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold">Class subjects &amp; teachers</h3>
          <p className="text-xs text-md-on-surface-variant">
            Tick the subjects taught in a class and who teaches each. Teachers can then enter marks for their papers.
          </p>
        </div>
        <div className="w-56">
          <M3Select
            ariaLabel="Class"
            value={classId}
            onChange={setClassId}
            options={data.classes.map((c) => ({ value: c.id, label: c.name }))}
          />
        </div>
      </div>

      <div className="rounded-xl bg-md-surface-container-low p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-md-on-surface-variant">
            Study groups in this class (e.g. Biology Science, Computer Science, Arts)
          </div>
          {["Biology Science", "Computer Science", "Arts"].some(
            (n) => !groups.some((g) => g.name.trim().toLowerCase() === n.toLowerCase())
          ) && (
            <Button variant="tonal" size="sm" onClick={addMatricGroups} disabled={busy}>
              Add Matric Groups
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {groups.map((g) => (
            <span key={g.id} className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full bg-md-surface-container-lowest border border-md-outline-variant/60 text-xs">
              {g.name}
              <button type="button" aria-label={`Delete ${g.name}`} onClick={() => removeGroup(g.id, g.name)} className="p-0.5 rounded-full hover:text-md-error">
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
          <input
            className={`${inputClass} w-40`}
            placeholder="New group name"
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
            aria-label="New study group name"
          />
          <Button variant="text" size="sm" onClick={addGroup} disabled={busy || !groupName.trim()}>
            Add group
          </Button>
        </div>
      </div>

      {overview.subjects.length === 0 ? (
        <p className="text-sm text-md-on-surface-variant">Add subjects above first.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm md-table">
            <thead>
              <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Taught</th>
                <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Subject</th>
                <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Teacher</th>
                <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">For</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-md-divider/60">
              {rows.map((r, i) => {
                const subject = overview.subjects.find((s) => s.id === r.subjectId);
                const update = (patch: Partial<Row>) =>
                  setRows((prev) => prev.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                return (
                  <tr key={r.subjectId} className={r.include ? "" : "opacity-60"}>
                    <td className="py-2 px-3">
                      <input
                        type="checkbox"
                        checked={r.include}
                        onChange={(e) => update({ include: e.target.checked })}
                        aria-label={`Teach ${subject?.name}`}
                        className="w-4 h-4 accent-md-primary"
                      />
                    </td>
                    <td className="py-2 px-3 font-medium">{subject?.name}</td>
                    <td className="py-2 px-3 min-w-[180px]">
                      <M3Select
                        ariaLabel={`Teacher for ${subject?.name}`}
                        value={r.teacherUserId}
                        disabled={!r.include}
                        onChange={(v) => update({ teacherUserId: v })}
                        options={teacherOptions}
                      />
                    </td>
                    <td className="py-2 px-3 min-w-[150px]">
                      <M3Select
                        ariaLabel={`Study group for ${subject?.name}`}
                        value={r.studyGroupId}
                        disabled={!r.include || groups.length === 0}
                        onChange={(v) => update({ studyGroupId: v })}
                        options={groupOptions}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex justify-end">
        <Button variant="filled" size="sm" onClick={save} disabled={busy} icon={<Save className="w-4 h-4" />}>
          {busy ? "Saving…" : "Save class subjects"}
        </Button>
      </div>
    </Card>
  );
}

// ---------------------------------------------------- study group membership
function StudyGroupStudentsCard({
  data,
  overview,
  onChanged,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  overview: AcademicsOverview;
  onChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const classesWithGroups = data.classes.filter((c) => overview.studyGroups.some((g) => g.classId === c.id));
  const [classId, setClassId] = useState(classesWithGroups[0]?.id ?? "");
  const [membership, setMembership] = useState<Record<string, string>>(() =>
    Object.fromEntries(data.students.map((s) => [s.id, s.studyGroupId ?? ""]))
  );
  const [busyId, setBusyId] = useState("");

  useEffect(() => {
    if (classesWithGroups.length > 0 && !classesWithGroups.some((c) => c.id === classId)) {
      setClassId(classesWithGroups[0].id);
    }
  }, [classesWithGroups, classId]);

  useEffect(() => {
    setMembership(Object.fromEntries(data.students.map((s) => [s.id, s.studyGroupId ?? ""])));
  }, [data.students]);

  const groups = overview.studyGroups.filter((g) => g.classId === classId);
  const roster = data.students.filter((s) => s.classId === classId && s.status === "ACTIVE");

  async function setGroup(studentId: string, groupId: string) {
    setBusyId(studentId);
    try {
      await examApi("/api/tenant/academics/study-groups/assign", {
        method: "PUT",
        json: { studyGroupId: groupId || null, studentIds: [studentId] },
      });
      setMembership((prev) => ({ ...prev, [studentId]: groupId }));
      await onChanged();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusyId("");
    }
  }

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold">Students in study groups</h3>
          <p className="text-xs text-md-on-surface-variant">
            Students only sit papers for their own group plus the whole-class papers.
          </p>
        </div>
        <div className="w-56">
          <M3Select
            ariaLabel="Class"
            value={classId}
            onChange={setClassId}
            options={classesWithGroups.map((c) => ({ value: c.id, label: c.name }))}
          />
        </div>
      </div>
      {roster.length === 0 ? (
        <p className="text-sm text-md-on-surface-variant">No active students in this class.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2">
          {roster.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-3 text-sm">
              <span className="truncate">
                <span className="font-mono text-xs text-md-on-surface-variant mr-2">{s.rollNumber}</span>
                {formatStudentName(s.firstName, s.lastName)}
              </span>
              <div className="w-40 shrink-0">
                <M3Select
                  ariaLabel={`Study group for ${formatStudentName(s.firstName, s.lastName)}`}
                  value={membership[s.id] ?? ""}
                  disabled={busyId === s.id}
                  onChange={(v) => setGroup(s.id, v)}
                  options={[{ value: "", label: "No group" }, ...groups.map((g) => ({ value: g.id, label: g.name }))]}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------- grading
function GradingCard({
  overview,
  onChanged,
  onNotify,
}: {
  overview: AcademicsOverview;
  onChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [bands, setBands] = useState<GradeBand[]>(overview.gradeBands);
  const [busy, setBusy] = useState(false);
  useEffect(() => setBands(overview.gradeBands), [overview.gradeBands]);

  async function save() {
    setBusy(true);
    try {
      await examApi("/api/tenant/academics/grading", { method: "PUT", json: { bands } });
      onNotify("Grading scale saved.");
      await onChanged();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const update = (i: number, patch: Partial<GradeBand>) =>
    setBands((prev) => prev.map((b, j) => (j === i ? { ...b, ...patch } : b)));

  return (
    <Card className="space-y-4">
      <div>
        <h3 className="text-base font-semibold">Grading scale</h3>
        <p className="text-xs text-md-on-surface-variant">
          A student gets the highest grade whose minimum percentage they reach. The lowest grade must start at 0%.
        </p>
      </div>
      <div className="space-y-2">
        {bands.map((b, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <input className={`${inputClass} w-20 font-semibold`} value={b.label} aria-label="Grade" onChange={(e) => update(i, { label: e.target.value })} />
            <span className="text-xs text-md-on-surface-variant">from</span>
            <input
              className={`${inputClass} w-20 font-mono`}
              type="number"
              min={0}
              max={100}
              value={b.minPercent}
              aria-label={`Minimum percent for ${b.label}`}
              onChange={(e) => update(i, { minPercent: Number(e.target.value) })}
            />
            <span className="text-xs text-md-on-surface-variant">%</span>
            <input className={`${inputClass} flex-1 min-w-[140px]`} value={b.remark} placeholder="Remark" aria-label={`Remark for ${b.label}`} onChange={(e) => update(i, { remark: e.target.value })} />
            <label className="inline-flex items-center gap-1.5 text-xs">
              <input type="checkbox" checked={b.isFail} onChange={(e) => update(i, { isFail: e.target.checked })} className="accent-md-error" />
              Fail grade
            </label>
            {b.isFail && <StatusChip label="FAIL" variant="error" />}
            <button type="button" aria-label={`Remove ${b.label}`} onClick={() => setBands((prev) => prev.filter((_, j) => j !== i))} className="p-1.5 rounded-lg hover:bg-md-error-container hover:text-md-error">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
      <div className="flex justify-between">
        <Button variant="text" size="sm" icon={<Plus className="w-4 h-4" />} onClick={() => setBands((prev) => [...prev, { label: "", minPercent: 0, remark: "", isFail: false }])}>
          Add grade
        </Button>
        <Button variant="filled" size="sm" onClick={save} disabled={busy} icon={<Save className="w-4 h-4" />}>
          {busy ? "Saving…" : "Save grading scale"}
        </Button>
      </div>
    </Card>
  );
}
