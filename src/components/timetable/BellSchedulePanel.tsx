"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Coffee, Plus, Save, Trash2 } from "lucide-react";
import { Button, Card, ConfirmDialog, M3Select } from "@/components/ui/m3";
import { ALL_DAYS, DAY_NAMES, DAY_SHORT, inputClass, ttApi, type TimetableDetail } from "./timetable-api";

interface Row {
  key: string;
  id?: string;
  label: string;
  kind: "PERIOD" | "BREAK";
  startTime: string;
  endTime: string;
  days: number[];
}

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const fromMin = (n: number) => `${String(Math.floor(n / 60) % 24).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
let keySeq = 0;
const newKey = () => `new-${++keySeq}`;

function DayToggles({ days, allowed, onChange }: { days: number[]; allowed: number[]; onChange: (d: number[]) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {allowed.map((d) => {
        const on = days.includes(d);
        return (
          <button
            key={d}
            type="button"
            aria-pressed={on}
            aria-label={DAY_NAMES[d]}
            onClick={() => onChange(on ? days.filter((x) => x !== d) : [...days, d].sort((a, b) => a - b))}
            className={`w-9 py-1 rounded-md text-[11px] font-medium border ${
              on ? "bg-md-secondary-container border-transparent text-md-on-secondary-container" : "border-md-outline-variant text-md-on-surface-variant"
            }`}
          >
            {DAY_SHORT[d]}
          </button>
        );
      })}
    </div>
  );
}

export default function BellSchedulePanel({
  detail,
  onChanged,
  onNotify,
}: {
  detail: TimetableDetail;
  onChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const tt = detail.timetable;
  const fromDetail = (): Row[] =>
    [...detail.periods]
      .sort((a, b) => a.startTime.localeCompare(b.startTime))
      .map((p) => ({ key: p.id, id: p.id, label: p.label, kind: p.kind, startTime: p.startTime, endTime: p.endTime, days: p.days }));

  const [rows, setRows] = useState<Row[]>(fromDetail);
  const [settings, setSettings] = useState({ name: tt.name, effectiveFrom: tt.effectiveFrom ?? "", workingDays: tt.workingDays });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<null | { kind: "periods" | "settings"; message: string }>(null);

  // Reload the editor when another timetable is opened or after saving.
  useEffect(() => {
    setRows(fromDetail());
    setSettings({ name: tt.name, effectiveFrom: tt.effectiveFrom ?? "", workingDays: tt.workingDays });
    setError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail]);

  const slotsByPeriod = useMemo(() => {
    const m = new Map<string, Array<{ day: number }>>();
    for (const s of detail.slots) m.set(s.periodId, [...(m.get(s.periodId) ?? []), { day: s.dayOfWeek }]);
    return m;
  }, [detail.slots]);

  const dirty = JSON.stringify(rows.map(({ key: _k, ...r }) => r)) !== JSON.stringify(fromDetail().map(({ key: _k, ...r }) => r));

  function update(key: string, patch: Partial<Row>) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setError("");
  }

  function add(kind: "PERIOD" | "BREAK") {
    const last = [...rows].sort((a, b) => toMin(a.endTime) - toMin(b.endTime)).at(-1);
    const start = last ? toMin(last.endTime) : toMin("08:00");
    const length = kind === "BREAK" ? 20 : 40;
    const n = rows.filter((r) => r.kind === "PERIOD").length + 1;
    setRows([
      ...rows,
      {
        key: newKey(),
        label: kind === "BREAK" ? "Break" : `Period ${n}`,
        kind,
        startTime: fromMin(start),
        endTime: fromMin(Math.min(start + length, 23 * 60 + 59)),
        days: tt.workingDays,
      },
    ]);
  }

  /** Classes that saving would delete: removed periods, periods turned into breaks, days taken off. */
  function lostClasses() {
    const kept = new Map(rows.filter((r) => r.id).map((r) => [r.id!, r]));
    let lost = 0;
    for (const p of detail.periods) {
      const slots = slotsByPeriod.get(p.id) ?? [];
      const r = kept.get(p.id);
      if (!r || r.kind === "BREAK") lost += slots.length;
      else lost += slots.filter((s) => !r.days.includes(s.day)).length;
    }
    return lost;
  }

  function validate(): string {
    for (const r of rows) {
      if (!r.label.trim()) return "Every period needs a name.";
      if (!r.startTime || !r.endTime) return `Set the start and end time of "${r.label}".`;
      if (toMin(r.startTime) >= toMin(r.endTime)) return `"${r.label}" must end after it starts.`;
      if (r.days.length === 0) return `Choose at least one day for "${r.label}".`;
    }
    for (let i = 0; i < rows.length; i++)
      for (let j = i + 1; j < rows.length; j++) {
        const a = rows[i];
        const b = rows[j];
        const shared = a.days.find((d) => b.days.includes(d));
        if (shared !== undefined && toMin(a.startTime) < toMin(b.endTime) && toMin(b.startTime) < toMin(a.endTime)) {
          return `"${a.label}" overlaps "${b.label}" on ${DAY_NAMES[shared]}.`;
        }
      }
    return "";
  }

  function requestSavePeriods() {
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    const lost = lostClasses();
    if (lost > 0) setConfirm({ kind: "periods", message: `${lost} scheduled ${lost === 1 ? "class" : "classes"} in removed periods, breaks or days will be deleted from the timetable.` });
    else void savePeriods();
  }

  async function savePeriods() {
    setBusy(true);
    try {
      const res = await ttApi<{ removedSlots: number }>(`/api/tenant/timetable/${tt.id}/periods`, {
        method: "PUT",
        json: { periods: rows.map((r) => ({ id: r.id, label: r.label.trim(), kind: r.kind, startTime: r.startTime, endTime: r.endTime, days: r.days })) },
      });
      onNotify(`Bell schedule saved${res.removedSlots ? `; ${res.removedSlots} classes removed` : ""}.`);
      setConfirm(null);
      await onChanged();
    } catch (e) {
      setError((e as Error).message);
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  }

  function requestSaveSettings() {
    if (!settings.name.trim()) {
      setError("Give the timetable a name.");
      return;
    }
    if (settings.workingDays.length === 0) {
      setError("Choose at least one working day.");
      return;
    }
    const removed = tt.workingDays.filter((d) => !settings.workingDays.includes(d));
    const lost = detail.slots.filter((s) => removed.includes(s.dayOfWeek)).length;
    if (removed.length) {
      setConfirm({
        kind: "settings",
        message: `${removed.map((d) => DAY_NAMES[d]).join(", ")} will be removed from every period${lost ? `, deleting ${lost} scheduled classes` : ""}.`,
      });
    } else void saveSettings();
  }

  async function saveSettings() {
    setBusy(true);
    try {
      await ttApi(`/api/tenant/timetable/${tt.id}`, {
        method: "PATCH",
        json: { name: settings.name.trim(), workingDays: settings.workingDays, effectiveFrom: settings.effectiveFrom || null },
      });
      onNotify("Timetable details saved.");
      setConfirm(null);
      await onChanged();
    } catch (e) {
      setError((e as Error).message);
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  }

  const sorted = [...rows].sort((a, b) => toMin(a.startTime) - toMin(b.startTime));
  const settingsDirty =
    settings.name !== tt.name || (settings.effectiveFrom || null) !== (tt.effectiveFrom || null) || settings.workingDays.join() !== tt.workingDays.join();

  return (
    <div className="space-y-6">
      <Card className="space-y-4">
        <div>
          <h3 className="text-base font-semibold">Timetable details</h3>
          <p className="text-xs text-md-on-surface-variant">Working days apply to the whole timetable. A period can be switched off on some days, such as a shorter Friday.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-start">
          <label className="block text-xs space-y-1">
            <span className="text-md-on-surface-variant">Name</span>
            <input value={settings.name} maxLength={80} onChange={(e) => setSettings({ ...settings, name: e.target.value })} className={`${inputClass} w-full`} />
          </label>
          <label className="block text-xs space-y-1">
            <span className="text-md-on-surface-variant">Effective from (optional)</span>
            <input type="date" value={settings.effectiveFrom} onChange={(e) => setSettings({ ...settings, effectiveFrom: e.target.value })} className={`${inputClass} w-full`} />
          </label>
          <div className="text-xs space-y-1">
            <span className="text-md-on-surface-variant">Working days</span>
            <DayToggles days={settings.workingDays} allowed={ALL_DAYS} onChange={(d) => setSettings({ ...settings, workingDays: d })} />
          </div>
        </div>
        <div className="flex justify-end">
          <Button variant="tonal" size="sm" disabled={busy || !settingsDirty} onClick={requestSaveSettings} icon={<Save className="w-4 h-4" />}>
            Save details
          </Button>
        </div>
      </Card>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold">Bell schedule</h3>
            <p className="text-xs text-md-on-surface-variant">Periods and breaks, in time order. Changing a time keeps the classes already scheduled in that period.</p>
          </div>
          <div className="flex gap-2">
            <Button variant="tonal" size="sm" icon={<Plus className="w-4 h-4" />} onClick={() => add("PERIOD")}>
              Add period
            </Button>
            <Button variant="outlined" size="sm" icon={<Coffee className="w-4 h-4" />} onClick={() => add("BREAK")}>
              Add break
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          {sorted.map((r) => {
            const classes = r.id ? (slotsByPeriod.get(r.id)?.length ?? 0) : 0;
            return (
              <div key={r.key} className="flex flex-wrap items-center gap-2 rounded-xl border border-md-outline-variant/60 p-2">
                <input
                  aria-label="Period name"
                  value={r.label}
                  maxLength={40}
                  onChange={(e) => update(r.key, { label: e.target.value })}
                  className={`${inputClass} w-32`}
                />
                <div className="w-28">
                  <M3Select
                    ariaLabel="Period or break"
                    value={r.kind}
                    onChange={(v) => update(r.key, { kind: v as Row["kind"] })}
                    options={[
                      { value: "PERIOD", label: "Period" },
                      { value: "BREAK", label: "Break" },
                    ]}
                  />
                </div>
                <input aria-label="Start time" type="time" value={r.startTime} onChange={(e) => update(r.key, { startTime: e.target.value })} className={`${inputClass} w-36 font-mono`} />
                <span className="text-xs text-md-on-surface-variant">to</span>
                <input aria-label="End time" type="time" value={r.endTime} onChange={(e) => update(r.key, { endTime: e.target.value })} className={`${inputClass} w-36 font-mono`} />
                <DayToggles days={r.days} allowed={tt.workingDays} onChange={(d) => update(r.key, { days: d })} />
                <span className="text-[11px] text-md-on-surface-variant ml-auto whitespace-nowrap">
                  {r.kind === "PERIOD" && classes > 0 ? `${classes} classes` : ""}
                </span>
                <Button variant="icon" aria-label={`Remove ${r.label}`} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            );
          })}
          {rows.length === 0 && <p className="text-sm text-md-on-surface-variant">No periods. Add the first one.</p>}
        </div>

        {error && <p className="text-sm text-md-error font-medium" role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          {dirty && (
            <Button variant="text" size="sm" disabled={busy} onClick={() => setRows(fromDetail())}>
              Discard changes
            </Button>
          )}
          <Button variant="filled" size="sm" disabled={busy || !dirty} onClick={requestSavePeriods} icon={<Save className="w-4 h-4" />}>
            {busy ? "Saving…" : "Save bell schedule"}
          </Button>
        </div>
      </Card>

      <ConfirmDialog
        open={confirm !== null}
        danger
        busy={busy}
        title="Some classes will be removed"
        description={confirm?.message ?? ""}
        confirmLabel="Save anyway"
        onConfirm={() => (confirm?.kind === "periods" ? savePeriods() : saveSettings())}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
