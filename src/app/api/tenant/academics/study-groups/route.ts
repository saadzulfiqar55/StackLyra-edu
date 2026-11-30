import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { AcademicsService } from "@/modules/academics/academics.service";

const Body = z.object({ classId: z.string().uuid(), name: z.string().trim().min(1).max(40) });

export async function POST(req: NextRequest) {
  return tenantRoute("exams:manage", "write", async ({ tx, actor }) => {
    const body = Body.parse(await readJson(req));
    return { studyGroup: await AcademicsService.createStudyGroup(tx, actor.tenantId, body, actor) };
  }, 201);
}
