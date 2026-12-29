"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Download,
  FileSpreadsheet,
  FolderPlus,
  Loader2,
  Plus,
  Printer,
  Save,
  Send,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import {
  AlertBanner,
  Button,
  Card,
  EmptyState,
  FilterChip,
  M3Select,
  SegmentedButton,
  StatusChip,
  Switch,
} from "@/components/ui/m3";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { resolveBrandDisplay } from "@/core/branding";
import { escapeCsvCell } from "@/lib/csv-import";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import {
  addCalendarDays,
  buildMonthlyMatrix,
  CURRICULUM_PRESETS,
  DEFAULT_PRINT_SETTINGS,
  detectScheduleWarnings,
  estimateScheduleEndDate,
  formatIsoCalendarDate,
  generateDateSheetSchedule,
  monthLabel,
  parseIsoCalendarDate,
  parseSyllabusUnits,
  prettyCalendarDate,
  weekdayName,
  type DateSheetConfig,
  type DateSheetMode,
  type ScheduledRow,
  type ScheduleRowStatus,
  type StudioSubjectInput,
  type SyllabusSplitMode,
} from "@/modules/exams/datesheet-scheduler";
import { examApi, inputClass, textareaClass, type AcademicsOverview, type ExamTerm } from "./exam-api";

interface SavedDateSheetPlan {
  id: string;
  name: string;
  classId: string | null;
  className: string | null;
  termId: string | null;
  termName: string | null;
  mode: DateSheetMode;
  config: DateSheetConfig;
  rows: ScheduledRow[];
  updatedAt: string;
}

type StudioSubView = "CONFIGURE" | "SCHEDULE" | "MATRIX" | "PRINT";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ROW_STATUSES: ScheduleRowStatus[] = ["Scheduled", "Conducted", "Postponed", "Result Declared"];

const PRINT_THEMES: Record<
  DateSheetConfig["print"]["theme"],
  { label: string; headerBg: string; headerText: string; accent: string; tint: string }
> = {
  navy: {
    label: "Deep Navy",
    headerBg: "#0E1B3D",
    headerText: "#FAF8F3",
    accent: "#FF5B1F",
    tint: "#F1EDE3",
  },
  expressive: {
    label: "StackLyra Flame",
    headerBg: "#FF5B1F",
    headerText: "#FFFFFF",
    accent: "#0E1B3D",
    tint: "#FFF0E8",
  },
  emerald: {
    label: "Emerald Academic",
    headerBg: "#065F46",
    headerText: "#FFFFFF",
    accent: "#D97706",
    tint: "#ECFDF5",
  },
  bw: {
    label: "Classic B&W",
    headerBg: "#111111",
    headerText: "#FFFFFF",
    accent: "#333333",
    tint: "#F4F4F5",
  },
};

function defaultDateWindow() {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 3, 12));
  const end = addCalendarDays(start, 30);
  return {
    startDate: formatIsoCalendarDate(start),
    endDate: formatIsoCalendarDate(end),
  };
}

function makeDefaultConfig(subjects: StudioSubjectInput[] = []): DateSheetConfig {
  const { startDate, endDate } = defaultDateWindow();
  return {
    mode: "EXAM",
    startDate,
    endDate,
    defaultStartTime: "09:00",
    defaultEndTime: "12:00",
    offDays: [0], // Sunday off by default
    holidays: [],
    gapWorkingDays: 1,
    extraPrepForHeavy: false,
    parallelStudyGroups: true,
    syllabusSplitMode: "AUTO_SPLIT",
    grandEveryRounds: 0,
    includeFinalGrandTest: false,
    grandTestName: "Grand Comprehensive Test",
    subjects,
    print: { ...DEFAULT_PRINT_SETTINGS },
  };
}

function buildSubjectsFromClass(
  classId: string,
  overview: AcademicsOverview
): StudioSubjectInput[] {
  const subjectById = new Map(overview.subjects.map((s) => [s.id, s]));
  const groupById = new Map(overview.studyGroups.map((g) => [g.id, g]));
  const assigned = overview.classSubjects
    .filter((cs) => cs.classId === classId)
    .sort((a, b) => a.displayOrder - b.displayOrder);

  return assigned
    .map((cs) => {
      const sub = subjectById.get(cs.subjectId);
      if (!sub || !sub.isActive) return null;
      const grp = cs.studyGroupId ? groupById.get(cs.studyGroupId) : null;
      const isHeavy = /math|physics|chem|bio|account|stat|calc/i.test(sub.name);
      return {
        id: `cs-${cs.id}`,
        subjectId: sub.id,
        name: sub.name,
        studyGroupId: cs.studyGroupId ?? null,
        studyGroupName: grp?.name ?? null,
        teacherUserId: cs.teacherUserId ?? null,
        marks: 100,
        passPercent: 33,
        totalTests: isHeavy ? 3 : 2,
        isHeavy,
        syllabusText: "",
        room: "",
        rollRange: "",
      } satisfies StudioSubjectInput;
    })
    .filter(Boolean) as StudioSubjectInput[];
}

export default function DateSheetStudioPanel({
  data,
  overview,
  terms,
  initialTermId,
  onTermsChanged,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  overview: AcademicsOverview;
  terms: ExamTerm[];
  initialTermId: string;
  onTermsChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [subView, setSubView] = useState<StudioSubView>("CONFIGURE");
  const [plans, setPlans] = useState<SavedDateSheetPlan[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(true);

  const [activePlanId, setActivePlanId] = useState<string | null>(null);
  const [planName, setPlanName] = useState(() => {
    const cls = data.classes[0]?.name;
    return cls ? `${cls} Date Sheet` : "Exam Date Sheet";
  });
  const [classId, setClassId] = useState(data.classes[0]?.id ?? "");
  const [targetTermId, setTargetTermId] = useState(initialTermId || terms[0]?.id || "");
  const [newTermName, setNewTermName] = useState("");
  const [config, setConfig] = useState<DateSheetConfig>(() =>
    makeDefaultConfig(data.classes[0]?.id ? buildSubjectsFromClass(data.classes[0].id, overview) : [])
  );
  const [rows, setRows] = useState<ScheduledRow[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [plansError, setPlansError] = useState("");

  // Holiday add form
  const [holFrom, setHolFrom] = useState("");
  const [holTo, setHolTo] = useState("");
  const [holLabel, setHolLabel] = useState("");

  // Preset & bulk syllabus paste helpers
  const [presetKey, setPresetKey] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState("");

  // Schedule filters
  const [searchRow, setSearchRow] = useState("");
  const [filterSubject, setFilterSubject] = useState("");
  const [filterMonth, setFilterMonth] = useState("");

  const brand = useMemo(
    () =>
      resolveBrandDisplay({
        branding: data.branding,
        schoolName: data.tenant.name,
      }),
    [data.branding, data.tenant.name]
  );

  const loadPlans = useCallback(async () => {
    setLoadingPlans(true);
    setPlansError("");
    try {
      const res = await examApi<{ plans: SavedDateSheetPlan[] }>(
        "/api/tenant/exams/date-sheet-plans"
      );
      setPlans(res.plans);
    } catch (e) {
      const msg = (e as Error).message || "Could not load saved date-sheet plans.";
      setPlansError(msg);
      onNotify(msg);
    } finally {
      setLoadingPlans(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  // Live schedule evaluation (for status banner & auto-fit end date)
  const previewEval = useMemo(() => generateDateSheetSchedule(config), [config]);

  // Auto-generate initial rows once when opening a fresh unsaved plan with subjects
  const didInitRef = React.useRef(false);
  useEffect(() => {
    if (!didInitRef.current && !activePlanId && rows.length === 0 && config.subjects.length > 0) {
      didInitRef.current = true;
      setRows(previewEval.rows);
    }
  }, [activePlanId, rows.length, config.subjects.length, previewEval.rows]);

  function updateConfig(patch: Partial<DateSheetConfig>) {
    setConfig((prev) => ({ ...prev, ...patch }));
    setDirty(true);
  }

  function updatePrint(patch: Partial<DateSheetConfig["print"]>) {
    setConfig((prev) => ({ ...prev, print: { ...prev.print, ...patch } }));
    setDirty(true);
  }

  function handleSelectSavedPlan(id: string) {
    if (!id) {
      setActivePlanId(null);
      const cls = data.classes.find((c) => c.id === classId);
      setPlanName(cls ? `${cls.name} Date Sheet` : "New Date Sheet");
      const subs = classId ? buildSubjectsFromClass(classId, overview) : [];
      const fresh = makeDefaultConfig(subs);
      setConfig(fresh);
      setRows(generateDateSheetSchedule(fresh).rows);
      setDirty(false);
      return;
    }
    const found = plans.find((p) => p.id === id);
    if (!found) return;
    setActivePlanId(found.id);
    setPlanName(found.name);
    setClassId(found.classId ?? "");
    if (found.termId) setTargetTermId(found.termId);
    setConfig({
      ...makeDefaultConfig(),
      ...found.config,
      print: { ...DEFAULT_PRINT_SETTINGS, ...(found.config?.print ?? {}) },
    });
    setRows(found.rows ?? []);
    setDirty(false);
  }

  function handleLoadClassSubjects(targetClassId: string) {
    const cls = data.classes.find((c) => c.id === targetClassId);
    const loaded = buildSubjectsFromClass(targetClassId, overview);
    if (loaded.length === 0) {
      onNotify(
        `No subjects assigned to ${cls?.name || "this class"} yet. Assign them in Setup or pick a preset.`
      );
      return;
    }
    // Preserve any syllabus already entered for matching subjects
    const existingBySub = new Map(
      config.subjects.map((s) => [s.name.trim().toLowerCase(), s.syllabusText])
    );
    const merged = loaded.map((s) => ({
      ...s,
      syllabusText: existingBySub.get(s.name.trim().toLowerCase()) || s.syllabusText,
    }));
    const nextCfg = { ...config, subjects: merged };
    setConfig(nextCfg);
    setRows(generateDateSheetSchedule(nextCfg).rows);
    if (cls && !activePlanId) setPlanName(`${cls.name} Date Sheet`);
    setDirty(true);
    onNotify(`Loaded ${merged.length} subject(s) from ${cls?.name ?? "class"}.`);
  }

  function handleApplyPreset() {
    if (!presetKey || !CURRICULUM_PRESETS[presetKey]) return;
    const presetSubs: StudioSubjectInput[] = CURRICULUM_PRESETS[presetKey].map((item, idx) => ({
      id: `preset-${Date.now()}-${idx}`,
      subjectId:
        overview.subjects.find(
          (s) => s.name.trim().toLowerCase() === item.name.trim().toLowerCase()
        )?.id ?? null,
      name: item.name,
      studyGroupId: null,
      studyGroupName: null,
      teacherUserId: null,
      marks: item.marks,
      passPercent: 33,
      totalTests: item.totalTests,
      isHeavy: Boolean(item.isHeavy),
      syllabusText: item.sampleSyllabus,
      room: "",
      rollRange: "",
    }));
    const nextCfg = { ...config, subjects: presetSubs };
    setConfig(nextCfg);
    setRows(generateDateSheetSchedule(nextCfg).rows);
    if (!activePlanId) setPlanName(`${presetKey} Schedule`);
    setDirty(true);
    onNotify(`Applied "${presetKey}" preset with sample syllabi.`);
  }

  function handleApplyBulkSyllabus() {
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return;
    let matched = 0;
    const nextSubjects = [...config.subjects];
    for (const line of lines) {
      const sepIdx = line.indexOf(":");
      if (sepIdx <= 0) continue;
      const subName = line.slice(0, sepIdx).trim().toLowerCase();
      const syl = line.slice(sepIdx + 1).trim();
      if (!subName || !syl) continue;
      const idx = nextSubjects.findIndex(
        (s) =>
          s.name.trim().toLowerCase() === subName ||
          s.name.trim().toLowerCase().includes(subName) ||
          subName.includes(s.name.trim().toLowerCase())
      );
      if (idx >= 0) {
        nextSubjects[idx] = { ...nextSubjects[idx], syllabusText: syl };
        matched += 1;
      }
    }
    const nextCfg = { ...config, subjects: nextSubjects };
    setConfig(nextCfg);
    setRows(generateDateSheetSchedule(nextCfg).rows);
    setDirty(true);
    setBulkOpen(false);
    setBulkText("");
    onNotify(
      matched > 0
        ? `Updated syllabus for ${matched} subject(s) and refreshed the schedule.`
        : "No matching subject names found. Use 'Subject Name: Ch 1-6' format."
    );
  }

  function handleAutoFitEndDate() {
    const est = estimateScheduleEndDate(config);
    if (!est) {
      onNotify("Could not estimate an end date. Check start date, off-days, and subjects.");
      return;
    }
    const nextCfg = { ...config, endDate: est };
    setConfig(nextCfg);
    setRows(generateDateSheetSchedule(nextCfg).rows);
    setDirty(true);
    onNotify(`End date fitted to ${prettyCalendarDate(est)}.`);
  }

  function handleGenerate(switchToSchedule = false) {
    const res = generateDateSheetSchedule(config);
    setRows(res.rows);
    setDirty(true);
    if (switchToSchedule && res.rows.length > 0) {
      setSubView("SCHEDULE");
    }
    onNotify(res.message);
  }

  function addHoliday() {
    const from = holFrom.trim();
    const to = (holTo.trim() || from).trim();
    const d1 = parseIsoCalendarDate(from);
    const d2 = parseIsoCalendarDate(to);
    if (!d1 || !d2 || d1 > d2) {
      onNotify("Choose a valid holiday start and end date.");
      return;
    }
    updateConfig({
      holidays: [...config.holidays, { from, to, label: holLabel.trim() || "Holiday" }],
    });
    setHolFrom("");
    setHolTo("");
    setHolLabel("");
  }

  function updateSubject(idx: number, patch: Partial<StudioSubjectInput>) {
    const next = [...config.subjects];
    next[idx] = { ...next[idx], ...patch };
    updateConfig({ subjects: next });
  }

  function moveSubject(idx: number, delta: number) {
    const target = idx + delta;
    if (target < 0 || target >= config.subjects.length) return;
    const next = [...config.subjects];
    [next[idx], next[target]] = [next[target], next[idx]];
    updateConfig({ subjects: next });
  }

  function addBlankSubject() {
    updateConfig({
      subjects: [
        ...config.subjects,
        {
          id: `sub-${Date.now()}`,
          subjectId: null,
          name: "New Subject",
          studyGroupId: null,
          studyGroupName: null,
          teacherUserId: null,
          marks: 50,
          passPercent: 33,
          totalTests: 2,
          isHeavy: false,
          syllabusText: "",
          room: "",
          rollRange: "",
        },
      ],
    });
  }

  function updateRow(id: string, patch: Partial<ScheduledRow>) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    setDirty(true);
  }

  function moveRow(idx: number, delta: number) {
    const target = idx + delta;
    if (target < 0 || target >= rows.length) return;
    const next = [...rows];
    // Swap dates/times between the two rows so chronological order stays clean
    const a = next[idx];
    const b = next[target];
    next[idx] = { ...b, date: a.date, startTime: a.startTime, endTime: a.endTime };
    next[target] = { ...a, date: b.date, startTime: b.startTime, endTime: b.endTime };
    setRows(next);
    setDirty(true);
  }

  async function savePlanToDb(silent = false): Promise<string | null> {
    if (planName.trim().length < 2) {
      onNotify("Give this date sheet a name (at least 2 characters).");
      return null;
    }
    setBusy(true);
    try {
      const payload = {
        name: planName.trim(),
        classId: classId || null,
        termId: targetTermId && targetTermId !== "__NEW__" ? targetTermId : null,
        mode: config.mode,
        config,
        rows,
      };
      const res = activePlanId
        ? await examApi<{ plan: SavedDateSheetPlan }>(
            `/api/tenant/exams/date-sheet-plans/${activePlanId}`,
            { method: "PATCH", json: payload }
          )
        : await examApi<{ plan: SavedDateSheetPlan }>("/api/tenant/exams/date-sheet-plans", {
            method: "POST",
            json: payload,
          });
      setActivePlanId(res.plan.id);
      setDirty(false);
      await loadPlans();
      if (!silent) onNotify(`Saved "${res.plan.name}" to school records.`);
      return res.plan.id;
    } catch (e) {
      onNotify((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function deleteActivePlan() {
    if (!activePlanId) return;
    if (!window.confirm(`Delete saved date-sheet plan "${planName}"?`)) return;
    setBusy(true);
    try {
      await examApi(`/api/tenant/exams/date-sheet-plans/${activePlanId}`, { method: "DELETE" });
      onNotify(`Deleted "${planName}".`);
      await loadPlans();
      handleSelectSavedPlan("");
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleApplyToExamTerm() {
    if (!classId) {
      onNotify("Choose a school class before applying this date sheet to an exam term.");
      return;
    }
    if (rows.filter((r) => !r.isGrand).length === 0) {
      onNotify("Generate a schedule with at least one subject paper first.");
      return;
    }
    const savedId = dirty || !activePlanId ? await savePlanToDb(true) : activePlanId;
    if (!savedId) return;

    setBusy(true);
    try {
      const res = await examApi<{ termId: string; termName: string; created: number; updated: number }>(
        `/api/tenant/exams/date-sheet-plans/${savedId}/apply`,
        {
          method: "POST",
          json: {
            classId,
            termId: targetTermId && targetTermId !== "__NEW__" ? targetTermId : null,
            newTermName:
              targetTermId === "__NEW__" || !targetTermId
                ? newTermName.trim() || planName.trim()
                : undefined,
          },
        }
      );
      setTargetTermId(res.termId);
      setNewTermName("");
      await onTermsChanged();
      await loadPlans();
      onNotify(
        `Applied to "${res.termName}" — ${res.created} paper(s) created, ${res.updated} updated with dates & syllabi.`
      );
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenFullPrint() {
    const win = window.open("", "_blank");
    if (win) win.opener = null;
    const savedId = dirty || !activePlanId ? await savePlanToDb(true) : activePlanId;
    if (!savedId) {
      win?.close();
      return;
    }
    const url = `/print/exams/studio?planId=${encodeURIComponent(savedId)}`;
    if (win) win.location.href = url;
    else window.open(url, "_blank", "noopener,noreferrer");
  }

  function handleExportCsv() {
    if (!rows.length) return;
    const headers = [
      "#",
      "Date",
      "Day",
      "Timing",
      "Subject",
      "Study Group",
      "Marks",
      "Pass Marks",
      "Syllabus / Chapters",
      "Room / Hall",
      "Roll Range",
      "Status",
    ];
    const lines = [
      headers.map(escapeCsvCell).join(","),
      ...rows.map((r, i) =>
        [
          String(i + 1),
          r.date,
          weekdayName(r.date),
          r.startTime ? `${r.startTime}${r.endTime ? ` - ${r.endTime}` : ""}` : "",
          r.subjectName,
          r.studyGroupName ?? "",
          String(r.marks),
          String(r.passMarks),
          r.syllabus,
          r.room || config.print.defaultRoom,
          r.rollRange || config.print.defaultRollRange,
          r.status,
        ]
          .map(escapeCsvCell)
          .join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${planName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "date-sheet"}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // Derived filters, matrix, and warnings
  const rowSubjects = useMemo(
    () => Array.from(new Set(rows.map((r) => r.subjectName))),
    [rows]
  );
  const rowMonths = useMemo(
    () => Array.from(new Set(rows.map((r) => r.date.slice(0, 7)))).sort(),
    [rows]
  );
  const filteredRows = useMemo(() => {
    const q = searchRow.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (!q ||
          `${r.subjectName} ${r.syllabus} ${r.room} ${r.studyGroupName ?? ""}`
            .toLowerCase()
            .includes(q)) &&
        (!filterSubject || r.subjectName === filterSubject) &&
        (!filterMonth || r.date.startsWith(filterMonth))
    );
  }, [rows, searchRow, filterSubject, filterMonth]);

  const warnings = useMemo(() => detectScheduleWarnings(rows), [rows]);
  const matrix = useMemo(() => buildMonthlyMatrix(rows), [rows]);
  const printPalette = PRINT_THEMES[config.print.theme] ?? PRINT_THEMES.navy;
  const activeClassName = data.classes.find((c) => c.id === classId)?.name ?? "";
  const readOnly = data.tenant.isReadOnlyLocked;

  return (
    <div className="space-y-5">
      {/* Top Studio Toolbar: Saved Plans + Sub-View Switcher + Save/CSV/Print */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-[14px] bg-md-primary-container text-md-on-primary-container flex items-center justify-center shrink-0">
              <Wand2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-display text-lg font-bold text-md-on-surface">
                  Auto Date Sheet &amp; Syllabus Studio
                </h3>
                {dirty && <StatusChip label="Unsaved changes" variant="warning" />}
                {activePlanId && !dirty && <StatusChip label="Saved" variant="success" />}
              </div>
              <p className="text-xs text-md-on-surface-variant">
                Auto-schedule exams &amp; chapter-wise test series with holiday rules, syllabus auto-splitting, and 1-click Exam Term sync.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="outlined"
              size="sm"
              disabled={rows.length === 0}
              icon={<Download className="w-4 h-4" />}
              onClick={handleExportCsv}
            >
              Export CSV
            </Button>
            <Button
              variant="tonal"
              size="sm"
              disabled={busy || rows.length === 0}
              icon={<Printer className="w-4 h-4" />}
              onClick={handleOpenFullPrint}
            >
              Print A4
            </Button>
            <Button
              variant="filled"
              size="sm"
              disabled={readOnly || busy}
              icon={busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              onClick={() => void savePlanToDb(false)}
            >
              {activePlanId ? "Save Plan" : "Save New Plan"}
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3 pt-3 border-t border-md-divider">
          {plansError && (
            <div className="w-full">
              <AlertBanner
                tone="error"
                actions={
                  <Button variant="outlined" size="sm" onClick={() => void loadPlans()}>
                    Retry
                  </Button>
                }
              >
                {plansError}
              </AlertBanner>
            </div>
          )}
          <div className="flex flex-wrap items-end gap-2.5 flex-1 min-w-[260px]">
            <div className="w-60">
              <span className="block text-[11px] font-medium text-md-on-surface-variant mb-1">
                Saved Plans ({plans.length})
              </span>
              <M3Select
                ariaLabel="Saved date-sheet plans"
                value={activePlanId ?? ""}
                onChange={handleSelectSavedPlan}
                options={[
                  { value: "", label: loadingPlans ? "Loading…" : "+ New Unsaved Plan" },
                  ...plans.map((p) => ({
                    value: p.id,
                    label: `${p.name}${p.className ? ` (${p.className})` : ""}`,
                  })),
                ]}
              />
            </div>

            <label className="text-xs space-y-1 flex-1 min-w-[200px] max-w-xs">
              <span className="block text-[11px] font-medium text-md-on-surface-variant">
                Plan Title
              </span>
              <input
                value={planName}
                maxLength={140}
                onChange={(e) => {
                  setPlanName(e.target.value);
                  setDirty(true);
                }}
                placeholder="e.g. Class 9 Pre-Board Test Series"
                className={`${inputClass} w-full`}
              />
            </label>

            {activePlanId && (
              <Button
                variant="icon"
                aria-label="Delete saved plan"
                disabled={readOnly || busy}
                onClick={deleteActivePlan}
              >
                <Trash2 className="w-4 h-4" />
              </Button>
            )}
          </div>

          <SegmentedButton
            value={subView}
            onChange={setSubView}
            options={[
              { value: "CONFIGURE", label: "1. Rules & Syllabus" },
              { value: "SCHEDULE", label: `2. Schedule (${rows.length})` },
              { value: "MATRIX", label: "3. Monthly Matrix" },
              { value: "PRINT", label: "4. Print Studio" },
            ]}
          />
        </div>
      </Card>

      {/* ===================================================================== */}
      {/* VIEW 1: CONFIGURE RULES, CALENDAR & SUBJECT SYLLABI                   */}
      {/* ===================================================================== */}
      {subView === "CONFIGURE" && (
        <div className="space-y-5">
          {/* Schedule Rules & Calendar Card */}
          <Card className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <CalendarDays className="w-4 h-4 text-md-primary shrink-0" />
                Schedule Mode, Dates &amp; Holidays
              </div>
              <Button
                variant="tonal"
                size="sm"
                icon={<Sparkles className="w-4 h-4" />}
                onClick={handleAutoFitEndDate}
              >
                Auto-Fit End Date
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <span className="block text-xs text-md-on-surface-variant mb-1">School Class</span>
                <M3Select
                  ariaLabel="School class"
                  value={classId}
                  onChange={(v) => {
                    setClassId(v);
                    setDirty(true);
                  }}
                  options={[
                    { value: "", label: "All / Custom class" },
                    ...data.classes.map((c) => ({ value: c.id, label: c.name })),
                  ]}
                />
              </div>

              <div>
                <span className="block text-xs text-md-on-surface-variant mb-1">Schedule Mode</span>
                <M3Select
                  ariaLabel="Schedule mode"
                  value={config.mode}
                  onChange={(v) => updateConfig({ mode: v as DateSheetMode })}
                  options={[
                    { value: "EXAM", label: "Exam Date Sheet (1 per subject)" },
                    { value: "TEST_SERIES", label: "Test Series (Custom Quota)" },
                    { value: "AUTO_FILL", label: "Weighted Auto-Fill Range" },
                  ]}
                />
              </div>

              <label className="text-xs space-y-1">
                <span className="block text-md-on-surface-variant">Start Date</span>
                <input
                  type="date"
                  value={config.startDate}
                  onChange={(e) => updateConfig({ startDate: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>

              <label className="text-xs space-y-1">
                <span className="block text-md-on-surface-variant">End Date</span>
                <input
                  type="date"
                  value={config.endDate}
                  onChange={(e) => updateConfig({ endDate: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <label className="text-xs space-y-1">
                <span className="block text-md-on-surface-variant">
                  Working-Day Spacing (1 = daily, 2 = 1 prep day)
                </span>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={config.gapWorkingDays}
                  onChange={(e) =>
                    updateConfig({
                      gapWorkingDays: Math.max(1, Math.min(30, Number(e.target.value) || 1)),
                    })
                  }
                  className={`${inputClass} w-full font-mono`}
                />
              </label>

              <label className="text-xs space-y-1">
                <span className="block text-md-on-surface-variant">Default Start Time</span>
                <input
                  type="time"
                  value={config.defaultStartTime}
                  onChange={(e) => updateConfig({ defaultStartTime: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>

              <label className="text-xs space-y-1">
                <span className="block text-md-on-surface-variant">Default End Time</span>
                <input
                  type="time"
                  value={config.defaultEndTime}
                  onChange={(e) => updateConfig({ defaultEndTime: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>

              <div>
                <span className="block text-xs text-md-on-surface-variant mb-1">
                  Syllabus Distribution
                </span>
                <M3Select
                  ariaLabel="Syllabus distribution mode"
                  value={config.syllabusSplitMode}
                  onChange={(v) => updateConfig({ syllabusSplitMode: v as SyllabusSplitMode })}
                  options={[
                    { value: "AUTO_SPLIT", label: "Auto-Split Chapters Evenly" },
                    { value: "ONE_PER_TEST", label: "1 Line / Topic per Test" },
                    { value: "FULL_EACH", label: "Full Syllabus on Each Paper" },
                  ]}
                />
              </div>
            </div>

            {/* Smart Scheduling Toggles */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <div className="px-4 py-2 rounded-2xl bg-md-surface-container-low border border-md-outline-variant/60">
                <Switch
                  checked={config.extraPrepForHeavy}
                  onChange={(v) => updateConfig({ extraPrepForHeavy: v })}
                  label="Extra prep day before Heavy subjects"
                  helperText="Automatically adds +1 working day before subjects tagged as Heavy (e.g. Math, Physics)."
                />
              </div>
              {config.mode === "EXAM" ? (
                <div className="px-4 py-2 rounded-2xl bg-md-surface-container-low border border-md-outline-variant/60">
                  <Switch
                    checked={config.parallelStudyGroups}
                    onChange={(v) => updateConfig({ parallelStudyGroups: v })}
                    label="Schedule study-group electives in parallel"
                    helperText="Places Biology (BIO) & Computer (COMP) on the same exam date automatically."
                  />
                </div>
              ) : (
                <div className="px-4 py-2 rounded-2xl bg-md-surface-container-low border border-md-outline-variant/60">
                  <Switch
                    checked={config.includeFinalGrandTest}
                    onChange={(v) => updateConfig({ includeFinalGrandTest: v })}
                    label="Append Final Comprehensive Grand Test"
                    helperText="Adds a closing full-syllabus Grand Test after all subject quotas finish."
                  />
                </div>
              )}
            </div>

            {config.mode === "TEST_SERIES" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="text-xs space-y-1">
                  <span className="block text-md-on-surface-variant">
                    Periodic Grand Test Cadence (after every N rounds, 0 = off)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={config.grandEveryRounds}
                    onChange={(e) =>
                      updateConfig({ grandEveryRounds: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className={`${inputClass} w-full font-mono`}
                  />
                </label>
                <label className="text-xs space-y-1">
                  <span className="block text-md-on-surface-variant">Grand Test Title</span>
                  <input
                    value={config.grandTestName}
                    maxLength={100}
                    onChange={(e) => updateConfig({ grandTestName: e.target.value })}
                    placeholder="Grand Comprehensive Test"
                    className={`${inputClass} w-full`}
                  />
                </label>
              </div>
            )}

            {/* Weekly Off-Days & Holidays */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-md-divider">
              <div className="space-y-2">
                <span className="block text-xs font-semibold text-md-on-surface">
                  Weekly Off-Days (Skipped Automatically)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAYS.map((day, i) => {
                    const selected = config.offDays.includes(i);
                    return (
                      <FilterChip
                        key={day}
                        label={day}
                        selected={selected}
                        onClick={() =>
                          updateConfig({
                            offDays: selected
                              ? config.offDays.filter((d) => d !== i)
                              : [...config.offDays, i].sort(),
                          })
                        }
                      />
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-semibold text-md-on-surface">
                  Public / School Holidays
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="date"
                    aria-label="Holiday start"
                    value={holFrom}
                    onChange={(e) => setHolFrom(e.target.value)}
                    className={inputClass}
                  />
                  <input
                    type="date"
                    aria-label="Holiday end"
                    value={holTo}
                    onChange={(e) => setHolTo(e.target.value)}
                    className={inputClass}
                  />
                  <input
                    value={holLabel}
                    maxLength={80}
                    placeholder="Holiday name (e.g. Eid)"
                    onChange={(e) => setHolLabel(e.target.value)}
                    className={`${inputClass} flex-1 min-w-[140px]`}
                  />
                  <Button variant="tonal" size="sm" icon={<Plus className="w-4 h-4" />} onClick={addHoliday}>
                    Add
                  </Button>
                </div>
                {config.holidays.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {config.holidays.map((h, i) => (
                      <span
                        key={`${h.from}-${h.to}-${i}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-md-secondary-container text-md-on-secondary-container text-xs font-medium"
                      >
                        <span>
                          {h.label}: {h.from}
                          {h.to && h.to !== h.from ? ` → ${h.to}` : ""}
                        </span>
                        <button
                          type="button"
                          aria-label="Remove holiday"
                          onClick={() =>
                            updateConfig({
                              holidays: config.holidays.filter((_, idx) => idx !== i),
                            })
                          }
                          className="hover:opacity-70"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </Card>

          {/* Subjects & Syllabus Card */}
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <BookOpen className="w-4 h-4 text-md-primary shrink-0" />
                Subjects &amp; School Syllabus ({config.subjects.length})
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {classId && (
                  <Button
                    variant="tonal"
                    size="sm"
                    icon={<FolderPlus className="w-4 h-4" />}
                    onClick={() => handleLoadClassSubjects(classId)}
                  >
                    Load {activeClassName || "Class"} Subjects
                  </Button>
                )}

                <div className="w-48">
                  <M3Select
                    ariaLabel="Curriculum preset"
                    value={presetKey}
                    onChange={setPresetKey}
                    options={[
                      { value: "", label: "Curriculum preset…" },
                      ...Object.keys(CURRICULUM_PRESETS).map((k) => ({ value: k, label: k })),
                    ]}
                  />
                </div>
                {presetKey && (
                  <Button variant="outlined" size="sm" onClick={handleApplyPreset}>
                    Load Preset
                  </Button>
                )}

                <Button
                  variant="outlined"
                  size="sm"
                  icon={<ClipboardList className="w-4 h-4" />}
                  onClick={() => setBulkOpen((v) => !v)}
                >
                  Bulk Paste Syllabus
                </Button>
                <Button variant="tonal" size="sm" icon={<Plus className="w-4 h-4" />} onClick={addBlankSubject}>
                  Add Subject
                </Button>
              </div>
            </div>

            {bulkOpen && (
              <div className="p-4 rounded-2xl bg-md-surface-container-low border border-md-outline-variant/80 space-y-2.5">
                <div className="text-xs font-semibold text-md-on-surface">
                  Bulk Paste Syllabus for All Subjects (one per line: <code>Subject: Syllabus or Range</code>)
                </div>
                <textarea
                  rows={4}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={"Mathematics: Ch 1-12\nPhysics: Ch 1-9\nEnglish: Unit 1-8 + Essay & Grammar\nUrdu: Sabaq 1-10"}
                  className={`${textareaClass} w-full font-mono text-xs`}
                />
                <div className="flex justify-end gap-2">
                  <Button variant="text" size="sm" onClick={() => setBulkOpen(false)}>
                    Cancel
                  </Button>
                  <Button variant="filled" size="sm" onClick={handleApplyBulkSyllabus}>
                    Apply Syllabus to Subjects
                  </Button>
                </div>
              </div>
            )}

            {config.subjects.length === 0 ? (
              <EmptyState
                title="No subjects configured yet"
                subtitle="Click 'Load Class Subjects' to pull your school's assigned subjects, or pick a Pakistani curriculum preset above."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm md-table">
                  <thead>
                    <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                      <th className="py-2.5 px-3 text-left font-medium w-16 whitespace-nowrap">Order</th>
                      <th className="py-2.5 px-3 text-left font-medium min-w-[180px] whitespace-nowrap">Subject</th>
                      <th className="py-2.5 px-3 text-left font-medium w-24 whitespace-nowrap">Heavy</th>
                      <th className="py-2.5 px-3 text-left font-medium w-24 whitespace-nowrap">Marks</th>
                      {config.mode !== "EXAM" && (
                        <th className="py-2.5 px-3 text-left font-medium w-24 whitespace-nowrap">
                          {config.mode === "TEST_SERIES" ? "Tests" : "Weight"}
                        </th>
                      )}
                      <th className="py-2.5 px-3 text-left font-medium min-w-[280px] whitespace-nowrap">
                        School Syllabus (topics, lines, or range like &quot;Ch 1-12&quot;)
                      </th>
                      <th className="py-2.5 px-3 w-12" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-md-divider/60">
                    {config.subjects.map((sub, idx) => {
                      const units = parseSyllabusUnits(sub.syllabusText);
                      return (
                        <tr key={sub.id} className="align-top">
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                aria-label="Move subject up"
                                disabled={idx === 0}
                                onClick={() => moveSubject(idx, -1)}
                                className="p-1 rounded hover:bg-md-surface-container-high disabled:opacity-30"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label="Move subject down"
                                disabled={idx === config.subjects.length - 1}
                                onClick={() => moveSubject(idx, 1)}
                                className="p-1 rounded hover:bg-md-surface-container-high disabled:opacity-30"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 space-y-1">
                            <input
                              value={sub.name}
                              maxLength={120}
                              onChange={(e) => updateSubject(idx, { name: e.target.value })}
                              className={`${inputClass} w-full font-medium`}
                            />
                            {sub.studyGroupName && (
                              <StatusChip label={`${sub.studyGroupName} group`} variant="primary" />
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <FilterChip
                              label={sub.isHeavy ? "Heavy" : "Normal"}
                              selected={Boolean(sub.isHeavy)}
                              onClick={() => updateSubject(idx, { isHeavy: !sub.isHeavy })}
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              min={0}
                              max={1000}
                              value={sub.marks}
                              onChange={(e) =>
                                updateSubject(idx, { marks: Math.max(0, Number(e.target.value) || 0) })
                              }
                              className={`${inputClass} w-20 font-mono`}
                            />
                          </td>
                          {config.mode !== "EXAM" && (
                            <td className="py-2.5 px-3">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={sub.totalTests}
                                onChange={(e) =>
                                  updateSubject(idx, {
                                    totalTests: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                                  })
                                }
                                className={`${inputClass} w-20 font-mono`}
                              />
                            </td>
                          )}
                          <td className="py-2.5 px-3 space-y-1">
                            <textarea
                              rows={2}
                              value={sub.syllabusText}
                              placeholder="e.g. Ch 1-12  OR  Unit 1: Matrices&#10;Unit 2: Real Numbers"
                              onChange={(e) => updateSubject(idx, { syllabusText: e.target.value })}
                              className={`${textareaClass} w-full text-xs`}
                            />
                            <div className="flex items-center justify-between gap-2 text-[11px] text-md-on-surface-variant">
                              <span>
                                {units.length > 0
                                  ? `${units.length} syllabus unit${units.length === 1 ? "" : "s"} parsed`
                                  : "Optional — appears directly on date sheet"}
                              </span>
                              <div className="flex items-center gap-2">
                                {!sub.syllabusText && (
                                  <button
                                    type="button"
                                    onClick={() => updateSubject(idx, { syllabusText: "Ch 1-10" })}
                                    className="text-md-primary font-medium hover:underline"
                                  >
                                    Fill Ch 1–10
                                  </button>
                                )}
                                {sub.syllabusText && (
                                  <button
                                    type="button"
                                    onClick={() => updateSubject(idx, { syllabusText: "" })}
                                    className="hover:underline"
                                  >
                                    Clear
                                  </button>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <Button
                              variant="icon"
                              aria-label={`Delete ${sub.name}`}
                              onClick={() =>
                                updateConfig({
                                  subjects: config.subjects.filter((_, i) => i !== idx),
                                })
                              }
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Live Schedule Preview Banner + Primary Generate CTA */}
            <div
              className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
                previewEval.complete
                  ? "bg-md-success-container/40 border-md-success/30 text-md-on-surface"
                  : "bg-md-warning-container/60 border-md-warning/40 text-md-on-warning-container"
              }`}
            >
              <div className="space-y-0.5 text-xs min-w-0 flex-1">
                <div className="font-semibold text-sm flex items-center gap-1.5">
                  {previewEval.complete ? (
                    <CheckCircle2 className="w-4 h-4 text-md-success shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{previewEval.message}</span>
                </div>
                <div className="opacity-85">
                  {previewEval.availableWorkingDays.length} working day(s) available between{" "}
                  {prettyCalendarDate(config.startDate)} and {prettyCalendarDate(config.endDate)}.
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!previewEval.complete && previewEval.estimatedEndDate && (
                  <Button variant="outlined" size="sm" onClick={handleAutoFitEndDate}>
                    Extend to {prettyCalendarDate(previewEval.estimatedEndDate)}
                  </Button>
                )}
                <Button
                  variant="filled"
                  size="md"
                  icon={<Sparkles className="w-4 h-4" />}
                  onClick={() => handleGenerate(true)}
                >
                  Generate Date Sheet ({previewEval.rows.length})
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 2: EDITABLE GENERATED SCHEDULE + APPLY TO EXAM TERM              */}
      {/* ===================================================================== */}
      {subView === "SCHEDULE" && (
        <div className="space-y-4">
          {/* 1-Click Sync to Exam Term Card */}
          <Card variant="tonal" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-md-on-surface">
                  Apply Schedule Directly to School Exam Term
                </div>
                <p className="text-xs text-md-on-surface-variant">
                  Writes dates, timings, marks, and syllabi into live exam papers for Marks Entry, Award Lists &amp; Result Cards.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-2.5">
              <div className="w-48">
                <span className="block text-[11px] text-md-on-surface-variant mb-1">Class</span>
                <M3Select
                  ariaLabel="Target class"
                  value={classId}
                  onChange={setClassId}
                  options={[
                    { value: "", label: "Choose class…" },
                    ...data.classes.map((c) => ({ value: c.id, label: c.name })),
                  ]}
                />
              </div>
              <div className="w-60">
                <span className="block text-[11px] text-md-on-surface-variant mb-1">Target Exam Term</span>
                <M3Select
                  ariaLabel="Target exam term"
                  value={targetTermId}
                  onChange={setTargetTermId}
                  options={[
                    { value: "__NEW__", label: "+ Create new exam term" },
                    ...terms.map((t) => ({
                      value: t.id,
                      label: `${t.name}${t.marksLocked ? " (Locked)" : ""}`,
                    })),
                  ]}
                />
              </div>
              {(targetTermId === "__NEW__" || !targetTermId) && (
                <label className="text-xs space-y-1 flex-1 min-w-[180px] max-w-xs">
                  <span className="block text-[11px] text-md-on-surface-variant">New Term Name</span>
                  <input
                    value={newTermName}
                    onChange={(e) => setNewTermName(e.target.value)}
                    placeholder={planName || "e.g. Mid Term 2026"}
                    className={`${inputClass} w-full`}
                  />
                </label>
              )}
              <Button
                variant="filled"
                size="sm"
                disabled={readOnly || busy || !classId || rows.length === 0}
                icon={busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                onClick={handleApplyToExamTerm}
              >
                Apply to Exam Term
              </Button>
            </div>
          </Card>

          {warnings.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-md-warning-container text-md-on-warning-container text-xs space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Date Overlap Warnings ({warnings.length})
              </div>
              {warnings.map((w, i) => (
                <div key={i}>• {w}</div>
              ))}
            </div>
          )}

          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                <input
                  value={searchRow}
                  onChange={(e) => setSearchRow(e.target.value)}
                  placeholder="Search subject, syllabus, room…"
                  className={`${inputClass} flex-1 min-w-[180px] max-w-xs`}
                />
                <div className="w-44">
                  <M3Select
                    ariaLabel="Filter by subject"
                    value={filterSubject}
                    onChange={setFilterSubject}
                    options={[
                      { value: "", label: "All subjects" },
                      ...rowSubjects.map((s) => ({ value: s, label: s })),
                    ]}
                  />
                </div>
                <div className="w-44">
                  <M3Select
                    ariaLabel="Filter by month"
                    value={filterMonth}
                    onChange={setFilterMonth}
                    options={[
                      { value: "", label: "All months" },
                      ...rowMonths.map((m) => ({ value: m, label: monthLabel(m) })),
                    ]}
                  />
                </div>
              </div>
              <Button
                variant="outlined"
                size="sm"
                icon={<Sparkles className="w-4 h-4" />}
                onClick={() => handleGenerate(false)}
              >
                Regenerate from Rules
              </Button>
            </div>

            {filteredRows.length === 0 ? (
              <EmptyState
                title="No scheduled papers yet"
                subtitle="Configure subjects and click 'Generate Date Sheet' on the Rules & Syllabus tab."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm md-table">
                  <thead>
                    <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                      <th className="py-2.5 px-3 text-left font-medium w-16 whitespace-nowrap">#</th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Date &amp; Day</th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Timing</th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Subject</th>
                      <th className="py-2.5 px-3 text-left font-medium w-20 whitespace-nowrap">Marks</th>
                      <th className="py-2.5 px-3 text-left font-medium min-w-[200px] whitespace-nowrap">Syllabus / Chapters</th>
                      <th className="py-2.5 px-3 text-left font-medium w-28 whitespace-nowrap">Room / Hall</th>
                      <th className="py-2.5 px-3 text-left font-medium w-36 whitespace-nowrap">Status</th>
                      <th className="py-2.5 px-3 w-10" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-md-divider/60">
                    {filteredRows.map((r) => {
                      const realIdx = rows.findIndex((x) => x.id === r.id);
                      return (
                        <tr key={r.id} className={r.isGrand ? "bg-md-primary-container/25" : ""}>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-1">
                              <span className="font-mono text-xs text-md-on-surface-variant w-5">
                                {realIdx + 1}
                              </span>
                              <button
                                type="button"
                                aria-label="Swap with previous date"
                                disabled={realIdx <= 0}
                                onClick={() => moveRow(realIdx, -1)}
                                className="p-0.5 rounded hover:bg-md-surface-container-high disabled:opacity-25"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label="Swap with next date"
                                disabled={realIdx >= rows.length - 1}
                                onClick={() => moveRow(realIdx, 1)}
                                className="p-0.5 rounded hover:bg-md-surface-container-high disabled:opacity-25"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <input
                              type="date"
                              value={r.date}
                              onChange={(e) => updateRow(r.id, { date: e.target.value })}
                              className={inputClass}
                            />
                            <div className="text-[11px] text-md-on-surface-variant mt-0.5">
                              {weekdayName(r.date)}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-1">
                              <input
                                type="time"
                                value={r.startTime}
                                onChange={(e) => updateRow(r.id, { startTime: e.target.value })}
                                className={`${inputClass} w-[96px]`}
                              />
                              <span className="text-md-on-surface-variant">–</span>
                              <input
                                type="time"
                                value={r.endTime}
                                onChange={(e) => updateRow(r.id, { endTime: e.target.value })}
                                className={`${inputClass} w-[96px]`}
                              />
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-semibold">
                              {r.subjectName}
                              {r.isGrand && (
                                <span className="ml-1.5">
                                  <StatusChip label="Grand" variant="primary" />
                                </span>
                              )}
                            </div>
                            {r.studyGroupName && (
                              <span className="text-[11px] text-md-on-surface-variant">
                                {r.studyGroupName} group
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              min={0}
                              value={r.marks}
                              onChange={(e) =>
                                updateRow(r.id, { marks: Math.max(0, Number(e.target.value) || 0) })
                              }
                              className={`${inputClass} w-18 font-mono`}
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              value={r.syllabus}
                              placeholder="Enter syllabus / chapters"
                              onChange={(e) => updateRow(r.id, { syllabus: e.target.value })}
                              className={`${inputClass} w-full text-xs`}
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              value={r.room}
                              placeholder="Hall / Room"
                              onChange={(e) => updateRow(r.id, { room: e.target.value })}
                              className={`${inputClass} w-28 text-xs`}
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <M3Select
                              ariaLabel="Status"
                              value={r.status}
                              onChange={(v) => updateRow(r.id, { status: v as ScheduleRowStatus })}
                              options={ROW_STATUSES.map((s) => ({ value: s, label: s }))}
                            />
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <Button
                              variant="icon"
                              aria-label="Delete row"
                              onClick={() => {
                                setRows((prev) => prev.filter((x) => x.id !== r.id));
                                setDirty(true);
                              }}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 3: MONTHLY LOAD MATRIX                                           */}
      {/* ===================================================================== */}
      {subView === "MATRIX" && (
        <Card className="space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <FileSpreadsheet className="w-4 h-4 text-md-primary shrink-0" />
            Monthly Subject Distribution Matrix
          </div>
          {matrix.months.length === 0 ? (
            <EmptyState title="No schedule data" subtitle="Generate a date sheet first to inspect monthly test load." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm md-table">
                <thead>
                  <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                    <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Subject</th>
                    {matrix.months.map((m) => (
                      <th key={m} className="py-2.5 px-3 text-center font-medium whitespace-nowrap">
                        {monthLabel(m)}
                      </th>
                    ))}
                    <th className="py-2.5 px-3 text-right font-semibold">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-md-divider/60">
                  {matrix.subjects.map((sub, i) => {
                    const rowSum = matrix.matrix[i].reduce((a, b) => a + b, 0);
                    return (
                      <tr key={sub}>
                        <td className="py-2.5 px-3 font-medium">{sub}</td>
                        {matrix.matrix[i].map((n, j) => (
                          <td key={j} className="py-2.5 px-3 text-center font-mono">
                            {n > 0 ? (
                              <span className="inline-flex items-center justify-center min-w-7 px-2 py-0.5 rounded-full bg-md-primary-container text-md-on-primary-container text-xs font-bold">
                                {n}
                              </span>
                            ) : (
                              <span className="text-md-on-surface-variant/40">—</span>
                            )}
                          </td>
                        ))}
                        <td className="py-2.5 px-3 text-right font-mono font-bold">{rowSum}</td>
                      </tr>
                    );
                  })}
                  <tr className="bg-md-surface-container-low font-semibold">
                    <td className="py-2.5 px-3">Monthly Total</td>
                    {matrix.colTotals.map((t, j) => (
                      <td key={j} className="py-2.5 px-3 text-center font-mono">
                        {t}
                      </td>
                    ))}
                    <td className="py-2.5 px-3 text-right font-mono">{matrix.grandTotal}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* ===================================================================== */}
      {/* VIEW 4: LIVE A4 PRINT STUDIO                                          */}
      {/* ===================================================================== */}
      {subView === "PRINT" && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left 4 cols: Print Settings */}
          <Card className="xl:col-span-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">Print &amp; PDF Studio</span>
              <Button
                variant="filled"
                size="sm"
                disabled={busy || rows.length === 0}
                icon={<Printer className="w-4 h-4" />}
                onClick={handleOpenFullPrint}
              >
                Open A4 Print
              </Button>
            </div>

            <div>
              <span className="block text-xs text-md-on-surface-variant mb-1">Color Theme</span>
              <M3Select
                ariaLabel="Print theme"
                value={config.print.theme}
                onChange={(v) =>
                  updatePrint({ theme: v as DateSheetConfig["print"]["theme"] })
                }
                options={Object.entries(PRINT_THEMES).map(([k, v]) => ({
                  value: k,
                  label: v.label,
                }))}
              />
            </div>

            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Document Heading</span>
              <input
                value={config.print.heading}
                onChange={(e) => updatePrint({ heading: e.target.value })}
                className={`${inputClass} w-full`}
              />
            </label>

            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Subtitle</span>
              <input
                value={config.print.subtitle}
                onChange={(e) => updatePrint({ subtitle: e.target.value })}
                className={`${inputClass} w-full`}
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Default Hall / Room</span>
                <input
                  value={config.print.defaultRoom}
                  onChange={(e) => updatePrint({ defaultRoom: e.target.value })}
                  placeholder="Main Hall"
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Default Roll Range</span>
                <input
                  value={config.print.defaultRollRange}
                  onChange={(e) => updatePrint({ defaultRollRange: e.target.value })}
                  placeholder="01 – 45"
                  className={`${inputClass} w-full`}
                />
              </label>
            </div>

            <div className="space-y-1 border-t border-md-divider pt-2">
              <Switch checked={config.print.showMarks} onChange={(v) => updatePrint({ showMarks: v })} label="Show Marks column" />
              <Switch checked={config.print.showTiming} onChange={(v) => updatePrint({ showTiming: v })} label="Show Timing column" />
              <Switch checked={config.print.showRoom} onChange={(v) => updatePrint({ showRoom: v })} label="Show Room / Hall column" />
              <Switch checked={config.print.showRollRange} onChange={(v) => updatePrint({ showRollRange: v })} label="Show Roll Range column" />
              <Switch checked={config.print.showInstructions} onChange={(v) => updatePrint({ showInstructions: v })} label="Show Student Instructions" />
              <Switch checked={config.print.showSignatures} onChange={(v) => updatePrint({ showSignatures: v })} label="Show Signature Lines" />
            </div>

            {config.print.showInstructions && (
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Student Instructions</span>
                <textarea
                  rows={3}
                  value={config.print.instructions}
                  onChange={(e) => updatePrint({ instructions: e.target.value })}
                  className={`${textareaClass} w-full text-xs`}
                />
              </label>
            )}

            {config.print.showSignatures && (
              <div className="grid grid-cols-2 gap-2.5">
                <label className="block text-xs space-y-1">
                  <span className="text-md-on-surface-variant">Left Signature</span>
                  <input
                    value={config.print.leftSignature}
                    onChange={(e) => updatePrint({ leftSignature: e.target.value })}
                    className={`${inputClass} w-full`}
                  />
                </label>
                <label className="block text-xs space-y-1">
                  <span className="text-md-on-surface-variant">Right Signature</span>
                  <input
                    value={config.print.rightSignature}
                    onChange={(e) => updatePrint({ rightSignature: e.target.value })}
                    className={`${inputClass} w-full`}
                  />
                </label>
              </div>
            )}
          </Card>

          {/* Right 8 cols: Live A4 Paper Sheet Preview */}
          <div className="xl:col-span-8 bg-white text-black rounded-2xl border border-md-outline-variant shadow-(--md-elevation-2) p-6 sm:p-8 space-y-5 overflow-x-auto">
            <div
              className="rounded-xl p-4 flex items-center gap-4"
              style={{ backgroundColor: printPalette.headerBg, color: printPalette.headerText }}
            >
              <BrandLogo
                logoUrl={brand.logoUrl}
                alt={brand.displayName}
                size={52}
                className="bg-white/95"
              />
              <div className="min-w-0 flex-1">
                <div className="font-display text-xl font-extrabold uppercase tracking-tight">
                  {brand.isCustom ? brand.displayName : data.tenant.name}
                </div>
                <div className="text-xs font-semibold opacity-90 uppercase tracking-wider">
                  {config.print.heading || "DATE SHEET"}
                  {activeClassName ? ` · ${activeClassName}` : ""}
                </div>
                <div className="text-[11px] opacity-80">
                  {planName} · {config.print.subtitle}
                </div>
              </div>
            </div>

            <table className="w-full border-collapse text-xs">
              <thead>
                <tr style={{ backgroundColor: printPalette.tint }}>
                  <th className="border border-gray-400 px-2 py-1.5 text-left">#</th>
                  <th className="border border-gray-400 px-2 py-1.5 text-left">Date &amp; Day</th>
                  <th className="border border-gray-400 px-2 py-1.5 text-left">Subject</th>
                  {config.print.showMarks && (
                    <th className="border border-gray-400 px-2 py-1.5 text-center">Marks</th>
                  )}
                  <th className="border border-gray-400 px-2 py-1.5 text-left">Syllabus / Chapters</th>
                  {config.print.showTiming && (
                    <th className="border border-gray-400 px-2 py-1.5 text-left">Timing</th>
                  )}
                  {config.print.showRoom && (
                    <th className="border border-gray-400 px-2 py-1.5 text-left">Room</th>
                  )}
                  {config.print.showRollRange && (
                    <th className="border border-gray-400 px-2 py-1.5 text-left">Roll Range</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="border border-gray-400 px-3 py-6 text-center text-gray-500">
                      Generate a date sheet to preview it here.
                    </td>
                  </tr>
                ) : (
                  rows.map((r, i) => (
                    <tr key={r.id}>
                      <td className="border border-gray-400 px-2 py-1.5 font-mono">{i + 1}</td>
                      <td className="border border-gray-400 px-2 py-1.5 whitespace-nowrap">
                        <strong>{prettyCalendarDate(r.date)}</strong>
                        <div className="text-[10px] text-gray-600">{weekdayName(r.date)}</div>
                      </td>
                      <td className="border border-gray-400 px-2 py-1.5">
                        <strong>{r.subjectName}</strong>
                        {r.studyGroupName && (
                          <span className="text-[10px] text-gray-600"> ({r.studyGroupName})</span>
                        )}
                      </td>
                      {config.print.showMarks && (
                        <td className="border border-gray-400 px-2 py-1.5 text-center font-mono">
                          {r.marks}
                        </td>
                      )}
                      <td className="border border-gray-400 px-2 py-1.5 whitespace-pre-line">
                        {r.syllabus || "—"}
                      </td>
                      {config.print.showTiming && (
                        <td className="border border-gray-400 px-2 py-1.5 whitespace-nowrap font-mono">
                          {r.startTime ? `${r.startTime}${r.endTime ? ` – ${r.endTime}` : ""}` : "—"}
                        </td>
                      )}
                      {config.print.showRoom && (
                        <td className="border border-gray-400 px-2 py-1.5">
                          {r.room || config.print.defaultRoom || "—"}
                        </td>
                      )}
                      {config.print.showRollRange && (
                        <td className="border border-gray-400 px-2 py-1.5">
                          {r.rollRange || config.print.defaultRollRange || "—"}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>

            {config.print.showInstructions && config.print.instructions.trim() && (
              <div
                className="rounded-lg p-3 text-xs border"
                style={{
                  backgroundColor: printPalette.tint,
                  borderColor: printPalette.accent,
                }}
              >
                <div className="font-bold uppercase tracking-wider text-[11px] mb-1">
                  Student Instructions
                </div>
                <div className="whitespace-pre-line leading-relaxed">
                  {config.print.instructions}
                </div>
              </div>
            )}

            {config.print.showSignatures && (
              <div className="flex justify-between pt-10 text-xs">
                <div className="border-t border-black pt-1 w-48 text-center">
                  {config.print.leftSignature || "Controller of Examinations"}
                </div>
                <div className="border-t border-black pt-1 w-48 text-center">
                  {config.print.rightSignature || "Principal"}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
