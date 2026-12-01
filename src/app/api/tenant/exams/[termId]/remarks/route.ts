import { NextRequest } from "next/server";
import { z } from "zod";
import { hasTenantPermission } from "@/core/auth/permissions";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { ExamsService } from "@/modules/exams/exams.service";
import { teacherSectionScope } from "@/modules/timetable/teacher-scope";

const Body = z.object({
  studentId: z.string().uuid(),
  teacherRemarks: z.string().max(400).default(""),
  principalRemarks: z.string().max(400).optional(),
});
type Ctx = { params: Promise<{ termId: string }> };

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { termId } = await ctx.params;
  return tenantRoute("exams:marks:enter", "write", async ({ tx, actor }) => {
    const body = Body.parse(await readJson(req));
    return ExamsService.saveResultRemarks(tx, actor.tenantId, z.string().uuid().parse(termId), {
      studentId: body.studentId,
      teacherRemarks: body.teacherRemarks,
      // Only exam managers (principal / owner) may write the principal's remarks.
      principalRemarks: hasTenantPermission(actor.role, "exams:manage") ? body.principalRemarks : undefined,
    }, actor, await teacherSectionScope(tx, actor.tenantId, actor));
  });
}
