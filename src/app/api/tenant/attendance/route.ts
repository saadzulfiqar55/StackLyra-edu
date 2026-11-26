import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantSession } from "@/core/auth/session";
import { DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { AttendanceService } from "@/modules/attendance/attendance.service";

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
    .min(1),
});

export async function GET(req: NextRequest) {
  try {
    const actor = await requireTenantSession("attendance:view");
    const sectionId = req.nextUrl.searchParams.get("sectionId");
    const date =
      req.nextUrl.searchParams.get("date") ||
      new Date().toISOString().slice(0, 10);

    if (!sectionId) {
      throw new DomainError(
        "SECTION_REQUIRED",
        400,
        "sectionId query parameter is required."
      );
    }

    const data = await withTenantDb(
      actor.tenantId,
      (tx) =>
        AttendanceService.getSectionAttendance(
          tx,
          actor.tenantId,
          sectionId,
          date
        ),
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
    const body = await req.json();
    const parsed = SubmitAttendanceSchema.parse(body);

    const result = await withTenantDb(
      actor.tenantId,
      (tx) =>
        AttendanceService.submitSectionAttendance(
          tx,
          actor.tenantId,
          parsed,
          actor
        ),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
