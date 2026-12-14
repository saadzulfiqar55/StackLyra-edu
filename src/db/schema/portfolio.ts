import { pgTable, uuid, text, date, timestamp, index } from "drizzle-orm/pg-core";
import { tenants } from "./platform";
import { users } from "./tenant";
import { academicYears, students } from "./sis";

export type StudentActivityCategory =
  | "SPORTS"
  | "EXTRACURRICULAR"
  | "ACHIEVEMENT"
  | "CONDUCT";

export type StudentActivityLevel =
  | "CLASS"
  | "HOUSE"
  | "SCHOOL"
  | "DISTRICT"
  | "PROVINCIAL"
  | "NATIONAL";

/** Parent–Teacher Meeting (PTM) records per student (migration 0015). */
export const studentPtmReports = pgTable(
  "student_ptm_reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    academicYearId: uuid("academic_year_id").references(() => academicYears.id, {
      onDelete: "set null",
    }),
    meetingDate: date("meeting_date").notNull(),
    termLabel: text("term_label").notNull().default(""),
    attendedBy: text("attended_by").notNull(),
    teacherUserId: uuid("teacher_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    teacherName: text("teacher_name").notNull().default(""),
    academicSummary: text("academic_summary").notNull().default(""),
    strengths: text("strengths").notNull().default(""),
    areasOfImprovement: text("areas_of_improvement").notNull().default(""),
    actionItems: text("action_items").notNull().default(""),
    parentFeedback: text("parent_feedback").notNull().default(""),
    followUpDate: date("follow_up_date"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("student_ptm_reports_tenant_stu_date_idx").on(t.tenantId, t.studentId, t.meetingDate),
  ]
);

/** Sports, extracurricular activities, achievements, and conduct logs per student (migration 0015). */
export const studentActivities = pgTable(
  "student_activities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    academicYearId: uuid("academic_year_id").references(() => academicYears.id, {
      onDelete: "set null",
    }),
    category: text("category").$type<StudentActivityCategory>().notNull(),
    title: text("title").notNull(),
    roleOrPosition: text("role_or_position").notNull().default(""),
    level: text("level").$type<StudentActivityLevel>().notNull().default("SCHOOL"),
    performanceRating: text("performance_rating").notNull().default(""),
    activityDate: date("activity_date"),
    seasonOrTerm: text("season_or_term").notNull().default(""),
    coachOrMentor: text("coach_or_mentor").notNull().default(""),
    remarks: text("remarks").notNull().default(""),
    recordedByUserId: uuid("recorded_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("student_activities_tenant_stu_cat_idx").on(t.tenantId, t.studentId, t.category),
    index("student_activities_tenant_stu_date_idx").on(t.tenantId, t.studentId, t.activityDate),
  ]
);
