import { NextRequest } from "next/server";
import { z } from "zod";
import { hasTenantPermission } from "@/core/auth/permissions";
import { tenantRoute } from "@/core/http/tenant-route";
import { isValidBillingMonth, isValidIsoDate } from "@/core/time";
import { DomainError } from "@/core/db/http-errors";
import {
  AttendanceService,
  type AttendanceReportPeriod,
} from "@/modules/attendance/attendance.service";
import { assertSectionInScope, teacherSectionScope } from "@/modules/timetable/teacher-scope";

const PeriodSchema = z.enum(["DAILY", "WEEKLY", "MONTHLY"]).default("DAILY");

export async function GET(req: NextRequest) {
  return tenantRoute("attendance:view", "read", async ({ tx, actor, tenant }) => {
    const sp = req.nextUrl.searchParams;
    const period = PeriodSchema.parse(
      (sp.get("period") || "DAILY").toUpperCase()
    ) as AttendanceReportPeriod;
    const rawDate = sp.get("date")?.trim() || undefined;
    const rawMonth = sp.get("month")?.trim() || undefined;
    const rawSectionId = sp.get("sectionId")?.trim() || "";

    if (rawDate && !isValidIsoDate(rawDate)) {
      throw new DomainError("INVALID_DATE", 400, "date must be a valid YYYY-MM-DD calendar date.");
    }
    if (rawMonth && !isValidBillingMonth(rawMonth)) {
      throw new DomainError("INVALID_MONTH", 400, "month must be a valid YYYY-MM value.");
    }
    const sectionId =
      rawSectionId && rawSectionId !== "ALL"
        ? z.string().uuid().parse(rawSectionId)
        : null;

    const scope = await teacherSectionScope(tx, actor.tenantId, actor);
    if (sectionId) {
      assertSectionInScope(scope, sectionId);
    }
    return AttendanceService.getAttendanceReport(tx, tenant, {
      period,
      date: rawDate,
      month: rawMonth,
      sectionId,
      sectionScope: scope,
      includeSensitive: hasTenantPermission(actor.role, "sis:students:write"),
    });
  });
}
