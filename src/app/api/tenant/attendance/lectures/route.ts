import { NextRequest } from "next/server";
import { z } from "zod";
import { tenantRoute } from "@/core/http/tenant-route";
import { LectureAttendanceService } from "@/modules/timetable/lecture-attendance.service";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.");

export async function GET(req: NextRequest) {
  const date = req.nextUrl.searchParams.get("date") || new Date().toISOString().slice(0, 10);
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
