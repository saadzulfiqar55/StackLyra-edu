"use client";

import React from "react";
import { SegmentedButton } from "@/components/ui/m3";
import type { AttendanceStatus } from "@/db/schema/attendance";

export interface RollCallStudent {
  id: string;
  name: string;
  rollNumber: string;
  admissionNo: string;
}

const ROW_TINT: Record<AttendanceStatus, string> = {
  PRESENT: "hover:bg-md-primary/[0.05]",
  ABSENT: "bg-md-error-container/25 hover:bg-md-error-container/35",
  LATE: "bg-md-warning-container/25 hover:bg-md-warning-container/35",
  EXCUSED: "bg-md-secondary-container/30 hover:bg-md-secondary-container/40",
};

/**
 * Minimalist 2-column Material 3 attendance list with visual parity to
 * the Fee Counter and Student List tables (editorial tonal header strip +
 * flat hairline-separated rows, no card borders around each student).
 */
export function QuickRollCallGrid({
  students,
  marks,
  onChange,
  disabled = false,
}: {
  students: RollCallStudent[];
  marks: Record<string, AttendanceStatus>;
  onChange: (studentId: string, next: AttendanceStatus) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1">
      {/* Editorial column header strip matching .md-table thead */}
      <div className="grid grid-cols-1 xl:grid-cols-2 xl:gap-x-6">
        <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-md-surface-container-low text-[11px] font-semibold uppercase tracking-[0.03em] text-md-on-surface-variant">
          <span>Roll · Student</span>
          <span>Attendance</span>
        </div>
        {students.length > 1 && (
          <div className="hidden xl:flex items-center justify-between px-3 py-2 rounded-xl bg-md-surface-container-low text-[11px] font-semibold uppercase tracking-[0.03em] text-md-on-surface-variant">
            <span>Roll · Student</span>
            <span>Attendance</span>
          </div>
        )}
      </div>

      {/* Borderless 2-column hairline rows */}
      <div className="grid grid-cols-1 xl:grid-cols-2 xl:gap-x-6">
        {students.map((s) => {
          const status: AttendanceStatus = marks[s.id] ?? "PRESENT";
          return (
            <div
              key={s.id}
              className={`px-3 py-2 border-b border-md-divider/60 flex flex-wrap items-center justify-between gap-2 transition-colors ${ROW_TINT[status]}`}
            >
              <button
                type="button"
                disabled={disabled}
                title="Click to toggle Present / Absent"
                onClick={() =>
                  onChange(s.id, status === "ABSENT" ? "PRESENT" : "ABSENT")
                }
                className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer disabled:cursor-default"
              >
                <span className="font-mono text-xs font-semibold text-md-on-surface-variant tabular-nums min-w-[2.25rem] shrink-0">
                  #{s.rollNumber}
                </span>
                <div className="min-w-0 leading-snug">
                  <div className="text-sm font-semibold text-md-on-surface truncate">
                    {s.name}
                  </div>
                  <div className="text-[11px] font-mono text-md-on-surface-variant truncate">
                    {s.admissionNo}
                  </div>
                </div>
              </button>

              <div className={disabled ? "pointer-events-none opacity-60 shrink-0" : "shrink-0"}>
                <SegmentedButton
                  value={status}
                  onChange={(next) => onChange(s.id, next)}
                  options={[
                    { value: "PRESENT", label: "Present" },
                    { value: "ABSENT", label: "Absent" },
                    { value: "LATE", label: "Late" },
                    { value: "EXCUSED", label: "Excused" },
                  ]}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}
