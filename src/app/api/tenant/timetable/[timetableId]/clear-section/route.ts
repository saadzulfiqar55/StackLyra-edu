import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { TimetableService } from "@/modules/timetable/timetable.service";

type Ctx = { params: Promise<{ timetableId: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { timetableId } = await ctx.params;
  return tenantRoute("timetable:manage", "write", async ({ tx, actor }) => {
    const { sectionId } = z.object({ sectionId: z.string().uuid() }).parse(await readJson(req));
    return TimetableService.clearSection(tx, actor.tenantId, z.string().uuid().parse(timetableId), sectionId, actor);
  });
}
