import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { DateSheetPlansService } from "@/modules/exams/datesheet-plans.service";
import { ApplyPlanSchema } from "../../schema";

type Ctx = { params: Promise<{ planId: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { planId } = await ctx.params;
  return tenantRoute("exams:manage", "write", async ({ tx, actor }) => {
    const body = ApplyPlanSchema.parse(await readJson(req));
    return DateSheetPlansService.applyToExamTerm(
      tx,
      actor.tenantId,
      z.string().uuid().parse(planId),
      body,
      actor
    );
  });
}
