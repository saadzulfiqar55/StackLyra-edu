import React from "react";
import PublicAcademicCalendarPage from "@/components/calendar/PublicAcademicCalendarPage";

export default async function SchoolAcademicCalendarRoute({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <PublicAcademicCalendarPage slug={slug} />;
}
