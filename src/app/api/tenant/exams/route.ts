import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { ExamsService } from "@/modules/exams/exams.service";

const Body = z.object({
  name: z.string().trim().min(2).max(80),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.").nullable().optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.").nullable().optional(),
});

export async function GET() {
  return tenantRoute("exams:results:view", "read", ({ tx, actor }) =>
    ExamsService.listTerms(tx, actor.tenantId)
  );
}

export async function POST(req: NextRequest) {
  return tenantRoute("exams:manage", "write", async ({ tx, actor }) => {
    const body = Body.parse(await readJson(req));
    return { term: await ExamsService.createTerm(tx, actor.tenantId, body, actor) };
  }, 201);
}
