import {
  pgTable,
  uuid,
  text,
  bigint,
  integer,
  boolean,
  date,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { tenants } from "./platform";
import { campuses, users } from "./tenant";
import { academicYears, classes, enrollments, students } from "./sis";

export type AccountType = "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE";
export type FeeFrequency = "MONTHLY" | "ANNUAL" | "ONE_TIME";
export type DiscountType = "PERCENT" | "FIXED_MINOR";
export type ChallanStatus = "UNPAID" | "PARTIAL" | "PAID" | "VOID";
export type FeePaymentMode =
  | "CASH"
  | "BANK_TRANSFER"
  | "IBFT"
  | "CARD"
  | "CHEQUE"
  | "MOBILE_WALLET"
  | "ADVANCE";
export type JournalSourceType =
  | "CHALLAN_ISSUE"
  | "FEE_PAYMENT"
  | "FEE_REVERSAL"
  | "PAYROLL_RUN"
  | "SALARY_PAYMENT"
  | "STAFF_ADVANCE"
  | "LATE_FEE"
  | "FEE_ADVANCE"
  | "DEPOSIT_REFUND"
  | "MANUAL_VOUCHER";

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    type: text("type").$type<AccountType>().notNull(),
    isSystem: boolean("is_system").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("accounts_tenant_code_uidx").on(t.tenantId, t.code),
    index("accounts_tenant_type_idx").on(t.tenantId, t.type),
  ]
);

export const fiscalPeriods = pgTable(
  "fiscal_periods",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    periodKey: text("period_key").notNull(), // YYYY-MM
    label: text("label").notNull(),
    isLocked: boolean("is_locked").notNull().default(false),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lockedByUserId: uuid("locked_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("fiscal_periods_tenant_key_uidx").on(t.tenantId, t.periodKey),
  ]
);

export const feeHeads = pgTable(
  "fee_heads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    revenueAccountId: uuid("revenue_account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "restrict" }),
    isRecurring: boolean("is_recurring").notNull().default(true),
    defaultAmountMinor: bigint("default_amount_minor", { mode: "number" })
      .notNull()
      .default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("fee_heads_tenant_code_uidx").on(t.tenantId, t.code),
  ]
);

export const classFeeStructures = pgTable(
  "class_fee_structures",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    campusId: uuid("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    academicYearId: uuid("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    classId: uuid("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    feeHeadId: uuid("fee_head_id")
      .notNull()
      .references(() => feeHeads.id, { onDelete: "restrict" }),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    frequency: text("frequency")
      .$type<FeeFrequency>()
      .notNull()
      .default("MONTHLY"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("class_fee_struct_uidx").on(
      t.tenantId,
      t.academicYearId,
      t.classId,
      t.feeHeadId,
      t.frequency
    ),
  ]
);

export const studentFeeDiscounts = pgTable(
  "student_fee_discounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    feeHeadId: uuid("fee_head_id").references(() => feeHeads.id, {
      onDelete: "set null",
    }),
    discountType: text("discount_type").$type<DiscountType>().notNull(),
    value: bigint("value", { mode: "number" }).notNull(), // percent (0-100) or minor units (paisa)
    reason: text("reason").notNull().default(""),
    approvedByUserId: uuid("approved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    validFrom: date("valid_from"),
    validTo: date("valid_to"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("student_discounts_tenant_student_idx").on(t.tenantId, t.studentId),
  ]
);

export const journalEntries = pgTable(
  "journal_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    campusId: uuid("campus_id").references(() => campuses.id, {
      onDelete: "set null",
    }),
    voucherNo: text("voucher_no").notNull(),
    entryDate: date("entry_date").notNull(),
    fiscalPeriodKey: text("fiscal_period_key").notNull(),
    description: text("description").notNull(),
    sourceType: text("source_type").$type<JournalSourceType>().notNull(),
    sourceId: text("source_id"),
    isReversed: boolean("is_reversed").notNull().default(false),
    reversedByEntryId: uuid("reversed_by_entry_id"),
    postedByUserId: uuid("posted_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("journal_entries_tenant_voucher_uidx").on(
      t.tenantId,
      t.voucherNo
    ),
    index("journal_entries_tenant_period_idx").on(
      t.tenantId,
      t.fiscalPeriodKey
    ),
  ]
);

export const journalLines = pgTable(
  "journal_lines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    journalEntryId: uuid("journal_entry_id")
      .notNull()
      .references(() => journalEntries.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "restrict" }),
    debitMinor: bigint("debit_minor", { mode: "number" }).notNull().default(0),
    creditMinor: bigint("credit_minor", { mode: "number" })
      .notNull()
      .default(0),
    memo: text("memo").notNull().default(""),
  },
  (t) => [
    index("journal_lines_tenant_entry_idx").on(t.tenantId, t.journalEntryId),
    index("journal_lines_tenant_account_idx").on(t.tenantId, t.accountId),
  ]
);

export const feeChallans = pgTable(
  "fee_challans",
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
      .references(() => students.id, { onDelete: "restrict" }),
    enrollmentId: uuid("enrollment_id").references(() => enrollments.id, {
      onDelete: "set null",
    }),
    challanNo: text("challan_no").notNull(),
    billingMonth: text("billing_month").notNull(), // YYYY-MM
    issueDate: date("issue_date").notNull(),
    dueDate: date("due_date").notNull(),
    grossAmountMinor: bigint("gross_amount_minor", { mode: "number" }).notNull(),
    discountMinor: bigint("discount_minor", { mode: "number" })
      .notNull()
      .default(0),
    lateFeeMinor: bigint("late_fee_minor", { mode: "number" })
      .notNull()
      .default(0),
    /** Fines waived so far; re-applying fines never charges these again (migration 0007). */
    lateFeeWaivedMinor: bigint("late_fee_waived_minor", { mode: "number" }).notNull().default(0),
    netPayableMinor: bigint("net_payable_minor", { mode: "number" }).notNull(),
    paidMinor: bigint("paid_minor", { mode: "number" }).notNull().default(0),
    balanceMinor: bigint("balance_minor", { mode: "number" }).notNull(),
    status: text("status")
      .$type<ChallanStatus>()
      .notNull()
      .default("UNPAID"),
    journalEntryId: uuid("journal_entry_id").references(
      () => journalEntries.id,
      { onDelete: "set null" }
    ),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("fee_challans_tenant_no_uidx").on(t.tenantId, t.challanNo),
    index("fee_challans_tenant_student_month_idx").on(
      t.tenantId,
      t.studentId,
      t.billingMonth
    ),
    index("fee_challans_tenant_status_idx").on(t.tenantId, t.status),
  ]
);

export const feeChallanLines = pgTable(
  "fee_challan_lines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    challanId: uuid("challan_id")
      .notNull()
      .references(() => feeChallans.id, { onDelete: "cascade" }),
    feeHeadId: uuid("fee_head_id").references(() => feeHeads.id, {
      onDelete: "set null",
    }),
    description: text("description").notNull(),
    grossMinor: bigint("gross_minor", { mode: "number" }).notNull(),
    discountMinor: bigint("discount_minor", { mode: "number" })
      .notNull()
      .default(0),
    netMinor: bigint("net_minor", { mode: "number" }).notNull(),
  },
  (t) => [
    index("fee_challan_lines_tenant_challan_idx").on(t.tenantId, t.challanId),
  ]
);

export const feePayments = pgTable(
  "fee_payments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    campusId: uuid("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    challanId: uuid("challan_id")
      .notNull()
      .references(() => feeChallans.id, { onDelete: "restrict" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "restrict" }),
    receiptNo: text("receipt_no").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    paymentMode: text("payment_mode").$type<FeePaymentMode>().notNull(),
    referenceNo: text("reference_no").notNull().default(""),
    bankReceiptUrl: text("bank_receipt_url").notNull().default(""),
    bankReceiptName: text("bank_receipt_name").notNull().default(""),
    collectedByUserId: uuid("collected_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    collectedAt: timestamp("collected_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    journalEntryId: uuid("journal_entry_id").references(
      () => journalEntries.id,
      { onDelete: "set null" }
    ),
    isReversed: boolean("is_reversed").notNull().default(false),
    idempotencyKey: text("idempotency_key"),
  },
  (t) => [
    uniqueIndex("fee_payments_tenant_receipt_uidx").on(t.tenantId, t.receiptNo),
    index("fee_payments_tenant_challan_idx").on(t.tenantId, t.challanId),
  ]
);
