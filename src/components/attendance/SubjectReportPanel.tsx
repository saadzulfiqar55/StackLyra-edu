"use client";

import React, { useEffect, useMemo, useState } from "react";
import { FileDown } from "lucide-react";
import { Button, Card, CompactSelect, EmptyState } from "@/components/ui/m3";
import { examApi, inputClass, isAbortError } from "@/components/exams/exam-api";
import { schoolTodayIso } from "@/core/time";
import { schoolInfoFromBootstrap, withPdfModule } from "@/lib/pdf/school-info";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";

interface Cell {
  present: number;
  late: number;
  absent: number;
  excused: number;
  held: number;
  percent: number | null;
}
interface Report {
  section: { className: string; name: string };
  subjects: Array<{ id: string; name: string; lectures: number }>;
  students: Array<{ studentId: string; name: string; rollNumber: string; subjects: Record<string, Cell> }>;
}

const LOW = 75;

function monthRange(month: string) {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

export default function SubjectReportPanel({ data, onNotify }: { data: WorkspaceBootstrapData; onNotify: (msg: string) => void }) {
  const [sectionId, setSectionId] = useState(data.sections[0]?.id ?? "");
  const [month, setMonth] = useState(() => schoolTodayIso().slice(0, 7));
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (!sectionId || !month) return;
    const ctrl = new AbortController();
    const { from, to } = monthRange(month);
    setLoading(true);
    setLoadError("");
    examApi<Report>(
      `/api/tenant/attendance/subject-report?sectionId=${sectionId}&from=${from}&to=${to}`,
      { signal: ctrl.signal }
    )
      .then((res) => {
        setReport(res);
      })
      .catch((e) => {
        if (isAbortError(e)) return;
        const msg = (e as Error).message || "Could not load subject attendance report.";
        setLoadError(msg);
        onNotify(msg);
        setReport(null);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [sectionId, month, retryTick, onNotify]);

  const sectionOptions = useMemo(() => {
    const cls = new Map(data.classes.map((c) => [c.id, c.name]));
    return data.sections.map((s) => ({ value: s.id, label: `${cls.get(s.classId) ?? "Class"}-${s.name}` }));
  }, [data.classes, data.sections]);

  if (data.sections.length === 0) {
    return (
      <Card>
        <EmptyState title="No sections" subtitle="You aren't assigned to any section yet." />
      </Card>
    );
  }

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <CompactSelect value={sectionId} onChange={setSectionId} prefixLabel="Section" options={sectionOptions} />
        <label className="text-xs flex items-center gap-2">
          <span className="text-md-on-surface-variant">Month</span>
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={inputClass} />
        </label>
        <span className="text-xs text-md-on-surface-variant">
          Late counts as present. Excused lectures are not counted. Below {LOW}% is highlighted.
        </span>
        {report && report.subjects.length > 0 && (
          <Button
            variant="tonal"
            size="sm"
            icon={<FileDown className="w-4 h-4" />}
            onClick={async () => {
              const ok = await withPdfModule(
                (pdf) => pdf.downloadSubjectAttendancePdf(schoolInfoFromBootstrap(data), report, month),
                onNotify
              );
              if (ok) onNotify(`Downloaded subject-wise attendance PDF (${month}).`);
            }}
          >
            Download PDF
          </Button>
        )}
      </div>

      {loading && !report ? (
        <p className="text-sm text-md-on-surface-variant">Loading…</p>
      ) : loadError && !report ? (
        <div className="space-y-2.5">
          <p className="text-sm font-medium text-md-error" role="alert">
            {loadError}
          </p>
          <Button variant="tonal" size="sm" onClick={() => setRetryTick((t) => t + 1)}>
            Retry
          </Button>
        </div>
      ) : !report || report.subjects.length === 0 ? (
        <EmptyState title="No subject attendance this month" subtitle="It appears here once teachers mark attendance for their periods." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm md-table">
            <thead>
              <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Roll</th>
                <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Student</th>
                {report.subjects.map((s) => (
                  <th key={s.id} className="py-2.5 px-3 text-right font-medium whitespace-nowrap">
                    {s.name}
                    <div className="font-normal text-[11px]">{s.lectures} {s.lectures === 1 ? "lecture" : "lectures"}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-md-divider/60">
              {report.students.map((st) => (
                <tr key={st.studentId}>
                  <td className="py-2.5 px-3 font-mono text-xs">{st.rollNumber}</td>
                  <td className="py-2.5 px-3">{st.name}</td>
                  {report.subjects.map((s) => {
                    const c = st.subjects[s.id];
                    const low = c?.percent !== null && c?.percent !== undefined && c.percent < LOW;
                    return (
                      <td key={s.id} className={`py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap ${low ? "text-md-error font-semibold" : ""}`}>
                        {c && c.held ? `${c.percent}%` : "—"}
                        {c && c.held ? <div className="text-[10px] font-normal text-md-on-surface-variant">{c.present + c.late}/{c.held}</div> : null}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
