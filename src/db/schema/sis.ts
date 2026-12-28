import {
  pgTable,
  uuid,
  text,
  bigint,
  integer,
  jsonb,
  boolean,
  date,
  timestamp,
  primaryKey,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { tenants } from "./platform";
import { campuses, users } from "./tenant";

export type StudentStatus = "ACTIVE" | "TRANSFERRED" | "GRADUATED" | "WITHDRAWN";
export type EnrollmentStatus =
  | "ENROLLED"
  | "PROMOTED"
  | "TRANSFERRED_OUT"
  | "DROPPED";
export type GuardianRelationship = "FATHER" | "MOTHER" | "GUARDIAN";

export const academicYears = pgTable(
  "academic_years",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    isCurrent: boolean("is_current").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("academic_years_tenant_name_uidx").on(t.tenantId, t.name),
  ]
);

export const classes = pgTable(
  "classes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    campusId: uuid("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    displayOrder: integer("display_order").notNull().default(1),
    monthlyTuitionMinor: bigint("monthly_tuition_minor", { mode: "number" })
      .notNull()
      .default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("classes_tenant_campus_name_uidx").on(
      t.tenantId,
      t.campusId,
      t.name
    ),
    index("classes_tenant_idx").on(t.tenantId),
  ]
);

export const sections = pgTable(
  "sections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    campusId: uuid("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    classId: uuid("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    capacity: integer("capacity").notNull().default(40),
    classTeacherUserId: uuid("class_teacher_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("sections_tenant_class_name_uidx").on(
      t.tenantId,
      t.classId,
      t.name
    ),
    index("sections_tenant_idx").on(t.tenantId),
  ]
);

export const guardians = pgTable(
  "guardians",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    fullName: text("full_name").notNull(),
    cnic: text("cnic").notNull().default(""),
    phone: text("phone").notNull(),
    whatsappPhone: text("whatsapp_phone").notNull().default(""),
    email: text("email").notNull().default(""),
    occupation: text("occupation").notNull().default(""),
    address: text("address").notNull().default(""),
    /** Family code shared by siblings (FAM-0001); migration 0007. */
    familyCode: text("family_code").notNull().default(""),
    portalUserId: uuid("portal_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("guardians_tenant_phone_idx").on(t.tenantId, t.phone)]
);

export const students = pgTable(
  "students",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    campusId: uuid("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    admissionNo: text("admission_no").notNull(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull().default(""),
    dateOfBirth: date("date_of_birth"),
    gender: text("gender").$type<"MALE" | "FEMALE" | "OTHER">(),
    bFormNo: text("b_form_no").notNull().default(""),
    bloodGroup: text("blood_group").notNull().default(""),
    photoUrl: text("photo_url").notNull().default(""),
    status: text("status")
      .$type<StudentStatus>()
      .notNull()
      .default("ACTIVE"),
    admissionDate: date("admission_date").notNull(),
    leavingDate: date("leaving_date"),
    leavingReason: text("leaving_reason"),
    /** Values of the school's custom fields, keyed by custom_field_defs.id (migration 0007). */
    customFields: jsonb("custom_fields").$type<Record<string, string>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("students_tenant_adm_uidx").on(t.tenantId, t.admissionNo),
    index("students_tenant_status_idx").on(t.tenantId, t.status),
    index("students_tenant_campus_idx").on(t.tenantId, t.campusId),
  ]
);

export const studentGuardians = pgTable(
  "student_guardians",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    guardianId: uuid("guardian_id")
      .notNull()
      .references(() => guardians.id, { onDelete: "cascade" }),
    relationship: text("relationship")
      .$type<GuardianRelationship>()
      .notNull()
      .default("FATHER"),
    isPrimary: boolean("is_primary").notNull().default(true),
    isFeePayer: boolean("is_fee_payer").notNull().default(true),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.studentId, t.guardianId] }),
  ]
);

/** Streams within a class, e.g. Science / Arts / Computer (migration 0004). */
export const studyGroups = pgTable("study_groups", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id")
    .notNull()
    .references(() => tenants.id, { onDelete: "cascade" }),
  classId: uuid("class_id")
    .notNull()
    .references(() => classes.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const enrollments = pgTable(
  "enrollments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    campusId: uuid("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    academicYearId: uuid("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "restrict" }),
    classId: uuid("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "restrict" }),
    sectionId: uuid("section_id")
      .notNull()
      .references(() => sections.id, { onDelete: "restrict" }),
    rollNumber: text("roll_number").notNull(),
    studyGroupId: uuid("study_group_id").references(() => studyGroups.id, {
      onDelete: "set null",
    }),
    status: text("status")
      .$type<EnrollmentStatus>()
      .notNull()
      .default("ENROLLED"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("enrollments_tenant_year_student_uidx").on(
      t.tenantId,
      t.academicYearId,
      t.studentId
    ),
    uniqueIndex("enrollments_tenant_year_sec_roll_uidx").on(
      t.tenantId,
      t.academicYearId,
      t.sectionId,
      t.rollNumber
    ),
    index("enrollments_tenant_section_idx").on(t.tenantId, t.sectionId),
  ]
);
