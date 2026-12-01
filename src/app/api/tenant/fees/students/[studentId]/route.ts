import { NextRequest } from "next/server";
import { z } from "zod";
import { tenantRoute } from "@/core/http/tenant-route";
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";

type Ctx = { params: Promise<{ studentId: string }> };

/** A student's scheduled charges, unused advance and security deposit held. */
export async function GET(_req: NextRequest, ctx: Ctx) {
  const { studentId } = await ctx.params;
  return tenantRoute("fees:challan:view", "read", async ({ tx, actor }) => {
    const id = z.string().uuid().parse(studentId);
    return {
      items: await FeeExtrasService.listStudentItems(tx, actor.tenantId, id),
      wallet: await FeeExtrasService.walletSummary(tx, actor.tenantId, id),
    };
  });
}
