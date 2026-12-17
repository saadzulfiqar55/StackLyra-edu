"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, CheckCircle2, Plus, Trash2 } from "lucide-react";
import { Button, Card, CompactSelect, ConfirmDialog, EmptyState, M3Select, PageHeader, SegmentedButton, StatusChip } from "@/components/ui/m3";
import { hasTenantPermission } from "@/core/auth/permissions";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import BellSchedulePanel from "./BellSchedulePanel";
import ClassTimetablePanel from "./ClassTimetablePanel";
import TeacherTimetablePanel from "./TeacherTimetablePanel";
import { isAbortError } from "@/components/exams/exam-api";
import {
  DAY_NAMES,
  DAY_SHORT,
  indexTimetable,
  inputClass,
  ttApi,
  type TimetableDetail,
  type TimetableSummary,
} from "./timetable-api";

type SubTab = "CLASSES" | "TEACHERS" | "BELLS";

export default function TimetableView({ data, onNotify }: { data: WorkspaceBootstrapData; onNotify: (msg: string) => void }) {
  const canManage = hasTenantPermission(data.actor.role, "timetable:manage");
  const isTeacher = data.actor.role === "TEACHER";

  const [list, setList] = useState<TimetableSummary[] | null>(null);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [timetableId, setTimetableId] = useState("");
  const [detail, setDetail] = useState<TimetableDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [tab, setTab] = useState<SubTab>(isTeacher ? "TEACHERS" : "CLASSES");
  const [sectionId, setSectionId] = useState("");
  const [teacherId, setTeacherId] = useState(isTeacher ? data.actor.id : "");
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const detailAbortRef = React.useRef<AbortController | null>(null);

  const loadList = useCallback(async () => {
    setListLoading(true);
    setListError("");
    try {
      const res = await ttApi<{ timetables: TimetableSummary[] }>("/api/tenant/timetable");
      setList(res.timetables);
      setTimetableId((cur) =>
        cur && res.timetables.some((t) => t.id === cur) ? cur : (res.timetables.find((t) => t.isActive) ?? res.timetables[0])?.id ?? ""
      );
    } catch (e) {
      const msg = (e as Error).message || "Could not load timetables.";
      setListError(msg);
      onNotify(msg);
    } finally {
      setListLoading(false);
    }
  }, [onNotify]);

  const loadDetail = useCallback(async () => {
    detailAbortRef.current?.abort();
    if (!timetableId) {
      setDetail(null);
      setDetailError("");
      setDetailLoading(false);
      return;
    }
    const ctrl = new AbortController();
    detailAbortRef.current = ctrl;
    setDetailLoading(true);
    setDetailError("");
    setDetail(null);
    try {
      const d = await ttApi<TimetableDetail>(`/api/tenant/timetable/${timetableId}`, {
        signal: ctrl.signal,
      });
      setDetail(d);
      setSectionId((cur) => (cur && d.sections.some((s) => s.id === cur) ? cur : d.sections[0]?.id ?? ""));
      setTeacherId((cur) => (cur && d.teachers.some((t) => t.id === cur) ? cur : d.teachers[0]?.id ?? ""));
    } catch (e) {
      if (isAbortError(e)) return;
      const msg = (e as Error).message || "Could not load timetable details.";
      setDetailError(msg);
      onNotify(msg);
    } finally {
      if (!ctrl.signal.aborted) setDetailLoading(false);
    }
  }, [timetableId, onNotify]);

  useEffect(() => {
    void loadList();
  }, [loadList]);
  useEffect(() => {
    void loadDetail();
    return () => detailAbortRef.current?.abort();
  }, [loadDetail]);

  const ix = useMemo(() => (detail ? indexTimetable(detail) : null), [detail]);
  const current = list?.find((t) => t.id === timetableId);
  const reloadAll = async () => {
    await Promise.all([loadDetail(), loadList()]);
  };

  async function activate() {
    setBusy(true);
    try {
      await ttApi(`/api/tenant/timetable/${timetableId}/activate`, { method: "POST" });
      onNotify(`"${current?.name}" is now the active timetable.`);
      await reloadAll();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await ttApi(`/api/tenant/timetable/${timetableId}`, { method: "DELETE" });
      onNotify(`Deleted "${current?.name}".`);
      setConfirmDelete(false);
      setTimetableId("");
      await loadList();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const tabs: Array<{ value: SubTab; label: string }> = [
    { value: "CLASSES", label: "Classes" },
    { value: "TEACHERS", label: isTeacher ? "My timetable" : "Teachers" },
    ...(canManage ? [{ value: "BELLS" as const, label: "Bell schedule" }] : []),
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Timetable"
        subtitle="Class and teacher timetables, bell schedule and teaching load"
        actions={detail ? <SegmentedButton value={tab} onChange={setTab} options={tabs} /> : undefined}
      />

      {listLoading && list === null ? (
        <p className="text-sm text-md-on-surface-variant">Loading…</p>
      ) : listError && list === null ? (
        <Card className="space-y-2.5">
          <p className="text-sm font-medium text-md-error" role="alert">
            {listError}
          </p>
          <Button variant="tonal" size="sm" onClick={() => void loadList()}>
            Retry
          </Button>
        </Card>
      ) : !list || list.length === 0 ? (
        <Card>
          <EmptyState
            title="No timetable yet"
            subtitle={
              canManage
                ? "Create one to set the bell schedule and assign a teacher to each period."
                : "Your Principal hasn't published a timetable yet."
            }
          />
          {canManage && (
            <div className="flex justify-center pt-2">
              <Button variant="filled" icon={<Plus className="w-4 h-4" />} onClick={() => setCreating(true)}>
                Create timetable
              </Button>
            </div>
          )}
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <CompactSelect
              value={timetableId}
              onChange={setTimetableId}
              prefixLabel="Timetable"
              options={list.map((t) => ({ value: t.id, label: `${t.name}${t.isActive ? " (active)" : ""}` }))}
            />
            {current && (
              <StatusChip
                label={current.isActive ? "Active" : "Not active"}
                variant={current.isActive ? "success" : "neutral"}
              />
            )}
            {current?.effectiveFrom && <span className="text-xs text-md-on-surface-variant">From {current.effectiveFrom}</span>}
            {canManage && (
              <div className="flex flex-wrap gap-2 sm:ml-auto">
                {current && !current.isActive && (
                  <Button variant="tonal" size="sm" disabled={busy} icon={<CheckCircle2 className="w-4 h-4" />} onClick={activate}>
                    Make active
                  </Button>
                )}
                <Button variant="outlined" size="sm" icon={<Plus className="w-4 h-4" />} onClick={() => setCreating(true)}>
                  New timetable
                </Button>
                {current && !current.isActive && (
                  <Button variant="text" size="sm" disabled={busy} icon={<Trash2 className="w-4 h-4" />} onClick={() => setConfirmDelete(true)}>
                    Delete
                  </Button>
                )}
              </div>
            )}
          </div>
          {current && !current.isActive && (
            <p className="text-xs text-md-on-surface-variant">
              Teachers&apos; class lists and subject-wise attendance follow the <strong>active</strong> timetable. This one is a draft until you make it active.
            </p>
          )}

          {detailLoading && !detail ? (
            <p className="text-sm text-md-on-surface-variant">Loading…</p>
          ) : detailError && !detail ? (
            <Card className="space-y-2.5">
              <p className="text-sm font-medium text-md-error" role="alert">
                {detailError}
              </p>
              <Button variant="tonal" size="sm" onClick={() => void loadDetail()}>
                Retry
              </Button>
            </Card>
          ) : !detail || !ix ? (
            <p className="text-sm text-md-on-surface-variant">Loading…</p>
          ) : tab === "CLASSES" ? (
            <ClassTimetablePanel
              detail={detail}
              ix={ix}
              canManage={canManage}
              sectionId={sectionId}
              onSelectSection={setSectionId}
              onChanged={reloadAll}
              onNotify={onNotify}
            />
          ) : tab === "TEACHERS" ? (
            <TeacherTimetablePanel
              detail={detail}
              ix={ix}
              teacherId={teacherId}
              onSelectTeacher={setTeacherId}
              showWorkload={canManage}
              onNotify={onNotify}
            />
          ) : (
            <BellSchedulePanel detail={detail} onChanged={reloadAll} onNotify={onNotify} />
          )}
        </>
      )}

      {creating && (
        <CreateTimetableDialog
          existing={list ?? []}
          onClose={() => setCreating(false)}
          onCreated={async (id, msg) => {
            setCreating(false);
            onNotify(msg);
            setTimetableId(id);
            await loadList();
          }}
        />
      )}
      <ConfirmDialog
        open={confirmDelete}
        danger
        busy={busy}
        title={`Delete "${current?.name}"?`}
        description={`Its bell schedule and ${current?.slotCount ?? 0} scheduled classes will be deleted. Attendance already taken is kept.`}
        confirmLabel="Delete timetable"
        onConfirm={remove}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}

function CreateTimetableDialog({
  existing,
  onClose,
  onCreated,
}: {
  existing: TimetableSummary[];
  onClose: () => void;
  onCreated: (id: string, msg: string) => Promise<void>;
}) {
  const [form, setForm] = useState({
    name: existing.length === 0 ? "Main timetable" : "",
    workingDays: [1, 2, 3, 4, 5, 6],
    effectiveFrom: "",
    copyFromId: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function create() {
    if (!form.name.trim()) {
      setError("Give the timetable a name.");
      return;
    }
    if (form.workingDays.length === 0) {
      setError("Choose at least one working day.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await ttApi<{ id: string; name: string; isActive: boolean; copiedSlots: number }>("/api/tenant/timetable", {
        method: "POST",
        json: {
          name: form.name.trim(),
          workingDays: form.workingDays,
          effectiveFrom: form.effectiveFrom || null,
          copyFromId: form.copyFromId || null,
        },
      });
      await onCreated(
        res.id,
        form.copyFromId
          ? `Created "${res.name}" with ${res.copiedSlots} classes copied.`
          : `Created "${res.name}" with a standard 8-period day. Adjust the times under Bell schedule.`
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] md-anim-fade flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <Card className="w-full max-w-md max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog">
        <div className="flex items-center gap-3">
          <CalendarClock className="w-5 h-5 text-md-primary shrink-0" />
          <h3 className="text-base font-semibold">New timetable</h3>
        </div>
        <label className="block text-xs space-y-1">
          <span className="text-md-on-surface-variant">Name</span>
          <input
            autoFocus
            value={form.name}
            maxLength={80}
            placeholder="e.g. Winter timing 2026"
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className={`${inputClass} w-full`}
          />
        </label>
        <label className="block text-xs space-y-1">
          <span className="text-md-on-surface-variant">Start from</span>
          <M3Select
            ariaLabel="Start from"
            value={form.copyFromId}
            onChange={(v) => setForm({ ...form, copyFromId: v })}
            options={[
              { value: "", label: "Standard day: 8 periods of 40 min from 8:00, break after period 4" },
              ...existing.map((t) => ({ value: t.id, label: `Copy of ${t.name} (${t.slotCount} classes)` })),
            ]}
          />
        </label>
        <div className="text-xs space-y-1.5">
          <span className="text-md-on-surface-variant">Working days</span>
          <div className="flex flex-wrap gap-1.5">
            {[1, 2, 3, 4, 5, 6, 7].map((d) => {
              const on = form.workingDays.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  aria-label={DAY_NAMES[d]}
                  onClick={() =>
                    setForm({ ...form, workingDays: on ? form.workingDays.filter((x) => x !== d) : [...form.workingDays, d].sort((a, b) => a - b) })
                  }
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
        <label className="block text-xs space-y-1">
          <span className="text-md-on-surface-variant">Effective from (optional)</span>
          <input type="date" value={form.effectiveFrom} onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })} className={`${inputClass} w-full`} />
        </label>
        {existing.length > 0 && (
          <p className="text-xs text-md-on-surface-variant">The new timetable starts as a draft. Make it active when it&apos;s ready.</p>
        )}
        {error && <p className="text-sm text-md-error font-medium" role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="text" size="sm" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="filled" size="sm" disabled={busy} onClick={create}>
            {busy ? "Creating…" : "Create"}
          </Button>
        </div>
      </Card>
    </div>
  );
}
