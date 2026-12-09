import { NextRequest } from "next/server";
import { z } from "zod";
import { tenantRoute } from "@/core/http/tenant-route";
import { FeesService } from "@/modules/fees/fees.service";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return tenantRoute("fees:structure:manage", "write", ({ tx, actor }) =>
    FeesService.deleteClassFeeStructure(tx, actor.tenantId, z.string().uuid().parse(id), actor)
  );
}
