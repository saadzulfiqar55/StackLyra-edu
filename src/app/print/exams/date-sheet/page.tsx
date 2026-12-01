"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { examApi } from "@/components/exams/exam-api";
import { PrintShell, SchoolHeader, formatDate, isPrintUuid } from "@/components/exams/PrintShell";

interface DateSheet {
  school: { name: string; address: string; phone: string };
  term: { name: string; startDate: string | null; endDate: string | null };
  papers: Array<{
    id: string;
    className: string;
    subjectName: string;
    examDate: string | null;
    startTime: string | null;
    endTime: string | null;
    totalMarks: number;
    syllabus: string;
  }>;
}

function DateSheetInner() {
  const params = useSearchParams();
  const [data, setData] = useState<DateSheet | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const termId = params.get("termId");
    const classId = params.get("classId");
    if (!isPrintUuid(termId)) {
      setError("Invalid or missing exam term ID.");
      return;
    }
    if (classId && !isPrintUuid(classId)) {
      setError("Invalid class ID.");
      return;
    }
    const qs = classId ? `?classId=${encodeURIComponent(classId)}` : "";
    examApi<DateSheet>(`/api/tenant/exams/${encodeURIComponent(termId)}/date-sheet${qs}`)
      .then(setData)
      .catch((e) => setError((e as Error).message));
  }, [params]);

  const byClass = new Map<string, DateSheet["papers"]>();
  for (const p of data?.papers ?? []) {
    const list = byClass.get(p.className) ?? [];
    list.push(p);
    byClass.set(p.className, list);
  }

  return (
    <PrintShell title="Date sheet" loading={!data && !error} error={error}>
      {data && (
        <>
          <SchoolHeader school={data.school} subtitle={`Date Sheet · ${data.term.name}`} />
          {byClass.size === 0 && <p className="text-sm">No papers have been set up for this term.</p>}
          {[...byClass.entries()].map(([className, papers]) => (
            <div key={className} className="mb-6 break-inside-avoid">
              <div className="font-bold text-sm mb-1">Class: {className}</div>
              <table>
                <thead>
                  <tr>
                    <th style={{ width: "28%" }}>Date</th>
                    <th style={{ width: "18%" }}>Time</th>
                    <th>Subject</th>
                    <th style={{ width: "10%" }}>Marks</th>
                  </tr>
                </thead>
                <tbody>
                  {[...papers]
                    .sort((a, b) => (a.examDate ?? "9999").localeCompare(b.examDate ?? "9999"))
                    .map((p) => (
                      <tr key={p.id}>
                        <td>{formatDate(p.examDate)}</td>
                        <td>{p.startTime ? `${p.startTime}${p.endTime ? ` – ${p.endTime}` : ""}` : "—"}</td>
                        <td>
                          <strong>{p.subjectName}</strong>
                          {p.syllabus && <div className="text-[11px] whitespace-pre-line">{p.syllabus}</div>}
                        </td>
                        <td>{p.totalMarks}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ))}
        </>
      )}
    </PrintShell>
  );
}

export default function DateSheetPage() {
  return (
    <Suspense fallback={null}>
      <DateSheetInner />
    </Suspense>
  );
}
