"use client";

import React, { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import { formatStudentName } from "@/lib/student-name";
import { inputClass } from "./fee-extras-api";

type Student = WorkspaceBootstrapData["students"][number];

/** Search box that picks one student by name, admission number or guardian phone. */
export default function StudentPicker({
  students,
  value,
  onChange,
  label = "Student",
  includeLeft = false,
}: {
  students: Student[];
  value: string;
  onChange: (id: string) => void;
  label?: string;
  includeLeft?: boolean;
}) {
  const [q, setQ] = useState("");
  const selected = students.find((s) => s.id === value);
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    return students
      .filter((s) => includeLeft || s.status === "ACTIVE")
      .filter(
        (s) =>
          formatStudentName(s.firstName, s.lastName, "").toLowerCase().includes(t) ||
          s.admissionNo.toLowerCase().includes(t) ||
          (s.guardianPhone ?? "").replace(/\D/g, "").includes(t.replace(/\D/g, "") || "~")
      )
      .slice(0, 8);
  }, [q, students, includeLeft]);

  if (selected) {
    return (
      <div className="text-xs space-y-1">
        <span className="text-md-on-surface-variant">{label}</span>
        <div className="flex items-center gap-2 rounded-xl border border-md-outline-variant px-3 py-2 bg-md-surface-container-lowest">
          <div className="flex-1 min-w-0 text-sm">
            <span className="font-medium">
              {formatStudentName(selected.firstName, selected.lastName)}
            </span>{" "}
            <span className="text-xs text-md-on-surface-variant">
              {selected.admissionNo} · {selected.className}-{selected.sectionName}
              {selected.status !== "ACTIVE" ? ` · ${selected.status.toLowerCase()}` : ""}
            </span>
          </div>
          <button type="button" aria-label="Choose another student" onClick={() => onChange("")} className="p-1 rounded-full hover:bg-md-surface-container-high">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="text-xs space-y-1 relative">
      <span className="text-md-on-surface-variant">{label}</span>
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-md-on-surface-variant" />
        <input
          aria-label={`Search ${label.toLowerCase()}`}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Name, admission no. or parent's phone"
          className={`${inputClass} w-full pl-9`}
        />
      </div>
      {matches.length > 0 && (
        <ul className="absolute z-20 left-0 right-0 mt-1 rounded-xl border border-md-outline-variant bg-md-surface-container-lowest shadow-(--md-elevation-2) max-h-72 overflow-y-auto">
          {matches.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => {
                  onChange(s.id);
                  setQ("");
                }}
                className="w-full text-left px-3 py-2 text-sm hover:bg-md-surface-container-high"
              >
                <span className="font-medium">
                  {formatStudentName(s.firstName, s.lastName)}
                </span>{" "}
                <span className="text-xs text-md-on-surface-variant">
                  {s.admissionNo} · {s.className}-{s.sectionName}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.trim() && matches.length === 0 && <p className="text-md-on-surface-variant">No student matches.</p>}
    </div>
  );
}
