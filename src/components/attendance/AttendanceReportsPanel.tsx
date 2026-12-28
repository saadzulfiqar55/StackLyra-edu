"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  FileDown,
  Save,
  Users,
  XCircle,
} from "lucide-react";
import {
  Button,
  Card,
  CompactSelect,
  EmptyState,
  SegmentedButton,
  StatCard,
  StatusChip,
} from "@/components/ui/m3";
import { hasTenantPermission } from "@/core/auth/permissions";
import type { AttendanceStatus } from "@/db/schema/attendance";
import type {
  AttendanceReportPayload,
  AttendanceReportPeriod,
} from "@/modules/attendance/attendance.service";
import { schoolTodayIso } from "@/core/time";
import { withPdfModule } from "@/lib/pdf/school-info";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";

const STATUS_BADGE: Record<AttendanceStatus, { short: string; cls: string }> = {
  PRESENT: { short: "P", cls: "bg-md-success-container text-md-on-success-container" },
  ABSENT: { short: "A", cls: "bg-md-error-container text-md-on-error-container font-bold" },
  LATE: { short: "L", cls: "bg-md-warning-container text-md-on-warning-container" },
  EXCUSED: { short: "E", cls: "bg-md-secondary-container text-md-on-secondary-container" },
};

function shortDayCol(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const wd = dt.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  return `${wd} ${String(d).padStart(2, "0")}`;
}

export default function AttendanceReportsPanel({
  data,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  onNotify: (msg: string) => void;
}) {
  const [period, setPeriod] = useState<AttendanceReportPeriod>("DAILY");
  const [date, setDate] = useState(() => schoolTodayIso());
  const [month, setMonth] = useState(() => schoolTodayIso().slice(0, 7));
  const [sectionId, setSectionId] = useState<string>("ALL");

  const sectionOptions = useMemo(() => {
    const clsMap = new Map(data.classes.map((c) => [c.id, c.name]));
    return [
      { value: "ALL", label: "All Sections" },
      ...data.sections.map((sec) => ({
        value: sec.id,
        label: `${clsMap.get(sec.classId) || "Class"} · Section ${sec.name}`,
      })),
    ];
  }, [data.classes, data.sections]);

  const canMark = hasTenantPermission(data.actor.role, "attendance:mark");
  const [report, setReport] = useState<AttendanceReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [remarkDrafts, setRemarkDrafts] = useState<Record<string, string>>({});
  const [savingRemarks, setSavingRemarks] = useState(false);
  const abortRef = React.useRef<AbortController | null>(null);

  const loadReport = useCallback(async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setLoadError("");
    try {
      const qs = new URLSearchParams({ period });
      if (period === "MONTHLY") qs.set("month", month);
      else qs.set("date", date);
      if (sectionId && sectionId !== "ALL") qs.set("sectionId", sectionId);

      const res = await fetch(`/api/tenant/attendance/reports?${qs.toString()}`, {
        signal: ctrl.signal,
      });
      const json = (await res.json().catch(() => null)) as
        | (AttendanceReportPayload & { error?: string })
        | null;
      if (ctrl.signal.aborted) return;
      if (!res.ok) {
        const msg = json?.error || `Failed to load attendance report (HTTP ${res.status}).`;
        setLoadError(msg);
        onNotify(msg);
        setReport(null);
        return;
      }
      setReport(json);
      setRemarkDrafts({});
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      const msg = "Could not load attendance report. Check your connection.";
      setLoadError(msg);
      onNotify(msg);
      setReport(null);
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, [period, date, month, sectionId, onNotify]);

  useEffect(() => {
    void loadReport();
    return () => abortRef.current?.abort();
  }, [loadReport]);

  const dirtyRemarkRows = useMemo(() => {
    if (!report || period !== "DAILY") return [];
    return report.students.filter((st) => {
      if (!st.dailyStatus) return false;
      if (!(st.studentId in remarkDrafts)) return false;
      return remarkDrafts[st.studentId].trim() !== (st.dailyRemarks || "").trim();
    });
  }, [report, period, remarkDrafts]);

  async function handleSaveDailyRemarks() {
    if (!report || period !== "DAILY" || dirtyRemarkRows.length === 0 || savingRemarks) return;
    setSavingRemarks(true);
    try {
      const bySection = new Map<string, typeof dirtyRemarkRows>();
      for (const st of dirtyRemarkRows) {
        const arr = bySection.get(st.sectionId) ?? [];
        arr.push(st);
        bySection.set(st.sectionId, arr);
      }
      for (const [secId, rows] of bySection.entries()) {
        const res = await fetch("/api/tenant/attendance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sectionId: secId,
            attendanceDate: report.fromDate,
            records: rows.map((st) => ({
              studentId: st.studentId,
              status: st.dailyStatus!,
              remarks: remarkDrafts[st.studentId]?.trim() ?? "",
            })),
          }),
        });
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          onNotify(json.error || `Failed to save remarks (HTTP ${res.status}).`);
          return;
        }
      }
      onNotify(`Saved remarks for ${dirtyRemarkRows.length} student(s).`);
      await loadReport();
    } catch {
      onNotify("Could not save remarks. Check your connection.");
    } finally {
      setSavingRemarks(false);
    }
  }

  async function handleDownloadPdf() {
    if (!report) return;
    const ok = await withPdfModule((pdf) => pdf.downloadAttendanceReportPdf(report), onNotify);
    if (ok) onNotify(`Downloaded ${period.toLowerCase()} attendance PDF report.`);
  }

  return (
    <div className="space-y-4">
      {/* Compact Single-Row Report Controls + PDF Action */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedButton
              value={period}
              onChange={(next) => setPeriod(next as AttendanceReportPeriod)}
              options={[
                { value: "DAILY", label: "Daily" },
                { value: "WEEKLY", label: "Weekly" },
                { value: "MONTHLY", label: "Monthly" },
              ]}
            />

            <CompactSelect
              value={sectionId}
              onChange={setSectionId}
              prefixLabel="Scope"
              options={sectionOptions}
              placeholder="All Sections"
            />

            {period === "MONTHLY" ? (
              <input
                type="month"
                aria-label="Report month"
                value={month}
                onChange={(e) => e.target.value && setMonth(e.target.value)}
                className="h-9 px-3 rounded-full bg-md-surface-container-low border border-md-outline-variant/60 text-xs font-mono font-medium text-md-on-surface outline-none focus:border-md-primary cursor-pointer"
              />
            ) : (
              <input
                type="date"
                aria-label={period === "WEEKLY" ? "Any date in week" : "Attendance date"}
                value={date}
                onChange={(e) => e.target.value && setDate(e.target.value)}
                className="h-9 px-3 rounded-full bg-md-surface-container-low border border-md-outline-variant/60 text-xs font-mono font-medium text-md-on-surface outline-none focus:border-md-primary cursor-pointer"
              />
            )}

            {report && (
              <StatusChip
                label={`${report.fromDate}${report.fromDate !== report.toDate ? ` → ${report.toDate}` : ""}`}
                variant="primary"
              />
            )}
          </div>

          <Button
            variant="filled"
            size="sm"
            icon={<FileDown className="w-4 h-4" />}
            disabled={!report || loading}
            onClick={handleDownloadPdf}
          >
            Download {period === "DAILY" ? "Daily" : period === "WEEKLY" ? "Weekly" : "Monthly"} PDF
          </Button>
        </div>
      </Card>

      {loading && !report ? (
        <Card>
          <p className="text-sm text-md-on-surface-variant">Loading attendance report…</p>
        </Card>
      ) : loadError && !report ? (
        <Card className="space-y-3">
          <p className="text-sm font-medium text-md-error" role="alert">
            {loadError}
          </p>
          <Button variant="tonal" size="sm" onClick={() => void loadReport()}>
            Retry
          </Button>
        </Card>
      ) : !report ? (
        <Card>
          <EmptyState
            title="Attendance report unavailable"
            subtitle="Choose a date or month and section to generate a hard-copy report."
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <StatCard
              label="Students"
              value={String(report.summary.totalStudents)}
              icon={<Users className="w-5 h-5" />}
              chipLabel={`${report.summary.sessionsHeld} sessions`}
              chipVariant="primary"
            />
            <StatCard
              label="Attendance Rate"
              value={
                report.summary.attendanceRatePercent !== null
                  ? `${report.summary.attendanceRatePercent}%`
                  : "—"
              }
              icon={<CalendarDays className="w-5 h-5" />}
              chipLabel={period}
              chipVariant={
                report.summary.attendanceRatePercent !== null &&
                report.summary.attendanceRatePercent < 75
                  ? "error"
                  : "success"
              }
            />
            <StatCard
              label="Present / Late"
              value={`${report.summary.present} / ${report.summary.late}`}
              icon={<CheckCircle2 className="w-5 h-5" />}
              chipLabel="Attended"
              chipVariant="success"
            />
            <StatCard
              label="Absent"
              value={String(report.summary.absent)}
              icon={<XCircle className="w-5 h-5" />}
              chipLabel={`${report.summary.excused} excused`}
              chipVariant={report.summary.absent > 0 ? "error" : "neutral"}
            />
            <StatCard
              label="Below 75%"
              value={String(report.summary.lowAttendanceCount)}
              icon={<AlertTriangle className="w-5 h-5" />}
              chipLabel="Flagged"
              chipVariant={report.summary.lowAttendanceCount > 0 ? "warning" : "success"}
            />
          </div>

          {report.sectionBreakdown.length > 1 && (
            <Card className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold">Section-Wise Summary</h3>
                <span className="text-xs text-md-on-surface-variant">
                  Included automatically in the downloaded PDF
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm md-table">
                  <thead>
                    <tr className="border-b border-md-divider text-xs text-md-on-surface-variant">
                      <th className="py-2.5 px-3 text-left font-medium">Class · Section</th>
                      <th className="py-2.5 px-3 text-right font-medium">Students</th>
                      <th className="py-2.5 px-3 text-right font-medium">Sessions</th>
                      <th className="py-2.5 px-3 text-right font-medium">Present</th>
                      <th className="py-2.5 px-3 text-right font-medium">Late</th>
                      <th className="py-2.5 px-3 text-right font-medium">Absent</th>
                      <th className="py-2.5 px-3 text-right font-medium">Excused</th>
                      <th className="py-2.5 px-3 text-right font-medium">Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-md-divider/60">
                    {report.sectionBreakdown.map((sec) => (
                      <tr key={sec.sectionId}>
                        <td className="py-2.5 px-3 font-medium whitespace-nowrap">
                          {sec.className} · Section {sec.sectionName}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs">{sec.totalStudents}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs">{sec.sessionsHeld}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs text-md-success">{sec.present}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs">{sec.late}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs text-md-error">{sec.absent}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs">{sec.excused}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs font-semibold">
                          {sec.ratePercent !== null ? `${sec.ratePercent}%` : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold">{report.periodLabel}</h3>
                <p className="text-xs text-md-on-surface-variant">
                  {report.scopeLabel}
                  {period === "MONTHLY"
                    ? " · Monthly PDF downloads as an A4 Landscape 1–31 calendar register."
                    : period === "WEEKLY"
                    ? " · Weekly PDF downloads as an A4 Landscape Mon–Sun grid."
                    : " · Daily PDF downloads as an A4 Portrait roll call sheet."}
                </p>
              </div>
              <div className="flex items-center flex-wrap gap-2">
                {period === "DAILY" && canMark && dirtyRemarkRows.length > 0 && (
                  <Button
                    variant="filled"
                    size="sm"
                    icon={<Save className="w-4 h-4" />}
                    disabled={savingRemarks}
                    onClick={() => void handleSaveDailyRemarks()}
                  >
                    {savingRemarks
                      ? "Saving…"
                      : `Save Remarks (${dirtyRemarkRows.length})`}
                  </Button>
                )}
                <Button
                  variant="tonal"
                  size="sm"
                  icon={<FileDown className="w-4 h-4" />}
                  onClick={handleDownloadPdf}
                >
                  Download PDF
                </Button>
              </div>
            </div>

            {report.students.length === 0 ? (
              <EmptyState
                title="No enrolled students found"
                subtitle="Admit active students into classes to generate attendance registers."
              />
            ) : period === "DAILY" ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm md-table">
                  <thead>
                    <tr className="border-b border-md-divider text-xs text-md-on-surface-variant">
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Roll #</th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Parent Contact</th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Student</th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Class · Sec</th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Status</th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap min-w-[200px]">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-md-divider/60">
                    {report.students.map((st) => (
                      <tr key={st.studentId}>
                        <td className="py-2.5 px-3 font-mono text-xs whitespace-nowrap">#{st.rollNumber || "—"}</td>
                        <td className="py-2.5 px-3 font-mono text-xs whitespace-nowrap">
                          {st.guardianPhone ? (
                            <a href={`tel:${st.guardianPhone}`} className="hover:underline text-md-on-surface">
                              {st.guardianPhone}
                            </a>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-medium">{st.name}</div>
                        </td>
                        <td className="py-2.5 px-3 text-xs whitespace-nowrap">
                          {st.className}-{st.sectionName}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <StatusChip
                            label={st.dailyStatus ?? "NOT MARKED"}
                            variant={
                              st.dailyStatus === "PRESENT"
                                ? "success"
                                : st.dailyStatus === "ABSENT"
                                ? "error"
                                : st.dailyStatus === "LATE" || st.dailyStatus === "EXCUSED"
                                ? "warning"
                                : "neutral"
                            }
                          />
                        </td>
                        <td className="py-2 px-3 text-xs text-md-on-surface-variant min-w-[220px]">
                          {canMark &&
                          (st.dailyStatus === "ABSENT" ||
                            st.dailyStatus === "EXCUSED" ||
                            st.dailyStatus === "LATE") ? (
                            <input
                              type="text"
                              maxLength={240}
                              value={
                                st.studentId in remarkDrafts
                                  ? remarkDrafts[st.studentId]
                                  : st.dailyRemarks || ""
                              }
                              onChange={(e) =>
                                setRemarkDrafts((prev) => ({
                                  ...prev,
                                  [st.studentId]: e.target.value,
                                }))
                              }
                              placeholder="Add remark (e.g. called parent, sick leave)…"
                              className="w-full h-8 px-2.5 rounded-lg bg-md-surface-container-lowest border border-md-outline-variant focus:border-md-primary text-xs text-md-on-surface placeholder:text-md-on-surface-variant/65 outline-none"
                            />
                          ) : (
                            st.dailyRemarks || "—"
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : period === "WEEKLY" ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm md-table">
                  <thead>
                    <tr className="border-b border-md-divider text-xs text-md-on-surface-variant">
                      <th className="py-2.5 px-2 text-left font-medium whitespace-nowrap">Roll</th>
                      <th className="py-2.5 px-2 text-left font-medium whitespace-nowrap">Student</th>
                      {report.calendarDates.map((d) => (
                        <th key={d} className="py-2.5 px-1.5 text-center font-medium whitespace-nowrap">
                          {shortDayCol(d)}
                        </th>
                      ))}
                      <th className="py-2.5 px-2 text-right font-medium whitespace-nowrap">P/A/L/E</th>
                      <th className="py-2.5 px-2 text-right font-medium whitespace-nowrap">%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-md-divider/60">
                    {report.students.map((st) => {
                      const low = st.percent !== null && st.percent < 75;
                      return (
                        <tr key={st.studentId}>
                          <td className="py-2.5 px-2 font-mono text-xs whitespace-nowrap">#{st.rollNumber || "—"}</td>
                          <td className="py-2.5 px-2 whitespace-nowrap">
                            <div className="font-medium">{st.name}</div>
                            <div className="text-[11px] text-md-on-surface-variant">
                              {st.className}-{st.sectionName}
                            </div>
                          </td>
                          {report.calendarDates.map((d) => {
                            const s = st.dailyMap[d];
                            const badge = s ? STATUS_BADGE[s] : null;
                            return (
                              <td key={d} className="py-2.5 px-1.5 text-center">
                                {badge ? (
                                  <span className={`inline-flex items-center justify-center w-6 h-6 rounded-lg text-[11px] font-mono ${badge.cls}`}>
                                    {badge.short}
                                  </span>
                                ) : (
                                  <span className="text-xs text-md-on-surface-variant/50">·</span>
                                )}
                              </td>
                            );
                          })}
                          <td className="py-2.5 px-2 text-right font-mono text-xs whitespace-nowrap">
                            {st.present}/{st.absent}/{st.late}/{st.excused}
                          </td>
                          <td
                            className={`py-2.5 px-2 text-right font-mono text-xs font-semibold whitespace-nowrap ${
                              low ? "text-md-error" : ""
                            }`}
                          >
                            {st.percent !== null ? `${st.percent}%` : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm md-table">
                  <thead>
                    <tr className="border-b border-md-divider text-xs text-md-on-surface-variant">
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Roll</th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Student</th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Class · Sec</th>
                      <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Sessions</th>
                      <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Present</th>
                      <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Late</th>
                      <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Absent</th>
                      <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Excused</th>
                      <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Rate %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-md-divider/60">
                    {report.students.map((st) => {
                      const low = st.percent !== null && st.percent < 75;
                      return (
                        <tr key={st.studentId}>
                          <td className="py-2.5 px-3 font-mono text-xs whitespace-nowrap">#{st.rollNumber || "—"}</td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-medium">{st.name}</div>
                            <div className="text-xs font-mono text-md-on-surface-variant">{st.admissionNo}</div>
                          </td>
                          <td className="py-2.5 px-3 text-xs whitespace-nowrap">
                            {st.className}-{st.sectionName}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-xs">{st.held}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-xs text-md-success">{st.present}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-xs">{st.late}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-xs text-md-error">{st.absent}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-xs">{st.excused}</td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono text-xs font-semibold whitespace-nowrap ${
                              low ? "text-md-error" : ""
                            }`}
                          >
                            {st.percent !== null ? `${st.percent}%` : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
