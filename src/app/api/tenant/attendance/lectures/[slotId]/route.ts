import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { isValidIsoDate, schoolTodayIso } from "@/core/time";
import { LectureAttendanceService } from "@/modules/timetable/lecture-attendance.service";

type Ctx = { params: Promise<{ slotId: string }> };
const isoDate = z.string().refine(isValidIsoDate, "Use a valid calendar date.");

const Body = z.object({
  date: isoDate,
  records: z
    .array(z.object({ studentId: z.string().uuid(), status: z.enum(["PRESENT", "ABSENT", "LATE", "EXCUSED"]) }))
    .min(1, "There are no students in this class.")
    .max(500),
});

export async function GET(req: NextRequest, ctx: Ctx) {
  const { slotId } = await ctx.params;
  const date = req.nextUrl.searchParams.get("date") || schoolTodayIso();
  return tenantRoute("attendance:mark", "read", ({ tx, actor }) =>
    LectureAttendanceService.getLecture(tx, actor.tenantId, actor, z.string().uuid().parse(slotId), isoDate.parse(date))
  );
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { slotId } = await ctx.params;
  return tenantRoute("attendance:mark", "write", async ({ tx, actor }) =>
    LectureAttendanceService.saveLecture(tx, actor.tenantId, actor, z.string().uuid().parse(slotId), Body.parse(await readJson(req)))
  );
}
