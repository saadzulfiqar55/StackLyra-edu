import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { DateSheetPlansService } from "@/modules/exams/datesheet-plans.service";
import { PlanSaveSchema } from "../schema";

type Ctx = { params: Promise<{ planId: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { planId } = await ctx.params;
  return tenantRoute("exams:results:view", "read", ({ tx, actor, tenant }) =>
    DateSheetPlansService.getPlan(tx, actor.tenantId, z.string().uuid().parse(planId), tenant)
  );
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { planId } = await ctx.params;
  return tenantRoute("exams:manage", "write", async ({ tx, actor }) => {
    const body = PlanSaveSchema.parse(await readJson(req));
    const plan = await DateSheetPlansService.savePlan(
      tx,
      actor.tenantId,
      { ...body, id: z.string().uuid().parse(planId) },
      actor
    );
    return { plan };
  });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { planId } = await ctx.params;
  return tenantRoute("exams:manage", "write", ({ tx, actor }) =>
    DateSheetPlansService.deletePlan(tx, actor.tenantId, z.string().uuid().parse(planId), actor)
  );
}
