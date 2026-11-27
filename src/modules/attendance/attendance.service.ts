import { and, eq, inArray, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import {
  attendanceRecords,
  attendanceSessions,
  type AttendanceStatus,
} from "@/db/schema/attendance";
import { enrollments, sections } from "@/db/schema/sis";
import type { AuthenticatedTenantActor } from "@/core/auth/session";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError } from "@/core/db/http-errors";

export const AttendanceService = {
  async getSectionAttendance(
    tx: DbTransaction,
    tenantId: string,
    sectionId: string,
    attendanceDate: string
  ) {
    const [session] = await tx
      .select()
      .from(attendanceSessions)
      .where(
        and(
          eq(attendanceSessions.tenantId, tenantId),
          eq(attendanceSessions.sectionId, sectionId),
          eq(attendanceSessions.attendanceDate, attendanceDate)
        )
      )
      .limit(1);

    if (!session) {
      return { session: null, records: [] };
    }

    const records = await tx
      .select()
      .from(attendanceRecords)
      .where(
        and(
          eq(attendanceRecords.tenantId, tenantId),
          eq(attendanceRecords.sessionId, session.id)
        )
      );

    return { session, records };
  },

  async submitSectionAttendance(
    tx: DbTransaction,
    tenantId: string,
    input: {
      sectionId: string;
      attendanceDate: string;
      records: Array<{
        studentId: string;
        status: AttendanceStatus;
        remarks?: string;
      }>;
    },
    actor: AuthenticatedTenantActor
  ) {
    const [section] = await tx
      .select()
      .from(sections)
      .where(
        and(eq(sections.tenantId, tenantId), eq(sections.id, input.sectionId))
      )
      .limit(1);

    if (!section) {
      throw new DomainError("SECTION_NOT_FOUND", 404, "Section not found.");
    }

    // Every student in the roll call must be enrolled in this section of this tenant.
    const requestedIds = Array.from(new Set(input.records.map((r) => r.studentId)));
    const enrolled = await tx
      .select({ studentId: enrollments.studentId })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.tenantId, tenantId),
          eq(enrollments.sectionId, section.id),
          inArray(enrollments.studentId, requestedIds)
        )
      );
    const enrolledSet = new Set(enrolled.map((e) => e.studentId));
    const notEnrolled = requestedIds.filter((id) => !enrolledSet.has(id));
    if (notEnrolled.length > 0) {
      throw new DomainError(
        "STUDENT_NOT_IN_SECTION",
        400,
        `${notEnrolled.length} student(s) in this roll call are not enrolled in the selected section.`
      );
    }

    const sessionRes = await tx.execute<{ id: string }>(sql`
      INSERT INTO attendance_sessions (tenant_id, campus_id, section_id, attendance_date, taken_by_user_id)
      VALUES (${tenantId}, ${section.campusId}, ${section.id}, ${input.attendanceDate}, ${actor.id})
      ON CONFLICT (tenant_id, section_id, attendance_date)
      DO UPDATE SET taken_by_user_id = EXCLUDED.taken_by_user_id, updated_at = now()
      RETURNING id
    `);

    const sessionId = sessionRes.rows[0]?.id;
    if (!sessionId) {
      throw new Error("Failed to upsert attendance session.");
    }

    for (const rec of input.records) {
      await tx.execute(sql`
        INSERT INTO attendance_records (tenant_id, session_id, student_id, status, remarks, client_updated_at)
        VALUES (${tenantId}, ${sessionId}, ${rec.studentId}, ${rec.status}, ${rec.remarks?.trim() || ""}, now())
        ON CONFLICT (tenant_id, session_id, student_id)
        DO UPDATE SET
          status = EXCLUDED.status,
          remarks = EXCLUDED.remarks,
          client_updated_at = now()
      `);
    }

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "ATTENDANCE",
      action: "SUBMIT_ROLL_CALL",
      entityType: "AttendanceSession",
      entityId: sessionId,
      summary: `Marked attendance for ${input.records.length} students on ${input.attendanceDate}.`,
    });

    return {
      sessionId,
      sectionId: section.id,
      attendanceDate: input.attendanceDate,
      count: input.records.length,
    };
  },
};
