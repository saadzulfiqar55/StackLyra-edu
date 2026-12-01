import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { TimetableService } from "@/modules/timetable/timetable.service";
import { TimetablePatch } from "../schema";

type Ctx = { params: Promise<{ timetableId: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { timetableId } = await ctx.params;
  return tenantRoute("timetable:view", "read", async ({ tx, actor, tenant }) => {
    const settings = (tenant.settings ?? {}) as { address?: string; phone?: string };
    return {
      school: { name: tenant.name, address: settings.address ?? "", phone: settings.phone ?? "" },
      ...(await TimetableService.getTimetable(tx, actor.tenantId, z.string().uuid().parse(timetableId))),
    };
  });
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { timetableId } = await ctx.params;
  return tenantRoute("timetable:manage", "write", async ({ tx, actor }) =>
    TimetableService.updateTimetable(
      tx,
      actor.tenantId,
      z.string().uuid().parse(timetableId),
      TimetablePatch.parse(await readJson(req)),
      actor
    )
  );
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { timetableId } = await ctx.params;
  return tenantRoute("timetable:manage", "write", ({ tx, actor }) =>
    TimetableService.deleteTimetable(tx, actor.tenantId, z.string().uuid().parse(timetableId), actor)
  );
}
