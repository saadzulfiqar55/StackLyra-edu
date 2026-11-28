import { and, count, eq, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import {
  plans,
  subscriptions,
  tenantEntitlementOverrides,
  type PlanCode,
  type PlanFeatures,
} from "@/db/schema/platform";
import { campuses } from "@/db/schema/tenant";
import { students } from "@/db/schema/sis";
import { PlanLimitError } from "@/core/db/tenant-db";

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
      base.maxStudents =
        ov.overrideValue === null ? null : Number(ov.overrideValue);
    } else if (ov.overrideKey === "max_staff") {
      base.maxStaff =
        ov.overrideValue === null ? null : Number(ov.overrideValue);
    } else if (ov.overrideKey === "max_campuses") {
      base.maxCampuses =
        ov.overrideValue === null ? null : Number(ov.overrideValue);
    } else if (ov.overrideKey.startsWith("feature:")) {
      const featureKey = ov.overrideKey.slice("feature:".length) as keyof PlanFeatures;
      if (featureKey in base.features) {
        base.features[featureKey] = Boolean(ov.overrideValue);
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

export async function assertCampusQuota(
  tx: DbTransaction,
  tenantId: string
): Promise<ResolvedEntitlements> {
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
