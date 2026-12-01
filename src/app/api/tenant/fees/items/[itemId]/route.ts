import { NextRequest } from "next/server";
import { z } from "zod";
import { tenantRoute } from "@/core/http/tenant-route";
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";

type Ctx = { params: Promise<{ itemId: string }> };

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { itemId } = await ctx.params;
  return tenantRoute("fees:challan:generate", "write", ({ tx, actor }) => FeeExtrasService.deleteStudentItem(tx, actor.tenantId, z.string().uuid().parse(itemId)));
}
