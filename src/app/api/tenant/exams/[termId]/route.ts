import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { isValidIsoDate } from "@/core/time";
import { ExamsService } from "@/modules/exams/exams.service";

const isoDate = z.string().refine(isValidIsoDate, "Use a valid calendar date.");

const Body = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    startDate: isoDate.nullable().optional(),
    endDate: isoDate.nullable().optional(),
    status: z.enum(["DRAFT", "PUBLISHED"]).optional(),
    marksLocked: z.boolean().optional(),
  })
  .refine((d) => !d.startDate || !d.endDate || d.startDate <= d.endDate, {
    message: "End date must be on or after start date.",
  });
type Ctx = { params: Promise<{ termId: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { termId } = await ctx.params;
  return tenantRoute("exams:manage", "write", async ({ tx, actor }) => {
    const body = Body.parse(await readJson(req));
    return { term: await ExamsService.updateTerm(tx, actor.tenantId, z.string().uuid().parse(termId), body, actor) };
  });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { termId } = await ctx.params;
  return tenantRoute("exams:manage", "write", ({ tx, actor }) =>
    ExamsService.deleteTerm(tx, actor.tenantId, z.string().uuid().parse(termId), actor)
  );
}
