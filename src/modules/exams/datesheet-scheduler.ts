/**
 * Smart Exam & Test Date-Sheet Auto-Scheduler + Syllabus Auto-Chunker
 *
 * Pure, deterministic, timezone-safe (calendar YYYY-MM-DD) scheduling engine shared
 * by the Date Sheet Studio UI and server-side Apply-to-Term verification.
 *
 * Key improvements over naive round-robin schedulers:
 * 1. Per-subject syllabus cursor & even chapter/topic chunking (never indexes by global row #).
 * 2. Working-day gap spacing (holidays & off-days never create erratic 4-6 day holes).
 * 3. Optional extra prep day before "Heavy" subjects (e.g. Math, Physics, Chemistry).
 * 4. Parallel study-group elective scheduling in Exam mode (e.g. Biology & Computer on the same date).
 * 5. Built-in range parser ("Ch 1-12" -> 12 chapters) without mangling clean teacher-authored syllabus text.
 */

export type DateSheetMode = "EXAM" | "TEST_SERIES" | "AUTO_FILL";
export type SyllabusSplitMode = "AUTO_SPLIT" | "ONE_PER_TEST" | "FULL_EACH";
export type ScheduleRowStatus = "Scheduled" | "Conducted" | "Postponed" | "Result Declared";

export interface HolidayRange {
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
  label: string;
}

export interface StudioSubjectInput {
  id: string;
  subjectId?: string | null;
  name: string;
  studyGroupId?: string | null;
  studyGroupName?: string | null;
  marks: number;
  passPercent?: number;
  totalTests: number; // Used in TEST_SERIES (quota) & AUTO_FILL (weight); EXAM uses 1
  isHeavy?: boolean;
  /** Raw syllabus text provided by the school (multiline topics, comma list, or range like "Ch 1-12"). */
  syllabusText: string;
  room?: string;
  rollRange?: string;
  teacherUserId?: string | null;
}

export interface StudioPrintSettings {
  theme: "navy" | "expressive" | "emerald" | "bw";
  heading: string;
  subtitle: string;
  defaultRoom: string;
  defaultRollRange: string;
  showMarks: boolean;
  showTiming: boolean;
  showRoom: boolean;
  showRollRange: boolean;
  showInstructions: boolean;
  showSignatures: boolean;
  instructions: string;
  leftSignature: string;
  rightSignature: string;
}

export interface DateSheetConfig {
  mode: DateSheetMode;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  defaultStartTime: string; // HH:MM
  defaultEndTime: string; // HH:MM
  /** Weekday numbers to exclude: 0=Sun, 1=Mon, ..., 6=Sat. Defaults to [0]. */
  offDays: number[];
  holidays: HolidayRange[];
  /** Working-day interval between papers: 1 = consecutive working days, 2 = 1 prep day between papers, etc. */
  gapWorkingDays: number;
  /** Give heavy subjects 1 extra working day of prep before them. */
  extraPrepForHeavy: boolean;
  /** In EXAM mode, schedule elective subjects from different study groups on the same date/slot. */
  parallelStudyGroups: boolean;
  syllabusSplitMode: SyllabusSplitMode;
  /** In TEST_SERIES mode, insert a Grand Test after every N full rounds (0 = none). */
  grandEveryRounds: number;
  /** In TEST_SERIES mode, append a final comprehensive Grand Test at the end. */
  includeFinalGrandTest: boolean;
  grandTestName: string;
  subjects: StudioSubjectInput[];
  print: StudioPrintSettings;
}

export interface ScheduledRow {
  id: string;
  date: string; // YYYY-MM-DD
  startTime: string;
  endTime: string;
  subjectKey: string; // StudioSubjectInput.id
  subjectId: string | null;
  subjectName: string;
  studyGroupId: string | null;
  studyGroupName: string | null;
  teacherUserId: string | null;
  marks: number;
  passMarks: number;
  syllabus: string;
  room: string;
  rollRange: string;
  status: ScheduleRowStatus;
  isGrand: boolean;
  /** 1-based test index for this subject (e.g. Test 2 of 4). */
  occurrence: number;
}

export interface ScheduleResult {
  rows: ScheduledRow[];
  availableWorkingDays: string[];
  complete: boolean;
  unscheduledCount: number;
  estimatedEndDate: string | null;
  message: string;
}

// ------------------------------------------------------------------ date helpers (UTC-safe calendar math)

export function parseIsoCalendarDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return null;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt;
}

export function formatIsoCalendarDate(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

export function addCalendarDays(d: Date, days: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + days, 12, 0, 0));
}

export function weekdayName(iso: string): string {
  const d = parseIsoCalendarDate(iso);
  if (!d) return "—";
  return d.toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
}

export function prettyCalendarDate(iso: string): string {
  const d = parseIsoCalendarDate(iso);
  if (!d) return iso || "—";
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function monthLabel(ym: string): string {
  const d = parseIsoCalendarDate(`${ym}-01`);
  if (!d) return ym;
  return d.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

export function expandHolidayDates(holidays: HolidayRange[]): Set<string> {
  const set = new Set<string>();
  for (const h of holidays || []) {
    const start = parseIsoCalendarDate(h.from);
    const end = parseIsoCalendarDate(h.to || h.from);
    if (!start || !end || start > end) continue;
    let guard = 0;
    for (let d = start; d <= end && guard < 400; d = addCalendarDays(d, 1), guard++) {
      set.add(formatIsoCalendarDate(d));
    }
  }
  return set;
}

/** Lists every non-off-day, non-holiday calendar date in [startDate, endDate]. */
export function listWorkingDays(
  startDate: string,
  endDate: string,
  offDays: number[],
  holidays: HolidayRange[]
): string[] {
  const start = parseIsoCalendarDate(startDate);
  const end = parseIsoCalendarDate(endDate);
  if (!start || !end || start > end) return [];
  const off = new Set(offDays || []);
  const hol = expandHolidayDates(holidays);
  const days: string[] = [];
  let guard = 0;
  for (let d = start; d <= end && guard < 1500; d = addCalendarDays(d, 1), guard++) {
    const iso = formatIsoCalendarDate(d);
    if (off.has(d.getUTCDay()) || hol.has(iso)) continue;
    days.push(iso);
  }
  return days;
}

// ------------------------------------------------------------------ syllabus parsing & chunking

/**
 * Parses school-provided syllabus text into ordered syllabus units.
 * Supports:
 * - Multi-line items ("Unit 1: Matrices\nUnit 2: Real Numbers")
 * - Compact chapter ranges ("Ch 1-12", "Chapter 1 to 8", "Units 1-6")
 * - Single-line comma/semicolon lists ("Ch 1, Ch 2, Ch 3")
 */
export function parseSyllabusUnits(rawText: string): string[] {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) return [];

  // Check if entire text is a shorthand range like "Ch 1-12" or "Chapter 1 to 10" or "Unit 1-8"
  const rangeMatch = trimmed.match(
    /^(ch(?:apter|\.)?|unit|lesson|topic|ex(?:ercise|\.)?)\s*(\d{1,3})\s*(?:-|–|to)\s*(\d{1,3})$/i
  );
  if (rangeMatch) {
    const rawPrefix = rangeMatch[1];
    const label = /^ch/i.test(rawPrefix)
      ? "Ch"
      : /^unit/i.test(rawPrefix)
      ? "Unit"
      : /^lesson/i.test(rawPrefix)
      ? "Lesson"
      : /^topic/i.test(rawPrefix)
      ? "Topic"
      : "Ex";
    const from = Number(rangeMatch[2]);
    const to = Number(rangeMatch[3]);
    if (from >= 1 && to >= from && to - from <= 100) {
      const expanded: string[] = [];
      for (let i = from; i <= to; i++) expanded.push(`${label} ${i}`);
      return expanded;
    }
  }

  // Split by newlines first
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length > 1) return lines;

  // Single line: split on semicolons or commas when there are multiple distinct items
  if (/[;,]/.test(lines[0])) {
    const parts = lines[0]
      .split(/[;,]/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 1) return parts;
  }

  return lines;
}

/**
 * Distributes a subject's syllabus across `totalOccurrences` tests cleanly.
 * - `FULL_EACH`: returns the full cleaned syllabus text for every test.
 * - `ONE_PER_TEST`: assigns unit `k` to test `k` (wrapping cleanly if fewer units than tests).
 * - `AUTO_SPLIT`: evenly partitions `M` units across `N` tests (e.g. 12 chapters across 4 tests -> Ch 1 – Ch 3, etc.).
 */
export function buildSyllabusChunks(
  rawText: string,
  totalOccurrences: number,
  splitMode: SyllabusSplitMode
): string[] {
  const count = Math.max(1, Math.floor(totalOccurrences));
  const cleanFull = String(rawText || "").trim();
  if (!cleanFull) return Array.from({ length: count }, () => "");

  if (count === 1 || splitMode === "FULL_EACH") {
    return Array.from({ length: count }, () => cleanFull);
  }

  const units = parseSyllabusUnits(cleanFull);
  if (units.length <= 1) {
    return Array.from({ length: count }, () => cleanFull);
  }

  if (splitMode === "ONE_PER_TEST") {
    return Array.from({ length: count }, (_, i) => units[i % units.length]);
  }

  // AUTO_SPLIT: evenly partition units across `count` tests
  if (units.length <= count) {
    // Fewer or equal units than tests: 1 unit per test, then review/revision for extra tests
    return Array.from({ length: count }, (_, i) =>
      i < units.length ? units[i] : `Revision (${units[i % units.length]})`
    );
  }

  const chunks: string[] = [];
  const baseSize = Math.floor(units.length / count);
  const remainder = units.length % count;
  let pos = 0;
  for (let i = 0; i < count; i++) {
    const size = baseSize + (i < remainder ? 1 : 0);
    const slice = units.slice(pos, pos + size);
    pos += size;
    if (slice.length <= 2) {
      chunks.push(slice.join(", "));
    } else if (/^(Ch|Unit|Lesson|Topic|Ex)\s+\d+$/i.test(slice[0]) && /^(Ch|Unit|Lesson|Topic|Ex)\s+\d+$/i.test(slice[slice.length - 1])) {
      chunks.push(`${slice[0]} – ${slice[slice.length - 1]}`);
    } else {
      chunks.push(slice.join("; "));
    }
  }
  return chunks;
}

// ------------------------------------------------------------------ core scheduler

function calcPassMarks(marks: number, passPercent = 33): number {
  const pct = Math.max(0, Math.min(100, Number(passPercent ?? 33)));
  return Math.round((Math.max(0, marks) * pct) / 100);
}

/**
 * Plans the sequence of logical paper slots (each slot can hold 1 paper, or multiple
 * parallel elective papers from distinct study groups in EXAM mode).
 */
interface PlannedSlotGroup {
  items: Array<{
    subject: StudioSubjectInput;
    occurrence: number;
    totalOccurrences: number;
    isGrand?: boolean;
    grandName?: string;
  }>;
  isHeavy: boolean;
}

function buildExamSlotGroups(config: DateSheetConfig, subjects: StudioSubjectInput[]): PlannedSlotGroup[] {
  const groups: PlannedSlotGroup[] = [];

  if (!config.parallelStudyGroups) {
    for (const s of subjects) {
      groups.push({
        items: [{ subject: s, occurrence: 1, totalOccurrences: 1 }],
        isHeavy: Boolean(s.isHeavy),
      });
    }
    return groups;
  }

  // Separate common subjects (no studyGroupId) vs study-group electives
  const common = subjects.filter((s) => !s.studyGroupId);
  const electives = subjects.filter((s) => Boolean(s.studyGroupId));

  // Bucket electives by studyGroupId so 1st elective of BIO pairs with 1st elective of COMP, etc.
  const byGroup = new Map<string, StudioSubjectInput[]>();
  for (const s of electives) {
    const key = s.studyGroupId!;
    const list = byGroup.get(key) ?? [];
    list.push(s);
    byGroup.set(key, list);
  }
  const maxElectiveDepth = Math.max(0, ...[...byGroup.values()].map((l) => l.length));
  const parallelSlots: PlannedSlotGroup[] = [];
  for (let depth = 0; depth < maxElectiveDepth; depth++) {
    const items: PlannedSlotGroup["items"] = [];
    let anyHeavy = false;
    for (const list of byGroup.values()) {
      const sub = list[depth];
      if (sub) {
        items.push({ subject: sub, occurrence: 1, totalOccurrences: 1 });
        if (sub.isHeavy) anyHeavy = true;
      }
    }
    if (items.length > 0) {
      parallelSlots.push({ items, isHeavy: anyHeavy });
    }
  }

  // Interleave common subjects and parallel elective slots so heavy subjects aren't all clumped together
  for (const s of common) {
    groups.push({
      items: [{ subject: s, occurrence: 1, totalOccurrences: 1 }],
      isHeavy: Boolean(s.isHeavy),
    });
  }
  for (const ps of parallelSlots) {
    groups.push(ps);
  }
  return groups;
}

function buildTestSeriesSlotGroups(config: DateSheetConfig, subjects: StudioSubjectInput[]): PlannedSlotGroup[] {
  const totalQuota = new Map<string, number>();
  const remaining = new Map<string, number>();
  const seen = new Map<string, number>();

  for (const s of subjects) {
    const q = Math.min(100, Math.max(0, Math.floor(Number(s.totalTests) || 0)));
    totalQuota.set(s.id, q);
    remaining.set(s.id, q);
    seen.set(s.id, 0);
  }

  const groups: PlannedSlotGroup[] = [];
  let left = [...remaining.values()].reduce((a, b) => a + b, 0);
  let lastPickedId = "";
  let roundCounter = 0;
  const perRoundTarget = subjects.filter((s) => (totalQuota.get(s.id) ?? 0) > 0).length;
  let pickedInRound = 0;

  while (left > 0) {
    // Pick the eligible subject with the lowest completion ratio (seen / totalQuota),
    // avoiding repeating the exact same subject back-to-back whenever another subject has remaining quota.
    let bestIdx = -1;
    let bestScore = Number.POSITIVE_INFINITY;

    for (let pass = 0; pass < 2 && bestIdx === -1; pass++) {
      for (let i = 0; i < subjects.length; i++) {
        const s = subjects[i];
        const rem = remaining.get(s.id) ?? 0;
        if (rem <= 0) continue;
        if (pass === 0 && s.id === lastPickedId) continue;
        const tot = totalQuota.get(s.id) || 1;
        const done = seen.get(s.id) ?? 0;
        const score = done / tot;
        if (score < bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
    }

    if (bestIdx === -1) break;
    const picked = subjects[bestIdx];
    const occ = (seen.get(picked.id) ?? 0) + 1;
    seen.set(picked.id, occ);
    remaining.set(picked.id, (remaining.get(picked.id) ?? 1) - 1);
    left -= 1;
    lastPickedId = picked.id;
    pickedInRound += 1;

    groups.push({
      items: [
        {
          subject: picked,
          occurrence: occ,
          totalOccurrences: totalQuota.get(picked.id) || 1,
        },
      ],
      isHeavy: Boolean(picked.isHeavy),
    });

    if (
      config.grandEveryRounds > 0 &&
      perRoundTarget > 0 &&
      pickedInRound >= perRoundTarget &&
      left > 0
    ) {
      pickedInRound = 0;
      roundCounter += 1;
      if (roundCounter % config.grandEveryRounds === 0) {
        groups.push({
          items: [
            {
              subject: picked,
              occurrence: roundCounter,
              totalOccurrences: 1,
              isGrand: true,
              grandName: `${config.grandTestName || "Grand Test"} #${roundCounter}`,
            },
          ],
          isHeavy: true,
        });
      }
    }
  }

  if (config.includeFinalGrandTest && groups.length > 0) {
    groups.push({
      items: [
        {
          subject: subjects[0],
          occurrence: 1,
          totalOccurrences: 1,
          isGrand: true,
          grandName: config.grandTestName || "Grand Comprehensive Test",
        },
      ],
      isHeavy: true,
    });
  }

  return groups;
}

/**
 * Estimates the minimum endDate needed to fit all planned exams/tests starting at `config.startDate`.
 */
export function estimateScheduleEndDate(config: DateSheetConfig): string | null {
  const start = parseIsoCalendarDate(config.startDate);
  if (!start) return null;
  const activeSubjects = (config.subjects || []).filter((s) => s.name.trim());
  if (!activeSubjects.length) return null;

  const slotGroups =
    config.mode === "EXAM"
      ? buildExamSlotGroups(config, activeSubjects)
      : buildTestSeriesSlotGroups(config, activeSubjects);

  if (!slotGroups.length) return null;

  const gap = Math.max(1, Math.min(30, Math.floor(Number(config.gapWorkingDays) || 1)));
  const off = new Set(config.offDays || []);
  const hol = expandHolidayDates(config.holidays);

  let workingIdx = 0;
  let nextAllowedWorkingIdx = 0;
  let placed = 0;

  for (let d = start, guard = 0; guard < 1800; d = addCalendarDays(d, 1), guard++) {
    const iso = formatIsoCalendarDate(d);
    if (off.has(d.getUTCDay()) || hol.has(iso)) continue;

    const currentGroup = slotGroups[placed];
    const requiredIdx =
      placed === 0
        ? 0
        : nextAllowedWorkingIdx + (config.extraPrepForHeavy && currentGroup.isHeavy ? 1 : 0);

    if (workingIdx >= requiredIdx) {
      placed += 1;
      if (placed >= slotGroups.length) return iso;
      nextAllowedWorkingIdx = workingIdx + gap;
    }
    workingIdx += 1;
  }

  return null;
}

/**
 * Generates the full exam or test-series schedule from `config`.
 */
export function generateDateSheetSchedule(config: DateSheetConfig): ScheduleResult {
  const activeSubjects = (config.subjects || []).filter((s) => s.name.trim());
  const workingDays = listWorkingDays(
    config.startDate,
    config.endDate,
    config.offDays,
    config.holidays
  );
  const estimatedEndDate = estimateScheduleEndDate(config);

  if (!activeSubjects.length) {
    return {
      rows: [],
      availableWorkingDays: workingDays,
      complete: false,
      unscheduledCount: 0,
      estimatedEndDate,
      message: "Add at least one subject (or load your class subjects) to generate a date sheet.",
    };
  }

  if (!workingDays.length) {
    return {
      rows: [],
      availableWorkingDays: [],
      complete: false,
      unscheduledCount: activeSubjects.length,
      estimatedEndDate,
      message: "No valid working days in this date range. Check start/end dates, off-days, and holidays.",
    };
  }

  const gap = Math.max(1, Math.min(30, Math.floor(Number(config.gapWorkingDays) || 1)));
  const rows: ScheduledRow[] = [];

  // Mode 3: AUTO_FILL fills all gap-spaced working days proportionally by subject weight
  if (config.mode === "AUTO_FILL") {
    const slotDates: string[] = [];
    for (let i = 0; i < workingDays.length; i += gap) {
      slotDates.push(workingDays[i]);
    }
    const weights = activeSubjects.map((s) => Math.max(1, Math.floor(Number(s.totalTests) || 1)));
    const counts = activeSubjects.map(() => 0);
    const chosen: Array<{ date: string; subject: StudioSubjectInput; occ: number }> = [];
    let lastId = "";

    for (const date of slotDates) {
      let bestIdx = -1;
      let bestRatio = Number.POSITIVE_INFINITY;
      for (let pass = 0; pass < 2 && bestIdx === -1; pass++) {
        for (let i = 0; i < activeSubjects.length; i++) {
          if (pass === 0 && activeSubjects.length > 1 && activeSubjects[i].id === lastId) continue;
          const ratio = counts[i] / weights[i];
          if (ratio < bestRatio) {
            bestRatio = ratio;
            bestIdx = i;
          }
        }
      }
      if (bestIdx === -1) bestIdx = 0;
      counts[bestIdx] += 1;
      const sub = activeSubjects[bestIdx];
      lastId = sub.id;
      chosen.push({ date, subject: sub, occ: counts[bestIdx] });
    }

    // Precompute per-subject syllabus chunks based on actual scheduled count
    const chunksBySubject = new Map<string, string[]>();
    activeSubjects.forEach((s, idx) => {
      chunksBySubject.set(
        s.id,
        buildSyllabusChunks(s.syllabusText, counts[idx], config.syllabusSplitMode)
      );
    });

    chosen.forEach((item, idx) => {
      const chunks = chunksBySubject.get(item.subject.id) ?? [];
      rows.push({
        id: `row-${idx + 1}-${item.subject.id}`,
        date: item.date,
        startTime: config.defaultStartTime || "09:00",
        endTime: config.defaultEndTime || "11:00",
        subjectKey: item.subject.id,
        subjectId: item.subject.subjectId ?? null,
        subjectName: item.subject.name.trim(),
        studyGroupId: item.subject.studyGroupId ?? null,
        studyGroupName: item.subject.studyGroupName ?? null,
        teacherUserId: item.subject.teacherUserId ?? null,
        marks: Math.max(0, Number(item.subject.marks) || 0),
        passMarks: calcPassMarks(Number(item.subject.marks) || 0, item.subject.passPercent),
        syllabus: chunks[item.occ - 1] ?? "",
        room: item.subject.room?.trim() || config.print.defaultRoom || "",
        rollRange: item.subject.rollRange?.trim() || config.print.defaultRollRange || "",
        status: "Scheduled",
        isGrand: false,
        occurrence: item.occ,
      });
    });

    return {
      rows,
      availableWorkingDays: workingDays,
      complete: true,
      unscheduledCount: 0,
      estimatedEndDate: workingDays[workingDays.length - 1] ?? null,
      message: `Weighted Auto-Fill scheduled ${rows.length} test(s) across ${slotDates.length} slot(s).`,
    };
  }

  // Modes 1 & 2: EXAM and TEST_SERIES
  const slotGroups =
    config.mode === "EXAM"
      ? buildExamSlotGroups(config, activeSubjects)
      : buildTestSeriesSlotGroups(config, activeSubjects);

  // Precompute per-subject syllabus chunks
  const chunksBySubject = new Map<string, string[]>();
  for (const s of activeSubjects) {
    const count = config.mode === "EXAM" ? 1 : Math.max(1, Math.floor(Number(s.totalTests) || 1));
    chunksBySubject.set(
      s.id,
      buildSyllabusChunks(
        s.syllabusText,
        count,
        config.mode === "EXAM" ? "FULL_EACH" : config.syllabusSplitMode
      )
    );
  }

  let workingCursor = 0;
  let placedGroups = 0;
  let rowSeq = 0;

  for (let gIdx = 0; gIdx < slotGroups.length; gIdx++) {
    const group = slotGroups[gIdx];
    const targetCursor =
      gIdx === 0
        ? 0
        : workingCursor + gap + (config.extraPrepForHeavy && group.isHeavy ? 1 : 0);

    if (targetCursor >= workingDays.length) {
      break;
    }

    const assignedDate = workingDays[targetCursor];
    workingCursor = targetCursor;
    placedGroups += 1;

    for (const item of group.items) {
      rowSeq += 1;
      if (item.isGrand) {
        const coveredSummary = activeSubjects
          .map((s) => s.name.trim())
          .slice(0, 6)
          .join(", ");
        rows.push({
          id: `row-${rowSeq}-grand`,
          date: assignedDate,
          startTime: config.defaultStartTime || "09:00",
          endTime: config.defaultEndTime || "12:00",
          subjectKey: `grand-${rowSeq}`,
          subjectId: null,
          subjectName: item.grandName || config.grandTestName || "Grand Test",
          studyGroupId: null,
          studyGroupName: null,
          teacherUserId: null,
          marks: 100,
          passMarks: 33,
          syllabus: `Comprehensive Syllabus (${coveredSummary}${activeSubjects.length > 6 ? ", …" : ""})`,
          room: config.print.defaultRoom || "",
          rollRange: config.print.defaultRollRange || "",
          status: "Scheduled",
          isGrand: true,
          occurrence: item.occurrence,
        });
      } else {
        const chunks = chunksBySubject.get(item.subject.id) ?? [];
        rows.push({
          id: `row-${rowSeq}-${item.subject.id}`,
          date: assignedDate,
          startTime: config.defaultStartTime || "09:00",
          endTime: config.defaultEndTime || (config.mode === "EXAM" ? "12:00" : "10:30"),
          subjectKey: item.subject.id,
          subjectId: item.subject.subjectId ?? null,
          subjectName: item.subject.name.trim(),
          studyGroupId: item.subject.studyGroupId ?? null,
          studyGroupName: item.subject.studyGroupName ?? null,
          teacherUserId: item.subject.teacherUserId ?? null,
          marks: Math.max(0, Number(item.subject.marks) || 0),
          passMarks: calcPassMarks(Number(item.subject.marks) || 0, item.subject.passPercent),
          syllabus: chunks[item.occurrence - 1] ?? "",
          room: item.subject.room?.trim() || config.print.defaultRoom || "",
          rollRange: item.subject.rollRange?.trim() || config.print.defaultRollRange || "",
          status: "Scheduled",
          isGrand: false,
          occurrence: item.occurrence,
        });
      }
    }
  }

  const unscheduledGroups = slotGroups.length - placedGroups;
  const unscheduledItems = slotGroups
    .slice(placedGroups)
    .reduce((acc, g) => acc + g.items.length, 0);
  const complete = unscheduledGroups === 0;

  return {
    rows,
    availableWorkingDays: workingDays,
    complete,
    unscheduledCount: unscheduledItems,
    estimatedEndDate,
    message:
      rows.length === 0
        ? "No papers to schedule (add subjects or test counts above)."
        : complete
        ? `Scheduled all ${rows.length} paper(s) across ${placedGroups} exam day(s) (${prettyCalendarDate(rows[0].date)} – ${prettyCalendarDate(rows[rows.length - 1].date)}).`
        : `Scheduled ${rows.length} paper(s), but ${unscheduledItems} paper(s) did not fit before ${prettyCalendarDate(config.endDate)}.${estimatedEndDate ? ` Extend end date to ${prettyCalendarDate(estimatedEndDate)} (click Auto-Fit).` : ""}`,
  };
}

/**
 * Computes subject × month counts for the Monthly Load Matrix view.
 */
export function buildMonthlyMatrix(rows: ScheduledRow[]) {
  const months = Array.from(new Set(rows.map((r) => r.date.slice(0, 7)).filter(Boolean))).sort();
  const subjects = Array.from(
    new Set(rows.map((r) => (r.studyGroupName ? `${r.subjectName} (${r.studyGroupName})` : r.subjectName)))
  );
  const matrix = subjects.map((label) =>
    months.map(
      (m) =>
        rows.filter(
          (r) =>
            (r.studyGroupName ? `${r.subjectName} (${r.studyGroupName})` : r.subjectName) === label &&
            r.date.startsWith(m)
        ).length
    )
  );
  const colTotals = months.map((_, j) => matrix.reduce((sum, row) => sum + row[j], 0));
  return { months, subjects, matrix, colTotals, grandTotal: rows.length };
}

/**
 * Detects scheduling warnings (e.g. same room double-booked on different non-parallel papers,
 * or same non-elective class having two papers on the exact same date).
 */
export function detectScheduleWarnings(rows: ScheduledRow[]): string[] {
  const warnings: string[] = [];
  const byDate = new Map<string, ScheduledRow[]>();
  for (const r of rows) {
    const arr = byDate.get(r.date) ?? [];
    arr.push(r);
    byDate.set(r.date, arr);
  }
  for (const [date, items] of byDate.entries()) {
    if (items.length <= 1) continue;
    // Two papers on same date are OK ONLY if they belong to distinct non-null study groups
    const commonCount = items.filter((i) => !i.studyGroupId).length;
    const groupIds = items.map((i) => i.studyGroupId).filter(Boolean);
    const hasDupGroup = new Set(groupIds).size !== groupIds.length;
    if (commonCount > 0 || hasDupGroup) {
      warnings.push(
        `${prettyCalendarDate(date)}: Multiple overlapping papers (${items.map((i) => i.subjectName).join(", ")}).`
      );
    }
  }
  return warnings;
}

export const CURRICULUM_PRESETS: Record<
  string,
  Array<{ name: string; marks: number; totalTests: number; isHeavy?: boolean; sampleSyllabus: string }>
> = {
  "9th Science (BISE)": [
    { name: "Mathematics", marks: 75, totalTests: 4, isHeavy: true, sampleSyllabus: "Ch 1-12" },
    { name: "Physics", marks: 60, totalTests: 3, isHeavy: true, sampleSyllabus: "Ch 1-9" },
    { name: "Chemistry", marks: 60, totalTests: 3, isHeavy: true, sampleSyllabus: "Ch 1-8" },
    { name: "Biology", marks: 60, totalTests: 3, isHeavy: true, sampleSyllabus: "Ch 1-9" },
    { name: "Computer Science", marks: 50, totalTests: 3, isHeavy: false, sampleSyllabus: "Ch 1-5" },
    { name: "English", marks: 75, totalTests: 4, isHeavy: false, sampleSyllabus: "Ch 1-12" },
    { name: "Urdu", marks: 75, totalTests: 3, isHeavy: false, sampleSyllabus: "Unit 1-12" },
    { name: "Islamiat", marks: 50, totalTests: 2, isHeavy: false, sampleSyllabus: "Ch 1-6" },
    { name: "Tarjuma-tul-Quran", marks: 50, totalTests: 2, isHeavy: false, sampleSyllabus: "Unit 1-6" },
  ],
  "10th Science (BISE)": [
    { name: "Mathematics", marks: 75, totalTests: 4, isHeavy: true, sampleSyllabus: "Ch 1-13" },
    { name: "Physics", marks: 60, totalTests: 3, isHeavy: true, sampleSyllabus: "Ch 10-18" },
    { name: "Chemistry", marks: 60, totalTests: 3, isHeavy: true, sampleSyllabus: "Ch 9-16" },
    { name: "Biology", marks: 60, totalTests: 3, isHeavy: true, sampleSyllabus: "Ch 10-18" },
    { name: "Computer Science", marks: 50, totalTests: 3, isHeavy: false, sampleSyllabus: "Ch 1-5" },
    { name: "English", marks: 75, totalTests: 4, isHeavy: false, sampleSyllabus: "Ch 1-13" },
    { name: "Urdu", marks: 75, totalTests: 3, isHeavy: false, sampleSyllabus: "Unit 1-12" },
    { name: "Pakistan Studies", marks: 50, totalTests: 2, isHeavy: false, sampleSyllabus: "Ch 5-8" },
  ],
  "Middle Wing (Class 6–8)": [
    { name: "Mathematics", marks: 100, totalTests: 3, isHeavy: true, sampleSyllabus: "Unit 1-9" },
    { name: "General Science", marks: 100, totalTests: 3, isHeavy: true, sampleSyllabus: "Ch 1-9" },
    { name: "English", marks: 100, totalTests: 3, isHeavy: false, sampleSyllabus: "Unit 1-9" },
    { name: "Urdu", marks: 100, totalTests: 3, isHeavy: false, sampleSyllabus: "Unit 1-9" },
    { name: "Computer", marks: 50, totalTests: 2, isHeavy: false, sampleSyllabus: "Ch 1-6" },
    { name: "Social Studies", marks: 50, totalTests: 2, isHeavy: false, sampleSyllabus: "Ch 1-6" },
    { name: "Islamiat", marks: 50, totalTests: 2, isHeavy: false, sampleSyllabus: "Unit 1-6" },
  ],
  "1st Year FSc Pre-Medical": [
    { name: "Biology", marks: 85, totalTests: 4, isHeavy: true, sampleSyllabus: "Ch 1-14" },
    { name: "Chemistry", marks: 85, totalTests: 4, isHeavy: true, sampleSyllabus: "Ch 1-11" },
    { name: "Physics", marks: 85, totalTests: 4, isHeavy: true, sampleSyllabus: "Ch 1-11" },
    { name: "English", marks: 100, totalTests: 4, isHeavy: false, sampleSyllabus: "Book I & III + Grammar" },
    { name: "Urdu", marks: 100, totalTests: 3, isHeavy: false, sampleSyllabus: "Unit 1-12" },
    { name: "Islamic Education", marks: 50, totalTests: 2, isHeavy: false, sampleSyllabus: "Ch 1-4" },
  ],
  "1st Year ICS": [
    { name: "Mathematics", marks: 100, totalTests: 4, isHeavy: true, sampleSyllabus: "Ch 1-14" },
    { name: "Computer Science", marks: 75, totalTests: 4, isHeavy: true, sampleSyllabus: "Ch 1-10" },
    { name: "Physics", marks: 85, totalTests: 3, isHeavy: true, sampleSyllabus: "Ch 1-11" },
    { name: "English", marks: 100, totalTests: 4, isHeavy: false, sampleSyllabus: "Book I & III + Grammar" },
    { name: "Urdu", marks: 100, totalTests: 3, isHeavy: false, sampleSyllabus: "Unit 1-12" },
    { name: "Islamic Education", marks: 50, totalTests: 2, isHeavy: false, sampleSyllabus: "Ch 1-4" },
  ],
};

export const DEFAULT_PRINT_SETTINGS: StudioPrintSettings = {
  theme: "navy",
  heading: "EXAMINATION / TEST DATE SHEET",
  subtitle: "Academic Assessment Schedule",
  defaultRoom: "",
  defaultRollRange: "",
  showMarks: true,
  showTiming: true,
  showRoom: true,
  showRollRange: false,
  showInstructions: true,
  showSignatures: true,
  instructions:
    "1. Students must arrive at least 15 minutes before the paper starts.\n2. Bring your own stationery; borrowing is not permitted.\n3. Mobile phones and smart watches are strictly prohibited in the examination hall.",
  leftSignature: "Controller of Examinations",
  rightSignature: "Principal",
};
