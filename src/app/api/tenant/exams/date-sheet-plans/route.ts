import { NextRequest } from "next/server";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { DateSheetPlansService } from "@/modules/exams/datesheet-plans.service";
import { PlanSaveSchema } from "./schema";

export async function GET() {
  return tenantRoute("exams:manage", "read", ({ tx, actor }) =>
    DateSheetPlansService.listPlans(tx, actor.tenantId)
  );
}

export async function POST(req: NextRequest) {
  return tenantRoute(
    "exams:manage",
    "write",
    async ({ tx, actor }) => {
      const body = PlanSaveSchema.parse(await readJson(req));
      const plan = await DateSheetPlansService.savePlan(tx, actor.tenantId, body, actor);
      return { plan };
    },
    201
  );
}
