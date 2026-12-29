"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, CheckCheck, FileDown, Save } from "lucide-react";
import { Button, Card, EmptyState, SegmentedButton, StatusChip } from "@/components/ui/m3";
import { withPdfModule, type PdfSchoolInfo } from "@/lib/pdf/school-info";
import {
  CATEGORY_LABEL,
  currentMonthIso,
  inputClass,
  staffApi,
  todayIso,
  type AttendanceStatus,
  type StaffCategory,
} from "./staff-api";

interface DayRow {
  id: string;
  employeeCode: string;
  fullName: string;
  designation: string;
  department: string;
  staffCategory: StaffCategory;
  phone: string;
  status: AttendanceStatus | null;
  remarks: string;
}

interface MonthSummaryRow {
  id: string;
  employeeCode: string;
  fullName: string;
  designation: string;
  department: string;
  staffCategory: StaffCategory;
  present: number;
  late: number;
  halfDay: number;
  leave: number;
  absent: number;
  markedDays: number;
  unpaidDays: number;
  ratePercent: number | null;
}

interface MonthSummary {
  month: string;
  fromDate: string;
  toDate: string;
  daysInMonth: number;
  workingDaysMarked: number;
  rows: MonthSummaryRow[];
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
  showPayrollNote = true,
  onNotify,
}: {
  school: PdfSchoolInfo;
  canMark: boolean;
  showPayrollNote?: boolean;
  onNotify: (msg: string) => void;
}) {
  const [mode, setMode] = useState<"DAILY" | "MONTHLY">("DAILY");
  const [date, setDate] = useState(todayIso());
  const [month, setMonth] = useState(currentMonthIso());
  const [catFilter, setCatFilter] = useState<"ALL" | StaffCategory>("ALL");

  const [rows, setRows] = useState<DayRow[] | null>(null);
  const [monthly, setMonthly] = useState<MonthSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const abortRef = React.useRef<AbortController | null>(null);

  const loadDaily = useCallback(async () => {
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

  const loadMonthly = useCallback(async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setLoadError("");
    setMonthly(null);
    try {
      const res = await staffApi<MonthSummary>(
        `/api/tenant/staff/attendance?month=${month}&summary=1`,
        { signal: ctrl.signal }
      );
      setMonthly(res);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      const msg = (e as Error).message || "Could not load monthly attendance summary.";
      setLoadError(msg);
      onNotify(msg);
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, [month, onNotify]);

  useEffect(() => {
    if (mode === "DAILY") void loadDaily();
    else void loadMonthly();
    return () => abortRef.current?.abort();
  }, [mode, loadDaily, loadMonthly]);

  const visibleDaily = useMemo(
    () => (rows ?? []).filter((r) => catFilter === "ALL" || r.staffCategory === catFilter),
    [rows, catFilter]
  );

  const visibleMonthly = useMemo(
    () => (monthly?.rows ?? []).filter((r) => catFilter === "ALL" || r.staffCategory === catFilter),
    [monthly, catFilter]
  );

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
      await loadDaily();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const counts = STATUSES.map((s) => ({ ...s, n: visibleDaily.filter((r) => r.status === s.value).length }));
  const unmarked = visibleDaily.filter((r) => !r.status).length;

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-2.5">
          <SegmentedButton
            value={mode}
            onChange={setMode}
            options={[
              { value: "DAILY", label: "Daily Roll Call" },
              { value: "MONTHLY", label: "Monthly Register" },
            ]}
          />
          {mode === "DAILY" ? (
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
          ) : (
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Month</span>
              <input
                type="month"
                value={month}
                max={currentMonthIso()}
                onChange={(e) => e.target.value && setMonth(e.target.value)}
                className={`${inputClass} w-44`}
              />
            </label>
          )}
          <label className="block text-xs space-y-1">
            <span className="text-md-on-surface-variant">Category</span>
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value as "ALL" | StaffCategory)}
              className={inputClass}
            >
              <option value="ALL">All Staff & Teachers</option>
              <option value="TEACHING">Teaching Faculty</option>
              <option value="ADMIN">Administration</option>
              <option value="SUPPORT">Support Staff</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          {mode === "DAILY" ? (
            <>
              <Button
                variant="tonal"
                size="sm"
                disabled={visibleDaily.length === 0}
                icon={<FileDown className="w-4 h-4" />}
                onClick={async () => {
                  if (!visibleDaily.length) return;
                  const ok = await withPdfModule(
                    (pdf) => pdf.downloadStaffAttendancePdf(school, date, visibleDaily),
                    onNotify
                  );
                  if (ok) onNotify(`Downloaded staff attendance PDF (${date}).`);
                }}
              >
                Daily PDF
              </Button>
              {canMark && (
                <>
                  <Button
                    variant="outlined"
                    size="sm"
                    disabled={visibleDaily.length === 0 || busy}
                    icon={<CheckCheck className="w-4 h-4" />}
                    onClick={() => {
                      const visibleIds = new Set(visibleDaily.map((r) => r.id));
                      setRows(
                        (prev) =>
                          prev?.map((r) =>
                            visibleIds.has(r.id) && !r.status ? { ...r, status: "PRESENT" } : r
                          ) ?? prev
                      );
                      setDirty(true);
                    }}
                  >
                    Mark rest present
                  </Button>
                  <Button
                    variant="filled"
                    size="sm"
                    disabled={!dirty || busy}
                    onClick={save}
                    icon={<Save className="w-4 h-4" />}
                  >
                    {busy ? "Saving…" : "Save"}
                  </Button>
                </>
              )}
            </>
          ) : (
            <Button
              variant="tonal"
              size="sm"
              disabled={!monthly || visibleMonthly.length === 0}
              icon={<FileDown className="w-4 h-4" />}
              onClick={async () => {
                if (!monthly) return;
                const ok = await withPdfModule(
                  (pdf) =>
                    pdf.downloadStaffMonthlyAttendancePdf(school, {
                      ...monthly,
                      rows: visibleMonthly.map((r) => ({
                        ...r,
                        staffCategory: CATEGORY_LABEL[r.staffCategory],
                      })),
                    }),
                  onNotify
                );
                if (ok) onNotify(`Downloaded monthly staff attendance PDF (${month}).`);
              }}
            >
              Monthly Register PDF
            </Button>
          )}
        </div>
      </div>

      {mode === "DAILY" && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {counts.map((c) => (
            <span key={c.value} className={`px-2.5 py-1 rounded-full font-medium ${c.tone}`}>
              {c.label}: {c.n}
            </span>
          ))}
          <span className="px-2.5 py-1 rounded-full bg-md-surface-container text-md-on-surface-variant">
            Not marked: {unmarked}
          </span>
        </div>
      )}

      {mode === "DAILY" ? (
        loading && rows === null ? (
          <p className="text-sm text-md-on-surface-variant">Loading daily roll call…</p>
        ) : loadError && rows === null ? (
          <div className="space-y-2.5">
            <p className="text-sm font-medium text-md-error" role="alert">
              {loadError}
            </p>
            <Button variant="tonal" size="sm" onClick={() => void loadDaily()}>
              Retry
            </Button>
          </div>
        ) : visibleDaily.length === 0 ? (
          <EmptyState title="No staff on this date" subtitle="Add staff profiles under the Directory tab first." />
        ) : (
          <div className="divide-y divide-md-divider/60">
            {visibleDaily.map((r) => (
              <div
                key={r.id}
                className="py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm">{r.fullName}</span>
                    <span className="text-xs font-mono text-md-on-surface-variant">{r.employeeCode}</span>
                    <StatusChip
                      label={CATEGORY_LABEL[r.staffCategory]}
                      variant={r.staffCategory === "TEACHING" ? "primary" : "neutral"}
                    />
                  </div>
                  <div className="text-xs text-md-on-surface-variant">
                    {r.designation || "—"}
                    {r.department ? ` · ${r.department}` : ""}
                    {r.phone ? ` · ${r.phone}` : ""}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {canMark ? (
                    <>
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
                              onClick={() => set(r.id, { status: on ? null : s.value })}
                              className={`min-w-9 h-8 px-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                                on
                                  ? `${s.tone} border-transparent`
                                  : "border-md-outline-variant text-md-on-surface-variant hover:bg-md-surface-container"
                              }`}
                            >
                              {s.short}
                            </button>
                          );
                        })}
                      </div>
                      <input
                        value={r.remarks}
                        maxLength={200}
                        placeholder="Remarks…"
                        aria-label={`Remarks for ${r.fullName}`}
                        onChange={(e) => set(r.id, { remarks: e.target.value })}
                        className={`${inputClass} w-44 sm:w-52`}
                      />
                    </>
                  ) : (
                    <div className="flex items-center gap-2">
                      <StatusChip
                        label={
                          STATUSES.find((s) => s.value === r.status)?.label ?? "Not marked"
                        }
                        variant={
                          r.status === "PRESENT"
                            ? "success"
                            : r.status === "ABSENT"
                            ? "error"
                            : r.status
                            ? "warning"
                            : "neutral"
                        }
                      />
                      {r.remarks && (
                        <span className="text-xs text-md-on-surface-variant">{r.remarks}</span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )
      ) : loading && !monthly ? (
        <p className="text-sm text-md-on-surface-variant">Loading monthly register…</p>
      ) : loadError && !monthly ? (
        <div className="space-y-2.5">
          <p className="text-sm font-medium text-md-error" role="alert">
            {loadError}
          </p>
          <Button variant="tonal" size="sm" onClick={() => void loadMonthly()}>
            Retry
          </Button>
        </div>
      ) : visibleMonthly.length === 0 ? (
        <EmptyState title="No staff records for this month" subtitle="Select another month or add active staff profiles." />
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-md-on-surface-variant">
            <CalendarDays className="w-4 h-4 text-md-primary" />
            <span>
              {monthly?.fromDate} to {monthly?.toDate} · <strong>{monthly?.workingDaysMarked ?? 0}</strong> day(s) recorded
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm md-table">
              <thead>
                <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                  <th className="py-2.5 px-3 text-left font-medium">Staff</th>
                  <th className="py-2.5 px-3 text-left font-medium">Category</th>
                  <th className="py-2.5 px-3 text-right font-medium">Present</th>
                  <th className="py-2.5 px-3 text-right font-medium">Late</th>
                  <th className="py-2.5 px-3 text-right font-medium">Half</th>
                  <th className="py-2.5 px-3 text-right font-medium">Leave</th>
                  <th className="py-2.5 px-3 text-right font-medium">Absent</th>
                  <th className="py-2.5 px-3 text-right font-medium">Unpaid</th>
                  <th className="py-2.5 px-3 text-right font-medium">Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-md-divider/60">
                {visibleMonthly.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-3">
                      <div className="font-medium">{r.fullName}</div>
                      <div className="text-xs text-md-on-surface-variant">
                        {r.employeeCode} {r.designation ? `· ${r.designation}` : ""}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-xs">{CATEGORY_LABEL[r.staffCategory]}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{r.present}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{r.late}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{r.halfDay}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{r.leave}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-md-error font-medium">{r.absent}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold">{r.unpaidDays}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                      {r.ratePercent !== null ? `${r.ratePercent}%` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showPayrollNote && (
        <p className="text-xs text-md-on-surface-variant">
          Payroll deducts a full day&apos;s pay for each absence and half a day for each half day. Leave and late days are paid. Days left unmarked count as present.
        </p>
      )}
    </Card>
  );
}
