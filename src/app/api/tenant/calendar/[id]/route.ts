import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { isValidIsoDate } from "@/core/time";
import { CalendarService } from "@/modules/calendar/calendar.service";

type Ctx = { params: Promise<{ id: string }> };

const isoDate = z.string().refine(isValidIsoDate, "Use a valid YYYY-MM-DD calendar date.");

const PatchSchema = z.object({
  title: z.string().trim().min(2).max(120).optional(),
  category: z
    .enum([
      "NATIONAL_HOLIDAY",
      "FESTIVAL",
      "VACATION",
      "SCHOOL_EVENT",
      "PTM",
      "EXAM_NOTE",
      "PUBLIC_NOTICE",
      "TEACHER_MEETING",
      "INTERNAL_EVENT",
    ])
    .optional(),
  startDate: isoDate.optional(),
  endDate: isoDate.optional(),
  isDayOff: z.boolean().optional(),
  description: z.string().trim().max(500).optional(),
  isPublic: z.boolean().optional(),
});

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("sis:academics:manage", "write", async ({ tx, actor }) => {
    const parsed = PatchSchema.parse(await readJson(req));
    const event = await CalendarService.updateEvent(
      tx,
      actor.tenantId,
      z.string().uuid().parse(id),
      parsed,
      actor
    );
    return { event };
  });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("sis:academics:manage", "write", async ({ tx, actor }) => {
    return CalendarService.deleteEvent(
      tx,
      actor.tenantId,
      z.string().uuid().parse(id),
      actor
    );
  });
}
