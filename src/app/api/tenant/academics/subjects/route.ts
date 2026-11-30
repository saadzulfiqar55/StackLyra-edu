import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { AcademicsService } from "@/modules/academics/academics.service";

const Body = z.object({ names: z.array(z.string().trim().min(1).max(60)).min(1).max(60) });

export async function POST(req: NextRequest) {
  return tenantRoute("exams:manage", "write", async ({ tx, actor }) => {
    const body = Body.parse(await readJson(req));
    return AcademicsService.createSubjects(tx, actor.tenantId, body.names, actor);
  }, 201);
}
