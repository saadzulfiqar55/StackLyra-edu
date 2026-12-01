import { pgTable, uuid, text, integer, boolean, date, smallint, timestamp } from "drizzle-orm/pg-core";
import { tenants } from "./platform";
import { users } from "./tenant";
import { sections, students, studyGroups } from "./sis";
import { subjects } from "./academics";

// Tables from migration 0006_timetable.sql. Unique/partial indexes (the clash
// guards), CHECK constraints and RLS policies live in that SQL file.
// Days use ISO numbering: 1 = Monday ... 7 = Sunday.

export type TimetablePeriodKind = "PERIOD" | "BREAK";
export type LectureAttendanceStatus = "PRESENT" | "ABSENT" | "LATE" | "EXCUSED";

export const timetables = pgTable("timetables", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  workingDays: smallint("working_days").array().notNull(),
  effectiveFrom: date("effective_from"),
  isActive: boolean("is_active").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const timetablePeriods = pgTable("timetable_periods", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  timetableId: uuid("timetable_id").notNull().references(() => timetables.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  kind: text("kind").$type<TimetablePeriodKind>().notNull().default("PERIOD"),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  days: smallint("days").array().notNull(),
  sortOrder: integer("sort_order").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const timetableSlots = pgTable("timetable_slots", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  timetableId: uuid("timetable_id").notNull().references(() => timetables.id, { onDelete: "cascade" }),
  periodId: uuid("period_id").notNull().references(() => timetablePeriods.id, { onDelete: "cascade" }),
  dayOfWeek: smallint("day_of_week").notNull(),
  sectionId: uuid("section_id").notNull().references(() => sections.id, { onDelete: "cascade" }),
  studyGroupId: uuid("study_group_id").references(() => studyGroups.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "restrict" }),
  teacherUserId: uuid("teacher_user_id").references(() => users.id, { onDelete: "set null" }),
  room: text("room").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const lectureAttendanceSessions = pgTable("lecture_attendance_sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  attendanceDate: date("attendance_date").notNull(),
  sectionId: uuid("section_id").notNull().references(() => sections.id, { onDelete: "cascade" }),
  studyGroupId: uuid("study_group_id").references(() => studyGroups.id, { onDelete: "set null" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "restrict" }),
  periodId: uuid("period_id").references(() => timetablePeriods.id, { onDelete: "set null" }),
  periodLabel: text("period_label").notNull().default(""),
  startTime: text("start_time").notNull().default(""),
  teacherUserId: uuid("teacher_user_id").references(() => users.id, { onDelete: "set null" }),
  takenByUserId: uuid("taken_by_user_id").references(() => users.id, { onDelete: "set null" }),
  submittedAt: timestamp("submitted_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const lectureAttendanceRecords = pgTable("lecture_attendance_records", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  sessionId: uuid("session_id").notNull().references(() => lectureAttendanceSessions.id, { onDelete: "cascade" }),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  status: text("status").$type<LectureAttendanceStatus>().notNull().default("PRESENT"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
