import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { isValidIsoDate, schoolTodayIso } from "@/core/time";
import { StaffService } from "@/modules/payroll/staff.service";

const DateParam = z.string().refine(isValidIsoDate, "Use a valid calendar date.");
const Body = z.object({
  date: DateParam,
  entries: z
    .array(
      z.object({
        staffId: z.string().uuid(),
        status: z.enum(["PRESENT", "ABSENT", "LATE", "HALF_DAY", "LEAVE"]).nullable(),
        remarks: z.string().trim().max(200).optional(),
      })
    )
    .max(1000),
});

export async function GET(req: NextRequest) {
  const date = DateParam.safeParse(req.nextUrl.searchParams.get("date"));
  const month = req.nextUrl.searchParams.get("month");
  const summary = req.nextUrl.searchParams.get("summary") === "1";
  return tenantRoute("staff:view", "read", async ({ tx, actor }) => {
    if (month) {
      const key = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use a valid month.").parse(month);
      if (summary) {
        return StaffService.getAttendanceMonthSummary(tx, actor.tenantId, key);
      }
      return { month: key, records: await StaffService.getAttendanceMonth(tx, actor.tenantId, key) };
    }
    return StaffService.getAttendanceDay(tx, actor.tenantId, date.success ? date.data : schoolTodayIso());
  });
}

export async function PUT(req: NextRequest) {
  return tenantRoute("staff:attendance:mark", "write", async ({ tx, actor }) => {
    const body = Body.parse(await readJson(req));
    return StaffService.saveAttendance(tx, actor.tenantId, body.date, body.entries, actor);
  });
}
