import { pgTable, uuid, text, integer, bigint, boolean, date, timestamp } from "drizzle-orm/pg-core";
import { tenants } from "./platform";
import { users } from "./tenant";
import { classes, sections, students, studyGroups } from "./sis";
import { feeChallans, feeHeads, feePayments, journalEntries } from "./finance";

// Tables from migration 0007_admissions_fee_depth.sql. CHECK constraints, unique
// indexes and RLS policies live in that SQL file.

export type LateFineMode = "NONE" | "FIXED" | "PER_DAY";
export type InquirySource = "WALK_IN" | "PHONE" | "ONLINE" | "REFERRAL" | "SOCIAL" | "OTHER";
export type InquiryStatus = "NEW" | "FOLLOW_UP" | "VISITED" | "TEST" | "ADMITTED" | "CLOSED";
export type WalletEntryKind = "ADVANCE_IN" | "ADVANCE_APPLIED" | "ADVANCE_RESTORED" | "ADVANCE_REFUND" | "DEPOSIT_REFUND";
export type CustomFieldType = "TEXT" | "NUMBER" | "DATE" | "SELECT";

export const schoolPreferences = pgTable("school_preferences", {
  tenantId: uuid("tenant_id").primaryKey().references(() => tenants.id, { onDelete: "cascade" }),
  lateFineMode: text("late_fine_mode").$type<LateFineMode>().notNull().default("NONE"),
  lateFineAmountMinor: bigint("late_fine_amount_minor", { mode: "number" }).notNull().default(0),
  lateFineGraceDays: integer("late_fine_grace_days").notNull().default(0),
  lateFineMaxMinor: bigint("late_fine_max_minor", { mode: "number" }).notNull().default(0),
  onlineAdmissionEnabled: boolean("online_admission_enabled").notNull().default(false),
  onlineAdmissionNote: text("online_admission_note").notNull().default(""),
  onlineHiringEnabled: boolean("online_hiring_enabled").notNull().default(false),
  onlineHiringNote: text("online_hiring_note").notNull().default(""),
  publicCalendarEnabled: boolean("public_calendar_enabled").notNull().default(true),
  publicCalendarNote: text("public_calendar_note").notNull().default(""),
  useCustomBranding: boolean("use_custom_branding").notNull().default(false),
  brandName: text("brand_name").notNull().default(""),
  brandLogoUrl: text("brand_logo_url").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const admissionInquiries = pgTable("admission_inquiries", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  inquiryNo: text("inquiry_no").notNull(),
  studentName: text("student_name").notNull(),
  gender: text("gender").$type<"MALE" | "FEMALE" | "OTHER">(),
  dateOfBirth: date("date_of_birth"),
  bFormNo: text("b_form_no").notNull().default(""),
  classId: uuid("class_id").references(() => classes.id, { onDelete: "set null" }),
  sectionId: uuid("section_id").references(() => sections.id, { onDelete: "set null" }),
  studyGroupId: uuid("study_group_id").references(() => studyGroups.id, { onDelete: "set null" }),
  photoUrl: text("photo_url").notNull().default(""),
  previousSchool: text("previous_school").notNull().default(""),
  guardianName: text("guardian_name").notNull(),
  guardianPhone: text("guardian_phone").notNull(),
  alternatePhone: text("alternate_phone").notNull().default(""),
  guardianOccupation: text("guardian_occupation").notNull().default(""),
  guardianEmail: text("guardian_email").notNull().default(""),
  address: text("address").notNull().default(""),
  province: text("province").notNull().default(""),
  city: text("city").notNull().default(""),
  source: text("source").$type<InquirySource>().notNull().default("WALK_IN"),
  status: text("status").$type<InquiryStatus>().notNull().default("NEW"),
  nextFollowUp: date("next_follow_up"),
  notes: text("notes").notNull().default(""),
  admittedStudentId: uuid("admitted_student_id").references(() => students.id, { onDelete: "set null" }),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const inquiryFollowups = pgTable("inquiry_followups", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  inquiryId: uuid("inquiry_id").notNull().references(() => admissionInquiries.id, { onDelete: "cascade" }),
  note: text("note").notNull(),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const studentFeeItems = pgTable("student_fee_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  feeHeadId: uuid("fee_head_id").notNull().references(() => feeHeads.id, { onDelete: "restrict" }),
  billingMonth: text("billing_month").notNull(),
  amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
  description: text("description").notNull().default(""),
  challanId: uuid("challan_id").references(() => feeChallans.id, { onDelete: "set null" }),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const studentWalletEntries = pgTable("student_wallet_entries", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  kind: text("kind").$type<WalletEntryKind>().notNull(),
  amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
  paymentMode: text("payment_mode").notNull().default(""),
  challanId: uuid("challan_id").references(() => feeChallans.id, { onDelete: "set null" }),
  feePaymentId: uuid("fee_payment_id").references(() => feePayments.id, { onDelete: "set null" }),
  journalEntryId: uuid("journal_entry_id").references(() => journalEntries.id, { onDelete: "set null" }),
  note: text("note").notNull().default(""),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const customFieldDefs = pgTable("custom_field_defs", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  fieldType: text("field_type").$type<CustomFieldType>().notNull().default("TEXT"),
  options: text("options").array().notNull(),
  displayOrder: integer("display_order").notNull().default(1),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const certificateTemplates = pgTable("certificate_templates", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  leftSignature: text("left_signature").notNull().default("Class Teacher"),
  rightSignature: text("right_signature").notNull().default("Principal"),
  showWatermark: boolean("show_watermark").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const certificatesIssued = pgTable("certificates_issued", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  certificateNo: text("certificate_no").notNull(),
  templateId: uuid("template_id").references(() => certificateTemplates.id, { onDelete: "set null" }),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  body: text("body").notNull(),
  leftSignature: text("left_signature").notNull().default(""),
  rightSignature: text("right_signature").notNull().default(""),
  showWatermark: boolean("show_watermark").notNull().default(true),
  issuedByUserId: uuid("issued_by_user_id").references(() => users.id, { onDelete: "set null" }),
  issuedAt: timestamp("issued_at", { withTimezone: true }).defaultNow().notNull(),
});
