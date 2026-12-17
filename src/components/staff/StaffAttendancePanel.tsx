"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCheck, FileDown, Save } from "lucide-react";
import { Button, Card, EmptyState } from "@/components/ui/m3";
import { withPdfModule, type PdfSchoolInfo } from "@/lib/pdf/school-info";
import { inputClass, staffApi, todayIso, type AttendanceStatus } from "./staff-api";

interface DayRow {
  id: string;
  employeeCode: string;
  fullName: string;
  designation: string;
  department: string;
  status: AttendanceStatus | null;
  remarks: string;
}

const STATUSES: Array<{ value: AttendanceStatus; short: string; label: string; tone: string }> = [
  { value: "PRESENT", short: "P", label: "Present", tone: "bg-md-success-container text-md-on-success-container" },
  { value: "LATE", short: "L", label: "Late", tone: "bg-md-warning-container text-md-on-warning-container" },
  { value: "HALF_DAY", short: "½", label: "Half day", tone: "bg-md-warning-container text-md-on-warning-container" },
  { value: "LEAVE", short: "Lv", label: "Leave", tone: "bg-md-secondary-container text-md-on-secondary-container" },
  { value: "ABSENT", short: "A", label: "Absent", tone: "bg-md-error-container text-md-on-error-container" },
];

export default function StaffAttendancePanel({
  school,
  canMark,
  onNotify,
}: {
  school: PdfSchoolInfo;
  canMark: boolean;
  onNotify: (msg: string) => void;
}) {
  const [date, setDate] = useState(todayIso());
  const [rows, setRows] = useState<DayRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const abortRef = React.useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setLoadError("");
    setRows(null);
    setDirty(false);
    try {
      const res = await staffApi<{ rows: DayRow[] }>(`/api/tenant/staff/attendance?date=${date}`, {
        signal: ctrl.signal,
      });
      setRows(res.rows);
      setDirty(false);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      const msg = (e as Error).message || "Could not load staff attendance.";
      setLoadError(msg);
      onNotify(msg);
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, [date, onNotify]);

  useEffect(() => {
    void load();
    return () => abortRef.current?.abort();
  }, [load]);

  const set = (id: string, patch: Partial<DayRow>) => {
    setRows((prev) => prev?.map((r) => (r.id === id ? { ...r, ...patch } : r)) ?? prev);
    setDirty(true);
  };

  async function save() {
    if (!rows) return;
    setBusy(true);
    try {
      const res = await staffApi<{ saved: number }>("/api/tenant/staff/attendance", {
        method: "PUT",
        json: { date, entries: rows.map((r) => ({ staffId: r.id, status: r.status, remarks: r.remarks })) },
      });
      onNotify(`Saved attendance for ${res.saved} staff member(s).`);
      await load();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const counts = STATUSES.map((s) => ({ ...s, n: rows?.filter((r) => r.status === s.value).length ?? 0 }));
  const unmarked = rows?.filter((r) => !r.status).length ?? 0;

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="block text-xs space-y-1">
          <span className="text-md-on-surface-variant">Date</span>
          <input
            type="date"
            value={date}
            max={todayIso()}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className={`${inputClass} w-44`}
          />
        </label>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {counts.map((c) => (
            <span key={c.value} className={`px-2 py-1 rounded-full ${c.tone}`}>
              {c.label}: {c.n}
            </span>
          ))}
          <span className="px-2 py-1 rounded-full bg-md-surface-container">Not marked: {unmarked}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="tonal"
            size="sm"
            disabled={!rows?.length}
            icon={<FileDown className="w-4 h-4" />}
            onClick={async () => {
              if (!rows?.length) return;
              const ok = await withPdfModule(
                (pdf) => pdf.downloadStaffAttendancePdf(school, date, rows),
                onNotify
              );
              if (ok) onNotify(`Downloaded staff attendance PDF (${date}).`);
            }}
          >
            Attendance PDF
          </Button>
          {canMark && (
            <>
              <Button
                variant="outlined"
                size="sm"
                disabled={!rows?.length || busy}
                icon={<CheckCheck className="w-4 h-4" />}
                onClick={() => {
                  setRows((prev) => prev?.map((r) => (r.status ? r : { ...r, status: "PRESENT" })) ?? prev);
                  setDirty(true);
                }}
              >
                Mark rest present
              </Button>
              <Button variant="filled" size="sm" disabled={!dirty || busy} onClick={save} icon={<Save className="w-4 h-4" />}>
                {busy ? "Saving…" : "Save"}
              </Button>
            </>
          )}
        </div>
      </div>

      {loading && rows === null ? (
        <p className="text-sm text-md-on-surface-variant">Loading…</p>
      ) : loadError && rows === null ? (
        <div className="space-y-2.5">
          <p className="text-sm font-medium text-md-error" role="alert">
            {loadError}
          </p>
          <Button variant="tonal" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : !rows || rows.length === 0 ? (
        <EmptyState title="No staff on this date" subtitle="Add staff profiles under the Staff tab first." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm md-table">
            <thead>
              <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Staff</th>
                <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Status</th>
                <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-md-divider/60">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 px-3">
                    <div className="font-medium">{r.fullName}</div>
                    <div className="text-xs text-md-on-surface-variant">
                      {r.employeeCode}
                      {r.designation ? ` · ${r.designation}` : ""}
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex gap-1" role="radiogroup" aria-label={`Attendance for ${r.fullName}`}>
                      {STATUSES.map((s) => {
                        const on = r.status === s.value;
                        return (
                          <button
                            key={s.value}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            title={s.label}
                            disabled={!canMark}
                            onClick={() => set(r.id, { status: on ? null : s.value })}
                            className={`min-w-9 h-8 px-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer disabled:cursor-default ${
                              on ? `${s.tone} border-transparent` : "border-md-outline-variant text-md-on-surface-variant hover:bg-md-surface-container"
                            }`}
                          >
                            {s.short}
                          </button>
                        );
                      })}
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <input
                      value={r.remarks}
                      maxLength={200}
                      disabled={!canMark}
                      aria-label={`Remarks for ${r.fullName}`}
                      onChange={(e) => set(r.id, { remarks: e.target.value })}
                      className={`${inputClass} w-full min-w-[140px]`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-md-on-surface-variant">
        Payroll deducts a full day&apos;s pay for each absence and half a day for each half day. Leave and late days are paid. Days left unmarked count as present.
      </p>
    </Card>
  );
}
