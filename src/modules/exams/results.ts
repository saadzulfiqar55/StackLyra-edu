/**
 * Pure result computation (no database): totals, percentage, grade, pass/fail and
 * positions. Kept separate so it can be unit-tested and reused by result cards,
 * the results table and (later) the parent portal.
 */

import { DEFAULT_GRADE_BANDS, type GradeBand } from "@/modules/academics/grade-bands";

export { DEFAULT_GRADE_BANDS, type GradeBand };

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
  autoRemark: string;
  /** Every applicable paper has a mark or is marked absent. */
  complete: boolean;
  failedSubjects: number;
  status: "PASS" | "FAIL" | "INCOMPLETE";
  sectionPosition: number | null;
  classPosition: number | null;
}

export interface CombinedTermInput {
  id: string;
  name: string;
}

export interface CombinedPaperInput extends PaperInput {
  termId: string;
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
}

export function autoRemarkFor(
  percent: number,
  status: "PASS" | "FAIL" | "INCOMPLETE"
): string {
  if (status === "INCOMPLETE") {
    return "Result incomplete — marks for one or more subjects are pending.";
  }
  if (status === "FAIL") {
    return "Needs focused improvement in weak subjects. Regular revision and extra support are advised.";
  }
  if (percent >= 90) {
    return "Outstanding performance! Keep up this exemplary dedication and academic excellence.";
  }
  if (percent >= 80) {
    return "Excellent result! Demonstrated strong conceptual clarity across subjects.";
  }
  if (percent >= 70) {
    return "Very good effort! Consistent study habits will push performance even higher.";
  }
  if (percent >= 60) {
    return "Good performance. Steady revision will help achieve top-tier grades.";
  }
  if (percent >= 50) {
    return "Satisfactory progress. Greater focus and daily practice are recommended.";
  }
  return "Passed. Needs consistent effort and closer attention to core concepts.";
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Standard competition ranking (1, 2, 2, 4), ranking PASS strictly ahead of FAIL. */
function assignPositions<
  T extends {
    complete: boolean;
    status: "PASS" | "FAIL" | "INCOMPLETE";
    percent: number;
    obtainedMarks: number;
    sectionPosition: number | null;
    classPosition: number | null;
  },
>(rows: T[], key: "sectionPosition" | "classPosition"): void {
  const ranked = rows
    .filter((r) => r.complete)
    .sort(
      (a, b) =>
        (a.status === "PASS" ? 0 : 1) - (b.status === "PASS" ? 0 : 1) ||
        b.percent - a.percent ||
        b.obtainedMarks - a.obtainedMarks
    );
  let lastPercent: number | null = null;
  let lastStatus: T["status"] | null = null;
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
    const status: StudentResult["status"] = !complete
      ? "INCOMPLETE"
      : failedSubjects > 0 || band.isFail
      ? "FAIL"
      : "PASS";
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
      autoRemark: autoRemarkFor(percent, status),
      complete,
      failedSubjects,
      status,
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

/**
 * Multi-term consolidated/combined result engine (e.g. GT1 + GT2, or GT1 + GT2 + Final).
 * Matches subjects across selected terms by (subjectId, studyGroupId), sums total/pass/obtained
 * marks across terms, and computes tie-safe competition ranking (1, 1, 3) with PASS ahead of FAIL.
 */
export function computeCombinedResults(
  terms: CombinedTermInput[],
  papers: CombinedPaperInput[],
  studentsList: StudentInput[],
  marks: MarkInput[],
  bands: GradeBand[]
): { subjects: CombinedSubjectColumn[]; results: CombinedStudentResult[] } {
  const markByKey = new Map(marks.map((m) => [`${m.paperId}:${m.studentId}`, m]));
  const failBandLabel = bands.find((b) => b.isFail)?.label ?? "F";

  // Build ordered unique subject columns across all selected terms.
  const paperByTermSubject = new Map<string, CombinedPaperInput>();
  const subjectMeta = new Map<
    string,
    {
      key: string;
      subjectId: string;
      studyGroupId: string | null;
      subjectName: string;
      displayOrder: number;
    }
  >();

  for (const p of papers) {
    const key = `${p.subjectId}:${p.studyGroupId ?? "*"}`;
    paperByTermSubject.set(`${p.termId}:${key}`, p);
    const existing = subjectMeta.get(key);
    if (!existing) {
      subjectMeta.set(key, {
        key,
        subjectId: p.subjectId,
        studyGroupId: p.studyGroupId,
        subjectName: p.subjectName,
        displayOrder: p.displayOrder,
      });
    } else if (p.displayOrder < existing.displayOrder) {
      existing.displayOrder = p.displayOrder;
    }
  }

  const orderedColumns: CombinedSubjectColumn[] = [...subjectMeta.values()]
    .sort((a, b) => a.displayOrder - b.displayOrder || a.subjectName.localeCompare(b.subjectName))
    .map((meta) => {
      let totalMarks = 0;
      let passMarks = 0;
      const termTotals = terms.map((t) => {
        const p = paperByTermSubject.get(`${t.id}:${meta.key}`);
        if (p) {
          totalMarks += p.totalMarks;
          passMarks += p.passMarks;
          return { termId: t.id, totalMarks: p.totalMarks };
        }
        return { termId: t.id, totalMarks: null };
      });
      return {
        ...meta,
        totalMarks: round2(totalMarks),
        passMarks: round2(passMarks),
        termTotals,
      };
    });

  const results: CombinedStudentResult[] = studentsList.map((stu) => {
    const applicable = orderedColumns.filter(
      (c) => c.studyGroupId === null || c.studyGroupId === stu.studyGroupId
    );
    let grandTotal = 0;
    let grandObtained = 0;
    let complete = applicable.length > 0;
    let failedSubjects = 0;

    const subjects: CombinedSubjectResult[] = applicable.map((col) => {
      let subTotal = 0;
      let subPass = 0;
      let subObtained = 0;
      let subPending = false;
      let paperCount = 0;
      let absentCount = 0;

      const termBreakdown: CombinedSubjectTermBreakdown[] = terms.map((t) => {
        const p = paperByTermSubject.get(`${t.id}:${col.key}`);
        if (!p) {
          return {
            termId: t.id,
            termName: t.name,
            paperId: null,
            totalMarks: null,
            passMarks: null,
            obtained: null,
            isAbsent: false,
            pending: false,
          };
        }
        paperCount += 1;
        subTotal += p.totalMarks;
        subPass += p.passMarks;
        const m = markByKey.get(`${p.paperId}:${stu.studentId}`);
        const isAbsent = Boolean(m?.isAbsent);
        const obtained = isAbsent ? 0 : m?.obtained ?? null;
        const pending = !isAbsent && obtained === null;
        if (pending) {
          subPending = true;
        } else {
          subObtained += obtained ?? 0;
          if (isAbsent) absentCount += 1;
        }
        return {
          termId: t.id,
          termName: t.name,
          paperId: p.paperId,
          totalMarks: p.totalMarks,
          passMarks: p.passMarks,
          obtained: pending ? null : obtained,
          isAbsent,
          pending,
        };
      });

      const allAbsent = paperCount > 0 && absentCount === paperCount;
      grandTotal += subTotal;
      if (subPending || paperCount === 0) {
        complete = false;
      } else {
        grandObtained += subObtained;
      }

      const percent =
        subPending || subTotal <= 0 ? null : round2((subObtained / subTotal) * 100);
      const passed =
        subPending || paperCount === 0 ? null : !allAbsent && subObtained >= subPass;
      if (passed === false) failedSubjects += 1;

      return {
        key: col.key,
        subjectId: col.subjectId,
        subjectName: col.subjectName,
        totalMarks: round2(subTotal),
        passMarks: round2(subPass),
        obtained: subPending ? null : round2(subObtained),
        isAbsent: allAbsent,
        pending: subPending,
        percent,
        grade:
          percent === null
            ? null
            : passed === false
            ? failBandLabel
            : gradeFor(percent, bands).label,
        passed,
        termBreakdown,
      };
    });

    const percent = grandTotal > 0 ? round2((grandObtained / grandTotal) * 100) : 0;
    const band = gradeFor(percent, bands);
    const status: CombinedStudentResult["status"] = !complete
      ? "INCOMPLETE"
      : failedSubjects > 0 || band.isFail
      ? "FAIL"
      : "PASS";

    return {
      studentId: stu.studentId,
      name: stu.name,
      admissionNo: stu.admissionNo,
      rollNumber: stu.rollNumber,
      sectionId: stu.sectionId,
      sectionName: stu.sectionName,
      subjects,
      totalMarks: round2(grandTotal),
      obtainedMarks: round2(grandObtained),
      percent,
      grade: complete ? band.label : "-",
      gradeRemark: complete ? band.remark : "Result incomplete",
      autoRemark: autoRemarkFor(percent, status),
      complete,
      failedSubjects,
      status,
      sectionPosition: null,
      classPosition: null,
    };
  });

  assignPositions(results, "classPosition");
  const bySection = new Map<string, CombinedStudentResult[]>();
  for (const r of results) {
    const list = bySection.get(r.sectionId) ?? [];
    list.push(r);
    bySection.set(r.sectionId, list);
  }
  for (const list of bySection.values()) assignPositions(list, "sectionPosition");

  results.sort(
    (a, b) =>
      a.sectionName.localeCompare(b.sectionName) ||
      a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true })
  );

  return { subjects: orderedColumns, results };
}
