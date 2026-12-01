import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantSession } from "@/core/auth/session";
import { DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { readJson } from "@/core/http/tenant-route";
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
  try {
    const actor = await requireTenantSession("attendance:view");
    const rawSectionId = req.nextUrl.searchParams.get("sectionId");
    const rawDate =
      req.nextUrl.searchParams.get("date") ||
      new Date().toISOString().slice(0, 10);

    if (!rawSectionId) {
      throw new DomainError(
        "SECTION_REQUIRED",
        400,
        "sectionId query parameter is required."
      );
    }
    const sectionId = z.string().uuid().parse(rawSectionId);
    const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(rawDate);

    const data = await withTenantDb(
      actor.tenantId,
      async (tx) => {
        assertSectionInScope(await teacherSectionScope(tx, actor.tenantId, actor), sectionId);
        return AttendanceService.getSectionAttendance(
          tx,
          actor.tenantId,
          sectionId,
          date
        );
      },
      { mode: "read", actorUserId: actor.id }
    );

    return NextResponse.json(data);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireTenantSession("attendance:mark");
    const body = await readJson(req);
    const parsed = SubmitAttendanceSchema.parse(body);

    const result = await withTenantDb(
      actor.tenantId,
      async (tx) => {
        assertSectionInScope(await teacherSectionScope(tx, actor.tenantId, actor), parsed.sectionId);
        return AttendanceService.submitSectionAttendance(tx, actor.tenantId, parsed, actor);
      },
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
