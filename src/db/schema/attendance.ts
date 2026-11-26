import {
  pgTable,
  uuid,
  text,
  date,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { tenants } from "./platform";
import { campuses, users } from "./tenant";
import { sections, students } from "./sis";

export type AttendanceStatus = "PRESENT" | "ABSENT" | "LATE" | "EXCUSED";

export const attendanceSessions = pgTable(
  "attendance_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    campusId: uuid("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    sectionId: uuid("section_id")
      .notNull()
      .references(() => sections.id, { onDelete: "cascade" }),
    attendanceDate: date("attendance_date").notNull(),
    takenByUserId: uuid("taken_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    submittedAt: timestamp("submitted_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("attendance_sessions_tenant_sec_date_uidx").on(
      t.tenantId,
      t.sectionId,
      t.attendanceDate
    ),
    index("attendance_sessions_tenant_date_idx").on(
      t.tenantId,
      t.attendanceDate
    ),
  ]
);

export const attendanceRecords = pgTable(
  "attendance_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => attendanceSessions.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    status: text("status")
      .$type<AttendanceStatus>()
      .notNull()
      .default("PRESENT"),
    remarks: text("remarks").notNull().default(""),
    clientUpdatedAt: timestamp("client_updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("attendance_records_tenant_sess_stu_uidx").on(
      t.tenantId,
      t.sessionId,
      t.studentId
    ),
    index("attendance_records_tenant_student_idx").on(
      t.tenantId,
      t.studentId
    ),
  ]
);
