"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Printer, Save } from "lucide-react";
import { Button, Card, EmptyState, M3Select, SegmentedButton, StatusChip } from "@/components/ui/m3";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import ClassMarksSheetPanel from "./ClassMarksSheetPanel";
import {
  examApi,
  inputClass,
  isAbortError,
  sanitizeObtainedMarkInput,
  type ExamPaper,
  type ExamTerm,
  type MarksSheet,
} from "./exam-api";

type Entry = { obtained: string; isAbsent: boolean; remarks: string };
type EntryMode = "SINGLE" | "CLASS_GRID";

export default function MarksPanel({
  data,
  terms,
  termId,
  onSelectTerm,
  canManage,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  terms: ExamTerm[];
  termId: string;
  onSelectTerm: (id: string) => void;
  canManage: boolean;
  onNotify: (msg: string) => void;
}) {
  const [mode, setMode] = useState<EntryMode>("CLASS_GRID");
  const [papers, setPapers] = useState<ExamPaper[]>([]);
  const [papersLoading, setPapersLoading] = useState(false);
  const [papersError, setPapersError] = useState("");
  const [paperId, setPaperId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [sheet, setSheet] = useState<MarksSheet | null>(null);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [sheetError, setSheetError] = useState("");
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const sheetAbortRef = React.useRef<AbortController | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    setPaperId("");
    setSheet(null);
    setSheetError("");
    setPapers([]);
    setPapersError("");
    if (!termId) return;
    // Teachers only ever get their own papers here; principals see every paper.
    setPapersLoading(true);
    examApi<{ papers: ExamPaper[] }>(
      `/api/tenant/exams/${termId}/papers${canManage ? "" : "?mine=1"}`,
      { signal: ctrl.signal }
    )
      .then((res) => setPapers(res.papers))
      .catch((e) => {
        if (isAbortError(e)) return;
        const msg = (e as Error).message || "Could not load papers.";
        setPapersError(msg);
        onNotify(msg);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setPapersLoading(false);
      });
    return () => ctrl.abort();
  }, [termId, canManage, onNotify]);

  const loadSheet = useCallback(async () => {
    sheetAbortRef.current?.abort();
    if (!paperId) {
      setSheet(null);
      setSheetError("");
      setSheetLoading(false);
      return;
    }
    const ctrl = new AbortController();
    sheetAbortRef.current = ctrl;
    setSheetLoading(true);
    setSheetError("");
    setSheet(null);
    setDirty(false);
    try {
      const res = await examApi<MarksSheet>(
        `/api/tenant/exams/papers/${paperId}/marks${sectionId ? `?sectionId=${sectionId}` : ""}`,
        { signal: ctrl.signal }
      );
      setSheet(res);
      setEntries(
        Object.fromEntries(
          res.roster.map((r) => [
            r.studentId,
            { obtained: r.obtained === null ? "" : String(r.obtained), isAbsent: r.isAbsent, remarks: r.remarks },
          ])
        )
      );
      setDirty(false);
    } catch (e) {
      if (isAbortError(e)) return;
      const msg = (e as Error).message || "Could not load marks sheet.";
      setSheetError(msg);
      onNotify(msg);
    } finally {
      if (!ctrl.signal.aborted) setSheetLoading(false);
    }
  }, [paperId, sectionId, onNotify]);

  useEffect(() => {
    void loadSheet();
    return () => sheetAbortRef.current?.abort();
  }, [loadSheet]);

  const paperOptions = useMemo(
    () => [
      {
        value: "",
        label: papersLoading ? "Loading papers…" : papers.length ? "Choose a paper…" : "No papers available",
      },
      ...papers.map((p) => ({
        value: p.id,
        label: `${p.className} · ${p.subjectName}${p.studyGroupName ? ` (${p.studyGroupName})` : ""}`,
      })),
    ],
    [papers, papersLoading]
  );

  const total = sheet?.paper.totalMarks ?? 0;
  const invalid = sheet
    ? sheet.roster.filter((r) => {
        const e = entries[r.studentId];
        if (!e || e.isAbsent || e.obtained === "") return false;
        const n = Number(e.obtained);
        return Number.isNaN(n) || n < 0 || n > total;
      })
    : [];

  async function save() {
    if (!sheet) return;
    if (invalid.length) {
      onNotify(`Fix ${invalid.length} mark(s) outside 0–${total} first.`);
      return;
    }
    setBusy(true);
    try {
      const res = await examApi<{ saved: number; cleared: number }>(`/api/tenant/exams/papers/${sheet.paper.id}/marks`, {
        method: "PUT",
        json: {
          entries: sheet.roster.map((r) => {
            const e = entries[r.studentId];
            return {
              studentId: r.studentId,
              obtained: e.isAbsent || e.obtained === "" ? null : Number(e.obtained),
              isAbsent: e.isAbsent,
              remarks: e.remarks,
            };
          }),
        },
      });
      onNotify(`Saved marks for ${res.saved} student(s).`);
      await loadSheet();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const locked = Boolean(sheet?.term.marksLocked);
  const [rejectedStudentId, setRejectedStudentId] = useState<string | null>(null);
  const update = (studentId: string, patch: Partial<Entry>) => {
    setEntries((prev) => ({ ...prev, [studentId]: { ...prev[studentId], ...patch } }));
    setDirty(true);
  };
  const handleObtainedChange = (studentId: string, raw: string) => {
    const check = sanitizeObtainedMarkInput(raw, total);
    if (!check.ok) {
      if (check.exceededMax) {
        setRejectedStudentId(studentId);
        onNotify(
          `${sheet?.paper.subjectName ?? "Paper"}: obtained marks cannot exceed total marks (${total}).`
        );
        setTimeout(() => {
          setRejectedStudentId((cur) => (cur === studentId ? null : cur));
        }, 1200);
      }
      return;
    }
    update(studentId, { obtained: check.value });
  };
  const enteredCount = sheet ? sheet.roster.filter((r) => entries[r.studentId]?.isAbsent || entries[r.studentId]?.obtained !== "").length : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedButton
          value={mode}
          onChange={setMode}
          options={[
            { value: "CLASS_GRID", label: "Class sheet (all subjects)" },
            { value: "SINGLE", label: "Single paper + remarks" },
          ]}
        />
      </div>

      {mode === "CLASS_GRID" ? (
        <ClassMarksSheetPanel
          data={data}
          terms={terms}
          termId={termId}
          onSelectTerm={onSelectTerm}
          canManage={canManage}
          onNotify={onNotify}
        />
      ) : (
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
            <span className="block text-xs text-md-on-surface-variant mb-1">Paper</span>
            <M3Select ariaLabel="Paper" value={paperId} onChange={(v) => { setPaperId(v); setSectionId(""); }} options={paperOptions} disabled={!termId} />
          </div>
          <div>
            <span className="block text-xs text-md-on-surface-variant mb-1">Section</span>
            <M3Select
              ariaLabel="Section"
              value={sectionId}
              onChange={setSectionId}
              disabled={!sheet}
              options={[{ value: "", label: "All sections" }, ...(sheet?.sections ?? []).map((s) => ({ value: s.id, label: s.name }))]}
            />
          </div>
        </div>
        {papersError && (
          <p className="text-xs text-md-error font-medium" role="alert">
            {papersError}
          </p>
        )}
        {!canManage && termId && !papersLoading && !papersError && papers.length === 0 && (
          <p className="text-xs text-md-on-surface-variant">
            No papers in this term are assigned to you. Ask the principal to assign you as the teacher for your subjects.
          </p>
        )}
      </Card>

      {sheetLoading && !sheet ? (
        <Card>
          <p className="text-sm text-md-on-surface-variant">Loading marks sheet…</p>
        </Card>
      ) : sheetError && !sheet ? (
        <Card className="space-y-2.5">
          <p className="text-sm font-medium text-md-error" role="alert">
            {sheetError}
          </p>
          <Button variant="tonal" size="sm" onClick={() => void loadSheet()}>
            Retry
          </Button>
        </Card>
      ) : !sheet ? (
        <Card>
          <EmptyState title="Choose a paper" subtitle="Pick an exam term and a paper to enter or review marks." />
        </Card>
      ) : (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold">
                {sheet.paper.className} · {sheet.paper.subjectName}
              </h3>
              <p className="text-xs text-md-on-surface-variant">
                {sheet.term.name} · Total {sheet.paper.totalMarks} · Pass {sheet.paper.passMarks}
                {sheet.paper.teacherName ? ` · ${sheet.paper.teacherName}` : ""} · {enteredCount}/{sheet.roster.length} entered
              </p>
            </div>
            <div className="flex items-center gap-2">
              {locked && <StatusChip label="Marks locked" variant="warning" />}
              <Button
                variant="outlined"
                size="sm"
                icon={<Printer className="w-4 h-4" />}
                onClick={() => window.open(`/print/exams/award-list?paperId=${sheet.paper.id}${sectionId ? `&sectionId=${sectionId}` : ""}`, "_blank", "noopener,noreferrer")}
              >
                Award list
              </Button>
              <Button variant="filled" size="sm" disabled={busy || locked || !dirty} onClick={save} icon={<Save className="w-4 h-4" />}>
                {busy ? "Saving…" : "Save marks"}
              </Button>
            </div>
          </div>
          {locked && (
            <div className="p-3 rounded-xl bg-md-warning-container text-md-on-warning-container text-sm">
              Marks for this term are locked. Ask the principal to unlock them to make changes.
            </div>
          )}
          {sheet.roster.length === 0 ? (
            <p className="text-sm text-md-on-surface-variant">No active students are enrolled for this paper.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm md-table">
                <thead>
                  <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                    <th className="py-2 px-2 text-left font-medium">Roll</th>
                    <th className="py-2 px-2 text-left font-medium">Student</th>
                    <th className="py-2 px-2 text-left font-medium">Section</th>
                    <th className="py-2 px-2 text-left font-medium">Marks / {total}</th>
                    <th className="py-2 px-2 text-left font-medium">Absent</th>
                    <th className="py-2 px-2 text-left font-medium">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-md-divider/60">
                  {sheet.roster.map((r) => {
                    const e = entries[r.studentId];
                    const bad = invalid.some((x) => x.studentId === r.studentId);
                    const failing = !e.isAbsent && e.obtained !== "" && Number(e.obtained) < sheet.paper.passMarks;
                    return (
                      <tr key={r.studentId}>
                        <td className="py-1.5 px-2 font-mono text-xs">{r.rollNumber}</td>
                        <td className="py-1.5 px-2 font-medium">{r.name}</td>
                        <td className="py-1.5 px-2 text-xs text-md-on-surface-variant">{r.sectionName}</td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            disabled={locked || e.isAbsent}
                            value={e.isAbsent ? "" : e.obtained}
                            placeholder={e.isAbsent ? "ABS" : `0–${total}`}
                            title={`Max marks: ${total}`}
                            aria-label={`Marks for ${r.name} (max ${total})`}
                            aria-invalid={bad || rejectedStudentId === r.studentId || undefined}
                            onChange={(ev) => handleObtainedChange(r.studentId, ev.target.value)}
                            className={`${inputClass} w-24 font-mono ${bad || rejectedStudentId === r.studentId ? "border-md-error ring-2 ring-md-error/20" : failing ? "text-md-error" : ""}`}
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="checkbox"
                            disabled={locked}
                            checked={e.isAbsent}
                            aria-label={`${r.name} absent`}
                            onChange={(ev) => update(r.studentId, { isAbsent: ev.target.checked })}
                            className="w-4 h-4"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            disabled={locked}
                            value={e.remarks}
                            maxLength={200}
                            aria-label={`Remarks for ${r.name}`}
                            onChange={(ev) => update(r.studentId, { remarks: ev.target.value })}
                            className={`${inputClass} w-full min-w-[160px]`}
                          />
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
      )}
    </div>
  );
}
