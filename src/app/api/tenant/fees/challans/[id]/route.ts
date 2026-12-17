import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { isValidIsoDate } from "@/core/time";
import { FeesService } from "@/modules/fees/fees.service";

const PatchChallanSchema = z.object({
  dueDate: z.string().refine(isValidIsoDate, "Due date must be a valid calendar date."),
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
  const reason = (req.nextUrl.searchParams.get("reason") || "Voided from Fee Center").slice(0, 200);
  return tenantRoute("fees:challan:generate", "write", ({ tx, actor }) =>
    FeesService.voidAndDeleteChallan(tx, actor.tenantId, z.string().uuid().parse(id), reason, actor)
  );
}
