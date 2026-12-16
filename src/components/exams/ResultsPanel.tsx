"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, FileDown, MessageSquareText, Percent, Printer, Users, XCircle } from "lucide-react";
import { Button, Card, EmptyState, M3Select, StatCard, StatusChip } from "@/components/ui/m3";
import { schoolInfoFromBootstrap, withPdfModule } from "@/lib/pdf/school-info";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import { examApi, inputClass, isAbortError, ordinal, type ClassResults, type ExamTerm, type StudentResult } from "./exam-api";

export default function ResultsPanel({
  data,
  terms,
  termId,
  onSelectTerm,
  canEnterRemarks,
  canWritePrincipalRemarks,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  terms: ExamTerm[];
  termId: string;
  onSelectTerm: (id: string) => void;
  canEnterRemarks: boolean;
  canWritePrincipalRemarks: boolean;
  onNotify: (msg: string) => void;
}) {
  const [classId, setClassId] = useState(data.classes[0]?.id ?? "");
  const [sectionId, setSectionId] = useState("");
  const [res, setRes] = useState<ClassResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [editing, setEditing] = useState<StudentResult | null>(null);
  const [teacherRemarks, setTeacherRemarks] = useState("");
  const [principalRemarks, setPrincipalRemarks] = useState("");
  const [busy, setBusy] = useState(false);
  const sections = data.sections.filter((s) => s.classId === classId);
  const abortRef = React.useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    abortRef.current?.abort();
    if (!termId || !classId) {
      setRes(null);
      setLoadError("");
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setLoadError("");
    setRes(null);
    try {
      const next = await examApi<ClassResults>(
        `/api/tenant/exams/${termId}/results?classId=${classId}${sectionId ? `&sectionId=${sectionId}` : ""}`,
        { signal: ctrl.signal }
      );
      setRes(next);
    } catch (e) {
      if (isAbortError(e)) return;
      const msg = (e as Error).message || "Could not load class results.";
      setLoadError(msg);
      onNotify(msg);
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, [termId, classId, sectionId, onNotify]);

  useEffect(() => {
    void load();
    return () => abortRef.current?.abort();
  }, [load]);

  function openRemarks(r: StudentResult) {
    setEditing(r);
    setTeacherRemarks(r.teacherRemarks);
    setPrincipalRemarks(r.principalRemarks);
  }

  async function saveRemarks() {
    if (!editing) return;
    setBusy(true);
    try {
      await examApi(`/api/tenant/exams/${termId}/remarks`, {
        method: "PUT",
        json: {
          studentId: editing.studentId,
          teacherRemarks,
          ...(canWritePrincipalRemarks ? { principalRemarks } : {}),
        },
      });
      onNotify(`Remarks saved for ${editing.name}.`);
      setEditing(null);
      await load();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const printUrl = `/print/exams/result-cards?termId=${termId}&classId=${classId}${sectionId ? `&sectionId=${sectionId}` : ""}`;

  return (
    <div className="space-y-6">
      <Card className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <span className="block text-xs text-md-on-surface-variant mb-1">Exam term</span>
            <M3Select
              ariaLabel="Exam term"
              value={termId}
              onChange={onSelectTerm}
              options={[{ value: "", label: terms.length ? "Choose a term…" : "No terms yet" }, ...terms.map((t) => ({ value: t.id, label: t.name }))]}
            />
          </div>
          <div>
            <span className="block text-xs text-md-on-surface-variant mb-1">Class</span>
            <M3Select
              ariaLabel="Class"
              value={classId}
              onChange={(v) => { setClassId(v); setSectionId(""); }}
              options={data.classes.map((c) => ({ value: c.id, label: c.name }))}
            />
          </div>
          <div>
            <span className="block text-xs text-md-on-surface-variant mb-1">Section</span>
            <M3Select
              ariaLabel="Section"
              value={sectionId}
              onChange={setSectionId}
              options={[{ value: "", label: "All sections" }, ...sections.map((s) => ({ value: s.id, label: s.name }))]}
            />
          </div>
        </div>
      </Card>

      {loading && !res ? (
        <Card>
          <p className="text-sm text-md-on-surface-variant">Loading results…</p>
        </Card>
      ) : loadError && !res ? (
        <Card className="space-y-2.5">
          <p className="text-sm font-medium text-md-error" role="alert">
            {loadError}
          </p>
          <Button variant="tonal" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </Card>
      ) : !res ? (
        <Card>
          <EmptyState title="Choose a term and class" subtitle="Results are calculated from the marks entered for each paper." />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="Students"
              value={String(res.summary.students)}
              icon={<Users className="w-5 h-5" />}
              chipLabel={`${res.summary.complete} complete`}
              chipVariant="primary"
            />
            <StatCard
              label="Passed"
              value={String(res.summary.passed)}
              icon={<CheckCircle2 className="w-5 h-5" />}
              chipLabel="PASS"
              chipVariant="success"
            />
            <StatCard
              label="Failed"
              value={String(res.summary.failed)}
              icon={<XCircle className="w-5 h-5" />}
              chipLabel="FAIL"
              chipVariant={res.summary.failed ? "error" : "success"}
            />
            <StatCard
              label="Class average"
              value={res.summary.averagePercent === null ? "-" : `${res.summary.averagePercent}%`}
              icon={<Percent className="w-5 h-5" />}
              chipLabel={`${res.papers.length} papers`}
              chipVariant="primary"
            />
          </div>

          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold">
                  {res.className} · {res.term.name}
                </h3>
                <p className="text-xs text-md-on-surface-variant">
                  Positions use the whole class ({res.classSize} students). Incomplete results get no position.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="tonal"
                  size="sm"
                  icon={<FileDown className="w-4 h-4" />}
                  disabled={res.results.length === 0}
                  onClick={async () => {
                    const ok = await withPdfModule(
                      (pdf) => pdf.downloadExamResultsPdf(schoolInfoFromBootstrap(data), res),
                      onNotify
                    );
                    if (ok) onNotify(`Downloaded Exam Results Gazette PDF (${res.className}).`);
                  }}
                >
                  Download Results PDF
                </Button>
                <Button variant="filled" size="sm" icon={<Printer className="w-4 h-4" />} disabled={res.results.length === 0} onClick={() => window.open(printUrl, "_blank")}>
                  Print result cards
                </Button>
              </div>
            </div>
            {res.papers.length === 0 ? (
              <p className="text-sm text-md-on-surface-variant">This class has no papers in this term yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                      <th className="py-2 px-2 text-left font-medium">Roll</th>
                      <th className="py-2 px-2 text-left font-medium">Student</th>
                      {res.papers.map((p) => (
                        <th key={p.id} className="py-2 px-2 text-right font-medium whitespace-nowrap" title={`Out of ${p.totalMarks}`}>
                          {p.subjectName}
                        </th>
                      ))}
                      <th className="py-2 px-2 text-right font-medium">Total</th>
                      <th className="py-2 px-2 text-right font-medium">%</th>
                      <th className="py-2 px-2 text-left font-medium">Grade</th>
                      <th className="py-2 px-2 text-left font-medium">Position</th>
                      <th className="py-2 px-2 text-left font-medium">Result</th>
                      {canEnterRemarks && <th className="py-2 px-2" />}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-md-divider/60">
                    {res.results.map((r) => (
                      <tr key={r.studentId}>
                        <td className="py-1.5 px-2 font-mono text-xs">{r.rollNumber}</td>
                        <td className="py-1.5 px-2 font-medium whitespace-nowrap">
                          {r.name}
                          <span className="block text-[11px] text-md-on-surface-variant">{r.sectionName}</span>
                        </td>
                        {res.papers.map((p) => {
                          const s = r.subjects.find((x) => x.paperId === p.id);
                          return (
                            <td key={p.id} className={`py-1.5 px-2 text-right font-mono tabular-nums ${s?.passed === false ? "text-md-error font-semibold" : ""}`}>
                              {!s ? "—" : s.isAbsent ? "Abs" : s.pending ? "…" : s.obtained}
                            </td>
                          );
                        })}
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                          {r.obtainedMarks}/{r.totalMarks}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums">{r.complete ? r.percent : "-"}</td>
                        <td className="py-1.5 px-2 font-semibold">{r.grade}</td>
                        <td className="py-1.5 px-2 whitespace-nowrap">{ordinal(r.classPosition)}</td>
                        <td className="py-1.5 px-2">
                          <StatusChip
                            label={r.status === "INCOMPLETE" ? "Pending" : r.status}
                            variant={r.status === "PASS" ? "success" : r.status === "FAIL" ? "error" : "neutral"}
                          />
                        </td>
                        {canEnterRemarks && (
                          <td className="py-1.5 px-2 text-right">
                            <Button variant="icon" aria-label={`Remarks for ${r.name}`} title="Result card remarks" onClick={() => openRemarks(r)}>
                              <MessageSquareText className={`w-4 h-4 ${r.teacherRemarks || r.principalRemarks ? "text-md-primary" : ""}`} />
                            </Button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {editing && (
        <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] md-anim-fade flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <Card className="w-full max-w-lg space-y-4">
            <h3 className="text-base font-semibold">Result card remarks · {editing.name}</h3>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Class teacher remarks</span>
              <textarea className={`${inputClass} w-full h-24 py-2`} maxLength={400} value={teacherRemarks} onChange={(e) => setTeacherRemarks(e.target.value)} />
            </label>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">
                Principal remarks{canWritePrincipalRemarks ? "" : " (only the principal or owner can edit)"}
              </span>
              <textarea
                className={`${inputClass} w-full h-24 py-2`}
                maxLength={400}
                disabled={!canWritePrincipalRemarks}
                value={principalRemarks}
                onChange={(e) => setPrincipalRemarks(e.target.value)}
              />
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="text" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button variant="filled" disabled={busy} onClick={saveRemarks}>
                {busy ? "Saving…" : "Save remarks"}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
