"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { examApi, type MarksSheet } from "@/components/exams/exam-api";
import { PrintShell, SchoolHeader, formatDate, isPrintUuid } from "@/components/exams/PrintShell";

function AwardListInner() {
  const params = useSearchParams();
  const [sheet, setSheet] = useState<MarksSheet | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const paperId = params.get("paperId");
    const sectionId = params.get("sectionId");
    if (!isPrintUuid(paperId)) {
      setError("Invalid or missing paper ID.");
      return;
    }
    if (sectionId && !isPrintUuid(sectionId)) {
      setError("Invalid section ID.");
      return;
    }
    const qs = sectionId ? `?sectionId=${encodeURIComponent(sectionId)}` : "";
    examApi<MarksSheet>(`/api/tenant/exams/papers/${encodeURIComponent(paperId)}/marks${qs}`)
      .then(setSheet)
      .catch((e) => setError((e as Error).message));
  }, [params]);

  const sectionName =
    sheet && params.get("sectionId")
      ? sheet.sections.find((s) => s.id === params.get("sectionId"))?.name
      : null;

  return (
    <PrintShell title="Award list" loading={!sheet && !error} error={error}>
      {sheet && (
        <>
          <SchoolHeader school={sheet.school} subtitle={`Award List · ${sheet.term.name}`} />
          <div className="grid grid-cols-2 gap-1 text-xs mb-3">
            <div><strong>Class:</strong> {sheet.paper.className}{sectionName ? ` (${sectionName})` : ""}</div>
            <div><strong>Subject:</strong> {sheet.paper.subjectName}</div>
            <div><strong>Total marks:</strong> {sheet.paper.totalMarks} · <strong>Pass:</strong> {sheet.paper.passMarks}</div>
            <div><strong>Date:</strong> {formatDate(sheet.paper.examDate)}</div>
            <div><strong>Teacher:</strong> {sheet.paper.teacherName ?? "—"}</div>
          </div>
          <table>
            <thead>
              <tr>
                <th style={{ width: "6%" }}>#</th>
                <th style={{ width: "10%" }}>Roll</th>
                <th>Student</th>
                <th style={{ width: "10%" }}>Section</th>
                <th style={{ width: "13%" }}>Marks</th>
                <th style={{ width: "25%" }}>Remarks</th>
              </tr>
            </thead>
            <tbody>
              {sheet.roster.map((r, i) => (
                <tr key={r.studentId}>
                  <td>{i + 1}</td>
                  <td>{r.rollNumber}</td>
                  <td>{r.name}</td>
                  <td>{r.sectionName}</td>
                  <td>{r.isAbsent ? "Absent" : r.obtained ?? ""}</td>
                  <td>{r.remarks}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex justify-between mt-12 text-xs">
            <div className="border-t border-black pt-1 w-48 text-center">Subject teacher</div>
            <div className="border-t border-black pt-1 w-48 text-center">Exam incharge</div>
          </div>
        </>
      )}
    </PrintShell>
  );
}

export default function AwardListPage() {
  return (
    <Suspense fallback={null}>
      <AwardListInner />
    </Suspense>
  );
}
