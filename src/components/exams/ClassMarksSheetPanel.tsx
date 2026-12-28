"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Save, SlidersHorizontal, Upload } from "lucide-react";
import { Button, Card, EmptyState, M3Select, StatusChip } from "@/components/ui/m3";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import {
  examApi,
  inputClass,
  isAbortError,
  ordinal,
  sanitizeObtainedMarkInput,
  type ClassMarksSheet,
  type ExamTerm,
  type GradeBand,
} from "./exam-api";

type CellState = { obtained: string; isAbsent: boolean };
type MaxDraft = { totalMarks: string; passMarks: string };

function gradeFor(percent: number, bands: GradeBand[]): GradeBand {
  const sorted = [...bands].sort((a, b) => b.minPercent - a.minPercent);
  return (
    sorted.find((b) => percent >= b.minPercent) ??
    sorted[sorted.length - 1] ?? { label: "-", minPercent: 0, remark: "", isFail: false }
  );
}

/** Simple RFC-4180 CSV parser (handles quoted cells and commas inside quotes). */
function parseCsvLines(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c !== "")) rows.push(row);
  return rows;
}

const FORMULA_RE = /^[=+\-@\t\r]/;
function csvEscape(v: string | number): string {
  const raw = String(v);
  const safe = FORMULA_RE.test(raw) ? `'${raw}` : raw;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export default function ClassMarksSheetPanel({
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
  const [classId, setClassId] = useState(data.classes[0]?.id ?? "");
  const [sectionId, setSectionId] = useState("");
  const [sheet, setSheet] = useState<ClassMarksSheet | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cells, setCells] = useState<Record<string, CellState>>({});
  const [dirtyKeys, setDirtyKeys] = useState<Set<string>>(new Set());
  const [busySave, setBusySave] = useState(false);

  // Max marks editor state
  const [showMaxBar, setShowMaxBar] = useState(false);
  const [maxDrafts, setMaxDrafts] = useState<Record<string, MaxDraft>>({});
  const [applyAllMax, setApplyAllMax] = useState("100");
  const [applyAllPassPct, setApplyAllPassPct] = useState("33");
  const [busyMax, setBusyMax] = useState(false);
  const [rejectedCellKey, setRejectedCellKey] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadSheet = useCallback(async () => {
    abortRef.current?.abort();
    if (!termId || !classId) {
      setSheet(null);
      setError("");
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setError("");
    try {
      const res = await examApi<ClassMarksSheet>(
        `/api/tenant/exams/${encodeURIComponent(termId)}/class-sheet?classId=${encodeURIComponent(classId)}${sectionId ? `&sectionId=${encodeURIComponent(sectionId)}` : ""}`,
        { signal: ctrl.signal }
      );
      setSheet(res);
      const nextCells: Record<string, CellState> = {};
      for (const m of res.marks) {
        nextCells[`${m.paperId}:${m.studentId}`] = {
          obtained: m.obtained === null ? "" : String(m.obtained),
          isAbsent: m.isAbsent,
        };
      }
      setCells(nextCells);
      setDirtyKeys(new Set());
      setMaxDrafts(
        Object.fromEntries(
          res.papers.map((p) => [
            p.id,
            { totalMarks: String(p.totalMarks), passMarks: String(p.passMarks) },
          ])
        )
      );
    } catch (e) {
      if (isAbortError(e)) return;
      const msg = (e as Error).message || "Could not load class marks sheet.";
      setError(msg);
      onNotify(msg);
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, [termId, classId, sectionId, onNotify]);

  useEffect(() => {
    void loadSheet();
    return () => abortRef.current?.abort();
  }, [loadSheet]);

  const locked = Boolean(sheet?.term.marksLocked);

  const updateCell = (paperId: string, studentId: string, patch: Partial<CellState>) => {
    const key = `${paperId}:${studentId}`;
    setCells((prev) => {
      const cur = prev[key] ?? { obtained: "", isAbsent: false };
      return { ...prev, [key]: { ...cur, ...patch } };
    });
    setDirtyKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  const handleObtainedChange = (
    paperId: string,
    subjectName: string,
    maxMarks: number,
    studentId: string,
    raw: string
  ) => {
    const check = sanitizeObtainedMarkInput(raw, maxMarks);
    if (!check.ok) {
      if (check.exceededMax) {
        const key = `${paperId}:${studentId}`;
        setRejectedCellKey(key);
        onNotify(`${subjectName}: obtained marks cannot exceed total marks (${maxMarks}).`);
        setTimeout(() => {
          setRejectedCellKey((cur) => (cur === key ? null : cur));
        }, 1200);
      }
      return;
    }
    updateCell(paperId, studentId, { obtained: check.value });
  };

  // Validate all dirty editable cells + live student totals, %, grade, and tie-safe positions.
  const { invalidKeys, liveStats } = useMemo(() => {
    const bad = new Set<string>();
    const stats = new Map<
      string,
      {
        obtained: number;
        total: number;
        percent: number;
        grade: string;
        status: "PASS" | "FAIL" | "INCOMPLETE";
        position: number | null;
      }
    >();
    if (!sheet) return { invalidKeys: bad, liveStats: stats };

    const rowsForRank: Array<{
      studentId: string;
      status: "PASS" | "FAIL" | "INCOMPLETE";
      percent: number;
      obtained: number;
    }> = [];

    for (const stu of sheet.roster) {
      let grandTotal = 0;
      let grandObt = 0;
      let complete = false;
      let applicableCount = 0;
      let pendingCount = 0;
      let failedCount = 0;

      for (const p of sheet.papers) {
        if (p.studyGroupId && stu.studyGroupId !== p.studyGroupId) continue;
        applicableCount += 1;
        grandTotal += p.totalMarks;
        const key = `${p.id}:${stu.studentId}`;
        const cell = cells[key] ?? { obtained: "", isAbsent: false };
        if (cell.isAbsent) {
          failedCount += 1;
        } else if (cell.obtained === "") {
          pendingCount += 1;
        } else {
          const val = Number(cell.obtained);
          if (!Number.isFinite(val) || val < 0 || val > p.totalMarks) {
            bad.add(key);
            pendingCount += 1;
          } else {
            grandObt += val;
            if (val < p.passMarks) failedCount += 1;
          }
        }
      }

      complete = applicableCount > 0 && pendingCount === 0;
      const percent = grandTotal > 0 ? Math.round((grandObt / grandTotal) * 10000) / 100 : 0;
      const band = gradeFor(percent, sheet.gradeBands);
      const status: "PASS" | "FAIL" | "INCOMPLETE" = !complete
        ? "INCOMPLETE"
        : failedCount > 0 || band.isFail
        ? "FAIL"
        : "PASS";
      stats.set(stu.studentId, {
        obtained: Math.round(grandObt * 100) / 100,
        total: Math.round(grandTotal * 100) / 100,
        percent,
        grade: complete ? band.label : "-",
        status,
        position: null,
      });
      if (complete) {
        rowsForRank.push({ studentId: stu.studentId, status, percent, obtained: grandObt });
      }
    }

    rowsForRank.sort(
      (a, b) =>
        (a.status === "PASS" ? 0 : 1) - (b.status === "PASS" ? 0 : 1) ||
        b.percent - a.percent ||
        b.obtained - a.obtained
    );
    let lastPct: number | null = null;
    let lastStatus: string | null = null;
    let lastPos = 0;
    rowsForRank.forEach((r, idx) => {
      if (lastPct === null || r.percent !== lastPct || r.status !== lastStatus) {
        lastPos = idx + 1;
        lastPct = r.percent;
        lastStatus = r.status;
      }
      const entry = stats.get(r.studentId);
      if (entry) entry.position = lastPos;
    });

    return { invalidKeys: bad, liveStats: stats };
  }, [sheet, cells]);

  async function saveAllMarks() {
    if (!sheet) return;
    if (invalidKeys.size > 0) {
      onNotify(`Fix ${invalidKeys.size} invalid mark cell(s) before saving.`);
      return;
    }
    const editablePaperIds = new Set(sheet.papers.filter((p) => p.canEdit).map((p) => p.id));
    const entries: Array<{
      paperId: string;
      studentId: string;
      obtained: number | null;
      isAbsent: boolean;
    }> = [];

    for (const key of dirtyKeys) {
      const [paperId, studentId] = key.split(":");
      if (!editablePaperIds.has(paperId)) continue;
      const cell = cells[key] ?? { obtained: "", isAbsent: false };
      entries.push({
        paperId,
        studentId,
        obtained: cell.isAbsent || cell.obtained === "" ? null : Number(cell.obtained),
        isAbsent: cell.isAbsent,
      });
    }

    if (entries.length === 0) {
      onNotify("No editable mark changes to save.");
      return;
    }

    setBusySave(true);
    try {
      const res = await examApi<{ saved: number; cleared: number; papersTouched: number }>(
        `/api/tenant/exams/${encodeURIComponent(sheet.term.id)}/class-sheet`,
        {
          method: "PUT",
          json: { classId: sheet.classId, entries },
        }
      );
      onNotify(
        `Saved ${res.saved} mark(s)${res.cleared ? `, cleared ${res.cleared}` : ""} across ${res.papersTouched} subject(s).`
      );
      await loadSheet();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusySave(false);
    }
  }

  function applyMaxToAll() {
    if (!sheet) return;
    const total = Number(applyAllMax);
    const pct = Number(applyAllPassPct);
    if (!Number.isFinite(total) || total <= 0 || total > 1000) {
      onNotify("Enter a valid max marks value between 1 and 1000.");
      return;
    }
    const pass =
      Number.isFinite(pct) && pct >= 0 && pct <= 100
        ? Math.round(total * pct) / 100
        : Math.round(total * 33) / 100;
    setMaxDrafts(
      Object.fromEntries(
        sheet.papers.map((p) => [p.id, { totalMarks: String(total), passMarks: String(pass) }])
      )
    );
  }

  async function saveMaxMarks() {
    if (!sheet) return;
    const updates: Array<{ paperId: string; totalMarks: number; passMarks: number }> = [];
    for (const p of sheet.papers) {
      const draft = maxDrafts[p.id];
      if (!draft) continue;
      const totalMarks = Number(draft.totalMarks);
      const passMarks = Number(draft.passMarks);
      if (
        !Number.isFinite(totalMarks) ||
        totalMarks <= 0 ||
        totalMarks > 1000 ||
        !Number.isFinite(passMarks) ||
        passMarks < 0 ||
        passMarks > totalMarks
      ) {
        onNotify(`Check max/pass marks for ${p.subjectName} (pass must be <= total).`);
        return;
      }
      if (totalMarks !== p.totalMarks || passMarks !== p.passMarks) {
        updates.push({ paperId: p.id, totalMarks, passMarks });
      }
    }
    if (updates.length === 0) {
      onNotify("No max marks changed.");
      return;
    }
    setBusyMax(true);
    try {
      const res = await examApi<{ updated: number }>(
        `/api/tenant/exams/${encodeURIComponent(sheet.term.id)}/papers/bulk-max`,
        {
          method: "PATCH",
          json: { classId: sheet.classId, updates },
        }
      );
      onNotify(`Updated max marks for ${res.updated} subject(s).`);
      await loadSheet();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusyMax(false);
    }
  }

  function downloadCsvTemplate() {
    if (!sheet) return;
    const editablePapers = sheet.papers.filter((p) => p.canEdit);
    const header = [
      "AdmissionNo",
      "RollNo",
      "StudentName",
      ...editablePapers.map((p) => p.subjectName),
    ];
    const rows = sheet.roster.map((stu) => [
      stu.admissionNo,
      stu.rollNumber,
      stu.name,
      ...editablePapers.map((p) => {
        if (p.studyGroupId && stu.studyGroupId !== p.studyGroupId) return "";
        const c = cells[`${p.id}:${stu.studentId}`];
        if (!c) return "";
        return c.isAbsent ? "ABS" : c.obtained;
      }),
    ]);
    const csv = [header, ...rows].map((r) => r.map(csvEscape).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Marks-Template-${sheet.className}-${sheet.term.name}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify("Downloaded CSV marks template.");
  }

  async function handleCsvUpload(file: File | undefined) {
    if (!file || !sheet) return;
    try {
      const text = await file.text();
      const rows = parseCsvLines(text);
      if (rows.length < 2) {
        onNotify("CSV file must include a header row and at least one student row.");
        return;
      }
      const headers = rows[0].map((h) => h.toLowerCase().trim());
      const admIdx = headers.findIndex((h) =>
        ["admissionno", "admission no", "admission #", "adm", "adm no", "id"].includes(h)
      );
      const rollIdx = headers.findIndex((h) =>
        ["rollno", "roll no", "roll #", "roll"].includes(h)
      );
      if (admIdx === -1 && rollIdx === -1) {
        onNotify('CSV must contain an "AdmissionNo" or "RollNo" column.');
        return;
      }

      const paperByColIdx = new Map<number, ClassMarksSheet["papers"][number]>();
      for (let c = 0; c < headers.length; c++) {
        if (c === admIdx || c === rollIdx) continue;
        const h = headers[c];
        const match = sheet.papers.find(
          (p) => p.canEdit && p.subjectName.toLowerCase().trim() === h
        );
        if (match) paperByColIdx.set(c, match);
      }
      if (paperByColIdx.size === 0) {
        onNotify("No editable subject columns matched the CSV headers. Download the template first.");
        return;
      }

      const stuByAdm = new Map(sheet.roster.map((s) => [s.admissionNo.toLowerCase(), s]));
      const stuByRoll = new Map(sheet.roster.map((s) => [s.rollNumber.toLowerCase(), s]));

      const nextCells = { ...cells };
      const nextDirty = new Set(dirtyKeys);
      let importedCells = 0;
      let skippedOutOfRange = 0;

      for (let r = 1; r < rows.length; r++) {
        const line = rows[r];
        const stu =
          (admIdx >= 0 && line[admIdx] ? stuByAdm.get(line[admIdx].toLowerCase()) : undefined) ??
          (rollIdx >= 0 && line[rollIdx] ? stuByRoll.get(line[rollIdx].toLowerCase()) : undefined);
        if (!stu) continue;

        for (const [colIdx, paper] of paperByColIdx.entries()) {
          if (paper.studyGroupId && stu.studyGroupId !== paper.studyGroupId) continue;
          const raw = (line[colIdx] ?? "").trim();
          if (raw === "") continue;
          const key = `${paper.id}:${stu.studentId}`;
          if (["abs", "absent", "a"].includes(raw.toLowerCase())) {
            nextCells[key] = { obtained: "", isAbsent: true };
            nextDirty.add(key);
            importedCells += 1;
          } else {
            const val = Number(raw);
            if (Number.isFinite(val) && val >= 0 && val <= paper.totalMarks) {
              nextCells[key] = { obtained: String(val), isAbsent: false };
              nextDirty.add(key);
              importedCells += 1;
            } else {
              skippedOutOfRange += 1;
            }
          }
        }
      }

      setCells(nextCells);
      setDirtyKeys(nextDirty);
      onNotify(
        `Loaded ${importedCells} mark cell(s) from CSV${skippedOutOfRange ? ` (${skippedOutOfRange} out-of-range skipped)` : ""}. Review and click Save all marks.`
      );
    } catch {
      onNotify("Could not read CSV file.");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <span className="block text-xs text-md-on-surface-variant mb-1">Exam term</span>
            <M3Select
              ariaLabel="Exam term"
              value={termId}
              onChange={onSelectTerm}
              options={[
                { value: "", label: terms.length ? "Choose a term…" : "No terms yet" },
                ...terms.map((t) => ({ value: t.id, label: t.name })),
              ]}
            />
          </div>
          <div>
            <span className="block text-xs text-md-on-surface-variant mb-1">Class</span>
            <M3Select
              ariaLabel="Class"
              value={classId}
              onChange={(v) => {
                setClassId(v);
                setSectionId("");
              }}
              options={data.classes.map((c) => ({ value: c.id, label: c.name }))}
            />
          </div>
          <div>
            <span className="block text-xs text-md-on-surface-variant mb-1">Section</span>
            <M3Select
              ariaLabel="Section"
              value={sectionId}
              onChange={setSectionId}
              disabled={!sheet}
              options={[
                { value: "", label: "All sections" },
                ...(sheet?.sections ?? []).map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          </div>
        </div>
      </Card>

      {loading && !sheet ? (
        <Card>
          <p className="text-sm text-md-on-surface-variant">Loading class marks sheet…</p>
        </Card>
      ) : error && !sheet ? (
        <Card className="space-y-2.5">
          <p className="text-sm font-medium text-md-error" role="alert">
            {error}
          </p>
          <Button variant="tonal" size="sm" onClick={() => void loadSheet()}>
            Retry
          </Button>
        </Card>
      ) : !sheet ? (
        <Card>
          <EmptyState
            title="Select a term and class"
            subtitle="Edit all subject marks in one live spreadsheet grid with instant totals, grades, and positions."
          />
        </Card>
      ) : (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-base font-semibold">
                {sheet.className} · {sheet.term.name} · All Subjects Grid
              </h3>
              <p className="text-xs text-md-on-surface-variant">
                {sheet.roster.length} student(s) · {sheet.papers.length} subject(s)
                {dirtyKeys.size > 0 ? ` · ${dirtyKeys.size} unsaved change(s)` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {locked && <StatusChip label="Marks locked" variant="warning" />}
              {canManage && !locked && sheet.papers.length > 0 && (
                <Button
                  variant={showMaxBar ? "tonal" : "outlined"}
                  size="sm"
                  icon={<SlidersHorizontal className="w-4 h-4" />}
                  onClick={() => setShowMaxBar((v) => !v)}
                >
                  Subject max marks
                </Button>
              )}
              {!locked && sheet.papers.some((p) => p.canEdit) && (
                <>
                  <Button
                    variant="outlined"
                    size="sm"
                    icon={<Download className="w-4 h-4" />}
                    onClick={downloadCsvTemplate}
                  >
                    CSV template
                  </Button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => void handleCsvUpload(e.target.files?.[0])}
                  />
                  <Button
                    variant="outlined"
                    size="sm"
                    icon={<Upload className="w-4 h-4" />}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Import CSV
                  </Button>
                </>
              )}
              <Button
                variant="filled"
                size="sm"
                icon={<Save className="w-4 h-4" />}
                disabled={busySave || locked || dirtyKeys.size === 0 || invalidKeys.size > 0}
                onClick={saveAllMarks}
              >
                {busySave ? "Saving…" : `Save all marks${dirtyKeys.size ? ` (${dirtyKeys.size})` : ""}`}
              </Button>
            </div>
          </div>

          {locked && (
            <div className="p-3 rounded-xl bg-md-warning-container text-md-on-warning-container text-sm">
              Marks for this term are locked. Ask the principal to unlock them to make changes.
            </div>
          )}

          {showMaxBar && canManage && !locked && sheet.papers.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-md-surface-container-low border border-md-outline-variant/70 space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold">Subject-wise Maximum & Pass Marks</div>
                  <p className="text-xs text-md-on-surface-variant">
                    Adjust individual subjects or apply one standard max mark across all papers of {sheet.className}.
                  </p>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="text-xs space-y-1">
                    <span className="block text-md-on-surface-variant">Bulk Max</span>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={applyAllMax}
                      onChange={(e) => setApplyAllMax(e.target.value)}
                      className={`${inputClass} w-20 font-mono`}
                    />
                  </label>
                  <label className="text-xs space-y-1">
                    <span className="block text-md-on-surface-variant">Pass %</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={applyAllPassPct}
                      onChange={(e) => setApplyAllPassPct(e.target.value)}
                      className={`${inputClass} w-20 font-mono`}
                    />
                  </label>
                  <Button variant="tonal" size="sm" onClick={applyMaxToAll}>
                    Apply to all
                  </Button>
                  <Button variant="filled" size="sm" disabled={busyMax} onClick={saveMaxMarks}>
                    {busyMax ? "Updating…" : "Save max marks"}
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                {sheet.papers.map((p) => {
                  const d = maxDrafts[p.id] ?? {
                    totalMarks: String(p.totalMarks),
                    passMarks: String(p.passMarks),
                  };
                  return (
                    <div
                      key={p.id}
                      className="p-2.5 rounded-xl bg-md-surface-container-lowest border border-md-outline-variant/60 space-y-1.5"
                    >
                      <div className="text-xs font-semibold truncate" title={p.subjectName}>
                        {p.subjectName}
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="flex-1 text-[11px] text-md-on-surface-variant">
                          Max
                          <input
                            type="number"
                            min={1}
                            max={1000}
                            value={d.totalMarks}
                            onChange={(e) =>
                              setMaxDrafts((prev) => ({
                                ...prev,
                                [p.id]: { ...d, totalMarks: e.target.value },
                              }))
                            }
                            className={`${inputClass} w-full mt-0.5 font-mono text-xs h-8`}
                          />
                        </label>
                        <label className="flex-1 text-[11px] text-md-on-surface-variant">
                          Pass
                          <input
                            type="number"
                            min={0}
                            max={1000}
                            value={d.passMarks}
                            onChange={(e) =>
                              setMaxDrafts((prev) => ({
                                ...prev,
                                [p.id]: { ...d, passMarks: e.target.value },
                              }))
                            }
                            className={`${inputClass} w-full mt-0.5 font-mono text-xs h-8`}
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {sheet.papers.length === 0 ? (
            <p className="text-sm text-md-on-surface-variant">
              No exam papers generated for {sheet.className} in {sheet.term.name} yet.
            </p>
          ) : sheet.roster.length === 0 ? (
            <p className="text-sm text-md-on-surface-variant">
              No active students enrolled in this class/section.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm md-table">
                <thead>
                  <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                    <th className="py-2 px-2 text-left font-medium whitespace-nowrap">Roll</th>
                    <th className="py-2 px-2 text-left font-medium whitespace-nowrap">Student</th>
                    {sheet.papers.map((p) => (
                      <th
                        key={p.id}
                        className="py-2 px-2 text-center font-medium whitespace-nowrap"
                        title={`Max: ${p.totalMarks} · Pass: ${p.passMarks}${p.teacherName ? ` · ${p.teacherName}` : ""}`}
                      >
                        <div>{p.subjectName}</div>
                        <div className="text-[10px] font-mono text-md-on-surface-variant">
                          /{p.totalMarks}
                          {!p.canEdit ? " (RO)" : ""}
                        </div>
                      </th>
                    ))}
                    <th className="py-2 px-2 text-right font-medium whitespace-nowrap">Total</th>
                    <th className="py-2 px-2 text-right font-medium whitespace-nowrap">%</th>
                    <th className="py-2 px-2 text-center font-medium whitespace-nowrap">Grade</th>
                    <th className="py-2 px-2 text-center font-medium whitespace-nowrap">Pos</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-md-divider/60">
                  {sheet.roster.map((stu) => {
                    const st = liveStats.get(stu.studentId);
                    return (
                      <tr key={stu.studentId} className="hover:bg-md-surface-container-low/50">
                        <td className="py-1.5 px-2 font-mono text-xs whitespace-nowrap">
                          {stu.rollNumber}
                        </td>
                        <td className="py-1.5 px-2 whitespace-nowrap">
                          <div className="font-medium">{stu.name}</div>
                          <div className="text-[11px] text-md-on-surface-variant">
                            {stu.sectionName} · {stu.admissionNo}
                          </div>
                        </td>
                        {sheet.papers.map((p) => {
                          if (p.studyGroupId && stu.studyGroupId !== p.studyGroupId) {
                            return (
                              <td
                                key={p.id}
                                className="py-1.5 px-2 text-center text-xs text-md-on-surface-variant"
                              >
                                —
                              </td>
                            );
                          }
                          const key = `${p.id}:${stu.studentId}`;
                          const cell = cells[key] ?? { obtained: "", isAbsent: false };
                          const isBad = invalidKeys.has(key);
                          const isFail =
                            !cell.isAbsent &&
                            cell.obtained !== "" &&
                            Number(cell.obtained) < p.passMarks;
                          const disabled = locked || !p.canEdit;
                          return (
                            <td key={p.id} className="py-1.5 px-1.5 text-center whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  autoComplete="off"
                                  disabled={disabled || cell.isAbsent}
                                  value={cell.isAbsent ? "" : cell.obtained}
                                  placeholder={cell.isAbsent ? "ABS" : `0–${p.totalMarks}`}
                                  title={`${p.subjectName}: 0 to ${p.totalMarks} marks`}
                                  aria-label={`${p.subjectName} marks for ${stu.name} (max ${p.totalMarks})`}
                                  aria-invalid={isBad || rejectedCellKey === key || undefined}
                                  onChange={(ev) =>
                                    handleObtainedChange(
                                      p.id,
                                      p.subjectName,
                                      p.totalMarks,
                                      stu.studentId,
                                      ev.target.value
                                    )
                                  }
                                  className={`${inputClass} w-16 px-1.5 text-center font-mono text-xs h-8 ${
                                    isBad || rejectedCellKey === key
                                      ? "border-md-error ring-2 ring-md-error/20"
                                      : isFail
                                      ? "text-md-error font-semibold"
                                      : ""
                                  }`}
                                />
                                <button
                                  type="button"
                                  disabled={disabled}
                                  title={cell.isAbsent ? "Marked absent (click to undo)" : "Mark absent"}
                                  onClick={() =>
                                    updateCell(p.id, stu.studentId, { isAbsent: !cell.isAbsent })
                                  }
                                  className={`h-8 px-1.5 rounded-lg text-[10px] font-semibold border transition-colors cursor-pointer disabled:opacity-40 ${
                                    cell.isAbsent
                                      ? "bg-md-error-container text-md-on-error-container border-md-error/40"
                                      : "bg-transparent text-md-on-surface-variant border-md-outline-variant/60 hover:bg-md-surface-container"
                                  }`}
                                >
                                  A
                                </button>
                              </div>
                            </td>
                          );
                        })}
                        <td className="py-1.5 px-2 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                          {st ? `${st.obtained}/${st.total}` : "—"}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                          {st && st.status !== "INCOMPLETE" ? `${st.percent}%` : "—"}
                        </td>
                        <td className="py-1.5 px-2 text-center font-semibold whitespace-nowrap">
                          {st ? st.grade : "—"}
                        </td>
                        <td className="py-1.5 px-2 text-center text-xs font-mono whitespace-nowrap">
                          {st ? ordinal(st.position) : "—"}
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
