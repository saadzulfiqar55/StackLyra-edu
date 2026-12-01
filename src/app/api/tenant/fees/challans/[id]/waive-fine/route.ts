import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("fees:discount:manage", "write", async ({ tx, actor }) => {
    const { reason } = z.object({ reason: z.string().max(200).default("") }).parse(await readJson(req));
    return FeeExtrasService.waiveLateFine(tx, actor.tenantId, z.string().uuid().parse(id), reason, actor);
  });
}
