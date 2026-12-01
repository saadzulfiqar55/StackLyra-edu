"use client";

import React from "react";
import { DAY_SHORT, teachingRows, type Period, type TimetableDetail } from "./timetable-api";

/**
 * Week grid: one row per period (in time order), one column per working day.
 * Breaks and periods that don't run on a day are shaded and not clickable.
 */
export default function TimetableGrid({
  detail,
  renderCell,
  onCellClick,
  isCellEmpty,
}: {
  detail: TimetableDetail;
  renderCell: (period: Period, day: number) => React.ReactNode;
  onCellClick?: (period: Period, day: number) => void;
  isCellEmpty?: (period: Period, day: number) => boolean;
}) {
  const days = detail.timetable.workingDays;
  const rows = teachingRows(detail);

  if (rows.length === 0) {
    return <p className="text-sm text-md-on-surface-variant">This timetable has no periods yet. Add them under Bell schedule.</p>;
  }

  return (
    <div className="overflow-x-auto -mx-1 px-1">
      <table className="w-full table-fixed border-separate border-spacing-1 text-xs" style={{ minWidth: 112 + days.length * 112 }}>
        <thead>
          <tr>
            <th className="w-28 text-left font-medium text-md-on-surface-variant px-2 py-1">Period</th>
            {days.map((d) => (
              <th key={d} className="text-left font-semibold text-md-on-surface px-2 py-1">
                {DAY_SHORT[d]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id}>
              <th scope="row" className="text-left align-top px-2 py-1.5 font-normal">
                <div className={`font-semibold ${p.kind === "BREAK" ? "text-md-on-surface-variant" : "text-md-on-surface"}`}>{p.label}</div>
                <div className="font-mono text-[11px] text-md-on-surface-variant whitespace-nowrap">
                  {p.startTime}–{p.endTime}
                </div>
              </th>
              {days.map((d) => {
                const runs = p.days.includes(d);
                if (p.kind === "BREAK" || !runs) {
                  return (
                    <td
                      key={d}
                      className="rounded-lg bg-md-surface-container-high/60 text-center text-[11px] text-md-on-surface-variant italic px-2 py-1.5"
                    >
                      {p.kind === "BREAK" && runs ? p.label : runs ? "" : "—"}
                    </td>
                  );
                }
                const empty = isCellEmpty?.(p, d) ?? false;
                const base = `rounded-lg align-top h-14 ${
                  empty
                    ? "border border-dashed border-md-outline-variant"
                    : "bg-md-secondary-container/60 text-md-on-secondary-container"
                }`;
                return onCellClick ? (
                  <td key={d} className={base}>
                    <button
                      type="button"
                      onClick={() => onCellClick(p, d)}
                      className="w-full h-full min-h-14 text-left px-2 py-1.5 rounded-lg hover:bg-md-primary/8 focus-visible:outline-2 focus-visible:outline-md-primary"
                      aria-label={`${p.label}, ${DAY_SHORT[d]}`}
                    >
                      <div className="break-words">{renderCell(p, d)}</div>
                    </button>
                  </td>
                ) : (
                  <td key={d} className={`${base} px-2 py-1.5`}>
                    {renderCell(p, d)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
