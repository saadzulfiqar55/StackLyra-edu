import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  date,
  jsonb,
  numeric,
  timestamp,
} from "drizzle-orm/pg-core";
import { tenants } from "./platform";
import { users } from "./tenant";
import { academicYears, classes, students, studyGroups } from "./sis";
import type { DateSheetConfig, DateSheetMode, ScheduledRow } from "@/modules/exams/datesheet-scheduler";

// Tables from migration 0004_academics_exams.sql. Unique/functional indexes,
// CHECK constraints and RLS policies live in that SQL file.

export type ExamTermStatus = "DRAFT" | "PUBLISHED";

export const subjects = pgTable("subjects", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  code: text("code").notNull().default(""),
  displayOrder: integer("display_order").notNull().default(1),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const classSubjects = pgTable("class_subjects", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  classId: uuid("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "restrict" }),
  studyGroupId: uuid("study_group_id").references(() => studyGroups.id, { onDelete: "cascade" }),
  teacherUserId: uuid("teacher_user_id").references(() => users.id, { onDelete: "set null" }),
  displayOrder: integer("display_order").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const examTerms = pgTable("exam_terms", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  academicYearId: uuid("academic_year_id").notNull().references(() => academicYears.id, { onDelete: "restrict" }),
  name: text("name").notNull(),
  startDate: date("start_date"),
  endDate: date("end_date"),
  status: text("status").$type<ExamTermStatus>().notNull().default("DRAFT"),
  marksLocked: boolean("marks_locked").notNull().default(false),
  displayOrder: integer("display_order").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const examPapers = pgTable("exam_papers", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  termId: uuid("term_id").notNull().references(() => examTerms.id, { onDelete: "cascade" }),
  classId: uuid("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "restrict" }),
  studyGroupId: uuid("study_group_id").references(() => studyGroups.id, { onDelete: "cascade" }),
  /** numeric(6,2): returned as a string by node-postgres; convert with Number(). */
  totalMarks: numeric("total_marks", { precision: 6, scale: 2 }).notNull(),
  passMarks: numeric("pass_marks", { precision: 6, scale: 2 }).notNull(),
  examDate: date("exam_date"),
  startTime: text("start_time"),
  endTime: text("end_time"),
  teacherUserId: uuid("teacher_user_id").references(() => users.id, { onDelete: "set null" }),
  syllabus: text("syllabus").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const examMarks = pgTable("exam_marks", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  paperId: uuid("paper_id").notNull().references(() => examPapers.id, { onDelete: "cascade" }),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  obtainedMarks: numeric("obtained_marks", { precision: 6, scale: 2 }),
  isAbsent: boolean("is_absent").notNull().default(false),
  remarks: text("remarks").notNull().default(""),
  enteredByUserId: uuid("entered_by_user_id").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const gradeBands = pgTable("grade_bands", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  minPercent: numeric("min_percent", { precision: 5, scale: 2 }).notNull(),
  remark: text("remark").notNull().default(""),
  isFail: boolean("is_fail").notNull().default(false),
  displayOrder: integer("display_order").notNull().default(1),
});

export const examResultRemarks = pgTable("exam_result_remarks", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  termId: uuid("term_id").notNull().references(() => examTerms.id, { onDelete: "cascade" }),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  teacherRemarks: text("teacher_remarks").notNull().default(""),
  principalRemarks: text("principal_remarks").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const dateSheetPlans = pgTable("date_sheet_plans", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  academicYearId: uuid("academic_year_id").notNull().references(() => academicYears.id, { onDelete: "cascade" }),
  classId: uuid("class_id").references(() => classes.id, { onDelete: "set null" }),
  termId: uuid("term_id").references(() => examTerms.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  mode: text("mode").$type<DateSheetMode>().notNull().default("EXAM"),
  config: jsonb("config").$type<DateSheetConfig>().notNull(),
  rows: jsonb("rows").$type<ScheduledRow[]>().notNull(),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
