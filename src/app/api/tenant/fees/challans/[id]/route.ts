import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { FeesService } from "@/modules/fees/fees.service";

const PatchChallanSchema = z.object({
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return tenantRoute("fees:challan:generate", "write", async ({ tx, actor }) => {
    const challanId = z.string().uuid().parse(id);
    const parsed = PatchChallanSchema.parse(await readJson(req));
    const challan = await FeesService.updateChallanDueDate(
      tx,
      actor.tenantId,
      challanId,
      parsed.dueDate,
      actor
    );
    return { challan };
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const reason = req.nextUrl.searchParams.get("reason") || "Voided from Fee Center";
  return tenantRoute("fees:challan:generate", "write", ({ tx, actor }) =>
    FeesService.voidAndDeleteChallan(tx, actor.tenantId, z.string().uuid().parse(id), reason, actor)
  );
}
