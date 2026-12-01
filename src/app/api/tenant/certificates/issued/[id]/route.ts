import { NextRequest } from "next/server";
import { z } from "zod";
import { tenantRoute } from "@/core/http/tenant-route";
import { AdmissionsService } from "@/modules/admissions/admissions.service";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("sis:students:write", "read", async ({ tx, actor, tenant }) => {
    const s = (tenant.settings ?? {}) as { address?: string; phone?: string };
    return {
      school: { name: tenant.name, address: s.address ?? "", phone: s.phone ?? "" },
      certificate: await AdmissionsService.getIssuedCertificate(tx, actor.tenantId, z.string().uuid().parse(id)),
    };
  });
}
