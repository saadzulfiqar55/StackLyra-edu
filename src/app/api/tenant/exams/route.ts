import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { isValidIsoDate } from "@/core/time";
import { ExamsService } from "@/modules/exams/exams.service";

const isoDate = z.string().refine(isValidIsoDate, "Use a valid calendar date.");

const Body = z
  .object({
    name: z.string().trim().min(2).max(80),
    startDate: isoDate.nullable().optional(),
    endDate: isoDate.nullable().optional(),
  })
  .refine((d) => !d.startDate || !d.endDate || d.startDate <= d.endDate, {
    message: "End date must be on or after start date.",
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
