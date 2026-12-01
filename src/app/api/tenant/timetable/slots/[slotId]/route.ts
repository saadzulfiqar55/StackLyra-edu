import { NextRequest } from "next/server";
import { z } from "zod";
import { tenantRoute } from "@/core/http/tenant-route";
import { TimetableService } from "@/modules/timetable/timetable.service";

type Ctx = { params: Promise<{ slotId: string }> };

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { slotId } = await ctx.params;
  return tenantRoute("timetable:manage", "write", ({ tx, actor }) =>
    TimetableService.deleteSlot(tx, actor.tenantId, z.string().uuid().parse(slotId))
  );
}
