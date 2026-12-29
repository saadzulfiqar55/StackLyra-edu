"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarPlus,
  Check,
  Copy,
  ExternalLink,
  Flag,
  Globe,
  Handshake,
  Lock,
  Megaphone,
  Plus,
  Printer,
  Sparkles,
  Trash2,
  Users,
  Wand2,
  X,
} from "lucide-react";
import {
  Button,
  Card,
  Checkbox,
  CompactSelect,
  ConfirmDialog,
  M3Select,
  PageHeader,
  StatusChip,
} from "@/components/ui/m3";
import { hasTenantPermission } from "@/core/auth/permissions";
import { schoolTodayIso } from "@/core/time";
import {
  STRICTLY_INTERNAL_CALENDAR_CATEGORIES,
  type CalendarEventCategory,
} from "@/db/schema/calendar";
import type { WorkspaceBootstrapData, WorkspaceTab } from "@/lib/workspace-types";
import type {
  AcademicCalendarPayload,
  UnifiedCalendarItem,
} from "@/modules/calendar/calendar.service";
import CalendarDisplay from "./CalendarDisplay";

const INPUT_CLASS =
  "h-10 px-3 rounded-xl bg-md-surface-container-lowest border border-md-outline-variant focus:border-md-primary focus:ring-2 focus:ring-md-primary/15 text-sm text-md-on-surface outline-none transition";

const CATEGORY_OPTIONS: Array<{ value: CalendarEventCategory; label: string }> = [
  { value: "NATIONAL_HOLIDAY", label: "National Holiday (Public · School Closed)" },
  { value: "FESTIVAL", label: "Festival — Eid / Ashura / etc. (Public · School Closed)" },
  { value: "VACATION", label: "Vacation — Summer / Winter Break (Public · School Closed)" },
  { value: "PTM", label: "Parent-Teacher Meeting — PTM (Public)" },
  { value: "PUBLIC_NOTICE", label: "Public Notice — Timings / Uniform / Admissions (Public)" },
  { value: "SCHOOL_EVENT", label: "School Event — Sports Day / Result Day (Public)" },
  { value: "EXAM_NOTE", label: "Exam Notice / Milestone (Public)" },
  { value: "TEACHER_MEETING", label: "Internal Teacher Meeting (Staff Only · Private)" },
  { value: "INTERNAL_EVENT", label: "Internal Staff / Admin Event (Staff Only · Private)" },
];

interface StudioDraftRow {
  key: string;
  selected: boolean;
  title: string;
  category: CalendarEventCategory;
  startDate: string;
  endDate: string;
  isDayOff: boolean;
  isPublic: boolean;
  description: string;
}

function clampToYear(iso: string, start: string, end: string): string {
  if (iso < start) return start;
  if (iso > end) return end;
  return iso;
}

function buildStudioTemplateRows(yearStart: string, yearEnd: string): StudioDraftRow[] {
  const y1 = Number(yearStart.slice(0, 4)) || new Date().getFullYear();
  const y2 = Number(yearEnd.slice(0, 4)) || y1 + 1;
  const pickDate = (m: string, d: string) => {
    const first = `${y1}-${m}-${d}`;
    if (first >= yearStart && first <= yearEnd) return first;
    const second = `${y2}-${m}-${d}`;
    if (second >= yearStart && second <= yearEnd) return second;
    return clampToYear(first, yearStart, yearEnd);
  };

  const summerStart = pickDate("06", "01");
  const summerEndRaw = pickDate("08", "10");
  const summerEnd = summerEndRaw >= summerStart ? summerEndRaw : yearEnd;

  return [
    {
      key: "new-session",
      selected: true,
      title: "New Academic Session & Summer Timings Notice",
      category: "PUBLIC_NOTICE",
      startDate: yearStart,
      endDate: yearStart,
      isDayOff: false,
      isPublic: true,
      description: "School timings and uniform schedule for the new academic session.",
    },
    {
      key: "staff-kickoff",
      selected: true,
      title: "Academic Session Kick-Off Teacher Meeting",
      category: "TEACHER_MEETING",
      startDate: yearStart,
      endDate: yearStart,
      isDayOff: false,
      isPublic: false,
      description: "Internal faculty briefing on syllabus pacing, timetable, and class targets.",
    },
    {
      key: "summer-break",
      selected: true,
      title: "Summer Vacations",
      category: "VACATION",
      startDate: summerStart,
      endDate: summerEnd,
      isDayOff: true,
      isPublic: true,
      description: "Annual summer break — holiday homework assigned before closing.",
    },
    {
      key: "first-term-ptm",
      selected: true,
      title: "First Term Parent-Teacher Meeting (PTM)",
      category: "PTM",
      startDate: pickDate("10", "17"),
      endDate: pickDate("10", "17"),
      isDayOff: false,
      isPublic: true,
      description: "Parents review first-term progress reports with class teachers (9:00 AM – 1:00 PM).",
    },
    {
      key: "midterm-faculty",
      selected: true,
      title: "Mid-Term Result & Syllabus Review (Teachers)",
      category: "TEACHER_MEETING",
      startDate: pickDate("12", "19"),
      endDate: pickDate("12", "19"),
      isDayOff: false,
      isPublic: false,
      description: "Internal review of class averages, weak students, and Matric board prep.",
    },
    {
      key: "winter-break",
      selected: true,
      title: "Winter Vacations",
      category: "VACATION",
      startDate: pickDate("12", "24"),
      endDate: pickDate("12", "31"),
      isDayOff: true,
      isPublic: true,
      description: "Annual winter holidays.",
    },
    {
      key: "winter-timings",
      selected: true,
      title: "Winter School Timings & Uniform Notice",
      category: "PUBLIC_NOTICE",
      startDate: pickDate("11", "01"),
      endDate: pickDate("11", "01"),
      isDayOff: false,
      isPublic: true,
      description: "Winter timing and warm uniform schedule effective from 1st November.",
    },
    {
      key: "annual-sports",
      selected: false,
      title: "Annual Sports & Co-Curricular Day",
      category: "SCHOOL_EVENT",
      startDate: pickDate("02", "14"),
      endDate: pickDate("02", "14"),
      isDayOff: false,
      isPublic: true,
      description: "Inter-house sports competitions and prize distribution.",
    },
    {
      key: "internal-audit",
      selected: false,
      title: "Annual Paper Checking & Result Moderation",
      category: "INTERNAL_EVENT",
      startDate: pickDate("03", "18"),
      endDate: pickDate("03", "20"),
      isDayOff: false,
      isPublic: false,
      description: "Internal faculty moderation and preparation of final result cards.",
    },
    {
      key: "final-ptm",
      selected: true,
      title: "Annual Result Day & Final PTM",
      category: "PTM",
      startDate: pickDate("03", "28"),
      endDate: pickDate("03", "28"),
      isDayOff: false,
      isPublic: true,
      description: "Annual result announcement and next-class promotion briefing for parents.",
    },
  ];
}

export default function AcademicCalendarView({
  data,
  onNotify,
  onNavigate,
}: {
  data: WorkspaceBootstrapData;
  onNotify: (msg: string) => void;
  onNavigate: (tab: WorkspaceTab) => void;
}) {
  const canManage = hasTenantPermission(data.actor.role, "sis:academics:manage");
  const canOpenExams = hasTenantPermission(data.actor.role, "exams:results:view");

  const [calendar, setCalendar] = useState<AcademicCalendarPayload | null>(null);
  const [selectedYearId, setSelectedYearId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  // Public settings
  const [publicEnabled, setPublicEnabled] = useState(true);
  const [publicNote, setPublicNote] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);

  // Single Create / Edit event modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<UnifiedCalendarItem | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<CalendarEventCategory>("NATIONAL_HOLIDAY");
  const [startDate, setStartDate] = useState(() => schoolTodayIso());
  const [endDate, setEndDate] = useState(() => schoolTodayIso());
  const [isDayOff, setIsDayOff] = useState(true);
  const [isPublic, setIsPublic] = useState(true);
  const [description, setDescription] = useState("");
  const [deletingEvent, setDeletingEvent] = useState<UnifiedCalendarItem | null>(null);

  // Studio Batch Builder modal
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioRows, setStudioRows] = useState<StudioDraftRow[]>([]);
  const loadedYearIdRef = React.useRef<string>("");
  const abortRef = React.useRef<AbortController | null>(null);

  const loadCalendar = useCallback(async (yearId?: string) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setLoadError("");
    try {
      const qs = yearId ? `?academicYearId=${encodeURIComponent(yearId)}` : "";
      const res = await fetch(`/api/tenant/calendar${qs}`, { cache: "no-store", signal: ctrl.signal });
      const json = (await res.json().catch(() => null)) as
        | (AcademicCalendarPayload & { error?: string })
        | null;
      if (!res.ok || !json) {
        const msg = json?.error || `Could not load academic calendar (HTTP ${res.status}).`;
        setLoadError(msg);
        return;
      }
      setCalendar(json);
      if (json.activeYear) {
        loadedYearIdRef.current = json.activeYear.id;
        if (!yearId) {
          setSelectedYearId(json.activeYear.id);
        }
      }
      setPublicEnabled(json.settings.publicCalendarEnabled);
      setPublicNote(json.settings.publicCalendarNote);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setLoadError("Network error while loading academic calendar.");
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedYearId && selectedYearId === loadedYearIdRef.current) return;
    void loadCalendar(selectedYearId || undefined);
    return () => abortRef.current?.abort();
  }, [loadCalendar, selectedYearId]);

  const publicUrl = useMemo(() => {
    const slug = data.tenant.slug;
    const yearSegment = calendar?.activeYear?.name
      ? `/${encodeURIComponent(calendar.activeYear.name)}`
      : "";
    if (typeof window !== "undefined") {
      return `${window.location.origin}/calendar/${slug}${yearSegment}`;
    }
    return `/calendar/${slug}${yearSegment}`;
  }, [data.tenant.slug, calendar?.activeYear?.name]);

  const isSelectedCategoryInternal = STRICTLY_INTERNAL_CALENDAR_CATEGORIES.has(category);

  function openCreateModal(presetCategory: CalendarEventCategory = "NATIONAL_HOLIDAY") {
    const today = schoolTodayIso();
    const strictlyInternal = STRICTLY_INTERNAL_CALENDAR_CATEGORIES.has(presetCategory);
    setEditingEvent(null);
    setTitle("");
    setCategory(presetCategory);
    setStartDate(today);
    setEndDate(today);
    setIsDayOff(
      presetCategory === "NATIONAL_HOLIDAY" ||
        presetCategory === "FESTIVAL" ||
        presetCategory === "VACATION"
    );
    setIsPublic(!strictlyInternal);
    setDescription("");
    setModalOpen(true);
  }

  function openEditModal(ev: UnifiedCalendarItem) {
    if (ev.source === "EXAM") return;
    const cat = ev.category as CalendarEventCategory;
    setEditingEvent(ev);
    setTitle(ev.title);
    setCategory(cat);
    setStartDate(ev.startDate);
    setEndDate(ev.endDate);
    setIsDayOff(ev.isDayOff);
    setIsPublic(STRICTLY_INTERNAL_CALENDAR_CATEGORIES.has(cat) ? false : ev.isPublic);
    setDescription(ev.description);
    setModalOpen(true);
  }

  function openStudioBuilder() {
    const today = schoolTodayIso();
    const y = Number(today.slice(0, 4));
    const start = calendar?.activeYear?.startDate ?? `${y}-04-01`;
    const end = calendar?.activeYear?.endDate ?? `${y + 1}-03-31`;
    setStudioRows(buildStudioTemplateRows(start, end));
    setStudioOpen(true);
  }

  function addBlankStudioRow(presetCat: CalendarEventCategory = "FESTIVAL") {
    const today = schoolTodayIso();
    const strictlyInternal = STRICTLY_INTERNAL_CALENDAR_CATEGORIES.has(presetCat);
    setStudioRows((prev) => [
      ...prev,
      {
        key: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        selected: true,
        title: "",
        category: presetCat,
        startDate: today,
        endDate: today,
        isDayOff:
          presetCat === "NATIONAL_HOLIDAY" ||
          presetCat === "FESTIVAL" ||
          presetCat === "VACATION",
        isPublic: !strictlyInternal,
        description: "",
      },
    ]);
  }

  async function handleSaveStudioBatch() {
    const chosen = studioRows.filter((r) => r.selected && r.title.trim().length >= 2);
    if (chosen.length === 0) {
      onNotify("Select at least one item with a title to add to the calendar.");
      return;
    }
    const invalidRange = chosen.find((r) => !r.startDate || !r.endDate || r.endDate < r.startDate);
    if (invalidRange) {
      onNotify(`Fix date range for "${invalidRange.title}" (end date must be on or after start date).`);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/tenant/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "BATCH_CREATE",
          academicYearId: calendar?.activeYear?.id ?? null,
          items: chosen.map((r) => ({
            title: r.title.trim(),
            category: r.category,
            startDate: r.startDate,
            endDate: r.endDate,
            isDayOff: r.isDayOff,
            isPublic: STRICTLY_INTERNAL_CALENDAR_CATEGORIES.has(r.category)
              ? false
              : r.isPublic,
            description: r.description.trim(),
          })),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        created?: number;
        skipped?: number;
      };
      if (!res.ok) {
        onNotify(json.error || `Could not save studio items (HTTP ${res.status}).`);
        return;
      }
      setStudioOpen(false);
      await loadCalendar(selectedYearId || undefined);
      onNotify(
        `Academic Calendar Studio saved ${json.created ?? 0} item(s)${
          json.skipped ? ` (${json.skipped} duplicate skipped)` : ""
        }.`
      );
    } catch {
      onNotify("Network error while saving calendar studio batch.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !startDate || !endDate) return;
    if (endDate < startDate) {
      onNotify("End date cannot be earlier than start date.");
      return;
    }
    setBusy(true);
    try {
      const url = editingEvent
        ? `/api/tenant/calendar/${editingEvent.id}`
        : "/api/tenant/calendar";
      const method = editingEvent ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingEvent ? {} : { academicYearId: calendar?.activeYear?.id ?? null }),
          title: title.trim(),
          category,
          startDate,
          endDate,
          isDayOff,
          isPublic: isSelectedCategoryInternal ? false : isPublic,
          description: description.trim(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Could not save event (HTTP ${res.status}).`);
        return;
      }
      setModalOpen(false);
      await loadCalendar(selectedYearId || undefined);
      onNotify(editingEvent ? "Calendar item updated." : "Added to academic calendar.");
    } catch {
      onNotify("Network error while saving calendar item.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteEvent() {
    if (!deletingEvent) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/tenant/calendar/${deletingEvent.id}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Could not delete event (HTTP ${res.status}).`);
        return;
      }
      setDeletingEvent(null);
      await loadCalendar(selectedYearId || undefined);
      onNotify(`Removed "${deletingEvent.title}".`);
    } catch {
      onNotify("Network error while deleting calendar item.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSeedPakistanHolidays() {
    setBusy(true);
    try {
      const res = await fetch("/api/tenant/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SEED_PAKISTAN_HOLIDAYS",
          academicYearId: calendar?.activeYear?.id ?? null,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        created?: number;
      };
      if (!res.ok) {
        onNotify(json.error || "Could not load Pakistan national holidays.");
        return;
      }
      await loadCalendar(selectedYearId || undefined);
      onNotify(
        json.created
          ? `Added ${json.created} Pakistan national holiday(s) to the calendar.`
          : "All Pakistan national holidays for this academic year are already on the calendar."
      );
    } catch {
      onNotify("Network error while loading Pakistan holidays.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePublicSettings(nextEnabled = publicEnabled, nextNote = publicNote) {
    setSavingSettings(true);
    try {
      const res = await fetch("/api/tenant/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_SETTINGS",
          publicCalendarEnabled: nextEnabled,
          publicCalendarNote: nextNote,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || "Could not save public calendar settings.");
        return;
      }
      await loadCalendar(selectedYearId || undefined);
      onNotify("Public calendar settings saved.");
    } catch {
      onNotify("Network error while updating public calendar settings.");
    } finally {
      setSavingSettings(false);
    }
  }

  async function copyPublicLink() {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      onNotify("Public academic calendar link copied.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify("Copy failed — select the link manually.");
    }
  }

  return (
    <div className="space-y-5">
      <div className="no-print print:hidden">
        <PageHeader
          title={`Academic Calendar Studio${calendar?.activeYear ? ` (${calendar.activeYear.name})` : ""}`}
          subtitle="Build your academic calendar with holidays, festivals, PTMs, public notices, staff-only meetings, and live synced exams"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {calendar && calendar.academicYears.length > 1 && (
                <CompactSelect
                  value={selectedYearId || calendar.activeYear?.id || ""}
                  onChange={(v) => setSelectedYearId(v)}
                  prefixLabel="Year"
                  variant="chip"
                  options={calendar.academicYears.map((y) => ({
                    value: y.id,
                    label: y.isCurrent ? `${y.name} (Current)` : y.name,
                  }))}
                />
              )}
              <Button
                variant="outlined"
                size="sm"
                icon={<Printer className="w-4 h-4" />}
                onClick={() => window.print()}
              >
                Print
              </Button>
              {canManage && (
                <>
                  <Button
                    variant="tonal"
                    size="sm"
                    icon={<Wand2 className="w-4 h-4" />}
                    disabled={busy}
                    onClick={openStudioBuilder}
                  >
                    Calendar Builder
                  </Button>
                  <Button
                    variant="filled"
                    size="sm"
                    icon={<Plus className="w-4 h-4" />}
                    onClick={() => openCreateModal("NATIONAL_HOLIDAY")}
                  >
                    New Entry
                  </Button>
                </>
              )}
            </div>
          }
        />
      </div>

      {/* Academic Calendar Studio Quick-Add Bar */}
      {canManage && (
        <Card className="space-y-3 no-print print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-md-primary shrink-0" />
              <span className="text-xs font-semibold uppercase tracking-wider text-md-on-surface-variant">
                Calendar Studio Quick Add
              </span>
            </div>
            <span className="text-[11px] text-md-on-surface-variant inline-flex items-center gap-1">
              <Lock className="w-3 h-3 shrink-0" />
              <span>Teacher Meetings &amp; Internal Events are strictly hidden from the public calendar.</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="tonal"
              size="sm"
              icon={<Flag className="w-3.5 h-3.5" />}
              disabled={busy}
              onClick={() => void handleSeedPakistanHolidays()}
            >
              Load Pakistan Holidays
            </Button>
            <Button
              variant="outlined"
              size="sm"
              icon={<CalendarPlus className="w-3.5 h-3.5" />}
              onClick={() => openCreateModal("FESTIVAL")}
            >
              + Holiday / Festival
            </Button>
            <Button
              variant="outlined"
              size="sm"
              icon={<Handshake className="w-3.5 h-3.5" />}
              onClick={() => openCreateModal("PTM")}
            >
              + PTM
            </Button>
            <Button
              variant="outlined"
              size="sm"
              icon={<Megaphone className="w-3.5 h-3.5" />}
              onClick={() => openCreateModal("PUBLIC_NOTICE")}
            >
              + Public Notice
            </Button>
            <Button
              variant="outlined"
              size="sm"
              icon={<Users className="w-3.5 h-3.5" />}
              onClick={() => openCreateModal("TEACHER_MEETING")}
            >
              + Teacher Meeting (Internal)
            </Button>
            <Button
              variant="outlined"
              size="sm"
              icon={<Lock className="w-3.5 h-3.5" />}
              onClick={() => openCreateModal("INTERNAL_EVENT")}
            >
              + Internal Event
            </Button>
          </div>
        </Card>
      )}

      {/* Public Shareable Academic Calendar Link Bar */}
      <Card variant="tonal" className="space-y-3 no-print print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-md-primary-container text-md-on-primary-container flex items-center justify-center shrink-0">
              <Globe className="w-4.5 h-4.5" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-semibold text-md-on-surface">
                  Public Academic Calendar Route
                </h3>
                <StatusChip
                  label={publicEnabled ? "Publicly Accessible" : "Hidden from Public"}
                  variant={publicEnabled ? "success" : "neutral"}
                />
              </div>
              <p className="text-xs text-md-on-surface-variant">
                Parents &amp; the general public see National Holidays, Festivals, Vacations, PTMs, Public Notices, and Exam Schedules — never Internal Teacher Meetings or Internal Events.
              </p>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2 shrink-0">
            <Button
              variant="outlined"
              size="sm"
              icon={copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              onClick={() => void copyPublicLink()}
            >
              {copied ? "Copied" : "Copy Link"}
            </Button>
            <a
              href={publicUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-md-primary text-md-on-primary text-xs font-semibold hover:bg-md-primary-strong transition whitespace-nowrap"
            >
              <span>Open Public Page</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>
          </div>
        </div>

        <div className="px-3 py-2 rounded-xl bg-md-surface-container-lowest border border-md-outline-variant/60 font-mono text-xs text-md-on-surface break-all">
          {publicUrl}
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-md-on-surface cursor-pointer select-none">
              <Checkbox
                checked={publicEnabled}
                onChange={(next) => {
                  setPublicEnabled(next);
                  void handleSavePublicSettings(next, publicNote);
                }}
                ariaLabel="Enable public academic calendar page"
              />
              <span>Allow general public to view this calendar</span>
            </label>
            <div className="flex items-center gap-2 flex-1 min-w-[220px]">
              <input
                type="text"
                maxLength={400}
                value={publicNote}
                onChange={(e) => setPublicNote(e.target.value)}
                placeholder="Pinned banner notice on public calendar (e.g. Islamic festival dates subject to moon sighting)…"
                className="flex-1 min-w-0 h-8 px-3 rounded-lg bg-md-surface-container-lowest border border-md-outline-variant text-xs text-md-on-surface outline-none focus:border-md-primary"
              />
              <Button
                variant="tonal"
                size="sm"
                disabled={savingSettings}
                onClick={() => void handleSavePublicSettings(publicEnabled, publicNote)}
              >
                {savingSettings ? "Saving…" : "Save Note"}
              </Button>
            </div>
          </div>
        )}
      </Card>

      {loading && !calendar ? (
        <Card>
          <p className="text-sm text-md-on-surface-variant">Loading academic calendar…</p>
        </Card>
      ) : loadError && !calendar ? (
        <Card className="space-y-3">
          <p className="text-sm text-md-error font-medium" role="alert">
            {loadError}
          </p>
          <Button
            variant="tonal"
            size="sm"
            onClick={() => void loadCalendar(selectedYearId || undefined)}
          >
            Retry
          </Button>
        </Card>
      ) : calendar ? (
        <div className="print-root space-y-4">
          <div className="hidden print:block pb-3 border-b border-md-divider">
            <h1 className="font-display text-xl font-bold text-md-on-surface">
              {calendar.school.name} — Academic Calendar
              {calendar.activeYear ? ` (${calendar.activeYear.name})` : ""}
            </h1>
            {calendar.activeYear && (
              <p className="text-xs font-mono text-md-on-surface-variant mt-0.5">
                Session: {calendar.activeYear.startDate} to {calendar.activeYear.endDate}
              </p>
            )}
          </div>
          <CalendarDisplay
            key={calendar.activeYear?.id ?? "default"}
            events={calendar.events}
            defaultMonth={calendar.activeYear?.startDate.slice(0, 7)}
            showInternalControls
            canEdit={canManage}
            onEdit={openEditModal}
            onDelete={setDeletingEvent}
            onOpenExams={canOpenExams ? () => onNavigate("exams") : undefined}
          />
        </div>
      ) : null}

      {/* Single Add / Edit Event Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 md-anim-fade"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <Card className="w-full max-w-lg max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold">
                {editingEvent ? `Edit "${editingEvent.title}"` : "Add Calendar Studio Entry"}
              </h3>
              <Button variant="icon" size="sm" onClick={() => setModalOpen(false)}>
                <X className="w-4 h-4" />
              </Button>
            </div>

            <form onSubmit={handleSaveEvent} className="space-y-3.5">
              <label className="block text-xs space-y-1">
                <span className="font-medium text-md-on-surface-variant">Title *</span>
                <input
                  required
                  autoFocus
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Eid-ul-Fitr, First Term PTM, Faculty Syllabus Review, Winter Timings Notice"
                  className={`${INPUT_CLASS} w-full`}
                />
              </label>

              <label className="block text-xs space-y-1">
                <span className="font-medium text-md-on-surface-variant">Category *</span>
                <M3Select
                  ariaLabel="Event Category"
                  value={category}
                  onChange={(v) => {
                    const next = v as CalendarEventCategory;
                    setCategory(next);
                    if (STRICTLY_INTERNAL_CALENDAR_CATEGORIES.has(next)) {
                      setIsPublic(false);
                    } else if (!editingEvent) {
                      setIsPublic(true);
                    }
                    if (!editingEvent) {
                      setIsDayOff(
                        next === "NATIONAL_HOLIDAY" ||
                          next === "FESTIVAL" ||
                          next === "VACATION"
                      );
                    }
                  }}
                  options={CATEGORY_OPTIONS}
                />
              </label>

              {isSelectedCategoryInternal && (
                <div className="rounded-xl bg-md-surface-container-low border border-md-outline-variant/60 px-3 py-2 text-xs text-md-on-surface-variant flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-md-primary shrink-0" />
                  <span>
                    Strictly internal: visible only to signed-in school staff and never exposed on the public calendar route.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs space-y-1">
                  <span className="font-medium text-md-on-surface-variant">Start Date *</span>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => {
                      const next = e.target.value;
                      setStartDate(next);
                      if (!endDate || endDate < next) setEndDate(next);
                    }}
                    className={`${INPUT_CLASS} w-full font-mono`}
                  />
                </label>
                <label className="block text-xs space-y-1">
                  <span className="font-medium text-md-on-surface-variant">End Date *</span>
                  <input
                    type="date"
                    required
                    min={startDate}
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className={`${INPUT_CLASS} w-full font-mono`}
                  />
                </label>
              </div>

              <label className="block text-xs space-y-1">
                <span className="font-medium text-md-on-surface-variant">Notes / Notice Details</span>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Agenda, timings, uniform instructions, or holiday note…"
                  className="w-full p-3 rounded-xl bg-md-surface-container-lowest border border-md-outline-variant focus:border-md-primary focus:ring-2 focus:ring-md-primary/15 text-sm text-md-on-surface outline-none"
                />
              </label>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-md-on-surface cursor-pointer select-none">
                  <Checkbox
                    checked={isDayOff}
                    onChange={setIsDayOff}
                    ariaLabel="Mark school closed on these dates"
                  />
                  <span>School Closed (Day Off)</span>
                </label>
                {!isSelectedCategoryInternal && (
                  <label className="inline-flex items-center gap-2 text-xs text-md-on-surface cursor-pointer select-none">
                    <Checkbox
                      checked={isPublic}
                      onChange={setIsPublic}
                      ariaLabel="Show on public academic calendar"
                    />
                    <span>Visible on Public Calendar</span>
                  </label>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="text" onClick={() => setModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="filled" disabled={busy || !title.trim()}>
                  {busy ? "Saving…" : editingEvent ? "Update Entry" : "Save to Calendar"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Academic Calendar Studio Batch Builder Modal */}
      {studioOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 md-anim-fade"
          onClick={(e) => {
            if (e.target === e.currentTarget) setStudioOpen(false);
          }}
        >
          <Card className="w-full max-w-4xl max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2">
                  <Wand2 className="w-4.5 h-4.5 text-md-primary" />
                  <span>
                    Academic Calendar Studio Builder
                    {calendar?.activeYear ? ` — ${calendar.activeYear.name}` : ""}
                  </span>
                </h3>
                <p className="text-xs text-md-on-surface-variant mt-0.5">
                  Customize dates and save your school&apos;s PTMs, vacations, public notices, and staff-only teacher meetings in one batch.
                </p>
              </div>
              <Button variant="icon" size="sm" onClick={() => setStudioOpen(false)}>
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div className="space-y-2.5">
              {studioRows.map((row, idx) => {
                const lockedPrivate = STRICTLY_INTERNAL_CALENDAR_CATEGORIES.has(row.category);
                const updateRow = (patch: Partial<StudioDraftRow>) =>
                  setStudioRows((prev) =>
                    prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
                  );
                return (
                  <div
                    key={row.key}
                    className={`p-3 rounded-xl border border-md-outline-variant/70 space-y-2.5 ${
                      row.selected
                        ? "bg-md-surface-container-low/70"
                        : "bg-md-surface-container-lowest opacity-55"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Checkbox
                        checked={row.selected}
                        onChange={(checked) => updateRow({ selected: checked })}
                        ariaLabel={`Include ${row.title || "row"}`}
                      />
                      <input
                        type="text"
                        maxLength={120}
                        value={row.title}
                        onChange={(e) => updateRow({ title: e.target.value })}
                        placeholder="Title (e.g. Eid-ul-Fitr, Term 1 PTM, Staff Meeting)…"
                        className="flex-1 min-w-[180px] h-9 px-3 rounded-lg bg-md-surface-container-lowest border border-md-outline-variant text-xs font-medium text-md-on-surface outline-none focus:border-md-primary"
                      />
                      <div className="w-full sm:w-56">
                        <M3Select
                          ariaLabel="Category"
                          value={row.category}
                          onChange={(v) => {
                            const nextCat = v as CalendarEventCategory;
                            const nextPrivate =
                              STRICTLY_INTERNAL_CALENDAR_CATEGORIES.has(nextCat);
                            updateRow({
                              category: nextCat,
                              isPublic: nextPrivate ? false : true,
                              isDayOff:
                                nextCat === "NATIONAL_HOLIDAY" ||
                                nextCat === "FESTIVAL" ||
                                nextCat === "VACATION",
                            });
                          }}
                          options={CATEGORY_OPTIONS}
                        />
                      </div>
                      <Button
                        variant="icon"
                        size="sm"
                        aria-label="Remove row"
                        className="hover:text-md-error!"
                        onClick={() =>
                          setStudioRows((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center pl-7">
                      <input
                        type="date"
                        value={row.startDate}
                        onChange={(e) => {
                          const next = e.target.value;
                          updateRow({
                            startDate: next,
                            endDate: row.endDate < next ? next : row.endDate,
                          });
                        }}
                        className="sm:col-span-3 h-8 px-2.5 rounded-lg bg-md-surface-container-lowest border border-md-outline-variant font-mono text-xs outline-none focus:border-md-primary"
                      />
                      <input
                        type="date"
                        min={row.startDate}
                        value={row.endDate}
                        onChange={(e) => updateRow({ endDate: e.target.value })}
                        className="sm:col-span-3 h-8 px-2.5 rounded-lg bg-md-surface-container-lowest border border-md-outline-variant font-mono text-xs outline-none focus:border-md-primary"
                      />
                      <input
                        type="text"
                        maxLength={500}
                        value={row.description}
                        onChange={(e) => updateRow({ description: e.target.value })}
                        placeholder="Short note / agenda (optional)"
                        className="sm:col-span-4 h-8 px-2.5 rounded-lg bg-md-surface-container-lowest border border-md-outline-variant text-xs outline-none focus:border-md-primary"
                      />
                      <div className="sm:col-span-2 flex items-center justify-end gap-1.5">
                        {lockedPrivate ? (
                          <StatusChip label="Staff Only" variant="neutral" />
                        ) : (
                          <StatusChip label="Public" variant="success" />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-md-divider">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outlined"
                  size="sm"
                  icon={<Plus className="w-3.5 h-3.5" />}
                  onClick={() => addBlankStudioRow("FESTIVAL")}
                >
                  Add Holiday / Festival
                </Button>
                <Button
                  variant="outlined"
                  size="sm"
                  icon={<Plus className="w-3.5 h-3.5" />}
                  onClick={() => addBlankStudioRow("PUBLIC_NOTICE")}
                >
                  Add Public Notice
                </Button>
                <Button
                  variant="outlined"
                  size="sm"
                  icon={<Lock className="w-3.5 h-3.5" />}
                  onClick={() => addBlankStudioRow("TEACHER_MEETING")}
                >
                  Add Teacher Meeting
                </Button>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="text" onClick={() => setStudioOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant="filled"
                  disabled={busy}
                  onClick={() => void handleSaveStudioBatch()}
                >
                  {busy
                    ? "Saving…"
                    : `Save ${studioRows.filter((r) => r.selected && r.title.trim()).length} Item(s)`}
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deletingEvent)}
        danger
        busy={busy}
        title={`Remove "${deletingEvent?.title ?? ""}"?`}
        description="This item will be permanently removed from the academic calendar."
        confirmLabel="Remove"
        onConfirm={() => void handleDeleteEvent()}
        onCancel={() => setDeletingEvent(null)}
      />
    </div>
  );
}
