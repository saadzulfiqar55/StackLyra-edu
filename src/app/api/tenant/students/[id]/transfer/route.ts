import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { isValidIsoDate } from "@/core/time";
import { SisService } from "@/modules/sis/sis.service";

const TransferSchema = z.object({
  status: z.enum(["TRANSFERRED", "GRADUATED", "WITHDRAWN"]),
  leavingDate: z
    .string()
    .refine(isValidIsoDate, "Use valid YYYY-MM-DD calendar date")
    .optional(),
  leavingReason: z.string().max(240).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return tenantRoute("sis:students:transfer", "write", async ({ tx, actor }) => {
    const studentId = z.string().uuid().parse(id);
    const parsed = TransferSchema.parse(await readJson(req));
    const updated = await SisService.transferOrWithdrawStudent(
      tx,
      actor.tenantId,
      studentId,
      parsed,
      actor
    );
    return { student: updated };
  });
}
