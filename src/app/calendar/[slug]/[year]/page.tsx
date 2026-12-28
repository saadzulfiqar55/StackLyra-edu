import React from "react";
import PublicAcademicCalendarPage from "@/components/calendar/PublicAcademicCalendarPage";

export default async function SchoolAcademicCalendarYearRoute({
  params,
}: {
  params: Promise<{ slug: string; year: string }>;
}) {
  const { slug, year } = await params;
  return <PublicAcademicCalendarPage slug={slug} initialYear={decodeURIComponent(year)} />;
}
