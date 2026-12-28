import { pgTable, uuid, text, boolean, date, timestamp, index } from "drizzle-orm/pg-core";
import { tenants } from "./platform";
import { users } from "./tenant";
import { academicYears } from "./sis";

export type CalendarEventCategory =
  | "NATIONAL_HOLIDAY"
  | "FESTIVAL"
  | "VACATION"
  | "SCHOOL_EVENT"
  | "PTM"
  | "EXAM_NOTE"
  | "PUBLIC_NOTICE"
  | "TEACHER_MEETING"
  | "INTERNAL_EVENT";

export const STRICTLY_INTERNAL_CALENDAR_CATEGORIES: ReadonlySet<CalendarEventCategory> =
  new Set<CalendarEventCategory>(["TEACHER_MEETING", "INTERNAL_EVENT"]);

export const academicCalendarEvents = pgTable(
  "academic_calendar_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    academicYearId: uuid("academic_year_id").references(() => academicYears.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    category: text("category").$type<CalendarEventCategory>().notNull(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    isDayOff: boolean("is_day_off").notNull().default(true),
    description: text("description").notNull().default(""),
    isPublic: boolean("is_public").notNull().default(true),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("academic_calendar_events_tenant_dates_idx").on(t.tenantId, t.startDate, t.endDate),
    index("academic_calendar_events_tenant_year_idx").on(t.tenantId, t.academicYearId),
  ]
);
