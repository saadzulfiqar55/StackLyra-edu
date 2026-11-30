import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { AcademicsService } from "@/modules/academics/academics.service";

const Body = z.object({
  classId: z.string().uuid(),
  items: z
    .array(
      z.object({
        subjectId: z.string().uuid(),
        studyGroupId: z.string().uuid().nullable(),
        teacherUserId: z.string().uuid().nullable(),
      })
    )
    .max(40),
});

export async function PUT(req: NextRequest) {
  return tenantRoute("exams:manage", "write", async ({ tx, actor }) => {
    const body = Body.parse(await readJson(req));
    return { classSubjects: await AcademicsService.setClassSubjects(tx, actor.tenantId, body, actor) };
  });
}
