import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";

const Body = z.object({
  onlineAdmissionEnabled: z.boolean(),
  onlineAdmissionNote: z.string().max(1000).default(""),
});

export async function GET() {
  return tenantRoute("admissions:manage", "read", async ({ tx, actor, tenant }) => {
    const p = await FeeExtrasService.getPreferences(tx, actor.tenantId);
    return { slug: tenant.slug, onlineAdmissionEnabled: p.onlineAdmissionEnabled, onlineAdmissionNote: p.onlineAdmissionNote };
  });
}

export async function PUT(req: NextRequest) {
  return tenantRoute("admissions:manage", "write", async ({ tx, actor }) => {
    const b = Body.parse(await readJson(req));
    const p = await FeeExtrasService.updatePreferences(tx, actor.tenantId, b, actor);
    return { onlineAdmissionEnabled: p.onlineAdmissionEnabled, onlineAdmissionNote: p.onlineAdmissionNote };
  });
}
