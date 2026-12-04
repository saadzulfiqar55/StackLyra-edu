"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { examApi } from "@/components/exams/exam-api";
import { PrintShell, isPrintUuid } from "@/components/exams/PrintShell";
import { BrandLogo } from "@/components/ui/BrandLogo";
import {
  DEFAULT_PRINT_SETTINGS,
  prettyCalendarDate,
  weekdayName,
  type DateSheetConfig,
  type ScheduledRow,
} from "@/modules/exams/datesheet-scheduler";

interface StudioPrintPayload {
  plan: {
    id: string;
    name: string;
    className: string | null;
    termName: string | null;
    config: DateSheetConfig;
    rows: ScheduledRow[];
  };
  school: {
    name: string;
    logoUrl: string;
    address: string;
    phone: string;
  };
}

const THEMES = {
  navy: { headerBg: "#0E1B3D", headerText: "#FAF8F3", accent: "#FF5B1F", tint: "#F1EDE3" },
  expressive: { headerBg: "#FF5B1F", headerText: "#FFFFFF", accent: "#0E1B3D", tint: "#FFF0E8" },
  emerald: { headerBg: "#065F46", headerText: "#FFFFFF", accent: "#D97706", tint: "#ECFDF5" },
  bw: { headerBg: "#111111", headerText: "#FFFFFF", accent: "#333333", tint: "#F4F4F5" },
} as const;

function StudioPrintInner() {
  const params = useSearchParams();
  const [data, setData] = useState<StudioPrintPayload | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const planId = params.get("planId");
    if (!isPrintUuid(planId)) {
      setError("Invalid or missing date-sheet plan ID.");
      return;
    }
    examApi<StudioPrintPayload>(
      `/api/tenant/exams/date-sheet-plans/${encodeURIComponent(planId)}`
    )
      .then(setData)
      .catch((e) => setError((e as Error).message));
  }, [params]);

  const printCfg = { ...DEFAULT_PRINT_SETTINGS, ...(data?.plan.config?.print ?? {}) };
  const palette = THEMES[printCfg.theme] ?? THEMES.navy;
  const rows = data?.plan.rows ?? [];

  return (
    <PrintShell
      title={data ? `${data.plan.name} · Date Sheet` : "Date Sheet"}
      loading={!data && !error}
      error={error}
    >
      {data && (
        <div className="space-y-4">
          <style>{`
            @media print {
              .studio-banner, .studio-tint {
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
            }
          `}</style>

          {/* School Header Banner */}
          <div
            className="studio-banner rounded-xl p-4 flex items-center gap-4"
            style={{ backgroundColor: palette.headerBg, color: palette.headerText }}
          >
            {data.school.logoUrl && (
              <BrandLogo
                logoUrl={data.school.logoUrl}
                alt={data.school.name}
                size={56}
                className="bg-white/95"
              />
            )}
            <div className="flex-1 text-center">
              <div className="text-xl font-extrabold uppercase tracking-wide">
                {data.school.name}
              </div>
              {(data.school.address || data.school.phone) && (
                <div className="text-xs opacity-90">
                  {[data.school.address, data.school.phone].filter(Boolean).join(" · ")}
                </div>
              )}
              <div className="text-sm font-bold uppercase tracking-wider mt-1">
                {printCfg.heading || "EXAMINATION / TEST DATE SHEET"}
                {data.plan.className ? ` · ${data.plan.className}` : ""}
              </div>
              <div className="text-xs opacity-85">
                {data.plan.name}
                {printCfg.subtitle ? ` — ${printCfg.subtitle}` : ""}
              </div>
            </div>
            {data.school.logoUrl && <div className="w-14 shrink-0" />}
          </div>

          {/* Schedule Table */}
          <table>
            <thead>
              <tr className="studio-tint" style={{ backgroundColor: palette.tint }}>
                <th style={{ width: "5%" }}>#</th>
                <th style={{ width: "17%" }}>Date &amp; Day</th>
                <th style={{ width: "18%" }}>Subject</th>
                {printCfg.showMarks && <th style={{ width: "8%", textAlign: "center" }}>Marks</th>}
                <th>Syllabus / Chapters</th>
                {printCfg.showTiming && <th style={{ width: "14%" }}>Timing</th>}
                {printCfg.showRoom && <th style={{ width: "11%" }}>Room</th>}
                {printCfg.showRollRange && <th style={{ width: "11%" }}>Roll Range</th>}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: "center", padding: "16px" }}>
                    No papers scheduled in this date sheet.
                  </td>
                </tr>
              ) : (
                rows.map((r, i) => (
                  <tr key={r.id}>
                    <td>{i + 1}</td>
                    <td>
                      <strong>{prettyCalendarDate(r.date)}</strong>
                      <div style={{ fontSize: "10px" }}>{weekdayName(r.date)}</div>
                    </td>
                    <td>
                      <strong>{r.subjectName}</strong>
                      {r.studyGroupName && (
                        <div style={{ fontSize: "10px" }}>{r.studyGroupName} group</div>
                      )}
                    </td>
                    {printCfg.showMarks && <td style={{ textAlign: "center" }}>{r.marks}</td>}
                    <td className="whitespace-pre-line">{r.syllabus || "—"}</td>
                    {printCfg.showTiming && (
                      <td>
                        {r.startTime ? `${r.startTime}${r.endTime ? ` – ${r.endTime}` : ""}` : "—"}
                      </td>
                    )}
                    {printCfg.showRoom && <td>{r.room || printCfg.defaultRoom || "—"}</td>}
                    {printCfg.showRollRange && (
                      <td>{r.rollRange || printCfg.defaultRollRange || "—"}</td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>

          {printCfg.showInstructions && printCfg.instructions.trim() && (
            <div
              className="studio-tint rounded-lg p-3 text-xs border"
              style={{ backgroundColor: palette.tint, borderColor: palette.accent }}
            >
              <div className="font-bold uppercase tracking-wider text-[11px] mb-1">
                Student Instructions
              </div>
              <div className="whitespace-pre-line leading-relaxed">{printCfg.instructions}</div>
            </div>
          )}

          {printCfg.showSignatures && (
            <div className="flex justify-between mt-12 text-xs">
              <div className="border-t border-black pt-1 w-52 text-center">
                {printCfg.leftSignature || "Controller of Examinations"}
              </div>
              <div className="border-t border-black pt-1 w-52 text-center">
                {printCfg.rightSignature || "Principal"}
              </div>
            </div>
          )}
        </div>
      )}
    </PrintShell>
  );
}

export default function StudioDateSheetPrintPage() {
  return (
    <Suspense fallback={null}>
      <StudioPrintInner />
    </Suspense>
  );
}
