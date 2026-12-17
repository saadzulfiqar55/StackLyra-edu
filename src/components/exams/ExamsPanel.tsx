"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Lock, Plus, Printer, Save, Send, Trash2, Unlock, Wand2 } from "lucide-react";
import { Button, Card, EmptyState, M3Select, StatusChip } from "@/components/ui/m3";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import { examApi, inputClass, isAbortError, type AcademicsOverview, type ExamPaper, type ExamTerm } from "./exam-api";

type PaperDraft = Pick<ExamPaper, "totalMarks" | "passMarks" | "examDate" | "startTime" | "endTime" | "teacherUserId" | "syllabus">;

export default function ExamsPanel({
  data,
  overview,
  terms,
  termId,
  onSelectTerm,
  onTermsChanged,
  onOpenStudio,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  overview: AcademicsOverview;
  terms: ExamTerm[];
  termId: string;
  onSelectTerm: (id: string) => void;
  onTermsChanged: () => Promise<void>;
  onOpenStudio?: () => void;
  onNotify: (msg: string) => void;
}) {
  const term = terms.find((t) => t.id === termId) ?? null;
  const [newName, setNewName] = useState("");
  const [newStart, setNewStart] = useState("");
  const [newEnd, setNewEnd] = useState("");
  const [classId, setClassId] = useState(data.classes[0]?.id ?? "");
  const [papers, setPapers] = useState<ExamPaper[]>([]);
  const [papersLoading, setPapersLoading] = useState(false);
  const [papersError, setPapersError] = useState("");
  const [drafts, setDrafts] = useState<Record<string, PaperDraft>>({});
  const [totalMarks, setTotalMarks] = useState("100");
  const [passPercent, setPassPercent] = useState("33");
  const [busy, setBusy] = useState(false);
  const papersAbortRef = React.useRef<AbortController | null>(null);

  const loadPapers = useCallback(async () => {
    papersAbortRef.current?.abort();
    if (!termId || !classId) {
      setPapers([]);
      setPapersError("");
      setPapersLoading(false);
      return;
    }
    const ctrl = new AbortController();
    papersAbortRef.current = ctrl;
    setPapersLoading(true);
    setPapersError("");
    setPapers([]);
    setDrafts({});
    try {
      const res = await examApi<{ papers: ExamPaper[] }>(
        `/api/tenant/exams/${termId}/papers?classId=${classId}`,
        { signal: ctrl.signal }
      );
      setPapers(res.papers);
      setDrafts({});
    } catch (e) {
      if (isAbortError(e)) return;
      const msg = (e as Error).message || "Could not load exam papers.";
      setPapersError(msg);
      onNotify(msg);
    } finally {
      if (!ctrl.signal.aborted) setPapersLoading(false);
    }
  }, [termId, classId, onNotify]);

  useEffect(() => {
    void loadPapers();
    return () => papersAbortRef.current?.abort();
  }, [loadPapers]);

  async function run<T>(fn: () => Promise<T>, ok: string, after?: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
      if (ok) onNotify(ok);
      if (after) await after();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const createTerm = () =>
    run(
      async () => {
        const res = await examApi<{ term: { id: string } }>("/api/tenant/exams", {
          method: "POST",
          json: { name: newName.trim(), startDate: newStart || null, endDate: newEnd || null },
        });
        setNewName("");
        setNewStart("");
        setNewEnd("");
        onSelectTerm(res.term.id);
      },
      "Exam term created.",
      onTermsChanged
    );

  const patchTerm = (patch: Record<string, unknown>, msg: string) =>
    run(() => examApi(`/api/tenant/exams/${termId}`, { method: "PATCH", json: patch }), msg, onTermsChanged);

  const deleteTerm = () => {
    if (!term || !window.confirm(`Delete "${term.name}" and all its papers?`)) return;
    void run(() => examApi(`/api/tenant/exams/${termId}`, { method: "DELETE" }), "Exam term deleted.", async () => {
      onSelectTerm("");
      await onTermsChanged();
    });
  };

  const generate = () =>
    run(
      async () => {
        const res = await examApi<{ created: number; skipped: number }>(`/api/tenant/exams/${termId}/papers`, {
          method: "POST",
          json: { classId, totalMarks: Number(totalMarks), passPercent: Number(passPercent) },
        });
        onNotify(`Created ${res.created} paper(s)${res.skipped ? `; ${res.skipped} already existed` : ""}.`);
      },
      "",
      async () => {
        await loadPapers();
        await onTermsChanged();
      }
    );

  const draftFor = (p: ExamPaper): PaperDraft =>
    drafts[p.id] ?? {
      totalMarks: p.totalMarks,
      passMarks: p.passMarks,
      examDate: p.examDate,
      startTime: p.startTime,
      endTime: p.endTime,
      teacherUserId: p.teacherUserId,
      syllabus: p.syllabus,
    };
  const setDraft = (p: ExamPaper, patch: Partial<PaperDraft>) =>
    setDrafts((prev) => ({ ...prev, [p.id]: { ...draftFor(p), ...patch } }));

  const savePaper = (p: ExamPaper) =>
    run(
      () =>
        examApi(`/api/tenant/exams/papers/${p.id}`, {
          method: "PATCH",
          json: { ...draftFor(p), totalMarks: Number(draftFor(p).totalMarks), passMarks: Number(draftFor(p).passMarks) },
        }),
      `${p.subjectName} saved.`,
      loadPapers
    );

  const deletePaper = (p: ExamPaper) => {
    if (!window.confirm(`Remove the ${p.subjectName} paper?`)) return;
    void run(() => examApi(`/api/tenant/exams/papers/${p.id}`, { method: "DELETE" }), `${p.subjectName} removed.`, async () => {
      await loadPapers();
      await onTermsChanged();
    });
  };

  const teacherOptions = [{ value: "", label: "No teacher" }, ...overview.teachers.map((t) => ({ value: t.id, label: t.fullName }))];

  return (
    <div className="space-y-6">
      <Card className="space-y-4">
        <h3 className="text-base font-semibold">Exam terms</h3>
        <div className="flex flex-wrap gap-2">
          {terms.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onSelectTerm(t.id)}
              className={`px-3.5 py-2 rounded-xl border text-sm text-left transition ${
                t.id === termId
                  ? "bg-md-secondary-container border-transparent text-md-on-secondary-container"
                  : "bg-md-surface-container-lowest border-md-outline-variant/60 hover:bg-md-surface-container-low"
              }`}
            >
              <div className="font-medium">{t.name}</div>
              <div className="text-[11px] opacity-80">
                {t.paperCount} papers · {t.status === "PUBLISHED" ? "Published" : "Draft"}
                {t.marksLocked ? " · Locked" : ""}
              </div>
            </button>
          ))}
        </div>
        <form
          className="flex flex-wrap items-end gap-2 pt-2 border-t border-md-divider"
          onSubmit={(e) => {
            e.preventDefault();
            if (newName.trim().length >= 2) void createTerm();
          }}
        >
          <label className="text-xs space-y-1">
            <span className="block text-md-on-surface-variant">New term name</span>
            <input className={`${inputClass} w-56`} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. First Term 2026" />
          </label>
          <label className="text-xs space-y-1">
            <span className="block text-md-on-surface-variant">Starts</span>
            <input type="date" className={inputClass} value={newStart} onChange={(e) => setNewStart(e.target.value)} />
          </label>
          <label className="text-xs space-y-1">
            <span className="block text-md-on-surface-variant">Ends</span>
            <input type="date" className={inputClass} value={newEnd} onChange={(e) => setNewEnd(e.target.value)} />
          </label>
          <Button type="submit" variant="tonal" size="sm" disabled={busy || newName.trim().length < 2} icon={<Plus className="w-4 h-4" />}>
            Create term
          </Button>
        </form>
      </Card>

      {!term ? (
        <Card>
          <EmptyState title="No exam term selected" subtitle="Create a term (e.g. First Term, Mid Term, Monthly Test) to set up its papers." />
        </Card>
      ) : (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h3 className="text-base font-semibold">{term.name}</h3>
              <StatusChip label={term.status === "PUBLISHED" ? "Published" : "Draft"} variant={term.status === "PUBLISHED" ? "success" : "neutral"} />
              {term.marksLocked && <StatusChip label="Marks locked" variant="warning" />}
            </div>
            <div className="flex flex-wrap gap-2">
              {onOpenStudio && (
                <Button
                  variant="tonal"
                  size="sm"
                  icon={<Wand2 className="w-4 h-4" />}
                  onClick={onOpenStudio}
                >
                  Auto-Schedule Studio
                </Button>
              )}
              <Button
                variant="outlined"
                size="sm"
                icon={<Printer className="w-4 h-4" />}
                onClick={() => window.open(`/print/exams/date-sheet?termId=${term.id}`, "_blank", "noopener,noreferrer")}
              >
                Date sheet
              </Button>
              <Button
                variant="outlined"
                size="sm"
                disabled={busy}
                icon={term.marksLocked ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                onClick={() => patchTerm({ marksLocked: !term.marksLocked }, term.marksLocked ? "Marks unlocked." : "Marks locked.")}
              >
                {term.marksLocked ? "Unlock marks" : "Lock marks"}
              </Button>
              <Button
                variant={term.status === "PUBLISHED" ? "outlined" : "filled"}
                size="sm"
                disabled={busy}
                icon={<Send className="w-4 h-4" />}
                onClick={() =>
                  patchTerm(
                    { status: term.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED" },
                    term.status === "PUBLISHED" ? "Results unpublished." : "Results published."
                  )
                }
              >
                {term.status === "PUBLISHED" ? "Unpublish" : "Publish results"}
              </Button>
              {term.marksCount === 0 && (
                <Button variant="icon" aria-label="Delete term" onClick={deleteTerm}>
                  <Trash2 className="w-4 h-4" />
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-2 rounded-xl bg-md-surface-container-low p-3">
            <div className="w-52">
              <span className="block text-xs text-md-on-surface-variant mb-1">Class</span>
              <M3Select ariaLabel="Class" value={classId} onChange={setClassId} options={data.classes.map((c) => ({ value: c.id, label: c.name }))} />
            </div>
            <label className="text-xs space-y-1">
              <span className="block text-md-on-surface-variant">Marks per paper</span>
              <input className={`${inputClass} w-24 font-mono`} type="number" min={1} value={totalMarks} onChange={(e) => setTotalMarks(e.target.value)} />
            </label>
            <label className="text-xs space-y-1">
              <span className="block text-md-on-surface-variant">Pass %</span>
              <input className={`${inputClass} w-20 font-mono`} type="number" min={0} max={100} value={passPercent} onChange={(e) => setPassPercent(e.target.value)} />
            </label>
            <Button variant="tonal" size="sm" disabled={busy || !classId} onClick={generate} icon={<Plus className="w-4 h-4" />}>
              Create papers from class subjects
            </Button>
          </div>

          {papersLoading ? (
            <p className="text-sm text-md-on-surface-variant">Loading papers…</p>
          ) : papersError ? (
            <div className="space-y-2">
              <p className="text-sm font-medium text-md-error" role="alert">
                {papersError}
              </p>
              <Button variant="tonal" size="sm" onClick={() => void loadPapers()}>
                Retry
              </Button>
            </div>
          ) : papers.length === 0 ? (
            <p className="text-sm text-md-on-surface-variant">
              No papers for this class yet. Make sure the class has subjects (Setup tab), then create papers.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm md-table">
                <thead>
                  <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                    <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Subject</th>
                    <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Date</th>
                    <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Time</th>
                    <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Total</th>
                    <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Pass</th>
                    <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Teacher</th>
                    <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Marks</th>
                    <th className="py-2.5 px-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-md-divider/60">
                  {papers.map((p) => {
                    const d = draftFor(p);
                    const dirty = Boolean(drafts[p.id]);
                    return (
                      <tr key={p.id}>
                        <td className="py-2 px-3 font-medium whitespace-nowrap">
                          {p.subjectName}
                          {p.studyGroupName && <span className="block text-[11px] text-md-on-surface-variant">{p.studyGroupName} only</span>}
                        </td>
                        <td className="py-2 px-3">
                          <input type="date" className={inputClass} value={d.examDate ?? ""} aria-label={`${p.subjectName} date`} onChange={(e) => setDraft(p, { examDate: e.target.value || null })} />
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <input type="time" className={`${inputClass} w-[104px]`} value={d.startTime ?? ""} aria-label={`${p.subjectName} start time`} onChange={(e) => setDraft(p, { startTime: e.target.value || null })} />
                          <span className="mx-1 text-md-on-surface-variant">–</span>
                          <input type="time" className={`${inputClass} w-[104px]`} value={d.endTime ?? ""} aria-label={`${p.subjectName} end time`} onChange={(e) => setDraft(p, { endTime: e.target.value || null })} />
                        </td>
                        <td className="py-2 px-3">
                          <input type="number" min={1} className={`${inputClass} w-20 font-mono`} value={d.totalMarks} aria-label={`${p.subjectName} total marks`} onChange={(e) => setDraft(p, { totalMarks: Number(e.target.value) })} />
                        </td>
                        <td className="py-2 px-3">
                          <input type="number" min={0} className={`${inputClass} w-20 font-mono`} value={d.passMarks} aria-label={`${p.subjectName} pass marks`} onChange={(e) => setDraft(p, { passMarks: Number(e.target.value) })} />
                        </td>
                        <td className="py-2 px-3 min-w-[170px]">
                          <M3Select ariaLabel={`${p.subjectName} teacher`} value={d.teacherUserId ?? ""} onChange={(v) => setDraft(p, { teacherUserId: v || null })} options={teacherOptions} />
                        </td>
                        <td className="py-2 px-3 text-xs text-md-on-surface-variant whitespace-nowrap">{p.marksEntered} entered</td>
                        <td className="py-2 px-3 whitespace-nowrap text-right">
                          <Button variant={dirty ? "filled" : "text"} size="sm" disabled={busy || !dirty} onClick={() => savePaper(p)} icon={<Save className="w-3.5 h-3.5" />}>
                            Save
                          </Button>
                          {p.marksEntered === 0 && (
                            <Button variant="icon" aria-label={`Remove ${p.subjectName}`} onClick={() => deletePaper(p)}>
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
