"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { examApi, ordinal, type ClassResults } from "@/components/exams/exam-api";
import { PrintShell, SchoolHeader, isPrintUuid } from "@/components/exams/PrintShell";

function ResultCardsInner() {
  const params = useSearchParams();
  const [res, setRes] = useState<ClassResults | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const termId = params.get("termId");
    const classId = params.get("classId");
    const sectionId = params.get("sectionId");
    if (!isPrintUuid(termId) || !isPrintUuid(classId)) {
      setError("Invalid or missing exam term or class ID.");
      return;
    }
    if (sectionId && !isPrintUuid(sectionId)) {
      setError("Invalid section ID.");
      return;
    }
    const qs = new URLSearchParams({ classId });
    if (sectionId) qs.set("sectionId", sectionId);
    examApi<ClassResults>(`/api/tenant/exams/${encodeURIComponent(termId)}/results?${qs.toString()}`)
      .then(setRes)
      .catch((e) => setError((e as Error).message));
  }, [params]);

  return (
    <PrintShell title={`Result cards${res ? ` · ${res.className}` : ""}`} loading={!res && !error} error={error}>
      {res && res.results.length === 0 && <p className="text-sm">No students to print.</p>}
      {res?.results.map((r, idx) => (
        <div key={r.studentId} className={idx < res.results.length - 1 ? "page-break mb-10" : ""}>
          <SchoolHeader school={res.school} subtitle={`Result Card · ${res.term.name}`} />
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs mb-3">
            <div><strong>Student:</strong> {r.name}</div>
            <div><strong>Admission #:</strong> {r.admissionNo}</div>
            <div><strong>Class:</strong> {res.className} ({r.sectionName})</div>
            <div><strong>Roll #:</strong> {r.rollNumber}</div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Subject</th>
                <th style={{ width: "11%" }}>Total</th>
                <th style={{ width: "11%" }}>Pass</th>
                <th style={{ width: "13%" }}>Obtained</th>
                <th style={{ width: "10%" }}>%</th>
                <th style={{ width: "9%" }}>Grade</th>
                <th style={{ width: "20%" }}>Remarks</th>
              </tr>
            </thead>
            <tbody>
              {r.subjects.map((s) => (
                <tr key={s.paperId}>
                  <td>{s.subjectName}</td>
                  <td>{s.totalMarks}</td>
                  <td>{s.passMarks}</td>
                  <td style={{ fontWeight: s.passed === false ? 700 : 400 }}>
                    {s.isAbsent ? "Absent" : s.pending ? "—" : s.obtained}
                    {s.passed === false ? " *" : ""}
                  </td>
                  <td>{s.percent ?? "—"}</td>
                  <td>{s.grade ?? "—"}</td>
                  <td>{s.remarks}</td>
                </tr>
              ))}
              <tr>
                <td><strong>Total</strong></td>
                <td><strong>{r.totalMarks}</strong></td>
                <td />
                <td><strong>{r.obtainedMarks}</strong></td>
                <td><strong>{r.complete ? r.percent : "—"}</strong></td>
                <td><strong>{r.grade}</strong></td>
                <td />
              </tr>
            </tbody>
          </table>

          <div className="grid grid-cols-4 gap-2 text-xs mt-3">
            <div className="border border-black p-2 text-center">
              <div className="text-[10px] uppercase">Result</div>
              <div className="font-bold text-sm">{r.status === "INCOMPLETE" ? "Pending" : r.status}</div>
            </div>
            <div className="border border-black p-2 text-center">
              <div className="text-[10px] uppercase">Grade</div>
              <div className="font-bold text-sm">{r.grade}</div>
              <div className="text-[10px]">{r.gradeRemark}</div>
            </div>
            <div className="border border-black p-2 text-center">
              <div className="text-[10px] uppercase">Class position</div>
              <div className="font-bold text-sm">{ordinal(r.classPosition)}</div>
              <div className="text-[10px]">of {res.classSize}</div>
            </div>
            <div className="border border-black p-2 text-center">
              <div className="text-[10px] uppercase">Section position</div>
              <div className="font-bold text-sm">{ordinal(r.sectionPosition)}</div>
            </div>
          </div>
          {r.failedSubjects > 0 && (
            <p className="text-[11px] mt-1">* Below pass marks in {r.failedSubjects} subject(s).</p>
          )}

          <div className="grid grid-cols-2 gap-3 text-xs mt-3">
            <div className="border border-black p-2 min-h-[56px]">
              <div className="font-semibold">Class teacher&apos;s remarks</div>
              <div className="whitespace-pre-line">{r.teacherRemarks}</div>
            </div>
            <div className="border border-black p-2 min-h-[56px]">
              <div className="font-semibold">Principal&apos;s remarks</div>
              <div className="whitespace-pre-line">{r.principalRemarks}</div>
            </div>
          </div>

          <div className="text-[10px] mt-3">
            <strong>Grading:</strong>{" "}
            {res.gradeBands.map((b) => `${b.label} ${b.minPercent}%+`).join(" · ")}
          </div>

          <div className="flex justify-between mt-10 text-xs">
            <div className="border-t border-black pt-1 w-40 text-center">Class teacher</div>
            <div className="border-t border-black pt-1 w-40 text-center">Principal</div>
            <div className="border-t border-black pt-1 w-40 text-center">Parent / Guardian</div>
          </div>
        </div>
      ))}
    </PrintShell>
  );
}

export default function ResultCardsPage() {
  return (
    <Suspense fallback={null}>
      <ResultCardsInner />
    </Suspense>
  );
}
