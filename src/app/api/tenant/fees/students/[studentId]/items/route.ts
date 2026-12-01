import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
const pkr = z.number({ message: "Enter an amount." }).positive("Enter an amount.").max(10_000_000);
const toMinor = (n: number) => Math.round(n * 100);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose a month.");
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";

type Ctx = { params: Promise<{ studentId: string }> };
const Body = z.object({
  feeHeadId: z.string().uuid({ message: "Choose what the charge is for." }),
  amountPkr: pkr,
  startMonth: month,
  instalments: z.number().int().min(1).max(12).default(1),
  description: z.string().max(120).optional(),
});

export async function POST(req: NextRequest, ctx: Ctx) {
  const { studentId } = await ctx.params;
  return tenantRoute(
    "fees:challan:generate",
    "write",
    async ({ tx, actor }) => {
      const b = Body.parse(await readJson(req));
      return {
        items: await FeeExtrasService.addStudentItems(
          tx,
          actor.tenantId,
          { studentId: z.string().uuid().parse(studentId), feeHeadId: b.feeHeadId, totalMinor: toMinor(b.amountPkr), startMonth: b.startMonth, instalments: b.instalments, description: b.description },
          actor
        ),
      };
    },
    201
  );
}
