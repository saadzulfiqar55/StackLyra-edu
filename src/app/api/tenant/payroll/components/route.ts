import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { StaffService } from "@/modules/payroll/staff.service";

const Body = z.object({
  components: z
    .array(z.object({ name: z.string().trim().min(2).max(60), kind: z.enum(["EARNING", "DEDUCTION"]) }))
    .min(1)
    .max(30),
});

export async function POST(req: NextRequest) {
  return tenantRoute(
    "payroll:manage",
    "write",
    async ({ tx, actor }) =>
      StaffService.createComponents(tx, actor.tenantId, Body.parse(await readJson(req)).components, actor),
    201
  );
}
