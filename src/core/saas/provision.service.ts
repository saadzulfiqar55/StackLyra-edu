import { eq, sql } from "drizzle-orm";
import { getDb, type DbTransaction } from "@/db";
import {
  plans,
  platformAuditLogs,
  subscriptions,
  tenants,
  type BillingCycle,
  type PlanCode,
} from "@/db/schema/platform";
import {
  campuses,
  documentSequences,
  tenantAuditLogs,
  users,
} from "@/db/schema/tenant";
import { academicYears } from "@/db/schema/sis";
import { accounts, feeHeads, fiscalPeriods } from "@/db/schema/finance";
import { hashPassword } from "@/core/auth/password";
import { DomainError } from "@/core/db/http-errors";
import { schoolTodayIso } from "@/core/time";

const RESERVED_SLUGS = new Set([
  "admin",
  "www",
  "api",
  "app",
  "auth",
  "billing",
  "cdn",
  "edu",
  "help",
  "mail",
  "platform",
  "platform-admin",
  "root",
  "signup",
  "login",
  "static",
  "status",
  "support",
]);

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/;

export function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function assertValidSlug(slug: string): void {
  if (!SLUG_RE.test(slug) || RESERVED_SLUGS.has(slug)) {
    throw new DomainError(
      "INVALID_SLUG",
      400,
      "School URL slug must be 3–48 lowercase letters, numbers, or hyphens and not a reserved keyword."
    );
  }
}

export interface ProvisionSchoolInput {
  schoolName: string;
  slug: string;
  planCode: PlanCode;
  billingCycle: BillingCycle;
  ownerFullName: string;
  ownerUsername: string;
  ownerEmail: string;
  ownerPassword: string;
  ownerPhone?: string;
  campusName?: string;
}

export interface ProvisionedSchoolResult {
  tenant: typeof tenants.$inferSelect;
  owner: {
    id: string;
    username: string;
    fullName: string;
    email: string;
    role: "TENANT_OWNER";
    campusId: string;
  };
  planCode: PlanCode;
}

/**
 * Self-Serve Automated School Provisioning (`POST /api/saas/provision`)
 *
 * Strictly adheres to Zero Demo Data:
 * - Creates tenant (`TRIALING`, 14-day trial + 7-day grace window) + subscription
 * - Sets transaction-local RLS context (`app.current_tenant`)
 * - Seeds ONLY structural defaults:
 *   1. Primary Campus ("Main Campus")
 *   2. Tenant Owner user (`scrypt` hashed password)
 *   3. Current Academic Year
 *   4. Current Open Fiscal Period (`YYYY-MM`)
 *   5. Standard Double-Entry Chart of Accounts (10 accounts)
 *   6. Default Fee Heads (`TUITION`, `ADMISSION`, `EXAM`, `MISC` with 0 default amounts)
 *   7. Zero-initialized Document Sequences
 * - ZERO fake students, guardians, classes, challans, vouchers, or staff.
 */
export async function provisionSchoolTenant(
  input: ProvisionSchoolInput,
  options: {
    /** Runs inside the same transaction after seeding, so callers can extend provisioning atomically. */
    afterCreate?: (tx: DbTransaction, result: ProvisionedSchoolResult) => Promise<void>;
  } = {}
): Promise<ProvisionedSchoolResult> {
  const slug = normalizeSlug(input.slug);
  assertValidSlug(slug);

  // Hash owner password before opening the DB transaction so scrypt doesn't hold a connection.
  const ownerPasswordHash = await hashPassword(input.ownerPassword);

  const db = getDb();

  return db.transaction(async (tx) => {
    const [existingTenant] = await tx
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.slug, slug))
      .limit(1);

    if (existingTenant) {
      throw new DomainError(
        "SLUG_TAKEN",
        409,
        `Workspace "${slug}" is already taken. Please choose another school URL.`
      );
    }

    const [plan] = await tx
      .select()
      .from(plans)
      .where(eq(plans.code, input.planCode))
      .limit(1);

    if (!plan || !plan.isActive) {
      throw new DomainError(
        "PLAN_NOT_FOUND",
        400,
        `Subscription plan "${input.planCode}" is unavailable.`
      );
    }

    const now = new Date();
    const trialEndsAt = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    const graceEndsAt = new Date(now.getTime() + 21 * 24 * 60 * 60 * 1000);

    const [tenant] = await tx
      .insert(tenants)
      .values({
        slug,
        name: input.schoolName.trim(),
        status: "TRIALING",
        trialEndsAt,
        graceEndsAt,
        timezone: "Asia/Karachi",
        currency: "PKR",
        settings: {
          email: input.ownerEmail.trim().toLowerCase(),
          phone: input.ownerPhone?.trim() || "",
          principalName: input.ownerFullName.trim(),
        },
      })
      .returning();

    await tx.insert(subscriptions).values({
      tenantId: tenant.id,
      planId: plan.id,
      billingCycle: input.billingCycle,
      provider: "MANUAL_IBFT",
      status: "TRIALING",
      currentPeriodStart: now,
      currentPeriodEnd: trialEndsAt,
    });

    // Pin RLS context for this new tenant inside the same atomic transaction
    await tx.execute(
      sql`SELECT set_config('app.current_tenant', ${tenant.id}, true)`
    );

    // 1. Primary Campus
    const [campus] = await tx
      .insert(campuses)
      .values({
        tenantId: tenant.id,
        code: "MAIN",
        name: input.campusName?.trim() || "Main Campus",
        phone: input.ownerPhone?.trim() || "",
        isPrimary: true,
        isActive: true,
      })
      .returning();

    // 2. Owner User
    const [owner] = await tx
      .insert(users)
      .values({
        tenantId: tenant.id,
        campusId: campus.id,
        username: input.ownerUsername.trim().toLowerCase(),
        email: input.ownerEmail.trim().toLowerCase(),
        fullName: input.ownerFullName.trim(),
        phone: input.ownerPhone?.trim() || "",
        passwordHash: ownerPasswordHash,
        role: "TENANT_OWNER",
        isActive: true,
      })
      .returning();

    // 3. Current Academic Year (empty slate)
    const year = now.getUTCFullYear();
    const ayStartYear = now.getUTCMonth() >= 3 ? year : year - 1;
    const ayName = `${ayStartYear}-${ayStartYear + 1}`;
    await tx.insert(academicYears).values({
      tenantId: tenant.id,
      name: ayName,
      startDate: `${ayStartYear}-04-01`,
      endDate: `${ayStartYear + 1}-03-31`,
      isCurrent: true,
    });

    // 4. Current Open Fiscal Period (school-local timezone)
    const todayIso = schoolTodayIso(tenant.timezone);
    const periodKey = todayIso.slice(0, 7);
    const [pYear, pMonth] = periodKey.split("-").map(Number);
    const periodLabel = new Date(Date.UTC(pYear, pMonth - 1, 15)).toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
    await tx.insert(fiscalPeriods).values({
      tenantId: tenant.id,
      periodKey,
      label: periodLabel,
      isLocked: false,
    });

    // 5. Structural Chart of Accounts
    const insertedAccounts = await tx
      .insert(accounts)
      .values([
        { tenantId: tenant.id, code: "1010", name: "Cash in Hand", type: "ASSET", isSystem: true },
        { tenantId: tenant.id, code: "1020", name: "Bank / IBFT Clearing", type: "ASSET", isSystem: true },
        { tenantId: tenant.id, code: "1200", name: "Student Fee Receivable", type: "ASSET", isSystem: true },
        { tenantId: tenant.id, code: "1300", name: "Staff Advances & Loans", type: "ASSET", isSystem: true },
        { tenantId: tenant.id, code: "2010", name: "Salaries & Wages Payable", type: "LIABILITY", isSystem: true },
        { tenantId: tenant.id, code: "2020", name: "Payroll Withholdings Payable", type: "LIABILITY", isSystem: true },
        { tenantId: tenant.id, code: "2030", name: "Student Security Deposits", type: "LIABILITY", isSystem: true },
        { tenantId: tenant.id, code: "2040", name: "Advance Fees Received", type: "LIABILITY", isSystem: true },
        { tenantId: tenant.id, code: "3010", name: "Institution Equity", type: "EQUITY", isSystem: true },
        { tenantId: tenant.id, code: "4010", name: "Tuition Fee Revenue", type: "REVENUE", isSystem: true },
        { tenantId: tenant.id, code: "4020", name: "Admission Fee Revenue", type: "REVENUE", isSystem: true },
        { tenantId: tenant.id, code: "4030", name: "Examination & Misc Revenue", type: "REVENUE", isSystem: true },
        { tenantId: tenant.id, code: "4040", name: "Late Fee Fines", type: "REVENUE", isSystem: true },
        { tenantId: tenant.id, code: "4090", name: "Fee Discounts & Scholarships", type: "REVENUE", isSystem: true },
        { tenantId: tenant.id, code: "5010", name: "Staff Salary Expense", type: "EXPENSE", isSystem: true },
      ])
      .returning();

    const accountByCode = new Map(insertedAccounts.map((a) => [a.code, a.id]));

    // 6. Default Structural Fee Heads (0 default amounts)
    await tx.insert(feeHeads).values([
      {
        tenantId: tenant.id,
        code: "TUITION",
        name: "Monthly Tuition Fee",
        revenueAccountId: accountByCode.get("4010")!,
        isRecurring: true,
        defaultAmountMinor: 0,
      },
      {
        tenantId: tenant.id,
        code: "ADMISSION",
        name: "Admission Fee",
        revenueAccountId: accountByCode.get("4020")!,
        isRecurring: false,
        defaultAmountMinor: 0,
      },
      {
        tenantId: tenant.id,
        code: "REGISTRATION",
        name: "Registration Fee",
        revenueAccountId: accountByCode.get("4020")!,
        isRecurring: false,
        defaultAmountMinor: 0,
      },
      {
        tenantId: tenant.id,
        code: "ANNUAL_DUES",
        name: "Annual Dues",
        revenueAccountId: accountByCode.get("4030")!,
        isRecurring: false,
        defaultAmountMinor: 0,
      },
      {
        tenantId: tenant.id,
        code: "AC_CHARGES",
        name: "AC Charges",
        revenueAccountId: accountByCode.get("4030")!,
        isRecurring: false,
        defaultAmountMinor: 0,
      },
      {
        tenantId: tenant.id,
        code: "EXAM",
        name: "Examination Fee",
        revenueAccountId: accountByCode.get("4030")!,
        isRecurring: false,
        defaultAmountMinor: 0,
      },
      {
        tenantId: tenant.id,
        code: "SECURITY",
        name: "Security Deposit (refundable)",
        revenueAccountId: accountByCode.get("2030")!,
        isRecurring: false,
        defaultAmountMinor: 0,
      },
      {
        tenantId: tenant.id,
        code: "MISC",
        name: "Annual / Lab / Misc Charges",
        revenueAccountId: accountByCode.get("4030")!,
        isRecurring: false,
        defaultAmountMinor: 0,
      },
    ]);

    // 7. Zero-initialized Document Sequences
    await tx.insert(documentSequences).values([
      { tenantId: tenant.id, docType: "ADM", prefix: "ADM", fiscalYear: year, lastNumber: 0 },
      { tenantId: tenant.id, docType: "CHL", prefix: "CHL", fiscalYear: year, lastNumber: 0 },
      { tenantId: tenant.id, docType: "RCP", prefix: "RCP", fiscalYear: year, lastNumber: 0 },
      { tenantId: tenant.id, docType: "VCH", prefix: "VCH", fiscalYear: year, lastNumber: 0 },
      { tenantId: tenant.id, docType: "REV", prefix: "REV", fiscalYear: year, lastNumber: 0 },
      { tenantId: tenant.id, docType: "PAY", prefix: "PAY", fiscalYear: year, lastNumber: 0 },
    ]);

    await tx.insert(tenantAuditLogs).values({
      tenantId: tenant.id,
      actorUserId: owner.id,
      actorName: owner.fullName,
      actorRole: owner.role,
      module: "PROVISIONING",
      action: "CREATE",
      entityType: "Tenant",
      entityId: tenant.id,
      summary: `Provisioned clean workspace "${tenant.name}" (${tenant.slug}) on ${plan.name} 14-day trial.`,
    });

    await tx.insert(platformAuditLogs).values({
      targetTenantId: tenant.id,
      action: "TENANT_PROVISIONED",
      entityType: "Tenant",
      entityId: tenant.id,
      metadata: {
        slug: tenant.slug,
        planCode: plan.code,
        billingCycle: input.billingCycle,
        ownerEmail: owner.email,
      },
    });

    const result: ProvisionedSchoolResult = {
      tenant,
      owner: {
        id: owner.id,
        username: owner.username,
        fullName: owner.fullName,
        email: owner.email,
        role: "TENANT_OWNER",
        campusId: campus.id,
      },
      planCode: plan.code,
    };
    if (options.afterCreate) await options.afterCreate(tx, result);
    return result;
  });
}
