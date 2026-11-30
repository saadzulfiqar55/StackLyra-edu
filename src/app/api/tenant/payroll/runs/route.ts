import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { PayrollService } from "@/modules/payroll/payroll.service";

const Body = z.object({
  periodKey: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose a month."),
  deductAbsences: z.boolean().default(true),
  postingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.").optional(),
});

export async function GET() {
  return tenantRoute("payroll:view", "read", async ({ tx, actor }) => ({
    runs: await PayrollService.listRuns(tx, actor.tenantId),
  }));
}

export async function POST(req: NextRequest) {
  return tenantRoute(
    "payroll:manage",
    "write",
    async ({ tx, actor }) => PayrollService.createRun(tx, actor.tenantId, Body.parse(await readJson(req)), actor),
    201
  );
}
