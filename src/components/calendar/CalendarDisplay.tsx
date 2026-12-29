"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Lock,
  Megaphone,
  Pencil,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button, Card, FilterChip, SegmentedButton, StatusChip } from "@/components/ui/m3";
import type {
  UnifiedCalendarCategory,
  UnifiedCalendarItem,
} from "@/modules/calendar/calendar.service";

export const CATEGORY_META: Record<
  UnifiedCalendarCategory,
  {
    label: string;
    shortLabel: string;
    chipVariant: "primary" | "success" | "warning" | "error" | "neutral";
    pillClass: string;
    dotClass: string;
    internalOnly?: boolean;
  }
> = {
  NATIONAL_HOLIDAY: {
    label: "National Holiday",
    shortLabel: "National",
    chipVariant: "error",
    pillClass: "bg-md-error-container text-md-on-error-container",
    dotClass: "bg-md-error",
  },
  FESTIVAL: {
    label: "Festival",
    shortLabel: "Festival",
    chipVariant: "warning",
    pillClass: "bg-md-tertiary-container text-md-on-tertiary-container",
    dotClass: "bg-md-tertiary",
  },
  EXAM: {
    label: "Exam",
    shortLabel: "Exam",
    chipVariant: "primary",
    pillClass: "bg-md-primary-container text-md-on-primary-container",
    dotClass: "bg-md-primary",
  },
  VACATION: {
    label: "Vacation",
    shortLabel: "Vacation",
    chipVariant: "success",
    pillClass: "bg-md-success-container text-md-on-success-container",
    dotClass: "bg-md-success",
  },
  PTM: {
    label: "PTM",
    shortLabel: "PTM",
    chipVariant: "warning",
    pillClass: "bg-md-warning-container text-md-on-warning-container",
    dotClass: "bg-md-warning",
  },
  PUBLIC_NOTICE: {
    label: "Public Notice",
    shortLabel: "Notice",
    chipVariant: "primary",
    pillClass: "bg-md-primary-container text-md-on-primary-container",
    dotClass: "bg-md-primary",
  },
  SCHOOL_EVENT: {
    label: "School Event",
    shortLabel: "Event",
    chipVariant: "neutral",
    pillClass: "bg-md-secondary-container text-md-on-secondary-container",
    dotClass: "bg-md-secondary",
  },
  EXAM_NOTE: {
    label: "Exam Notice",
    shortLabel: "Exam Note",
    chipVariant: "primary",
    pillClass: "bg-md-primary-container text-md-on-primary-container",
    dotClass: "bg-md-primary",
  },
  TEACHER_MEETING: {
    label: "Teacher Meeting",
    shortLabel: "Teacher Mtg",
    chipVariant: "neutral",
    pillClass: "bg-md-surface-container-high text-md-on-surface",
    dotClass: "bg-md-on-surface-variant",
    internalOnly: true,
  },
  INTERNAL_EVENT: {
    label: "Internal Event",
    shortLabel: "Internal",
    chipVariant: "neutral",
    pillClass: "bg-md-surface-container-high text-md-on-surface",
    dotClass: "bg-md-on-surface-variant",
    internalOnly: true,
  },
};

type CategoryFilter =
  | "ALL"
  | "HOLIDAYS"
  | "EXAM"
  | "PTM"
  | "PUBLIC_NOTICE"
  | "VACATION"
  | "SCHOOL_EVENT"
  | "INTERNAL";

type AudienceFilter = "ALL" | "PUBLIC" | "INTERNAL";
type ViewMode = "AGENDA" | "MONTH";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function formatCalendarDateRange(start: string, end: string): string {
  const fmt = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  };
  return start === end ? fmt(start) : `${fmt(start)} – ${fmt(end)}`;
}

function monthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

function buildMonthCells(ym: string): Array<{ iso: string; day: number; inMonth: boolean }> {
  const [y, m] = ym.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mondayBasedStart = (first.getUTCDay() + 6) % 7;
  const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];

  for (let i = 0; i < mondayBasedStart; i++) {
    const d = new Date(Date.UTC(y, m - 1, 1 - (mondayBasedStart - i)));
    cells.push({
      iso: d.toISOString().slice(0, 10),
      day: d.getUTCDate(),
      inMonth: false,
    });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({
      iso: `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      day,
      inMonth: true,
    });
  }
  while (cells.length % 7 !== 0) {
    const offset = cells.length - (mondayBasedStart + daysInMonth) + 1;
    const d = new Date(Date.UTC(y, m, offset));
    cells.push({
      iso: d.toISOString().slice(0, 10),
      day: d.getUTCDate(),
      inMonth: false,
    });
  }
  return cells;
}

export default function CalendarDisplay({
  events,
  defaultMonth,
  showInternalControls = false,
  canEdit = false,
  onEdit,
  onDelete,
  onOpenExams,
}: {
  events: UnifiedCalendarItem[];
  defaultMonth?: string;
  /** True inside the authenticated staff workspace; false on the public route. */
  showInternalControls?: boolean;
  canEdit?: boolean;
  onEdit?: (ev: UnifiedCalendarItem) => void;
  onDelete?: (ev: UnifiedCalendarItem) => void;
  onOpenExams?: () => void;
}) {
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("ALL");
  const [audienceFilter, setAudienceFilter] = useState<AudienceFilter>("ALL");
  const [viewMode, setViewMode] = useState<ViewMode>("AGENDA");
  const [activeMonth, setActiveMonth] = useState(
    () => defaultMonth || new Date().toISOString().slice(0, 7)
  );
  const [expandedExamId, setExpandedExamId] = useState<string | null>(null);

  useEffect(() => {
    if (defaultMonth) setActiveMonth(defaultMonth);
  }, [defaultMonth]);

  const isDraftExam = (ev: UnifiedCalendarItem) =>
    ev.source === "EXAM" && ev.examStatus !== undefined && ev.examStatus !== "PUBLISHED";

  const isInternalItem = (ev: UnifiedCalendarItem) =>
    !ev.isPublic ||
    isDraftExam(ev) ||
    ev.category === "TEACHER_MEETING" ||
    ev.category === "INTERNAL_EVENT";

  const counts = useMemo(() => {
    const c = {
      ALL: events.length,
      HOLIDAYS: 0,
      EXAM: 0,
      PTM: 0,
      PUBLIC_NOTICE: 0,
      VACATION: 0,
      SCHOOL_EVENT: 0,
      INTERNAL: 0,
    };
    for (const ev of events) {
      if (isInternalItem(ev)) c.INTERNAL += 1;
      if (ev.category === "NATIONAL_HOLIDAY" || ev.category === "FESTIVAL") c.HOLIDAYS += 1;
      else if (ev.category === "EXAM" || ev.category === "EXAM_NOTE") c.EXAM += 1;
      else if (ev.category === "PTM") c.PTM += 1;
      else if (ev.category === "PUBLIC_NOTICE") c.PUBLIC_NOTICE += 1;
      else if (ev.category === "VACATION") c.VACATION += 1;
      else if (ev.category === "SCHOOL_EVENT") c.SCHOOL_EVENT += 1;
    }
    return c;
  }, [events]);

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (showInternalControls) {
        if (audienceFilter === "PUBLIC" && isInternalItem(ev)) return false;
        if (audienceFilter === "INTERNAL" && !isInternalItem(ev)) return false;
      }
      if (categoryFilter === "ALL") return true;
      if (categoryFilter === "HOLIDAYS") {
        return ev.category === "NATIONAL_HOLIDAY" || ev.category === "FESTIVAL";
      }
      if (categoryFilter === "EXAM") return ev.category === "EXAM" || ev.category === "EXAM_NOTE";
      if (categoryFilter === "INTERNAL") return isInternalItem(ev);
      return ev.category === categoryFilter;
    });
  }, [events, categoryFilter, audienceFilter, showInternalControls]);

  const groupedByMonth = useMemo(() => {
    const groups = new Map<string, UnifiedCalendarItem[]>();
    for (const ev of filteredEvents) {
      const ym = ev.startDate.slice(0, 7);
      const list = groups.get(ym) ?? [];
      list.push(ev);
      groups.set(ym, list);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [filteredEvents]);

  const monthCells = useMemo(() => buildMonthCells(activeMonth), [activeMonth]);

  const eventsByDateInMonth = useMemo(() => {
    const map = new Map<string, UnifiedCalendarItem[]>();
    if (monthCells.length === 0) return map;
    const minIso = monthCells[0].iso;
    const maxIso = monthCells[monthCells.length - 1].iso;
    for (const ev of filteredEvents) {
      if (ev.endDate < minIso || ev.startDate > maxIso) continue;
      for (const cell of monthCells) {
        if (cell.iso >= ev.startDate && cell.iso <= ev.endDate) {
          const arr = map.get(cell.iso) ?? [];
          arr.push(ev);
          map.set(cell.iso, arr);
        }
      }
    }
    return map;
  }, [filteredEvents, monthCells]);

  const monthEventsList = useMemo(() => {
    const monthStart = `${activeMonth}-01`;
    const monthEnd = `${activeMonth}-31`;
    return filteredEvents.filter(
      (ev) => ev.endDate >= monthStart && ev.startDate <= monthEnd
    );
  }, [filteredEvents, activeMonth]);

  const renderEventRow = (ev: UnifiedCalendarItem) => {
    const meta = CATEGORY_META[ev.category] ?? CATEGORY_META.SCHOOL_EVENT;
    const isExam = ev.source === "EXAM";
    const isInternal = isInternalItem(ev);
    const hasPapers = Boolean(ev.papers && ev.papers.length > 0);
    const expanded = expandedExamId === ev.id;

    return (
      <div
        key={ev.id}
        className={`px-3.5 py-3 border-b border-md-divider/60 last:border-b-0 space-y-2 ${
          isInternal ? "bg-md-surface-container-low/45" : ""
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 mt-1.5 ${meta.dotClass}`}
              aria-hidden="true"
            />
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {ev.category === "PUBLIC_NOTICE" && (
                  <Megaphone className="w-3.5 h-3.5 text-md-primary shrink-0" />
                )}
                {isInternal && (
                  <Lock className="w-3.5 h-3.5 text-md-on-surface-variant shrink-0" />
                )}
                <span className="text-sm font-semibold text-md-on-surface">{ev.title}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${meta.pillClass}`}
                >
                  {meta.label}
                </span>
                {ev.isDayOff && <StatusChip label="School Closed" variant="error" />}
                {isExam && <StatusChip label="Exams Portal" variant="primary" />}
                {showInternalControls && isDraftExam(ev) ? (
                  <StatusChip label="Draft Exam · Hidden from Public" variant="warning" />
                ) : showInternalControls && isInternal ? (
                  <StatusChip label="Staff Only · Hidden from Public" variant="neutral" />
                ) : null}
              </div>
              <div className="text-xs font-mono text-md-on-surface-variant">
                {formatCalendarDateRange(ev.startDate, ev.endDate)}
              </div>
              {ev.description && (
                <p className="text-xs text-md-on-surface-variant leading-relaxed">
                  {ev.description}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 no-print print:hidden">
            {hasPapers && (
              <Button
                variant="text"
                size="sm"
                icon={<BookOpen className="w-3.5 h-3.5" />}
                onClick={() => setExpandedExamId(expanded ? null : ev.id)}
              >
                {expanded ? "Hide Papers" : `Schedule (${ev.papers!.length})`}
              </Button>
            )}
            {isExam && onOpenExams && (
              <Button
                variant="outlined"
                size="sm"
                icon={<ExternalLink className="w-3.5 h-3.5" />}
                onClick={onOpenExams}
              >
                Exams
              </Button>
            )}
            {canEdit && !isExam && onEdit && (
              <Button
                variant="icon"
                size="sm"
                aria-label={`Edit ${ev.title}`}
                onClick={() => onEdit(ev)}
              >
                <Pencil className="w-3.5 h-3.5" />
              </Button>
            )}
            {canEdit && !isExam && onDelete && (
              <Button
                variant="icon"
                size="sm"
                aria-label={`Delete ${ev.title}`}
                className="hover:text-md-error!"
                onClick={() => onDelete(ev)}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>
        </div>

        {hasPapers && expanded && (
          <div className="pl-5 pt-1">
            <div className="rounded-xl bg-md-surface-container-low border border-md-outline-variant/60 overflow-x-auto">
              <table className="w-full text-left text-xs md-table">
                <thead>
                  <tr className="border-b border-md-divider text-[11px] text-md-on-surface-variant">
                    <th className="py-2 px-3 font-medium whitespace-nowrap">Date</th>
                    <th className="py-2 px-3 font-medium whitespace-nowrap">Class</th>
                    <th className="py-2 px-3 font-medium whitespace-nowrap">Subject</th>
                    <th className="py-2 px-3 font-medium whitespace-nowrap">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-md-divider/60">
                  {ev.papers!.map((p) => (
                    <tr key={p.id}>
                      <td className="py-1.5 px-3 font-mono whitespace-nowrap">
                        {formatCalendarDateRange(p.examDate, p.examDate)}
                      </td>
                      <td className="py-1.5 px-3 font-medium whitespace-nowrap">
                        {p.className}
                        {p.studyGroupName ? ` (${p.studyGroupName})` : ""}
                      </td>
                      <td className="py-1.5 px-3 whitespace-nowrap">{p.subjectName}</td>
                      <td className="py-1.5 px-3 font-mono text-md-on-surface-variant whitespace-nowrap">
                        {p.startTime
                          ? `${p.startTime}${p.endTime ? ` – ${p.endTime}` : ""}`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Category Filters + Audience Toggle (Staff) + View Mode */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print print:hidden">
        <div className="flex items-center gap-2 overflow-x-auto max-w-full py-1 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <FilterChip
            label="All"
            count={counts.ALL}
            selected={categoryFilter === "ALL"}
            onClick={() => setCategoryFilter("ALL")}
          />
          <FilterChip
            label="Holidays & Festivals"
            count={counts.HOLIDAYS}
            selected={categoryFilter === "HOLIDAYS"}
            onClick={() => setCategoryFilter("HOLIDAYS")}
          />
          <FilterChip
            label="Exams"
            count={counts.EXAM}
            selected={categoryFilter === "EXAM"}
            onClick={() => setCategoryFilter("EXAM")}
          />
          <FilterChip
            label="PTMs"
            count={counts.PTM}
            selected={categoryFilter === "PTM"}
            onClick={() => setCategoryFilter("PTM")}
          />
          <FilterChip
            label="Public Notices"
            count={counts.PUBLIC_NOTICE}
            selected={categoryFilter === "PUBLIC_NOTICE"}
            onClick={() => setCategoryFilter("PUBLIC_NOTICE")}
          />
          <FilterChip
            label="Vacations"
            count={counts.VACATION}
            selected={categoryFilter === "VACATION"}
            onClick={() => setCategoryFilter("VACATION")}
          />
          <FilterChip
            label="School Events"
            count={counts.SCHOOL_EVENT}
            selected={categoryFilter === "SCHOOL_EVENT"}
            onClick={() => setCategoryFilter("SCHOOL_EVENT")}
          />
          {showInternalControls && (
            <FilterChip
              label="Internal & Meetings"
              count={counts.INTERNAL}
              selected={categoryFilter === "INTERNAL"}
              onClick={() => setCategoryFilter("INTERNAL")}
            />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 max-w-full">
          {showInternalControls && (
            <SegmentedButton
              value={audienceFilter}
              onChange={(v) => setAudienceFilter(v as AudienceFilter)}
              options={[
                { value: "ALL", label: "All" },
                { value: "PUBLIC", label: "Public" },
                { value: "INTERNAL", label: "Staff Only" },
              ]}
            />
          )}
          <SegmentedButton
            value={viewMode}
            onChange={(v) => setViewMode(v as ViewMode)}
            options={[
              { value: "AGENDA", label: "Full Year" },
              { value: "MONTH", label: "Month Grid" },
            ]}
          />
        </div>
      </div>

      {/* Month Grid View */}
      {viewMode === "MONTH" && (
        <Card className="space-y-4 no-print print:hidden">
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="icon"
              size="sm"
              aria-label="Previous month"
              onClick={() => setActiveMonth((m) => shiftMonth(m, -1))}
            >
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <h3 className="font-display text-base sm:text-lg font-bold text-md-on-surface">
              {monthLabel(activeMonth)}
            </h3>
            <Button
              variant="icon"
              size="sm"
              aria-label="Next month"
              onClick={() => setActiveMonth((m) => shiftMonth(m, 1))}
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>

          <div className="overflow-x-auto">
            <div className="min-w-[560px] grid grid-cols-7 border-t border-l border-md-divider rounded-xl overflow-hidden">
              {WEEKDAYS.map((wd) => (
                <div
                  key={wd}
                  className="px-2 py-2 bg-md-surface-container-low border-r border-b border-md-divider text-[11px] font-semibold text-center text-md-on-surface-variant uppercase tracking-wider"
                >
                  {wd}
                </div>
              ))}
              {monthCells.map((cell) => {
                const dayEvents = eventsByDateInMonth.get(cell.iso) ?? [];
                const isSunday = new Date(`${cell.iso}T00:00:00Z`).getUTCDay() === 0;
                return (
                  <div
                    key={cell.iso}
                    className={`min-h-[84px] p-1.5 border-r border-b border-md-divider space-y-1 ${
                      cell.inMonth
                        ? isSunday
                          ? "bg-md-surface-container-low/55"
                          : "bg-md-surface-container-lowest"
                        : "bg-md-surface-container-low/30 opacity-45"
                    }`}
                  >
                    <div
                      className={`text-[11px] font-mono font-semibold text-right ${
                        isSunday ? "text-md-error" : "text-md-on-surface-variant"
                      }`}
                    >
                      {cell.day}
                    </div>
                    <div className="space-y-0.5">
                      {dayEvents.slice(0, 3).map((ev) => {
                        const meta = CATEGORY_META[ev.category] ?? CATEGORY_META.SCHOOL_EVENT;
                        return (
                          <div
                            key={`${cell.iso}-${ev.id}`}
                            title={`${ev.title} (${meta.label}${isInternalItem(ev) ? " · Staff Only" : ""})`}
                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold truncate ${meta.pillClass}`}
                          >
                            {isInternalItem(ev) ? "🔒 " : ""}
                            {ev.title}
                          </div>
                        );
                      })}
                      {dayEvents.length > 3 && (
                        <div className="text-[10px] font-mono text-md-on-surface-variant px-1">
                          +{dayEvents.length - 3} more
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border-t border-md-divider pt-3">
            <div className="text-xs font-semibold text-md-on-surface-variant mb-2">
              Items in {monthLabel(activeMonth)} ({monthEventsList.length})
            </div>
            {monthEventsList.length === 0 ? (
              <p className="text-xs text-md-on-surface-variant py-2">
                No holidays, notices, meetings, or exams scheduled in {monthLabel(activeMonth)}.
              </p>
            ) : (
              <div>{monthEventsList.map(renderEventRow)}</div>
            )}
          </div>
        </Card>
      )}

      {/* Full Year Chronological Schedule (shown in AGENDA mode AND always rendered for A4 Print) */}
      <div className={viewMode === "MONTH" ? "hidden print:block space-y-4" : "space-y-4"}>
        {groupedByMonth.length === 0 ? (
          <Card className="text-center px-4 sm:px-6 py-10 space-y-2">
            <CalendarDays className="w-8 h-8 text-md-on-surface-variant/60 mx-auto" />
            <div className="text-sm font-semibold text-md-on-surface">
              No calendar items match this filter
            </div>
            <p className="text-xs text-md-on-surface-variant max-w-md mx-auto">
              Holidays, festivals, PTMs, public notices, internal meetings, and exams from the
              Exams portal appear here chronologically across the academic year.
            </p>
          </Card>
        ) : (
          groupedByMonth.map(([ym, items]) => (
            <Card key={ym} className="space-y-2 break-inside-avoid">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-md-divider">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-md-primary shrink-0" />
                  <h3 className="font-display text-sm sm:text-base font-bold text-md-on-surface">
                    {monthLabel(ym)}
                  </h3>
                </div>
                <span className="text-xs font-mono text-md-on-surface-variant">
                  {items.length} {items.length === 1 ? "item" : "items"}
                </span>
              </div>
              <div>{items.map(renderEventRow)}</div>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
