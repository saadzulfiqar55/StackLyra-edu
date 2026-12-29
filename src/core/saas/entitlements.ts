import { and, count, eq, ne, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import {
  plans,
  subscriptions,
  tenantEntitlementOverrides,
  type PlanCode,
  type PlanFeatures,
} from "@/db/schema/platform";
import { campuses, users } from "@/db/schema/tenant";
import { students } from "@/db/schema/sis";
import { staffMembers } from "@/db/schema/payroll";
import { PlanLimitError } from "@/core/db/tenant-db";

export const ALLOWED_OVERRIDE_KEYS = [
  "max_students",
  "max_staff",
  "max_campuses",
  "feature:payroll",
  "feature:ledger",
  "feature:parentPortal",
  "feature:notifications",
  "feature:multiCampus",
  "feature:transport",
  "feature:library",
  "feature:customDomain",
] as const;

export type AllowedOverrideKey = (typeof ALLOWED_OVERRIDE_KEYS)[number];

function parseQuotaOverride(val: unknown, fallback: number | null): number | null {
  if (val === null) return null;
  if (typeof val === "number" && Number.isInteger(val) && val >= 0) return val;
  if (typeof val === "string" && /^\d+$/.test(val.trim())) return Number(val.trim());
  return fallback;
}

function parseBoolOverride(val: unknown, fallback: boolean): boolean {
  if (typeof val === "boolean") return val;
  if (val === "true") return true;
  if (val === "false") return false;
  return fallback;
}

export interface ResolvedEntitlements {
  planCode: PlanCode;
  planName: string;
  maxStudents: number | null;
  maxStaff: number | null;
  maxCampuses: number | null;
  features: PlanFeatures;
}

const DEFAULT_STARTER_FEATURES: PlanFeatures = {
  payroll: false,
  ledger: false,
  parentPortal: false,
  notifications: false,
  multiCampus: false,
  transport: false,
  library: false,
  customDomain: false,
};

export async function resolveTenantEntitlements(
  tx: DbTransaction,
  tenantId: string
): Promise<ResolvedEntitlements> {
  const now = new Date();
  // Plan + active overrides in a single round trip.
  const [subRow] = await tx
    .select({
      planCode: plans.code,
      planName: plans.name,
      maxStudents: plans.maxStudents,
      maxStaff: plans.maxStaff,
      maxCampuses: plans.maxCampuses,
      features: plans.features,
      overrides: sql<Array<{ overrideKey: string; overrideValue: unknown }>>`(
        SELECT COALESCE(json_agg(json_build_object(
                 'overrideKey', o.override_key,
                 'overrideValue', o.override_value)), '[]'::json)
          FROM ${tenantEntitlementOverrides} o
         WHERE o.tenant_id = ${tenantId}
           AND (o.expires_at IS NULL OR o.expires_at > ${now.toISOString()}::timestamptz)
      )`,
    })
    .from(subscriptions)
    .innerJoin(plans, eq(subscriptions.planId, plans.id))
    .where(eq(subscriptions.tenantId, tenantId))
    .limit(1);

  const base: ResolvedEntitlements = subRow
    ? {
        planCode: subRow.planCode,
        planName: subRow.planName,
        maxStudents: subRow.maxStudents,
        maxStaff: subRow.maxStaff,
        maxCampuses: subRow.maxCampuses,
        features: { ...DEFAULT_STARTER_FEATURES, ...subRow.features },
      }
    : {
        planCode: "STARTER",
        planName: "Starter",
        maxStudents: 300,
        maxStaff: 30,
        maxCampuses: 1,
        features: { ...DEFAULT_STARTER_FEATURES },
      };

  const overrides = subRow?.overrides ?? [];

  for (const ov of overrides) {
    if (ov.overrideKey === "max_students") {
      base.maxStudents = parseQuotaOverride(ov.overrideValue, base.maxStudents);
    } else if (ov.overrideKey === "max_staff") {
      base.maxStaff = parseQuotaOverride(ov.overrideValue, base.maxStaff);
    } else if (ov.overrideKey === "max_campuses") {
      base.maxCampuses = parseQuotaOverride(ov.overrideValue, base.maxCampuses);
    } else if (ov.overrideKey.startsWith("feature:")) {
      const featureKey = ov.overrideKey.slice("feature:".length) as keyof PlanFeatures;
      if (featureKey in base.features) {
        base.features[featureKey] = parseBoolOverride(ov.overrideValue, base.features[featureKey]);
      }
    }
  }

  return base;
}

export async function assertStudentQuota(
  tx: DbTransaction,
  tenantId: string,
  additionalCount = 1
): Promise<ResolvedEntitlements> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`quota:students:${tenantId}`}))`);
  const ent = await resolveTenantEntitlements(tx, tenantId);
  if (ent.maxStudents === null) return ent;

  const [row] = await tx
    .select({ total: count() })
    .from(students)
    .where(and(eq(students.tenantId, tenantId), eq(students.status, "ACTIVE")));

  const current = Number(row?.total ?? 0);
  if (current + additionalCount > ent.maxStudents) {
    throw new PlanLimitError("PLAN_LIMIT_REACHED", {
      metric: "active_students",
      current,
      limit: ent.maxStudents,
    });
  }
  return ent;
}

export async function assertStaffQuota(
  tx: DbTransaction,
  tenantId: string,
  additionalCount = 1
): Promise<ResolvedEntitlements> {
  if (additionalCount <= 0) return resolveTenantEntitlements(tx, tenantId);
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`quota:staff:${tenantId}`}))`);
  const ent = await resolveTenantEntitlements(tx, tenantId);
  if (ent.maxStaff === null) return ent;

  const [row] = await tx
    .select({ total: count() })
    .from(staffMembers)
    .where(
      and(
        eq(staffMembers.tenantId, tenantId),
        eq(staffMembers.status, "ACTIVE"),
        eq(staffMembers.approvalStatus, "APPROVED")
      )
    );

  const current = Number(row?.total ?? 0);
  if (current + additionalCount > ent.maxStaff) {
    throw new PlanLimitError("PLAN_LIMIT_REACHED", {
      metric: "active_staff",
      current,
      limit: ent.maxStaff,
    });
  }
  return ent;
}

export async function assertStaffLoginQuota(
  tx: DbTransaction,
  tenantId: string,
  additionalCount = 1
): Promise<ResolvedEntitlements> {
  if (additionalCount <= 0) return resolveTenantEntitlements(tx, tenantId);
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`quota:users:${tenantId}`}))`);
  const ent = await resolveTenantEntitlements(tx, tenantId);
  if (ent.maxStaff === null) return ent;

  const [row] = await tx
    .select({ total: count() })
    .from(users)
    .where(
      and(
        eq(users.tenantId, tenantId),
        eq(users.isActive, true),
        ne(users.role, "PARENT")
      )
    );

  const current = Number(row?.total ?? 0);
  if (current + additionalCount > ent.maxStaff) {
    throw new PlanLimitError("PLAN_LIMIT_REACHED", {
      metric: "active_staff",
      current,
      limit: ent.maxStaff,
    });
  }
  return ent;
}

export async function assertCampusQuota(
  tx: DbTransaction,
  tenantId: string
): Promise<ResolvedEntitlements> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`quota:campuses:${tenantId}`}))`);
  const ent = await resolveTenantEntitlements(tx, tenantId);
  if (ent.maxCampuses === null) return ent;

  const [row] = await tx
    .select({ total: count() })
    .from(campuses)
    .where(and(eq(campuses.tenantId, tenantId), eq(campuses.isActive, true)));

  const current = Number(row?.total ?? 0);
  if (current + 1 > ent.maxCampuses) {
    throw new PlanLimitError("PLAN_LIMIT_REACHED", {
      metric: "campuses",
      current,
      limit: ent.maxCampuses,
    });
  }
  return ent;
}

export async function assertFeatureEnabled(
  tx: DbTransaction,
  tenantId: string,
  feature: keyof PlanFeatures,
  requiredPlan: "Growth" | "Enterprise" = "Growth"
): Promise<ResolvedEntitlements> {
  const ent = await resolveTenantEntitlements(tx, tenantId);
  if (!ent.features[feature]) {
    throw new PlanLimitError("FEATURE_NOT_IN_PLAN", {
      feature,
      requiredPlan,
    });
  }
  return ent;
}
