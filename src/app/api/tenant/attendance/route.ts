import { NextRequest } from "next/server";
import { z } from "zod";
import { DomainError } from "@/core/db/http-errors";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { schoolTodayIso } from "@/core/time";
import { AttendanceService } from "@/modules/attendance/attendance.service";
import { assertSectionInScope, teacherSectionScope } from "@/modules/timetable/teacher-scope";

const SubmitAttendanceSchema = z.object({
  sectionId: z.string().uuid(),
  attendanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  records: z
    .array(
      z.object({
        studentId: z.string().uuid(),
        status: z.enum(["PRESENT", "ABSENT", "LATE", "EXCUSED"]),
        remarks: z.string().max(120).optional(),
      })
    )
    .min(1)
    .max(500),
});

export async function GET(req: NextRequest) {
  return tenantRoute("attendance:view", "read", async ({ tx, actor }) => {
    const rawSectionId = req.nextUrl.searchParams.get("sectionId");
    const rawDate = req.nextUrl.searchParams.get("date") || schoolTodayIso();

    if (!rawSectionId) {
      throw new DomainError(
        "SECTION_REQUIRED",
        400,
        "sectionId query parameter is required."
      );
    }
    const sectionId = z.string().uuid().parse(rawSectionId);
    const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(rawDate);

    assertSectionInScope(await teacherSectionScope(tx, actor.tenantId, actor), sectionId);
    return AttendanceService.getSectionAttendance(tx, actor.tenantId, sectionId, date);
  });
}

export async function POST(req: NextRequest) {
  return tenantRoute(
    "attendance:mark",
    "write",
    async ({ tx, actor }) => {
      const parsed = SubmitAttendanceSchema.parse(await readJson(req));
      assertSectionInScope(await teacherSectionScope(tx, actor.tenantId, actor), parsed.sectionId);
      return AttendanceService.submitSectionAttendance(tx, actor.tenantId, parsed, actor);
    },
    201
  );
}
