import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { isValidIsoDate } from "@/core/time";
import { CalendarService } from "@/modules/calendar/calendar.service";

const isoDate = z.string().refine(isValidIsoDate, "Use a valid YYYY-MM-DD calendar date.");

const CategoryEnum = z.enum([
  "NATIONAL_HOLIDAY",
  "FESTIVAL",
  "VACATION",
  "SCHOOL_EVENT",
  "PTM",
  "EXAM_NOTE",
  "PUBLIC_NOTICE",
  "TEACHER_MEETING",
  "INTERNAL_EVENT",
]);

const EventItemBaseSchema = z.object({
  title: z.string().trim().min(2, "Enter a title.").max(120),
  category: CategoryEnum,
  startDate: isoDate,
  endDate: isoDate,
  isDayOff: z.boolean().optional(),
  description: z.string().trim().max(500).optional(),
  isPublic: z.boolean().optional(),
});

const EventItemSchema = EventItemBaseSchema.refine(
  (d) => d.endDate >= d.startDate,
  { message: "End date must be on or after start date.", path: ["endDate"] }
);

const CreateEventSchema = EventItemBaseSchema.extend({
  action: z.literal("CREATE_EVENT").optional(),
  academicYearId: z.string().uuid().nullable().optional(),
}).refine((d) => d.endDate >= d.startDate, {
  message: "End date must be on or after start date.",
  path: ["endDate"],
});

const BatchCreateSchema = z.object({
  action: z.literal("BATCH_CREATE"),
  academicYearId: z.string().uuid().nullable().optional(),
  items: z.array(EventItemSchema).min(1).max(60),
});

const SeedHolidaysSchema = z.object({
  action: z.literal("SEED_PAKISTAN_HOLIDAYS"),
  academicYearId: z.string().uuid().nullable().optional(),
});

const UpdateSettingsSchema = z.object({
  action: z.literal("UPDATE_SETTINGS"),
  publicCalendarEnabled: z.boolean().optional(),
  publicCalendarNote: z.string().trim().max(400).optional(),
});

const PostBodySchema = z.union([
  SeedHolidaysSchema,
  UpdateSettingsSchema,
  BatchCreateSchema,
  CreateEventSchema,
]);

export async function GET(req: NextRequest) {
  return tenantRoute("sis:students:view", "read", async ({ tx, tenant }) => {
    const academicYearId = req.nextUrl.searchParams.get("academicYearId")?.trim() || null;
    const yearName = req.nextUrl.searchParams.get("year")?.trim() || null;
    return CalendarService.getCalendar(tx, tenant, {
      academicYearId: academicYearId ? z.string().uuid().parse(academicYearId) : null,
      yearName,
      publicOnly: false,
    });
  });
}

export async function POST(req: NextRequest) {
  return tenantRoute(
    "sis:academics:manage",
    "write",
    async ({ tx, actor }) => {
      const parsed = PostBodySchema.parse(await readJson(req, 128 * 1024));
      if (parsed.action === "SEED_PAKISTAN_HOLIDAYS") {
        return CalendarService.seedPakistanHolidays(
          tx,
          actor.tenantId,
          parsed.academicYearId,
          actor
        );
      }
      if (parsed.action === "UPDATE_SETTINGS") {
        return CalendarService.updatePublicSettings(
          tx,
          actor.tenantId,
          {
            publicCalendarEnabled: parsed.publicCalendarEnabled,
            publicCalendarNote: parsed.publicCalendarNote,
          },
          actor
        );
      }
      if (parsed.action === "BATCH_CREATE") {
        return CalendarService.batchCreateEvents(
          tx,
          actor.tenantId,
          {
            academicYearId: parsed.academicYearId,
            items: parsed.items,
          },
          actor
        );
      }
      const event = await CalendarService.createEvent(tx, actor.tenantId, parsed, actor);
      return { event };
    },
    201
  );
}
