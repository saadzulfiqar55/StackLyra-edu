"use client";

/** Returns true if an error came from an aborted fetch (AbortController). */
export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

/** Small fetch wrapper: returns parsed JSON or throws an Error with the server's message. */
export async function examApi<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(url, {
    cache: "no-store",
    ...rest,
    headers: { ...(json !== undefined ? { "Content-Type": "application/json" } : {}), ...(rest.headers ?? {}) },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.status === 204) return undefined as T;
  let parsed: unknown = null;
  let parseFailed = false;
  try {
    parsed = await res.json();
  } catch {
    parseFailed = true;
  }
  const body = (parsed && typeof parsed === "object" ? parsed : {}) as { error?: string };
  if (!res.ok) throw new Error(body.error || `Request failed (HTTP ${res.status}).`);
  if (parseFailed) throw new Error("Unexpected response from server. Please refresh and try again.");
  return parsed as T;
}

export interface Subject {
  id: string;
  name: string;
  code: string;
  displayOrder: number;
  isActive: boolean;
}

export interface StudyGroup {
  id: string;
  classId: string;
  name: string;
}

export interface ClassSubject {
  id: string;
  classId: string;
  subjectId: string;
  studyGroupId: string | null;
  teacherUserId: string | null;
  displayOrder: number;
}

export interface GradeBand {
  label: string;
  minPercent: number;
  remark: string;
  isFail: boolean;
}

export interface AcademicsOverview {
  subjects: Subject[];
  studyGroups: StudyGroup[];
  classSubjects: ClassSubject[];
  teachers: Array<{ id: string; fullName: string; role: string }>;
  gradeBands: GradeBand[];
  commonSubjects: string[];
}

export interface ExamTerm {
  id: string;
  name: string;
  startDate: string | null;
  endDate: string | null;
  status: "DRAFT" | "PUBLISHED";
  marksLocked: boolean;
  paperCount: number;
  marksCount: number;
}

export interface ExamPaper {
  id: string;
  termId: string;
  classId: string;
  subjectId: string;
  studyGroupId: string | null;
  totalMarks: number;
  passMarks: number;
  examDate: string | null;
  startTime: string | null;
  endTime: string | null;
  teacherUserId: string | null;
  syllabus: string;
  subjectName: string;
  className: string;
  studyGroupName: string | null;
  teacherName: string | null;
  marksEntered: number;
}

export interface SchoolPrintHeader {
  name: string;
  address: string;
  phone: string;
  principalName: string;
  logoUrl?: string;
}

export type ResultCardTheme = "classic" | "modern" | "prestige";

export interface MarksSheet {
  school: SchoolPrintHeader | null;
  term: { id: string; name: string; marksLocked: boolean; status: string };
  paper: {
    id: string;
    subjectName: string;
    className: string;
    teacherName: string | null;
    totalMarks: number;
    passMarks: number;
    examDate: string | null;
  };
  sections: Array<{ id: string; name: string }>;
  roster: Array<{
    studentId: string;
    name: string;
    admissionNo: string;
    rollNumber: string;
    sectionId: string;
    sectionName: string;
    obtained: number | null;
    isAbsent: boolean;
    remarks: string;
  }>;
}

export interface ClassMarksSheet {
  term: { id: string; name: string; status: string; marksLocked: boolean };
  classId: string;
  className: string;
  sections: Array<{ id: string; name: string }>;
  gradeBands: GradeBand[];
  papers: Array<{
    id: string;
    subjectId: string;
    subjectName: string;
    studyGroupId: string | null;
    totalMarks: number;
    passMarks: number;
    teacherName: string | null;
    canEdit: boolean;
  }>;
  roster: Array<{
    studentId: string;
    name: string;
    admissionNo: string;
    rollNumber: string;
    sectionId: string;
    sectionName: string;
    studyGroupId: string | null;
  }>;
  marks: Array<{
    paperId: string;
    studentId: string;
    obtained: number | null;
    isAbsent: boolean;
  }>;
}

export interface SubjectResult {
  paperId: string;
  subjectName: string;
  totalMarks: number;
  passMarks: number;
  obtained: number | null;
  isAbsent: boolean;
  pending: boolean;
  percent: number | null;
  grade: string | null;
  passed: boolean | null;
  remarks: string;
}

export interface StudentResult {
  studentId: string;
  name: string;
  admissionNo: string;
  rollNumber: string;
  sectionId: string;
  sectionName: string;
  subjects: SubjectResult[];
  totalMarks: number;
  obtainedMarks: number;
  percent: number;
  grade: string;
  gradeRemark: string;
  autoRemark: string;
  complete: boolean;
  failedSubjects: number;
  status: "PASS" | "FAIL" | "INCOMPLETE";
  sectionPosition: number | null;
  classPosition: number | null;
  teacherRemarks: string;
  principalRemarks: string;
}

export interface ClassResults {
  school: SchoolPrintHeader;
  term: { id: string; name: string; status: string; marksLocked: boolean };
  className: string;
  classSize: number;
  gradeBands: GradeBand[];
  papers: Array<{ id: string; subjectName: string; totalMarks: number; marksEntered: number }>;
  summary: { students: number; complete: number; passed: number; failed: number; averagePercent: number | null };
  results: StudentResult[];
}

export interface CombinedSubjectColumn {
  key: string;
  subjectId: string;
  studyGroupId: string | null;
  subjectName: string;
  displayOrder: number;
  totalMarks: number;
  passMarks: number;
  termTotals: Array<{ termId: string; totalMarks: number | null }>;
}

export interface CombinedSubjectTermBreakdown {
  termId: string;
  termName: string;
  paperId: string | null;
  totalMarks: number | null;
  passMarks: number | null;
  obtained: number | null;
  isAbsent: boolean;
  pending: boolean;
}

export interface CombinedSubjectResult {
  key: string;
  subjectId: string;
  subjectName: string;
  totalMarks: number;
  passMarks: number;
  obtained: number | null;
  isAbsent: boolean;
  pending: boolean;
  percent: number | null;
  grade: string | null;
  passed: boolean | null;
  termBreakdown: CombinedSubjectTermBreakdown[];
}

export interface CombinedStudentResult {
  studentId: string;
  name: string;
  admissionNo: string;
  rollNumber: string;
  sectionId: string;
  sectionName: string;
  subjects: CombinedSubjectResult[];
  totalMarks: number;
  obtainedMarks: number;
  percent: number;
  grade: string;
  gradeRemark: string;
  autoRemark: string;
  complete: boolean;
  failedSubjects: number;
  status: "PASS" | "FAIL" | "INCOMPLETE";
  sectionPosition: number | null;
  classPosition: number | null;
  teacherRemarks: string;
  principalRemarks: string;
}

export interface CombinedClassResults {
  school: SchoolPrintHeader;
  terms: Array<{ id: string; name: string; status: string; marksLocked: boolean }>;
  combinedTitle: string;
  className: string;
  classSize: number;
  gradeBands: GradeBand[];
  subjects: CombinedSubjectColumn[];
  summary: { students: number; complete: number; passed: number; failed: number; averagePercent: number | null };
  results: CombinedStudentResult[];
}

export const inputClass =
  "h-9 px-2.5 rounded-[10px] bg-md-surface-container-lowest border border-md-outline-variant/80 hover:border-md-outline/70 focus:border-md-primary focus:ring-3 focus:ring-md-primary/12 text-sm text-md-on-surface outline-none transition-all";

export const textareaClass =
  "min-h-[84px] px-3 py-2 rounded-[10px] bg-md-surface-container-lowest border border-md-outline-variant/80 hover:border-md-outline/70 focus:border-md-primary focus:ring-3 focus:ring-md-primary/12 text-sm text-md-on-surface outline-none transition-all resize-y leading-relaxed";

export const ordinal = (n: number | null) => {
  if (n === null) return "-";
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

/**
 * Strictly validates an obtained-marks keystroke/paste against a specific subject's totalMarks.
 * Prevents entering negative numbers, non-numeric characters, >2 decimal places, or any
 * value greater than the subject's totalMarks.
 */
export function sanitizeObtainedMarkInput(
  raw: string,
  maxMarks: number
): { ok: true; value: string } | { ok: false; exceededMax: boolean } {
  const trimmed = raw.trim();
  if (trimmed === "") return { ok: true, value: "" };
  if (!/^\d*(?:\.\d{0,2})?$/.test(trimmed)) {
    return { ok: false, exceededMax: false };
  }
  const normalized = trimmed === "." ? "0." : trimmed;
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) {
    return { ok: false, exceededMax: false };
  }
  if (num > maxMarks) {
    return { ok: false, exceededMax: true };
  }
  return { ok: true, value: normalized };
}
