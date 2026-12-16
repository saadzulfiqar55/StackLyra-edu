import {
  pgTable,
  uuid,
  text,
  bigint,
  integer,
  boolean,
  jsonb,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export type PlanCode = "STARTER" | "GROWTH" | "ENTERPRISE";
export type TenantStatus =
  | "TRIALING"
  | "ACTIVE"
  | "PAST_DUE"
  | "SUSPENDED"
  | "CANCELLED";
export type BillingCycle = "MONTHLY" | "ANNUAL";
export type BillingProviderType = "MANUAL_IBFT" | "STRIPE" | "PADDLE";
export type BillingInvoiceStatus =
  | "PROFORMA_PENDING"
  | "SUBMITTED_FOR_REVIEW"
  | "PAID"
  | "VOID"
  | "FAILED";
export type PlatformRole = "PLATFORM_SUPER_ADMIN" | "PLATFORM_SUPPORT";

export interface PlanFeatures {
  payroll: boolean;
  ledger: boolean;
  parentPortal: boolean;
  notifications: boolean;
  multiCampus: boolean;
  transport: boolean;
  library: boolean;
  customDomain: boolean;
}

export interface TenantSettingsJson {
  phone?: string;
  email?: string;
  address?: string;
  principalName?: string;
  challanFooterNote?: string;
  lateFeePerDayMinor?: number;
}

export const plans = pgTable(
  "plans",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    code: text("code").$type<PlanCode>().notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    monthlyPriceMinor: bigint("monthly_price_minor", { mode: "number" }).notNull(),
    annualPriceMinor: bigint("annual_price_minor", { mode: "number" }).notNull(),
    currency: text("currency").notNull().default("PKR"),
    maxStudents: integer("max_students"),
    maxStaff: integer("max_staff"),
    maxCampuses: integer("max_campuses"),
    features: jsonb("features").$type<PlanFeatures>().notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("plans_code_uidx").on(t.code)]
);

export const tenants = pgTable(
  "tenants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    customDomain: text("custom_domain"),
    customDomainVerifiedAt: timestamp("custom_domain_verified_at", {
      withTimezone: true,
    }),
    status: text("status")
      .$type<TenantStatus>()
      .notNull()
      .default("TRIALING"),
    trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
    graceEndsAt: timestamp("grace_ends_at", { withTimezone: true }),
    timezone: text("timezone").notNull().default("Asia/Karachi"),
    currency: text("currency").notNull().default("PKR"),
    settings: jsonb("settings")
      .$type<TenantSettingsJson>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("tenants_slug_uidx").on(t.slug),
    uniqueIndex("tenants_custom_domain_uidx").on(t.customDomain),
    index("tenants_status_idx").on(t.status),
  ]
);

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "restrict" }),
    billingCycle: text("billing_cycle")
      .$type<BillingCycle>()
      .notNull()
      .default("MONTHLY"),
    provider: text("provider")
      .$type<BillingProviderType>()
      .notNull()
      .default("MANUAL_IBFT"),
    providerCustomerId: text("provider_customer_id"),
    providerSubscriptionId: text("provider_subscription_id"),
    status: text("status")
      .$type<TenantStatus>()
      .notNull()
      .default("TRIALING"),
    currentPeriodStart: timestamp("current_period_start", {
      withTimezone: true,
    }).notNull(),
    currentPeriodEnd: timestamp("current_period_end", {
      withTimezone: true,
    }).notNull(),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("subscriptions_tenant_uidx").on(t.tenantId),
    index("subscriptions_status_idx").on(t.status),
  ]
);

export const platformUsers = pgTable(
  "platform_users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    username: text("username").notNull(),
    email: text("email").notNull(),
    fullName: text("full_name").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: text("role")
      .$type<PlatformRole>()
      .notNull()
      .default("PLATFORM_SUPER_ADMIN"),
    isActive: boolean("is_active").notNull().default(true),
    tokenVersion: integer("token_version").notNull().default(1),
    totpEnabled: boolean("totp_enabled").notNull().default(false),
    totpSecretEnc: text("totp_secret_enc"),
    totpLastStep: bigint("totp_last_step", { mode: "number" }),
    recoveryCodes: text("recovery_codes")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("platform_users_username_uidx").on(t.username),
    uniqueIndex("platform_users_email_uidx").on(t.email),
  ]
);

export const billingInvoices = pgTable(
  "billing_invoices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    subscriptionId: uuid("subscription_id")
      .notNull()
      .references(() => subscriptions.id, { onDelete: "cascade" }),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "restrict" }),
    billingCycle: text("billing_cycle")
      .$type<BillingCycle>()
      .notNull()
      .default("MONTHLY"),
    invoiceNo: text("invoice_no").notNull(),
    provider: text("provider")
      .$type<BillingProviderType>()
      .notNull()
      .default("MANUAL_IBFT"),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    currency: text("currency").notNull().default("PKR"),
    status: text("status")
      .$type<BillingInvoiceStatus>()
      .notNull()
      .default("PROFORMA_PENDING"),
    dueDate: timestamp("due_date", { withTimezone: true }).notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    ibftReferenceNo: text("ibft_reference_no"),
    ibftBankName: text("ibft_bank_name"),
    ibftReceiptUrl: text("ibft_receipt_url"),
    ibftSubmittedAt: timestamp("ibft_submitted_at", { withTimezone: true }),
    reviewedByPlatformUserId: uuid("reviewed_by_platform_user_id").references(
      () => platformUsers.id,
      { onDelete: "set null" }
    ),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewNotes: text("review_notes"),
    providerInvoiceId: text("provider_invoice_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("billing_invoices_no_uidx").on(t.invoiceNo),
    index("billing_invoices_tenant_status_idx").on(t.tenantId, t.status),
  ]
);

export const tenantEntitlementOverrides = pgTable(
  "tenant_entitlement_overrides",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    overrideKey: text("override_key").notNull(),
    overrideValue: jsonb("override_value").$type<unknown>().notNull(),
    reason: text("reason").notNull().default(""),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdByPlatformUserId: uuid("created_by_platform_user_id").references(
      () => platformUsers.id,
      { onDelete: "set null" }
    ),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("tenant_overrides_key_uidx").on(t.tenantId, t.overrideKey),
  ]
);

export const platformAuditLogs = pgTable(
  "platform_audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorPlatformUserId: uuid("actor_platform_user_id").references(
      () => platformUsers.id,
      { onDelete: "set null" }
    ),
    targetTenantId: uuid("target_tenant_id").references(() => tenants.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    ipAddress: text("ip_address"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("platform_audit_logs_created_idx").on(t.createdAt),
    index("platform_audit_logs_tenant_idx").on(t.targetTenantId),
  ]
);

export const billingWebhookEvents = pgTable(
  "billing_webhook_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    provider: text("provider").$type<BillingProviderType>().notNull(),
    externalEventId: text("external_event_id").notNull(),
    eventType: text("event_type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("billing_webhook_provider_event_uidx").on(
      t.provider,
      t.externalEventId
    ),
  ]
);

export const revokedSessions = pgTable(
  "revoked_sessions",
  {
    sid: uuid("sid").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("revoked_sessions_expires_idx").on(t.expiresAt)]
);
