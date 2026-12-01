import { NextRequest } from "next/server";
import { z } from "zod";
import { tenantRoute } from "@/core/http/tenant-route";
import { LectureAttendanceService } from "@/modules/timetable/lecture-attendance.service";

const Query = z
  .object({
    sectionId: z.string().uuid({ message: "Choose a section." }),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid start date."),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid end date."),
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
