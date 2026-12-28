import React from "react";
import PublicAcademicCalendarPage from "@/components/calendar/PublicAcademicCalendarPage";

export default async function SchoolAcademicCalendarYearRoute({
  params,
}: {
  params: Promise<{ slug: string; year: string }>;
}) {
  const { slug, year } = await params;
  let decodedYear = year;
  try {
    decodedYear = decodeURIComponent(year);
  } catch {
    decodedYear = year;
  }
  return <PublicAcademicCalendarPage slug={slug} initialYear={decodedYear.slice(0, 60)} />;
}
