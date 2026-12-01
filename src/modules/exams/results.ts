/**
 * Pure result computation (no database): totals, percentage, grade, pass/fail and
 * positions. Kept separate so it can be unit-tested and reused by result cards,
 * the results table and (later) the parent portal.
 */

export interface GradeBand {
  label: string;
  minPercent: number;
  remark: string;
  isFail: boolean;
}

/** Common Pakistani school scale, used until a school saves its own. */
export const DEFAULT_GRADE_BANDS: GradeBand[] = [
  { label: "A+", minPercent: 90, remark: "Outstanding", isFail: false },
  { label: "A", minPercent: 80, remark: "Excellent", isFail: false },
  { label: "B", minPercent: 70, remark: "Very Good", isFail: false },
  { label: "C", minPercent: 60, remark: "Good", isFail: false },
  { label: "D", minPercent: 50, remark: "Fair", isFail: false },
  { label: "E", minPercent: 33, remark: "Needs Improvement", isFail: false },
  { label: "F", minPercent: 0, remark: "Fail", isFail: true },
];

export function gradeFor(percent: number, bands: GradeBand[]): GradeBand {
  const sorted = [...bands].sort((a, b) => b.minPercent - a.minPercent);
  return (
    sorted.find((b) => percent >= b.minPercent) ??
    sorted[sorted.length - 1] ?? { label: "-", minPercent: 0, remark: "", isFail: false }
  );
}

export interface PaperInput {
  paperId: string;
  subjectId: string;
  subjectName: string;
  totalMarks: number;
  passMarks: number;
  /** null = paper applies to every student in the class */
  studyGroupId: string | null;
  displayOrder: number;
}

export interface StudentInput {
  studentId: string;
  name: string;
  admissionNo: string;
  rollNumber: string;
  sectionId: string;
  sectionName: string;
  studyGroupId: string | null;
}

export interface MarkInput {
  paperId: string;
  studentId: string;
  obtained: number | null;
  isAbsent: boolean;
  remarks: string;
}

export interface SubjectResult {
  paperId: string;
  subjectName: string;
  totalMarks: number;
  passMarks: number;
  obtained: number | null;
  isAbsent: boolean;
  /** No mark entered yet (and not marked absent). */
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
  /** Every applicable paper has a mark or is marked absent. */
  complete: boolean;
  failedSubjects: number;
  status: "PASS" | "FAIL" | "INCOMPLETE";
  sectionPosition: number | null;
  classPosition: number | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Standard competition ranking (1, 2, 2, 4), ranking PASS strictly ahead of FAIL. */
function assignPositions(
  rows: StudentResult[],
  key: "sectionPosition" | "classPosition"
): void {
  const ranked = rows
    .filter((r) => r.complete)
    .sort(
      (a, b) =>
        (a.status === "PASS" ? 0 : 1) - (b.status === "PASS" ? 0 : 1) ||
        b.percent - a.percent ||
        b.obtainedMarks - a.obtainedMarks
    );
  let lastPercent: number | null = null;
  let lastStatus: StudentResult["status"] | null = null;
  let lastPosition = 0;
  ranked.forEach((row, index) => {
    if (lastPercent === null || row.percent !== lastPercent || row.status !== lastStatus) {
      lastPosition = index + 1;
      lastPercent = row.percent;
      lastStatus = row.status;
    }
    row[key] = lastPosition;
  });
}

export function computeClassResults(
  papers: PaperInput[],
  studentsList: StudentInput[],
  marks: MarkInput[],
  bands: GradeBand[]
): StudentResult[] {
  const markByKey = new Map(marks.map((m) => [`${m.paperId}:${m.studentId}`, m]));
  const orderedPapers = [...papers].sort(
    (a, b) => a.displayOrder - b.displayOrder || a.subjectName.localeCompare(b.subjectName)
  );

  const results: StudentResult[] = studentsList.map((stu) => {
    const applicable = orderedPapers.filter(
      (p) => p.studyGroupId === null || p.studyGroupId === stu.studyGroupId
    );
    let totalMarks = 0;
    let obtainedMarks = 0;
    let complete = applicable.length > 0;
    let failedSubjects = 0;

    const subjects: SubjectResult[] = applicable.map((p) => {
      const m = markByKey.get(`${p.paperId}:${stu.studentId}`);
      const isAbsent = Boolean(m?.isAbsent);
      const obtained = isAbsent ? 0 : m?.obtained ?? null;
      const pending = !isAbsent && obtained === null;
      totalMarks += p.totalMarks;
      if (pending) {
        complete = false;
      } else {
        obtainedMarks += obtained ?? 0;
      }
      const percent = pending ? null : round2(((obtained ?? 0) / p.totalMarks) * 100);
      const passed = pending ? null : !isAbsent && (obtained ?? 0) >= p.passMarks;
      if (passed === false) failedSubjects += 1;
      const failBandLabel = bands.find((b) => b.isFail)?.label ?? "F";
      return {
        paperId: p.paperId,
        subjectName: p.subjectName,
        totalMarks: p.totalMarks,
        passMarks: p.passMarks,
        obtained: pending ? null : obtained,
        isAbsent,
        pending,
        percent,
        grade:
          percent === null
            ? null
            : passed === false
            ? failBandLabel
            : gradeFor(percent, bands).label,
        passed,
        remarks: m?.remarks ?? "",
      };
    });

    const percent = totalMarks > 0 ? round2((obtainedMarks / totalMarks) * 100) : 0;
    const band = gradeFor(percent, bands);
    return {
      studentId: stu.studentId,
      name: stu.name,
      admissionNo: stu.admissionNo,
      rollNumber: stu.rollNumber,
      sectionId: stu.sectionId,
      sectionName: stu.sectionName,
      subjects,
      totalMarks: round2(totalMarks),
      obtainedMarks: round2(obtainedMarks),
      percent,
      grade: complete ? band.label : "-",
      gradeRemark: complete ? band.remark : "Result incomplete",
      complete,
      failedSubjects,
      status: !complete ? "INCOMPLETE" : failedSubjects > 0 || band.isFail ? "FAIL" : "PASS",
      sectionPosition: null,
      classPosition: null,
    };
  });

  assignPositions(results, "classPosition");
  const bySection = new Map<string, StudentResult[]>();
  for (const r of results) {
    const list = bySection.get(r.sectionId) ?? [];
    list.push(r);
    bySection.set(r.sectionId, list);
  }
  for (const list of bySection.values()) assignPositions(list, "sectionPosition");

  return results.sort(
    (a, b) =>
      a.sectionName.localeCompare(b.sectionName) ||
      a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true })
  );
}
