import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  boolean,
  date,
  numeric,
  jsonb,
  timestamp,
} from "drizzle-orm/pg-core";
import { tenants } from "./platform";
import { campuses, users } from "./tenant";
import { journalEntries } from "./finance";

// Tables from migration 0005_staff_payroll.sql. Unique/functional indexes,
// CHECK constraints and RLS policies live in that SQL file.

export type StaffStatus = "ACTIVE" | "LEFT";
export type ApprovalStatus = "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
export type StaffLoginRole = "PRINCIPAL" | "ACCOUNTANT" | "TEACHER";
export type StaffCategory = "TEACHING" | "ADMIN" | "SUPPORT";
export type EmploymentType = "FULL_TIME" | "PART_TIME" | "CONTRACT" | "VISITING" | "PROBATION";
export type StaffShift = "MORNING" | "EVENING" | "FLEXIBLE";
export type StaffGender = "MALE" | "FEMALE" | "OTHER";
export type HiringSource = "WALK_IN" | "ONLINE" | "REFERRAL" | "JOB_BOARD" | "OTHER";
export type HiringStatus =
  | "APPLIED"
  | "SHORTLISTED"
  | "INTERVIEW"
  | "DEMO_CLASS"
  | "OFFERED"
  | "PENDING_APPROVAL"
  | "HIRED"
  | "REJECTED";
export type OwnerDecision = "PENDING" | "APPROVED" | "REJECTED";
export type SalaryPaymentMode = "CASH" | "BANK_TRANSFER";
export type SalaryComponentKind = "EARNING" | "DEDUCTION";
export type StaffAttendanceStatus = "PRESENT" | "ABSENT" | "LATE" | "HALF_DAY" | "LEAVE";
export type PayrollRunStatus = "DRAFT" | "PENDING_APPROVAL" | "FINALIZED" | "REJECTED";
export type PayslipStatus = "UNPAID" | "PARTIAL" | "PAID";

export interface StaffEducationEntry {
  degree: string;
  institution: string;
  fieldOfStudy: string;
  year: string;
  grade: string;
}

export interface StaffExperienceEntry {
  organization: string;
  role: string;
  fromYear: string;
  toYear: string;
  highlights: string;
}

export interface OfferedAllowanceEntry {
  componentId?: string;
  name: string;
  kind: SalaryComponentKind;
  amountMinor: number;
}

export interface PayslipLine {
  name: string;
  kind: SalaryComponentKind;
  amountMinor: number;
}

export interface PayslipAttendance {
  present: number;
  absent: number;
  late: number;
  halfDay: number;
  leave: number;
  unmarked: number;
}

export interface AdvanceAllocation {
  advanceId: string;
  amountMinor: number;
}

const money = (name: string) => bigint(name, { mode: "number" });

export const staffMembers = pgTable("staff_members", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  campusId: uuid("campus_id").references(() => campuses.id, { onDelete: "set null" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  employeeCode: text("employee_code").notNull(),
  fullName: text("full_name").notNull(),
  fatherName: text("father_name").notNull().default(""),
  cnic: text("cnic").notNull().default(""),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  address: text("address").notNull().default(""),
  designation: text("designation").notNull().default(""),
  department: text("department").notNull().default(""),
  staffCategory: text("staff_category").$type<StaffCategory>().notNull().default("TEACHING"),
  employmentType: text("employment_type").$type<EmploymentType>().notNull().default("FULL_TIME"),
  shift: text("shift").$type<StaffShift>().notNull().default("MORNING"),
  gender: text("gender").$type<StaffGender>(),
  dateOfBirth: date("date_of_birth"),
  photoUrl: text("photo_url").notNull().default(""),
  emergencyContactName: text("emergency_contact_name").notNull().default(""),
  emergencyContactPhone: text("emergency_contact_phone").notNull().default(""),
  highestQualification: text("highest_qualification").notNull().default(""),
  subjectsSpecialty: text("subjects_specialty").notNull().default(""),
  experienceYears: numeric("experience_years", { precision: 4, scale: 1 }).notNull().default("0"),
  educationHistory: jsonb("education_history").$type<StaffEducationEntry[]>().notNull().default([]),
  experienceHistory: jsonb("experience_history").$type<StaffExperienceEntry[]>().notNull().default([]),
  probationEndDate: date("probation_end_date"),
  contractEndDate: date("contract_end_date"),
  joinDate: date("join_date"),
  leaveDate: date("leave_date"),
  status: text("status").$type<StaffStatus>().notNull().default("ACTIVE"),
  approvalStatus: text("approval_status").$type<ApprovalStatus>().notNull().default("APPROVED"),
  approvedByUserId: uuid("approved_by_user_id").references(() => users.id, { onDelete: "set null" }),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  rejectionReason: text("rejection_reason").notNull().default(""),
  requestedLoginRole: text("requested_login_role").$type<StaffLoginRole>(),
  requestedUsername: text("requested_username").notNull().default(""),
  basicSalaryMinor: money("basic_salary_minor").notNull().default(0),
  salaryPaymentMode: text("salary_payment_mode").$type<SalaryPaymentMode>().notNull().default("CASH"),
  bankName: text("bank_name").notNull().default(""),
  bankAccount: text("bank_account").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const staffApplications = pgTable("staff_applications", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  applicationNo: text("application_no").notNull(),
  fullName: text("full_name").notNull(),
  fatherName: text("father_name").notNull().default(""),
  gender: text("gender").$type<StaffGender>(),
  dateOfBirth: date("date_of_birth"),
  cnic: text("cnic").notNull().default(""),
  phone: text("phone").notNull(),
  alternatePhone: text("alternate_phone").notNull().default(""),
  email: text("email").notNull().default(""),
  address: text("address").notNull().default(""),
  photoUrl: text("photo_url").notNull().default(""),
  emergencyContactName: text("emergency_contact_name").notNull().default(""),
  emergencyContactPhone: text("emergency_contact_phone").notNull().default(""),
  staffCategory: text("staff_category").$type<StaffCategory>().notNull().default("TEACHING"),
  appliedDesignation: text("applied_designation").notNull().default(""),
  department: text("department").notNull().default(""),
  employmentType: text("employment_type").$type<EmploymentType>().notNull().default("FULL_TIME"),
  shift: text("shift").$type<StaffShift>().notNull().default("MORNING"),
  subjectsSpecialty: text("subjects_specialty").notNull().default(""),
  availableFrom: date("available_from"),
  highestQualification: text("highest_qualification").notNull().default(""),
  educationHistory: jsonb("education_history").$type<StaffEducationEntry[]>().notNull().default([]),
  experienceYears: numeric("experience_years", { precision: 4, scale: 1 }).notNull().default("0"),
  experienceHistory: jsonb("experience_history").$type<StaffExperienceEntry[]>().notNull().default([]),
  expectedSalaryMinor: money("expected_salary_minor").notNull().default(0),
  offeredBasicMinor: money("offered_basic_minor").notNull().default(0),
  offeredAllowances: jsonb("offered_allowances").$type<OfferedAllowanceEntry[]>().notNull().default([]),
  offeredPaymentMode: text("offered_payment_mode").$type<SalaryPaymentMode>().notNull().default("CASH"),
  offeredBankName: text("offered_bank_name").notNull().default(""),
  offeredBankAccount: text("offered_bank_account").notNull().default(""),
  source: text("source").$type<HiringSource>().notNull().default("WALK_IN"),
  status: text("status").$type<HiringStatus>().notNull().default("APPLIED"),
  ownerDecision: text("owner_decision").$type<OwnerDecision>().notNull().default("PENDING"),
  ownerDecidedByUserId: uuid("owner_decided_by_user_id").references(() => users.id, { onDelete: "set null" }),
  ownerDecidedAt: timestamp("owner_decided_at", { withTimezone: true }),
  ownerDecisionNote: text("owner_decision_note").notNull().default(""),
  requestedLoginRole: text("requested_login_role").$type<StaffLoginRole>(),
  requestedUsername: text("requested_username").notNull().default(""),
  interviewDate: date("interview_date"),
  interviewNotes: text("interview_notes").notNull().default(""),
  notes: text("notes").notNull().default(""),
  hiredStaffId: uuid("hired_staff_id").references(() => staffMembers.id, { onDelete: "set null" }),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const salaryComponents = pgTable("salary_components", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  kind: text("kind").$type<SalaryComponentKind>().notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const staffSalaryItems = pgTable("staff_salary_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  staffId: uuid("staff_id").notNull().references(() => staffMembers.id, { onDelete: "cascade" }),
  componentId: uuid("component_id").notNull().references(() => salaryComponents.id, { onDelete: "restrict" }),
  amountMinor: money("amount_minor").notNull(),
});

export const staffAttendance = pgTable("staff_attendance", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  staffId: uuid("staff_id").notNull().references(() => staffMembers.id, { onDelete: "cascade" }),
  attendanceDate: date("attendance_date").notNull(),
  status: text("status").$type<StaffAttendanceStatus>().notNull(),
  remarks: text("remarks").notNull().default(""),
  markedByUserId: uuid("marked_by_user_id").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const staffAdvances = pgTable("staff_advances", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  staffId: uuid("staff_id").notNull().references(() => staffMembers.id, { onDelete: "restrict" }),
  issuedOn: date("issued_on").notNull(),
  amountMinor: money("amount_minor").notNull(),
  monthlyInstallmentMinor: money("monthly_installment_minor").notNull(),
  recoveredMinor: money("recovered_minor").notNull().default(0),
  paymentMode: text("payment_mode").$type<SalaryPaymentMode>().notNull(),
  notes: text("notes").notNull().default(""),
  approvalStatus: text("approval_status").$type<ApprovalStatus>().notNull().default("APPROVED"),
  approvedByUserId: uuid("approved_by_user_id").references(() => users.id, { onDelete: "set null" }),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  rejectionReason: text("rejection_reason").notNull().default(""),
  journalEntryId: uuid("journal_entry_id").references(() => journalEntries.id, { onDelete: "set null" }),
  issuedByUserId: uuid("issued_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const payrollRuns = pgTable("payroll_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  periodKey: text("period_key").notNull(),
  status: text("status").$type<PayrollRunStatus>().notNull().default("DRAFT"),
  daysInPeriod: integer("days_in_period").notNull(),
  deductAbsences: boolean("deduct_absences").notNull().default(true),
  postingDate: date("posting_date").notNull(),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  submittedByUserId: uuid("submitted_by_user_id").references(() => users.id, { onDelete: "set null" }),
  approvedByUserId: uuid("approved_by_user_id").references(() => users.id, { onDelete: "set null" }),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  rejectionReason: text("rejection_reason").notNull().default(""),
  journalEntryId: uuid("journal_entry_id").references(() => journalEntries.id, { onDelete: "set null" }),
  finalizedAt: timestamp("finalized_at", { withTimezone: true }),
  finalizedByUserId: uuid("finalized_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const payslips = pgTable("payslips", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  runId: uuid("run_id").notNull().references(() => payrollRuns.id, { onDelete: "cascade" }),
  staffId: uuid("staff_id").notNull().references(() => staffMembers.id, { onDelete: "restrict" }),
  employeeCode: text("employee_code").notNull(),
  staffName: text("staff_name").notNull(),
  designation: text("designation").notNull().default(""),
  basicMinor: money("basic_minor").notNull(),
  allowancesMinor: money("allowances_minor").notNull().default(0),
  unpaidDays: numeric("unpaid_days", { precision: 4, scale: 1 }).notNull().default("0"),
  absenceDeductionMinor: money("absence_deduction_minor").notNull().default(0),
  bonusMinor: money("bonus_minor").notNull().default(0),
  withholdingsMinor: money("withholdings_minor").notNull().default(0),
  otherDeductionMinor: money("other_deduction_minor").notNull().default(0),
  advanceRecoveryMinor: money("advance_recovery_minor").notNull().default(0),
  grossMinor: money("gross_minor").notNull(),
  netMinor: money("net_minor").notNull(),
  paidMinor: money("paid_minor").notNull().default(0),
  status: text("status").$type<PayslipStatus>().notNull().default("UNPAID"),
  attendance: jsonb("attendance").$type<PayslipAttendance>().notNull(),
  lines: jsonb("lines").$type<PayslipLine[]>().notNull(),
  advanceAllocations: jsonb("advance_allocations").$type<AdvanceAllocation[]>().notNull(),
  remarks: text("remarks").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const salaryPayments = pgTable("salary_payments", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  payslipId: uuid("payslip_id").notNull().references(() => payslips.id, { onDelete: "restrict" }),
  staffId: uuid("staff_id").notNull().references(() => staffMembers.id, { onDelete: "restrict" }),
  amountMinor: money("amount_minor").notNull(),
  paymentMode: text("payment_mode").$type<SalaryPaymentMode>().notNull(),
  referenceNo: text("reference_no").notNull().default(""),
  paidOn: date("paid_on").notNull(),
  journalEntryId: uuid("journal_entry_id").references(() => journalEntries.id, { onDelete: "set null" }),
  paidByUserId: uuid("paid_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
