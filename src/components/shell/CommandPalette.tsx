"use client";

import React, { useEffect, useMemo, useState } from "react";
import { GraduationCap, LayoutDashboard, Receipt, Search, X } from "lucide-react";
import { Button, StatusChip } from "@/components/ui/m3";
import { hasTenantPermission } from "@/core/auth/permissions";
import { formatPkr } from "@/core/money";
import { EDU_NAV_ITEMS } from "@/lib/nav";
import { formatStudentName } from "@/lib/student-name";
import type { WorkspaceBootstrapData, WorkspaceTab } from "@/lib/workspace-types";

export default function CommandPalette({
  open,
  onClose,
  onNavigate,
  onSelectStudent,
  onSelectChallan,
  data,
}: {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: WorkspaceTab) => void;
  onSelectStudent: (studentId: string) => void;
  onSelectChallan?: (challanNo: string) => void;
  data: WorkspaceBootstrapData;
}) {
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  const canSearchRecords =
    hasTenantPermission(data.actor.role, "sis:students:view") ||
    hasTenantPermission(data.actor.role, "fees:challan:view");

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const navs = EDU_NAV_ITEMS.filter(
      (n) =>
        !n.excludeRoles?.includes(data.actor.role) &&
        (!n.permission || hasTenantPermission(data.actor.role, n.permission)) &&
        (!q || n.label.toLowerCase().includes(q))
    ).slice(0, 5);

    const students = data.students
      .filter(
        (s) =>
          !q ||
          formatStudentName(s.firstName, s.lastName, "").toLowerCase().includes(q) ||
          s.admissionNo.toLowerCase().includes(q) ||
          s.guardianName.toLowerCase().includes(q) ||
          s.guardianPhone.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q)
      )
      .slice(0, 6);

    const challans = data.fees.challans
      .filter(
        (c) =>
          !q ||
          c.challanNo.toLowerCase().includes(q) ||
          c.billingMonth.toLowerCase().includes(q)
      )
      .slice(0, 4);

    return { navs, students, challans };
  }, [query, data]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global school command palette"
      className="fixed inset-0 z-[60] flex items-start justify-center bg-(--md-scrim) backdrop-blur-[2px] px-4 pb-4 pt-20 md-anim-fade"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-[28px] bg-md-surface-container-lowest border border-md-outline-variant/60 shadow-(--md-elevation-3) overflow-hidden md-anim-dialog"
      >
        <div className="h-14 px-5 flex items-center gap-3 border-b border-md-divider bg-md-surface-container-low">
          <Search className="w-5 h-5 text-md-primary shrink-0" strokeWidth={2} />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              canSearchRecords
                ? "Search students, admission #, challans, or jump to module…"
                : "Jump to workspace module…"
            }
            className="w-full bg-transparent text-sm text-md-on-surface placeholder:text-md-on-surface-variant outline-none"
          />
          <Button variant="icon" aria-label="Close" onClick={onClose} className="w-9! h-9!">
            <X className="w-4 h-4" />
          </Button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-4 space-y-5 text-sm">
          {results.navs.length > 0 && (
            <div className="space-y-1">
              <div className="px-3 text-xs font-medium text-md-on-surface-variant">
                Modules
              </div>
              {results.navs.map((nav) => (
                <button
                  key={nav.key}
                  type="button"
                  onClick={() => {
                    onNavigate(nav.key);
                    onClose();
                  }}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-md-secondary-container text-md-on-surface flex items-center justify-between transition cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <LayoutDashboard className="w-4 h-4 text-md-primary shrink-0" />
                    <span className="font-medium truncate">{nav.label}</span>
                  </div>
                  <span className="text-xs text-md-on-surface-variant">Open →</span>
                </button>
              ))}
            </div>
          )}

          {results.students.length > 0 && (
            <div className="space-y-1">
              <div className="px-3 text-xs font-medium text-md-on-surface-variant">
                Students
              </div>
              {results.students.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    onSelectStudent(s.id);
                    onClose();
                  }}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-md-secondary-container/70 text-md-on-surface flex items-center justify-between gap-2 transition cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <GraduationCap className="w-4 h-4 text-md-primary shrink-0" />
                    <div className="min-w-0 text-left">
                      <div className="font-medium truncate">
                        {formatStudentName(s.firstName, s.lastName)}
                      </div>
                      <div className="font-mono text-[11px] text-md-on-surface-variant truncate">
                        {s.admissionNo}
                        {s.guardianName ? ` · ${s.guardianName}` : ""}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusChip
                      label={`${s.className} · ${s.sectionName}`}
                      variant="primary"
                    />
                    <span className="hidden sm:inline text-xs text-md-on-surface-variant">
                      Profile →
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}

          {results.challans.length > 0 && (
            <div className="space-y-1">
              <div className="px-3 text-xs font-medium text-md-on-surface-variant">
                Fee Challans
              </div>
              {results.challans.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    if (onSelectChallan) {
                      onSelectChallan(c.challanNo);
                    } else {
                      onNavigate("fees");
                    }
                    onClose();
                  }}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-md-secondary-container/70 text-md-on-surface flex items-center justify-between gap-2 transition cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Receipt className="w-4 h-4 text-md-primary shrink-0" />
                    <span className="font-mono font-medium shrink-0">{c.challanNo}</span>
                    <span className="text-xs text-md-on-surface-variant">
                      {c.billingMonth}
                    </span>
                  </div>
                  <span className="font-mono text-xs tabular-nums">
                    {formatPkr(c.balanceMinor)} due
                  </span>
                </button>
              ))}
            </div>
          )}
          {results.navs.length === 0 &&
            results.students.length === 0 &&
            results.challans.length === 0 && (
              <div className="py-8 text-center text-xs text-md-on-surface-variant">
                {canSearchRecords
                  ? "No matching modules, students, or challans found."
                  : "No matching modules found."}
              </div>
            )}
        </div>
      </div>
    </div>
  );
}
