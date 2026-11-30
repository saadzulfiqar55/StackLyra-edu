import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { StaffService } from "@/modules/payroll/staff.service";

const Body = z.object({
  basicMinor: z.number().int("Amounts must be whole paisa.").min(0).max(100_000_000_000),
  paymentMode: z.enum(["CASH", "BANK_TRANSFER"]),
  bankName: z.string().trim().max(80).default(""),
  bankAccount: z.string().trim().max(40).default(""),
  items: z.array(z.object({ componentId: z.string().uuid(), amountMinor: z.number().int("Amounts must be whole paisa.").min(0).max(100_000_000_000) })).max(40),
});
type Ctx = { params: Promise<{ staffId: string }> };

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { staffId } = await ctx.params;
  return tenantRoute("payroll:manage", "write", async ({ tx, actor }) =>
    StaffService.setSalary(tx, actor.tenantId, z.string().uuid().parse(staffId), Body.parse(await readJson(req)), actor)
  );
}
