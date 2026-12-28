"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, Loader2, Megaphone, Printer } from "lucide-react";
import { Button, Card, CompactSelect, StatusChip, ThemeToggle } from "@/components/ui/m3";
import { BrandLogo } from "@/components/ui/BrandLogo";
import type { AcademicCalendarPayload } from "@/modules/calendar/calendar.service";
import CalendarDisplay, { formatCalendarDateRange } from "./CalendarDisplay";

export default function PublicAcademicCalendarPage({
  slug,
  initialYear,
}: {
  slug: string;
  initialYear?: string;
}) {
  const router = useRouter();
  const [calendar, setCalendar] = useState<AcademicCalendarPayload | null>(null);
  const [loadError, setLoadError] = useState("");
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoadError("");
    const qs = initialYear ? `?year=${encodeURIComponent(initialYear)}` : "";
    fetch(`/api/public/calendar/${encodeURIComponent(slug)}${qs}`, {
      cache: "no-store",
      signal: ctrl.signal,
    })
      .then(async (r) => {
        const body = (await r.json().catch(() => ({}))) as Partial<AcademicCalendarPayload> & {
          error?: string;
        };
        if (!r.ok || !body.school) {
          throw new Error(body.error || "Academic calendar is not available.");
        }
        const loaded = body as AcademicCalendarPayload;
        setCalendar(loaded);
        document.title = `Academic Calendar${
          loaded.activeYear ? ` ${loaded.activeYear.name}` : ""
        } — ${loaded.school.name}`;
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setLoadError((err as Error).message || "Academic calendar is not available.");
      });
    return () => ctrl.abort();
  }, [slug, initialYear, reloadTick]);

  return (
    <main className="min-h-dvh m3-expressive-canvas text-md-on-surface px-3 sm:px-6 py-6 sm:py-10">
      <style>{`
        @page {
          size: A4 portrait;
          margin: 10mm;
        }
        @media print {
          html, body {
            background: #ffffff !important;
            color: #0e1b3d !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          main {
            background: #ffffff !important;
            background-image: none !important;
            padding: 0 !important;
          }
          .public-calendar-print {
            position: static !important;
            width: 100% !important;
            max-width: none !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
          }
        }
      `}</style>

      <div className="max-w-5xl mx-auto space-y-5">
        {loadError ? (
          <Card className="max-w-lg mx-auto text-center space-y-3">
            <CalendarDays className="w-8 h-8 text-md-on-surface-variant mx-auto" />
            <h1 className="font-display text-xl font-bold">Academic Calendar Unavailable</h1>
            <p className="text-sm text-md-on-surface-variant" role="alert">
              {loadError} Please contact the school office directly.
            </p>
            <div className="pt-1">
              <Button variant="tonal" size="sm" onClick={() => setReloadTick((t) => t + 1)}>
                Try Again
              </Button>
            </div>
          </Card>
        ) : !calendar ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <Loader2 className="w-7 h-7 animate-spin text-md-primary" aria-label="Loading" />
            <p className="text-sm text-md-on-surface-variant">Loading academic calendar…</p>
          </div>
        ) : (
          <div className="print-root public-calendar-print space-y-5">
            {/* School Institutional Header */}
            <Card className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <BrandLogo
                    logoUrl={calendar.school.logoUrl}
                    alt={calendar.school.name}
                    size={54}
                    className="shrink-0 drop-shadow-xs"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="font-display text-xl sm:text-2xl font-extrabold text-md-on-surface tracking-tight">
                        {calendar.school.name}
                      </h1>
                      {calendar.activeYear && (
                        <StatusChip
                          label={`Academic Calendar ${calendar.activeYear.name}`}
                          variant="primary"
                        />
                      )}
                    </div>
                    {(calendar.school.address || calendar.school.phone) && (
                      <p className="text-xs text-md-on-surface-variant mt-0.5">
                        {[
                          calendar.school.address,
                          calendar.school.phone ? `Tel: ${calendar.school.phone}` : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center flex-wrap gap-2 no-print print:hidden">
                  {calendar.academicYears.length > 1 && (
                    <CompactSelect
                      value={calendar.activeYear?.name || ""}
                      onChange={(nextYearName) =>
                        router.push(
                          `/calendar/${encodeURIComponent(slug)}/${encodeURIComponent(nextYearName)}`
                        )
                      }
                      prefixLabel="Session"
                      variant="chip"
                      options={calendar.academicYears.map((y) => ({
                        value: y.name,
                        label: y.isCurrent ? `${y.name} (Current)` : y.name,
                      }))}
                    />
                  )}
                  <Button
                    variant="tonal"
                    size="sm"
                    icon={<Printer className="w-4 h-4" />}
                    onClick={() => window.print()}
                  >
                    Print A4 Calendar
                  </Button>
                  <ThemeToggle />
                </div>
              </div>

              {calendar.settings.publicCalendarNote && (
                <div className="rounded-xl bg-md-surface-container-low border border-md-outline-variant/60 px-3.5 py-2.5 text-xs text-md-on-surface-variant">
                  {calendar.settings.publicCalendarNote}
                </div>
              )}
            </Card>

            {/* Pinned Public Notices Board (when any PUBLIC_NOTICE items exist) */}
            {(() => {
              const notices = calendar.events.filter((ev) => ev.category === "PUBLIC_NOTICE");
              if (notices.length === 0) return null;
              return (
                <Card variant="tonal" className="space-y-2.5 break-inside-avoid">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-md-primary">
                    <Megaphone className="w-4 h-4 shrink-0" />
                    <span>Public Notices ({notices.length})</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {notices.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-xl bg-md-surface-container-lowest border border-md-outline-variant/60 p-3 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-md-on-surface">
                            {n.title}
                          </span>
                          <span className="font-mono text-[11px] text-md-on-surface-variant shrink-0">
                            {formatCalendarDateRange(n.startDate, n.endDate)}
                          </span>
                        </div>
                        {n.description && (
                          <p className="text-xs text-md-on-surface-variant leading-relaxed">
                            {n.description}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </Card>
              );
            })()}

            <CalendarDisplay
              key={calendar.activeYear?.id ?? "default"}
              events={calendar.events}
              defaultMonth={calendar.activeYear?.startDate.slice(0, 7)}
            />

            <p className="text-xs text-md-on-surface-variant text-center pt-1">
              Official Academic Calendar · {calendar.school.name}
              {calendar.activeYear ? ` (${calendar.activeYear.name})` : ""}
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
