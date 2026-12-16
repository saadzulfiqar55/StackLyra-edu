import { NextRequest } from "next/server";
import { z } from "zod";
import { tenantRoute } from "@/core/http/tenant-route";
import { isValidIsoDate } from "@/core/time";
import { LectureAttendanceService } from "@/modules/timetable/lecture-attendance.service";

const Query = z
  .object({
    sectionId: z.string().uuid({ message: "Choose a section." }),
    from: z.string().refine(isValidIsoDate, "Use a valid start date."),
    to: z.string().refine(isValidIsoDate, "Use a valid end date."),
  })
  .refine((q) => q.from <= q.to, { message: "The start date must be before the end date." });

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  return tenantRoute("attendance:view", "read", ({ tx, actor }) =>
    LectureAttendanceService.subjectReport(
      tx,
      actor.tenantId,
      actor,
      Query.parse({ sectionId: p.get("sectionId"), from: p.get("from"), to: p.get("to") })
    )
  );
}
