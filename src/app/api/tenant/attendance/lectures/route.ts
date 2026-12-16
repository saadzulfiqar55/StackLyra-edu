import { NextRequest } from "next/server";
import { z } from "zod";
import { tenantRoute } from "@/core/http/tenant-route";
import { isValidIsoDate, schoolTodayIso } from "@/core/time";
import { LectureAttendanceService } from "@/modules/timetable/lecture-attendance.service";

const isoDate = z.string().refine(isValidIsoDate, "Use a valid calendar date.");

export async function GET(req: NextRequest) {
  const date = req.nextUrl.searchParams.get("date") || schoolTodayIso();
  const sectionId = req.nextUrl.searchParams.get("sectionId");
  return tenantRoute("attendance:view", "read", ({ tx, actor }) =>
    LectureAttendanceService.listLectures(
      tx,
      actor.tenantId,
      actor,
      isoDate.parse(date),
      sectionId ? z.string().uuid().parse(sectionId) : null
    )
  );
}
