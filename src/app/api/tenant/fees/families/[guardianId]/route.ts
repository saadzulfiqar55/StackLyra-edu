import { NextRequest } from "next/server";
import { z } from "zod";
import { tenantRoute } from "@/core/http/tenant-route";
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";

type Ctx = { params: Promise<{ guardianId: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { guardianId } = await ctx.params;
  return tenantRoute("fees:challan:view", "read", async ({ tx, actor, tenant }) => {
    const s = (tenant.settings ?? {}) as { address?: string; phone?: string };
    return {
      school: { name: tenant.name, address: s.address ?? "", phone: s.phone ?? "" },
      ...(await FeeExtrasService.familyDetail(tx, actor.tenantId, z.string().uuid().parse(guardianId))),
    };
  });
}
