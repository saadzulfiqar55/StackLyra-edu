import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { toMinorUnits } from "@/core/money";
import { SisService } from "@/modules/sis/sis.service";

const UpdateClassSchema = z.object({
  name: z.string().min(1).max(60).optional(),
  displayOrder: z.number().int().min(1).max(100).optional(),
  monthlyTuitionPkr: z.number().min(0).max(5_000_000).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return tenantRoute("sis:academics:manage", "write", async ({ tx, actor }) => {
    const classId = z.string().uuid().parse(id);
    const parsed = UpdateClassSchema.parse(await readJson(req));
    const updated = await SisService.updateClass(
      tx,
      actor.tenantId,
      classId,
      {
        name: parsed.name,
        displayOrder: parsed.displayOrder,
        monthlyTuitionMinor:
          parsed.monthlyTuitionPkr !== undefined
            ? toMinorUnits(parsed.monthlyTuitionPkr)
            : undefined,
      },
      actor
    );
    return { classRow: updated };
  });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return tenantRoute("sis:academics:manage", "write", ({ tx, actor }) =>
    SisService.deleteClass(tx, actor.tenantId, z.string().uuid().parse(id), actor)
  );
}
