import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { AcademicsService } from "@/modules/academics/academics.service";

const Body = z.object({
  studyGroupId: z.string().uuid().nullable(),
  studentIds: z.array(z.string().uuid()).min(1).max(1000),
});

export async function PUT(req: NextRequest) {
  return tenantRoute("exams:manage", "write", async ({ tx, actor }) => {
    const body = Body.parse(await readJson(req));
    return AcademicsService.assignStudyGroup(tx, actor.tenantId, body, actor);
  });
}
