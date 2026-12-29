"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  FileDown,
  FileSpreadsheet,
  MessageSquareText,
  Percent,
  Printer,
  Users,
  XCircle,
} from "lucide-react";
import {
  Button,
  Card,
  EmptyState,
  FilterChip,
  M3Select,
  SegmentedButton,
  StatCard,
  StatusChip,
} from "@/components/ui/m3";
import { downloadExcelWorkbook, type ExcelWorksheet } from "@/lib/excel-export";
import { schoolInfoFromBootstrap, withPdfModule } from "@/lib/pdf/school-info";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import {
  examApi,
  inputClass,
  textareaClass,
  isAbortError,
  ordinal,
  type ClassResults,
  type CombinedClassResults,
  type ExamTerm,
  type ResultCardTheme,
  type StudentResult,
} from "./exam-api";

type ResultMode = "SINGLE" | "COMBINED";

const CARD_THEME_OPTIONS: Array<{ value: ResultCardTheme; label: string }> = [
  { value: "classic", label: "Classic Academic" },
  { value: "modern", label: "Modern Executive" },
  { value: "prestige", label: "Gold Prestige" },
];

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
  const [mode, setMode] = useState<ResultMode>("SINGLE");
  const [selectedTermIds, setSelectedTermIds] = useState<string[]>([]);
  const [cardTheme, setCardTheme] = useState<ResultCardTheme>("classic");
  const [classId, setClassId] = useState(data.classes[0]?.id ?? "");
  const [sectionId, setSectionId] = useState("");

  const [singleRes, setSingleRes] = useState<ClassResults | null>(null);
  const [combinedRes, setCombinedRes] = useState<CombinedClassResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [editing, setEditing] = useState<StudentResult | null>(null);
  const [teacherRemarks, setTeacherRemarks] = useState("");
  const [principalRemarks, setPrincipalRemarks] = useState("");
  const [busy, setBusy] = useState(false);
  const sections = data.sections.filter((s) => s.classId === classId);
  const abortRef = React.useRef<AbortController | null>(null);

  // Initialize combined term selection when terms load.
  useEffect(() => {
    setSelectedTermIds((prev) => {
      const validPrev = prev.filter((id) => terms.some((t) => t.id === id));
      if (validPrev.length >= 2) return validPrev;
      return terms.slice(0, Math.min(terms.length, 6)).map((t) => t.id);
    });
  }, [terms]);

  const toggleCombinedTerm = (id: string) => {
    setSelectedTermIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 6) {
        onNotify("You can combine up to 6 exam terms at once.");
        return prev;
      }
      // Preserve canonical term order from `terms`.
      const nextSet = new Set([...prev, id]);
      return terms.filter((t) => nextSet.has(t.id)).map((t) => t.id);
    });
  };

  const load = useCallback(async () => {
    abortRef.current?.abort();
    if (!classId) {
      setSingleRes(null);
      setCombinedRes(null);
      setLoadError("");
      setLoading(false);
      return;
    }

    if (mode === "SINGLE") {
      if (!termId) {
        setSingleRes(null);
        setLoadError("");
        setLoading(false);
        return;
      }
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);
      setLoadError("");
      setSingleRes(null);
      try {
        const next = await examApi<ClassResults>(
          `/api/tenant/exams/${encodeURIComponent(termId)}/results?classId=${encodeURIComponent(classId)}${sectionId ? `&sectionId=${encodeURIComponent(sectionId)}` : ""}`,
          { signal: ctrl.signal }
        );
        setSingleRes(next);
      } catch (e) {
        if (isAbortError(e)) return;
        const msg = (e as Error).message || "Could not load class results.";
        setLoadError(msg);
        onNotify(msg);
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
      return;
    }

    // COMBINED mode
    if (selectedTermIds.length < 2) {
      setCombinedRes(null);
      setLoadError("");
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setLoadError("");
    setCombinedRes(null);
    try {
      const qs = new URLSearchParams({
        termIds: selectedTermIds.join(","),
        classId,
      });
      if (sectionId) qs.set("sectionId", sectionId);
      const next = await examApi<CombinedClassResults>(
        `/api/tenant/exams/combined-results?${qs.toString()}`,
        { signal: ctrl.signal }
      );
      setCombinedRes(next);
    } catch (e) {
      if (isAbortError(e)) return;
      const msg = (e as Error).message || "Could not load combined results.";
      setLoadError(msg);
      onNotify(msg);
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, [mode, termId, selectedTermIds, classId, sectionId, onNotify]);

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
      await examApi(`/api/tenant/exams/${encodeURIComponent(termId)}/remarks`, {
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

  function exportSingleExcel(res: ClassResults) {
    const summarySheet: ExcelWorksheet = {
      name: "Summary",
      title: `${res.school.name} — ${res.className} · ${res.term.name}`,
      subtitle: `Class Strength: ${res.classSize} · Papers: ${res.papers.length}`,
      headers: ["Metric", "Value"],
      rows: [
        ["Students Listed", res.summary.students],
        ["Complete Results", res.summary.complete],
        ["Passed", res.summary.passed],
        ["Failed", res.summary.failed],
        ["Class Average (%)", res.summary.averagePercent ?? "-"],
      ],
    };
    const gazetteSheet: ExcelWorksheet = {
      name: `${res.className} Result`,
      title: `${res.school.name} — Result Gazette (${res.className} · ${res.term.name})`,
      headers: [
        "Roll #",
        "Admission #",
        "Student Name",
        "Section",
        ...res.papers.map((p) => `${p.subjectName} (${p.totalMarks})`),
        "Obtained",
        "Total",
        "Percent (%)",
        "Grade",
        "Class Pos",
        "Section Pos",
        "Result",
      ],
      rows: res.results.map((r) => [
        r.rollNumber,
        r.admissionNo,
        r.name,
        r.sectionName,
        ...res.papers.map((p) => {
          const s = r.subjects.find((x) => x.paperId === p.id);
          if (!s) return "";
          if (s.isAbsent) return "ABS";
          if (s.pending) return "";
          return s.obtained ?? "";
        }),
        r.obtainedMarks,
        r.totalMarks,
        r.complete ? r.percent : "",
        r.grade,
        r.classPosition ?? "",
        r.sectionPosition ?? "",
        r.status,
      ]),
    };
    downloadExcelWorkbook(
      `Result-${res.className}-${res.term.name}.xls`,
      [summarySheet, gazetteSheet]
    );
    onNotify(`Exported Excel workbook (${res.className} · ${res.term.name}).`);
  }

  function exportCombinedExcel(res: CombinedClassResults) {
    const summarySheet: ExcelWorksheet = {
      name: "Summary",
      title: `${res.school.name} — Combined Result (${res.className})`,
      subtitle: `Terms: ${res.combinedTitle} · Class Strength: ${res.classSize}`,
      headers: ["Metric", "Value"],
      rows: [
        ["Terms Combined", res.combinedTitle],
        ["Students Listed", res.summary.students],
        ["Complete Results", res.summary.complete],
        ["Passed", res.summary.passed],
        ["Failed", res.summary.failed],
        ["Class Average (%)", res.summary.averagePercent ?? "-"],
      ],
    };
    const combinedSheet: ExcelWorksheet = {
      name: "Combined Gazette",
      title: `${res.school.name} — Combined Result Gazette (${res.className} · ${res.combinedTitle})`,
      headers: [
        "Roll #",
        "Admission #",
        "Student Name",
        "Section",
        ...res.subjects.map((s) => `${s.subjectName} (${s.totalMarks})`),
        "Obtained",
        "Total",
        "Percent (%)",
        "Grade",
        "Class Pos",
        "Section Pos",
        "Result",
      ],
      rows: res.results.map((r) => [
        r.rollNumber,
        r.admissionNo,
        r.name,
        r.sectionName,
        ...res.subjects.map((col) => {
          const s = r.subjects.find((x) => x.key === col.key);
          if (!s) return "";
          if (s.isAbsent) return "ABS";
          if (s.pending) return "";
          return s.obtained ?? "";
        }),
        r.obtainedMarks,
        r.totalMarks,
        r.complete ? r.percent : "",
        r.grade,
        r.classPosition ?? "",
        r.sectionPosition ?? "",
        r.status,
      ]),
    };
    const breakdownSheet: ExcelWorksheet = {
      name: "Term Breakdown",
      title: `${res.school.name} — Subject-by-Term Breakdown (${res.className})`,
      headers: [
        "Roll #",
        "Student Name",
        "Subject",
        ...res.terms.map((t) => t.name),
        "Combined Obt",
        "Combined Max",
        "Percent (%)",
        "Grade",
      ],
      rows: res.results.flatMap((r) =>
        r.subjects.map((s) => [
          r.rollNumber,
          r.name,
          s.subjectName,
          ...s.termBreakdown.map((tb) =>
            tb.paperId === null
              ? "—"
              : tb.isAbsent
              ? "ABS"
              : tb.pending
              ? ""
              : tb.obtained ?? ""
          ),
          s.obtained ?? "",
          s.totalMarks,
          s.percent ?? "",
          s.grade ?? "",
        ])
      ),
    };
    downloadExcelWorkbook(
      `Combined-Result-${res.className}-${res.combinedTitle.replace(/\s+/g, "-")}.xls`,
      [summarySheet, combinedSheet, breakdownSheet]
    );
    onNotify(`Exported Combined Excel workbook (${res.className}).`);
  }

  const singlePrintUrl = `/print/exams/result-cards?termId=${encodeURIComponent(termId)}&classId=${encodeURIComponent(classId)}${sectionId ? `&sectionId=${encodeURIComponent(sectionId)}` : ""}&theme=${cardTheme}`;
  const combinedPrintUrl = `/print/exams/result-cards?termIds=${encodeURIComponent(selectedTermIds.join(","))}&classId=${encodeURIComponent(classId)}${sectionId ? `&sectionId=${encodeURIComponent(sectionId)}` : ""}&theme=${cardTheme}`;

  const activeSummary = mode === "SINGLE" ? singleRes?.summary : combinedRes?.summary;
  const activeCount = mode === "SINGLE" ? singleRes?.results.length ?? 0 : combinedRes?.results.length ?? 0;

  return (
    <div className="space-y-6">
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedButton
            value={mode}
            onChange={setMode}
            options={[
              { value: "SINGLE", label: "Single term" },
              { value: "COMBINED", label: "Combined multi-term" },
            ]}
          />
          <div className="flex items-center gap-2">
            <span className="text-xs text-md-on-surface-variant whitespace-nowrap">Card design:</span>
            <div className="w-44">
              <M3Select
                ariaLabel="Result card design"
                value={cardTheme}
                onChange={(v) => setCardTheme(v as ResultCardTheme)}
                options={CARD_THEME_OPTIONS}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {mode === "SINGLE" ? (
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
          ) : (
            <div className="sm:col-span-3 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-md-on-surface-variant">
                  Select 2 to 6 terms to consolidate ({selectedTermIds.length} selected)
                </span>
                {terms.length >= 2 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedTermIds(terms.slice(0, Math.min(terms.length, 6)).map((t) => t.id))
                    }
                    className="text-xs font-medium text-md-primary hover:underline cursor-pointer"
                  >
                    Select all ({Math.min(terms.length, 6)})
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2 py-1.5 px-0.5">
                {terms.length < 2 ? (
                  <p className="text-xs text-md-on-surface-variant">
                    Create at least 2 exam terms (e.g. Grand Test 1 & Grand Test 2) to generate combined results.
                  </p>
                ) : (
                  terms.map((t) => (
                    <FilterChip
                      key={t.id}
                      label={t.name}
                      selected={selectedTermIds.includes(t.id)}
                      onClick={() => toggleCombinedTerm(t.id)}
                    />
                  ))
                )}
              </div>
            </div>
          )}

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
              options={[
                { value: "", label: "All sections" },
                ...sections.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          </div>
        </div>
      </Card>

      {loading && !activeSummary ? (
        <Card>
          <p className="text-sm text-md-on-surface-variant">
            {mode === "COMBINED" ? "Calculating combined multi-term results…" : "Loading results…"}
          </p>
        </Card>
      ) : loadError && !activeSummary ? (
        <Card className="space-y-2.5">
          <p className="text-sm font-medium text-md-error" role="alert">
            {loadError}
          </p>
          <Button variant="tonal" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </Card>
      ) : mode === "SINGLE" && !singleRes ? (
        <Card>
          <EmptyState
            title="Choose a term and class"
            subtitle="Results are calculated from the marks entered for each paper."
          />
        </Card>
      ) : mode === "COMBINED" && !combinedRes ? (
        <Card>
          <EmptyState
            title="Select at least 2 exam terms"
            subtitle="Pick 2 or more terms above (e.g. Grand Test 1 + Grand Test 2 + Final) to view consolidated results and print combined report cards."
          />
        </Card>
      ) : (
        <>
          {activeSummary && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard
                label="Students"
                value={String(activeSummary.students)}
                icon={<Users className="w-5 h-5" />}
                chipLabel={`${activeSummary.complete} complete`}
                chipVariant="primary"
              />
              <StatCard
                label="Passed"
                value={String(activeSummary.passed)}
                icon={<CheckCircle2 className="w-5 h-5" />}
                chipLabel="PASS"
                chipVariant="success"
              />
              <StatCard
                label="Failed"
                value={String(activeSummary.failed)}
                icon={<XCircle className="w-5 h-5" />}
                chipLabel="FAIL"
                chipVariant={activeSummary.failed ? "error" : "success"}
              />
              <StatCard
                label="Class average"
                value={activeSummary.averagePercent === null ? "-" : `${activeSummary.averagePercent}%`}
                icon={<Percent className="w-5 h-5" />}
                chipLabel={
                  mode === "SINGLE"
                    ? `${singleRes?.papers.length ?? 0} papers`
                    : `${combinedRes?.terms.length ?? 0} terms · ${combinedRes?.subjects.length ?? 0} subj`
                }
                chipVariant="primary"
              />
            </div>
          )}

          {mode === "SINGLE" && singleRes && (
            <Card className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-base font-semibold">
                    {singleRes.className} · {singleRes.term.name}
                  </h3>
                  <p className="text-xs text-md-on-surface-variant">
                    Positions use the whole class ({singleRes.classSize} students). Incomplete results get no position.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outlined"
                    size="sm"
                    icon={<FileSpreadsheet className="w-4 h-4" />}
                    disabled={activeCount === 0}
                    onClick={() => exportSingleExcel(singleRes)}
                  >
                    Export Excel
                  </Button>
                  <Button
                    variant="tonal"
                    size="sm"
                    icon={<FileDown className="w-4 h-4" />}
                    disabled={activeCount === 0}
                    onClick={async () => {
                      const ok = await withPdfModule(
                        (pdf) => pdf.downloadExamResultsPdf(schoolInfoFromBootstrap(data), singleRes),
                        onNotify
                      );
                      if (ok) onNotify(`Downloaded Exam Results Gazette PDF (${singleRes.className}).`);
                    }}
                  >
                    Download PDF
                  </Button>
                  <Button
                    variant="filled"
                    size="sm"
                    icon={<Printer className="w-4 h-4" />}
                    disabled={activeCount === 0}
                    onClick={() => window.open(singlePrintUrl, "_blank", "noopener,noreferrer")}
                  >
                    Print result cards
                  </Button>
                </div>
              </div>
              {singleRes.papers.length === 0 ? (
                <p className="text-sm text-md-on-surface-variant">
                  This class has no papers in this term yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm md-table">
                    <thead>
                      <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                        <th className="py-2 px-2 text-left font-medium">Roll</th>
                        <th className="py-2 px-2 text-left font-medium">Student</th>
                        {singleRes.papers.map((p) => (
                          <th
                            key={p.id}
                            className="py-2 px-2 text-right font-medium whitespace-nowrap"
                            title={`Out of ${p.totalMarks}`}
                          >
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
                      {singleRes.results.map((r) => (
                        <tr key={r.studentId}>
                          <td className="py-1.5 px-2 font-mono text-xs whitespace-nowrap">{r.rollNumber}</td>
                          <td className="py-1.5 px-2 font-medium whitespace-nowrap">
                            {r.name}
                            <span className="block text-[11px] text-md-on-surface-variant">
                              {r.sectionName}
                            </span>
                          </td>
                          {singleRes.papers.map((p) => {
                            const s = r.subjects.find((x) => x.paperId === p.id);
                            return (
                              <td
                                key={p.id}
                                className={`py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap ${
                                  s?.passed === false ? "text-md-error font-semibold" : ""
                                }`}
                              >
                                {!s ? "—" : s.isAbsent ? "Abs" : s.pending ? "…" : s.obtained}
                              </td>
                            );
                          })}
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                            {r.obtainedMarks}/{r.totalMarks}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                            {r.complete ? r.percent : "-"}
                          </td>
                          <td className="py-1.5 px-2 font-semibold whitespace-nowrap">{r.grade}</td>
                          <td className="py-1.5 px-2 whitespace-nowrap">{ordinal(r.classPosition)}</td>
                          <td className="py-1.5 px-2 whitespace-nowrap">
                            <StatusChip
                              label={r.status === "INCOMPLETE" ? "Pending" : r.status}
                              variant={
                                r.status === "PASS"
                                  ? "success"
                                  : r.status === "FAIL"
                                  ? "error"
                                  : "neutral"
                              }
                            />
                          </td>
                          {canEnterRemarks && (
                            <td className="py-1.5 px-2 text-right">
                              <Button
                                variant="icon"
                                aria-label={`Remarks for ${r.name}`}
                                title="Result card remarks"
                                onClick={() => openRemarks(r)}
                              >
                                <MessageSquareText
                                  className={`w-4 h-4 ${
                                    r.teacherRemarks || r.principalRemarks ? "text-md-primary" : ""
                                  }`}
                                />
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
          )}

          {mode === "COMBINED" && combinedRes && (
            <Card className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-base font-semibold">
                    {combinedRes.className} · Combined ({combinedRes.combinedTitle})
                  </h3>
                  <p className="text-xs text-md-on-surface-variant">
                    Consolidated across {combinedRes.terms.length} terms · Positions ranked over full class ({combinedRes.classSize} students). Hover any subject mark to see per-term scores.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outlined"
                    size="sm"
                    icon={<FileSpreadsheet className="w-4 h-4" />}
                    disabled={activeCount === 0}
                    onClick={() => exportCombinedExcel(combinedRes)}
                  >
                    Export Excel
                  </Button>
                  <Button
                    variant="tonal"
                    size="sm"
                    icon={<FileDown className="w-4 h-4" />}
                    disabled={activeCount === 0}
                    onClick={async () => {
                      const ok = await withPdfModule(
                        (pdf) =>
                          pdf.downloadCombinedResultsPdf(schoolInfoFromBootstrap(data), combinedRes),
                        onNotify
                      );
                      if (ok) onNotify(`Downloaded Combined Gazette PDF (${combinedRes.className}).`);
                    }}
                  >
                    Download PDF
                  </Button>
                  <Button
                    variant="filled"
                    size="sm"
                    icon={<Printer className="w-4 h-4" />}
                    disabled={activeCount === 0}
                    onClick={() => window.open(combinedPrintUrl, "_blank", "noopener,noreferrer")}
                  >
                    Print combined cards
                  </Button>
                </div>
              </div>

              {combinedRes.subjects.length === 0 ? (
                <p className="text-sm text-md-on-surface-variant">
                  No papers found across the selected terms for {combinedRes.className}.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm md-table">
                    <thead>
                      <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                        <th className="py-2 px-2 text-left font-medium">Roll</th>
                        <th className="py-2 px-2 text-left font-medium">Student</th>
                        {combinedRes.subjects.map((sub) => (
                          <th
                            key={sub.key}
                            className="py-2 px-2 text-right font-medium whitespace-nowrap"
                            title={`Combined max: ${sub.totalMarks} (Pass: ${sub.passMarks})`}
                          >
                            <div>{sub.subjectName}</div>
                            <div className="text-[10px] font-mono">/{sub.totalMarks}</div>
                          </th>
                        ))}
                        <th className="py-2 px-2 text-right font-medium">Total</th>
                        <th className="py-2 px-2 text-right font-medium">%</th>
                        <th className="py-2 px-2 text-left font-medium">Grade</th>
                        <th className="py-2 px-2 text-left font-medium">Position</th>
                        <th className="py-2 px-2 text-left font-medium">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-md-divider/60">
                      {combinedRes.results.map((r) => (
                        <tr key={r.studentId}>
                          <td className="py-1.5 px-2 font-mono text-xs whitespace-nowrap">{r.rollNumber}</td>
                          <td className="py-1.5 px-2 font-medium whitespace-nowrap">
                            {r.name}
                            <span className="block text-[11px] text-md-on-surface-variant">
                              {r.sectionName}
                            </span>
                          </td>
                          {combinedRes.subjects.map((col) => {
                            const s = r.subjects.find((x) => x.key === col.key);
                            const tip = s
                              ? s.termBreakdown
                                  .map((tb) =>
                                    tb.paperId === null
                                      ? `${tb.termName}: —`
                                      : `${tb.termName}: ${
                                          tb.isAbsent ? "Abs" : tb.pending ? "…" : tb.obtained
                                        }/${tb.totalMarks}`
                                  )
                                  .join(" · ")
                              : "";
                            return (
                              <td
                                key={col.key}
                                title={tip}
                                className={`py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap ${
                                  s?.passed === false ? "text-md-error font-semibold" : ""
                                }`}
                              >
                                {!s ? "—" : s.isAbsent ? "Abs" : s.pending ? "…" : s.obtained}
                              </td>
                            );
                          })}
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                            {r.obtainedMarks}/{r.totalMarks}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                            {r.complete ? r.percent : "-"}
                          </td>
                          <td className="py-1.5 px-2 font-semibold whitespace-nowrap">{r.grade}</td>
                          <td className="py-1.5 px-2 whitespace-nowrap">{ordinal(r.classPosition)}</td>
                          <td className="py-1.5 px-2 whitespace-nowrap">
                            <StatusChip
                              label={r.status === "INCOMPLETE" ? "Pending" : r.status}
                              variant={
                                r.status === "PASS"
                                  ? "success"
                                  : r.status === "FAIL"
                                  ? "error"
                                  : "neutral"
                              }
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </>
      )}

      {editing && (
        <div
          className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] md-anim-fade flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <Card className="w-full max-w-lg max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog">
            <h3 className="text-base font-semibold">Result card remarks · {editing.name}</h3>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">
                Class teacher remarks (leave blank to use smart auto-remark on card)
              </span>
              <textarea
                className={`${textareaClass} w-full h-24`}
                maxLength={400}
                placeholder={editing.autoRemark}
                value={teacherRemarks}
                onChange={(e) => setTeacherRemarks(e.target.value)}
              />
            </label>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">
                Principal remarks{canWritePrincipalRemarks ? "" : " (only the principal or owner can edit)"}
              </span>
              <textarea
                className={`${textareaClass} w-full h-24`}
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
