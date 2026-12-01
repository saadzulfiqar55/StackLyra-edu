import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { TimetableService } from "@/modules/timetable/timetable.service";
import { SlotBody } from "../../schema";

type Ctx = { params: Promise<{ timetableId: string }> };

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { timetableId } = await ctx.params;
  return tenantRoute("timetable:manage", "write", async ({ tx, actor }) =>
    TimetableService.setSlot(tx, actor.tenantId, z.string().uuid().parse(timetableId), SlotBody.parse(await readJson(req)), actor)
  );
}
