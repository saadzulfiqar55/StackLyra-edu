"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  examApi,
  ordinal,
  type ClassResults,
  type CombinedClassResults,
  type ResultCardTheme,
} from "@/components/exams/exam-api";
import { PrintShell, SchoolHeader, isPrintUuid } from "@/components/exams/PrintShell";

const THEMES: Record<
  ResultCardTheme,
  {
    label: string;
    accent: string;
    frameClass: string;
    kpiBoxStyle: React.CSSProperties;
    topStripe?: string;
    badgeBg: string;
    badgeText: string;
  }
> = {
  classic: {
    label: "Classic Academic",
    accent: "#0E1B3D",
    frameClass: "border-4 border-double border-[#0E1B3D] p-5 bg-white",
    kpiBoxStyle: { borderColor: "#0E1B3D", backgroundColor: "#F8FAFC" },
    badgeBg: "#E5E9F5",
    badgeText: "#0E1B3D",
  },
  modern: {
    label: "Modern Executive",
    accent: "#FF5B1F",
    frameClass: "border border-[#CBD5E1] rounded-lg overflow-hidden p-5 bg-white",
    topStripe: "linear-gradient(90deg, #0E1B3D 0%, #FF5B1F 100%)",
    kpiBoxStyle: { borderColor: "#CBD5E1", backgroundColor: "#FAF8F3" },
    badgeBg: "#FFE5D6",
    badgeText: "#9A2A00",
  },
  prestige: {
    label: "Gold Prestige",
    accent: "#8C6210",
    frameClass: "border-4 border-double border-[#B8860B] p-5 bg-[#FFFEFA]",
    topStripe: "linear-gradient(90deg, #8C6210 0%, #D4AF37 50%, #8C6210 100%)",
    kpiBoxStyle: { borderColor: "#B8860B", backgroundColor: "#FEF9E7" },
    badgeBg: "#FEF3C7",
    badgeText: "#78350F",
  },
};

function parseTheme(raw: string | null): ResultCardTheme {
  if (raw === "modern" || raw === "prestige" || raw === "classic") return raw;
  return "classic";
}

function ResultCardsInner() {
  const params = useSearchParams();
  const [singleRes, setSingleRes] = useState<ClassResults | null>(null);
  const [combinedRes, setCombinedRes] = useState<CombinedClassResults | null>(null);
  const [theme, setTheme] = useState<ResultCardTheme>(() => parseTheme(params.get("theme")));
  const [error, setError] = useState("");

  useEffect(() => {
    setTheme(parseTheme(params.get("theme")));
    setSingleRes(null);
    setCombinedRes(null);
    setError("");

    const termId = params.get("termId");
    const termIdsRaw = params.get("termIds");
    const classId = params.get("classId");
    const sectionId = params.get("sectionId");

    if (!isPrintUuid(classId)) {
      setError("Invalid or missing class ID.");
      return;
    }
    if (sectionId && !isPrintUuid(sectionId)) {
      setError("Invalid section ID.");
      return;
    }

    if (termIdsRaw) {
      const ids = termIdsRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (ids.length < 2 || ids.length > 6 || ids.some((id) => !isPrintUuid(id))) {
        setError("Invalid or missing exam term IDs for combined result cards.");
        return;
      }
      const qs = new URLSearchParams({ termIds: ids.join(","), classId });
      if (sectionId) qs.set("sectionId", sectionId);
      examApi<CombinedClassResults>(`/api/tenant/exams/combined-results?${qs.toString()}`)
        .then(setCombinedRes)
        .catch((e) => setError((e as Error).message));
      return;
    }

    if (!isPrintUuid(termId)) {
      setError("Invalid or missing exam term ID.");
      return;
    }
    const qs = new URLSearchParams({ classId });
    if (sectionId) qs.set("sectionId", sectionId);
    examApi<ClassResults>(`/api/tenant/exams/${encodeURIComponent(termId)}/results?${qs.toString()}`)
      .then(setSingleRes)
      .catch((e) => setError((e as Error).message));
  }, [params]);

  const t = THEMES[theme];
  const isLoaded = Boolean(singleRes || combinedRes);
  const schoolName = singleRes?.school.name || combinedRes?.school.name || undefined;
  const pageTitle = singleRes
    ? `Result cards · ${singleRes.className} · ${singleRes.term.name}`
    : combinedRes
    ? `Combined result cards · ${combinedRes.className} · ${combinedRes.combinedTitle}`
    : "Result cards";

  return (
    <PrintShell
      title={pageTitle}
      loading={!isLoaded && !error}
      error={error}
      schoolName={schoolName}
    >
      {isLoaded && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 mb-5 pb-3 border-b border-gray-200">
          <span className="text-xs font-semibold text-gray-700">Card Design Theme:</span>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(THEMES) as ResultCardTheme[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setTheme(k)}
                className={`px-3 py-1 rounded-full text-xs font-medium border cursor-pointer ${
                  theme === k
                    ? "bg-[#0E1B3D] text-white border-[#0E1B3D]"
                    : "bg-white text-gray-800 border-gray-300 hover:bg-gray-50"
                }`}
              >
                {THEMES[k].label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* SINGLE-TERM CARDS */}
      {singleRes && singleRes.results.length === 0 && <p className="text-sm">No students to print.</p>}
      {singleRes?.results.map((r, idx) => (
        <div
          key={r.studentId}
          className={`${t.frameClass} ${idx < singleRes.results.length - 1 ? "page-break mb-10" : ""}`}
        >
          {t.topStripe && (
            <div className="h-2 -mx-5 -mt-5 mb-4" style={{ background: t.topStripe }} />
          )}
          <SchoolHeader
            school={singleRes.school}
            subtitle={`Official Academic Result Card · ${singleRes.term.name}`}
            accentColor={t.accent}
          />
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs mb-3">
            <div><strong>Student:</strong> {r.name}</div>
            <div><strong>Admission #:</strong> {r.admissionNo}</div>
            <div><strong>Class:</strong> {singleRes.className} ({r.sectionName})</div>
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
                <td><strong>Grand Total</strong></td>
                <td><strong>{r.totalMarks}</strong></td>
                <td />
                <td><strong>{r.obtainedMarks}</strong></td>
                <td><strong>{r.complete ? `${r.percent}%` : "—"}</strong></td>
                <td><strong>{r.grade}</strong></td>
                <td />
              </tr>
            </tbody>
          </table>

          <div className="grid grid-cols-4 gap-2 text-xs mt-3">
            <div className="border p-2 text-center" style={t.kpiBoxStyle}>
              <div className="text-[10px] uppercase">Result</div>
              <div className="font-bold text-sm">{r.status === "INCOMPLETE" ? "Pending" : r.status}</div>
            </div>
            <div className="border p-2 text-center" style={t.kpiBoxStyle}>
              <div className="text-[10px] uppercase">Grade</div>
              <div className="font-bold text-sm">{r.grade}</div>
              <div className="text-[10px]">{r.gradeRemark}</div>
            </div>
            <div className="border p-2 text-center" style={t.kpiBoxStyle}>
              <div className="text-[10px] uppercase">Class position</div>
              <div className="font-bold text-sm">{ordinal(r.classPosition)}</div>
              <div className="text-[10px]">of {singleRes.classSize}</div>
            </div>
            <div className="border p-2 text-center" style={t.kpiBoxStyle}>
              <div className="text-[10px] uppercase">Section position</div>
              <div className="font-bold text-sm">{ordinal(r.sectionPosition)}</div>
            </div>
          </div>
          {r.failedSubjects > 0 && (
            <p className="text-[11px] mt-1">* Below pass marks in {r.failedSubjects} subject(s).</p>
          )}

          <div className="grid grid-cols-2 gap-3 text-xs mt-3">
            <div className="border p-2 min-h-[56px]" style={{ borderColor: t.accent }}>
              <div className="font-semibold">Class teacher&apos;s remarks</div>
              <div className="whitespace-pre-line mt-0.5">{r.teacherRemarks || r.autoRemark}</div>
            </div>
            <div className="border p-2 min-h-[56px]" style={{ borderColor: t.accent }}>
              <div className="font-semibold">Principal&apos;s remarks</div>
              <div className="whitespace-pre-line mt-0.5">{r.principalRemarks || "—"}</div>
            </div>
          </div>

          <div className="text-[10px] mt-3">
            <strong>Grading scale:</strong>{" "}
            {singleRes.gradeBands.map((b) => `${b.label} ${b.minPercent}%+`).join(" · ")}
          </div>

          <div className="flex justify-between mt-10 text-xs">
            <div className="border-t border-black pt-1 w-40 text-center">Class teacher</div>
            <div className="border-t border-black pt-1 w-40 text-center">
              Principal{singleRes.school.principalName ? ` (${singleRes.school.principalName})` : ""}
            </div>
            <div className="border-t border-black pt-1 w-40 text-center">Parent / Guardian</div>
          </div>
        </div>
      ))}

      {/* COMBINED MULTI-TERM CARDS */}
      {combinedRes && combinedRes.results.length === 0 && <p className="text-sm">No students to print.</p>}
      {combinedRes?.results.map((r, idx) => (
        <div
          key={r.studentId}
          className={`${t.frameClass} ${idx < combinedRes.results.length - 1 ? "page-break mb-10" : ""}`}
        >
          {t.topStripe && (
            <div className="h-2 -mx-5 -mt-5 mb-4" style={{ background: t.topStripe }} />
          )}
          <SchoolHeader
            school={combinedRes.school}
            subtitle={`Consolidated Result Card · ${combinedRes.combinedTitle}`}
            accentColor={t.accent}
          />
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs mb-3">
            <div><strong>Student:</strong> {r.name}</div>
            <div><strong>Admission #:</strong> {r.admissionNo}</div>
            <div><strong>Class:</strong> {combinedRes.className} ({r.sectionName})</div>
            <div><strong>Roll #:</strong> {r.rollNumber}</div>
          </div>

          <table>
            <thead>
              <tr>
                <th>Subject</th>
                {combinedRes.terms.map((tm) => (
                  <th key={tm.id} style={{ textAlign: "center" }}>
                    {tm.name}
                  </th>
                ))}
                <th style={{ width: "10%", textAlign: "center" }}>Total</th>
                <th style={{ width: "11%", textAlign: "center" }}>Obtained</th>
                <th style={{ width: "9%", textAlign: "center" }}>%</th>
                <th style={{ width: "8%", textAlign: "center" }}>Grade</th>
              </tr>
            </thead>
            <tbody>
              {r.subjects.map((s) => (
                <tr key={s.key}>
                  <td>{s.subjectName}</td>
                  {s.termBreakdown.map((tb) => (
                    <td key={tb.termId} style={{ textAlign: "center" }}>
                      {tb.paperId === null
                        ? "—"
                        : tb.isAbsent
                        ? "Abs"
                        : tb.pending
                        ? "—"
                        : `${tb.obtained}/${tb.totalMarks}`}
                    </td>
                  ))}
                  <td style={{ textAlign: "center" }}>{s.totalMarks}</td>
                  <td
                    style={{
                      textAlign: "center",
                      fontWeight: s.passed === false ? 700 : 400,
                    }}
                  >
                    {s.isAbsent ? "Absent" : s.pending ? "—" : s.obtained}
                    {s.passed === false ? " *" : ""}
                  </td>
                  <td style={{ textAlign: "center" }}>{s.percent ?? "—"}</td>
                  <td style={{ textAlign: "center" }}>{s.grade ?? "—"}</td>
                </tr>
              ))}
              <tr>
                <td><strong>Consolidated Total</strong></td>
                {combinedRes.terms.map((tm) => (
                  <td key={tm.id} />
                ))}
                <td style={{ textAlign: "center" }}><strong>{r.totalMarks}</strong></td>
                <td style={{ textAlign: "center" }}><strong>{r.obtainedMarks}</strong></td>
                <td style={{ textAlign: "center" }}><strong>{r.complete ? `${r.percent}%` : "—"}</strong></td>
                <td style={{ textAlign: "center" }}><strong>{r.grade}</strong></td>
              </tr>
            </tbody>
          </table>

          <div className="grid grid-cols-4 gap-2 text-xs mt-3">
            <div className="border p-2 text-center" style={t.kpiBoxStyle}>
              <div className="text-[10px] uppercase">Result</div>
              <div className="font-bold text-sm">{r.status === "INCOMPLETE" ? "Pending" : r.status}</div>
            </div>
            <div className="border p-2 text-center" style={t.kpiBoxStyle}>
              <div className="text-[10px] uppercase">Grade</div>
              <div className="font-bold text-sm">{r.grade}</div>
              <div className="text-[10px]">{r.gradeRemark}</div>
            </div>
            <div className="border p-2 text-center" style={t.kpiBoxStyle}>
              <div className="text-[10px] uppercase">Class position</div>
              <div className="font-bold text-sm">{ordinal(r.classPosition)}</div>
              <div className="text-[10px]">of {combinedRes.classSize}</div>
            </div>
            <div className="border p-2 text-center" style={t.kpiBoxStyle}>
              <div className="text-[10px] uppercase">Section position</div>
              <div className="font-bold text-sm">{ordinal(r.sectionPosition)}</div>
            </div>
          </div>

          {r.failedSubjects > 0 && (
            <p className="text-[11px] mt-1">* Below pass marks in {r.failedSubjects} subject(s).</p>
          )}

          <div className="grid grid-cols-2 gap-3 text-xs mt-3">
            <div className="border p-2 min-h-[56px]" style={{ borderColor: t.accent }}>
              <div className="font-semibold">Class teacher&apos;s remarks</div>
              <div className="whitespace-pre-line mt-0.5">{r.teacherRemarks || r.autoRemark}</div>
            </div>
            <div className="border p-2 min-h-[56px]" style={{ borderColor: t.accent }}>
              <div className="font-semibold">Principal&apos;s remarks</div>
              <div className="whitespace-pre-line mt-0.5">{r.principalRemarks || "—"}</div>
            </div>
          </div>

          <div className="text-[10px] mt-3">
            <strong>Grading scale:</strong>{" "}
            {combinedRes.gradeBands.map((b) => `${b.label} ${b.minPercent}%+`).join(" · ")}
          </div>

          <div className="flex justify-between mt-10 text-xs">
            <div className="border-t border-black pt-1 w-40 text-center">Class teacher</div>
            <div className="border-t border-black pt-1 w-40 text-center">
              Principal{combinedRes.school.principalName ? ` (${combinedRes.school.principalName})` : ""}
            </div>
            <div className="border-t border-black pt-1 w-40 text-center">Parent / Guardian</div>
          </div>
        </div>
      ))}
    </PrintShell>
  );
}

export default function ResultCardsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-gray-600">Loading result cards…</div>}>
      <ResultCardsInner />
    </Suspense>
  );
}
