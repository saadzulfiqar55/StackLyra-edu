import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { isValidIsoDate } from "@/core/time";
import { AdmissionsService } from "@/modules/admissions/admissions.service";

const isoDate = z.string().refine(isValidIsoDate, "Use a valid calendar date.");

type Ctx = { params: Promise<{ id: string }> };
const Body = z.object({
  note: z.string().trim().min(2, "Write what happened.").max(1000),
  nextFollowUp: isoDate.nullable().optional().or(z.literal("")),
  status: z.enum(["NEW", "FOLLOW_UP", "VISITED", "TEST", "CLOSED"]).optional(),
});

export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("admissions:manage", "write", async ({ tx, actor }) => {
    const b = Body.parse(await readJson(req));
    return AdmissionsService.addFollowUp(tx, actor.tenantId, z.string().uuid().parse(id), { ...b, nextFollowUp: b.nextFollowUp === undefined ? undefined : b.nextFollowUp || null }, actor);
  });
}
