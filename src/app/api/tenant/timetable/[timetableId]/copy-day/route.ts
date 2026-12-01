import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { TimetableService } from "@/modules/timetable/timetable.service";
import { CopyDayBody } from "../../schema";

type Ctx = { params: Promise<{ timetableId: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { timetableId } = await ctx.params;
  return tenantRoute("timetable:manage", "write", async ({ tx, actor }) =>
    TimetableService.copyDay(tx, actor.tenantId, z.string().uuid().parse(timetableId), CopyDayBody.parse(await readJson(req)), actor)
  );
}
