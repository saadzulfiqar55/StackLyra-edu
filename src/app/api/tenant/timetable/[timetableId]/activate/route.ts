import { NextRequest } from "next/server";
import { z } from "zod";
import { tenantRoute } from "@/core/http/tenant-route";
import { TimetableService } from "@/modules/timetable/timetable.service";

type Ctx = { params: Promise<{ timetableId: string }> };

export async function POST(_req: NextRequest, ctx: Ctx) {
  const { timetableId } = await ctx.params;
  return tenantRoute("timetable:manage", "write", ({ tx, actor }) =>
    TimetableService.activateTimetable(tx, actor.tenantId, z.string().uuid().parse(timetableId), actor)
  );
}
