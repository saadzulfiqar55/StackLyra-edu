import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  billingInvoices,
  plans,
  platformAuditLogs,
  subscriptions,
  tenantEntitlementOverrides,
  tenants,
  type BillingCycle,
  type PlanCode,
} from "@/db/schema/platform";
import type { AuthenticatedPlatformActor } from "@/core/auth/session";
import { DomainError } from "@/core/db/http-errors";
import {
  provisionSchoolTenant,
  type ProvisionSchoolInput,
} from "@/core/saas/provision.service";

export const PlatformService = {
  async getOverview() {
    const db = getDb();
    const allTenants = await db
      .select()
      .from(tenants)
      .orderBy(desc(tenants.createdAt));

    const allSubs = await db
      .select({
        tenantId: subscriptions.tenantId,
        billingCycle: subscriptions.billingCycle,
        status: subscriptions.status,
        currentPeriodEnd: subscriptions.currentPeriodEnd,
        planCode: plans.code,
        planName: plans.name,
        monthlyPriceMinor: plans.monthlyPriceMinor,
        annualPriceMinor: plans.annualPriceMinor,
        maxStudents: plans.maxStudents,
      })
      .from(subscriptions)
      .innerJoin(plans, eq(subscriptions.planId, plans.id));

    const subByTenant = new Map(allSubs.map((s) => [s.tenantId, s]));

    // Aggregate usage via SECURITY DEFINER function (zero PII)
    const usageRes = await db.execute<{
      tenant_id: string;
      active_students: number;
      total_staff: number;
      total_campuses: number;
    }>(sql`SELECT * FROM platform_tenant_usage_summary()`);

    const usageByTenant = new Map(
      usageRes.rows.map((r) => [
        r.tenant_id,
        {
          activeStudents: Number(r.active_students || 0),
          totalStaff: Number(r.total_staff || 0),
          totalCampuses: Number(r.total_campuses || 0),
        },
      ])
    );

    const overrides = await db.select().from(tenantEntitlementOverrides);
    const overridesByTenant = new Map<string, typeof overrides>();
    for (const ov of overrides) {
      const list = overridesByTenant.get(ov.tenantId) || [];
      list.push(ov);
      overridesByTenant.set(ov.tenantId, list);
    }

    let mrrMinor = 0;
    let activeCount = 0;
    let trialingCount = 0;
    let pastDueCount = 0;
    let suspendedCount = 0;
    let totalStudentsAcrossPlatform = 0;

    const enrichedTenants = allTenants.map((t) => {
      const sub = subByTenant.get(t.id);
      const usage = usageByTenant.get(t.id) || {
        activeStudents: 0,
        totalStaff: 0,
        totalCampuses: 0,
      };
      totalStudentsAcrossPlatform += usage.activeStudents;

      if (t.status === "ACTIVE") {
        activeCount += 1;
        if (sub) {
          mrrMinor +=
            sub.billingCycle === "ANNUAL"
              ? Math.round(sub.annualPriceMinor / 12)
              : sub.monthlyPriceMinor;
        }
      } else if (t.status === "TRIALING") {
        trialingCount += 1;
      } else if (t.status === "PAST_DUE") {
        pastDueCount += 1;
      } else if (t.status === "SUSPENDED") {
        suspendedCount += 1;
      }

      return {
        ...t,
        planCode: sub?.planCode ?? "STARTER",
        planName: sub?.planName ?? "Starter",
        billingCycle: sub?.billingCycle ?? "MONTHLY",
        maxStudents: sub?.maxStudents ?? 300,
        currentPeriodEnd: sub?.currentPeriodEnd ?? null,
        usage,
        overrides: overridesByTenant.get(t.id) || [],
      };
    });

    const [pendingIbftRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(billingInvoices)
      .where(eq(billingInvoices.status, "SUBMITTED_FOR_REVIEW"));

    return {
      kpis: {
        totalTenants: allTenants.length,
        activeCount,
        trialingCount,
        pastDueCount,
        suspendedCount,
        mrrMinor,
        totalStudentsAcrossPlatform,
        pendingIbftCount: Number(pendingIbftRow?.count ?? 0),
      },
      tenants: enrichedTenants,
    };
  },

  async listAuditLogs(opts: {
    page?: number;
    limit?: number;
    action?: string;
    search?: string;
  }) {
    const db = getDb();
    const page = Math.max(1, Math.floor(opts.page ?? 1));
    const limit = Math.min(100, Math.max(1, Math.floor(opts.limit ?? 25)));
    const offset = (page - 1) * limit;

    const conditions = [];
    const actionFilter = opts.action?.trim();
    if (actionFilter && actionFilter !== "ALL") {
      conditions.push(eq(platformAuditLogs.action, actionFilter));
    }
    const rawSearch = opts.search?.trim();
    if (rawSearch) {
      const escaped = rawSearch.replace(/[%_\\]/g, "\\$&");
      const pattern = `%${escaped}%`;
      conditions.push(
        or(
          ilike(platformAuditLogs.action, pattern),
          ilike(platformAuditLogs.entityType, pattern),
          ilike(platformAuditLogs.entityId, pattern),
          ilike(platformAuditLogs.ipAddress, pattern)
        )
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countRow] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(platformAuditLogs)
      .where(whereClause);
    const total = Number(countRow?.total ?? 0);

    const logs = await db
      .select()
      .from(platformAuditLogs)
      .where(whereClause)
      .orderBy(desc(platformAuditLogs.createdAt))
      .limit(limit)
      .offset(offset);

    return {
      logs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  },

  async listIbftInvoices(opts: { page?: number; limit?: number; status?: string }) {
    const db = getDb();
    const page = Math.max(1, Math.floor(opts.page ?? 1));
    const limit = Math.min(100, Math.max(1, Math.floor(opts.limit ?? 25)));
    const offset = (page - 1) * limit;

    const statusFilter = opts.status?.trim();
    const whereClause =
      statusFilter && statusFilter !== "ALL"
        ? eq(
            billingInvoices.status,
            statusFilter as typeof billingInvoices.$inferSelect.status
          )
        : undefined;

    const [countRow] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(billingInvoices)
      .where(whereClause);
    const total = Number(countRow?.total ?? 0);

    const rows = await db
      .select({
        invoice: billingInvoices,
        tenantName: tenants.name,
        tenantSlug: tenants.slug,
        planName: plans.name,
        planCode: plans.code,
      })
      .from(billingInvoices)
      .innerJoin(tenants, eq(billingInvoices.tenantId, tenants.id))
      .innerJoin(plans, eq(billingInvoices.planId, plans.id))
      .where(whereClause)
      .orderBy(desc(billingInvoices.createdAt))
      .limit(limit)
      .offset(offset);

    return {
      invoices: rows.map((row) => ({
        ...row.invoice,
        tenantName: row.tenantName,
        tenantSlug: row.tenantSlug,
        planName: row.planName,
        planCode: row.planCode,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  },

  async performTenantAction(
    tenantId: string,
    input:
      | { action: "SUSPEND" | "REACTIVATE" | "MARK_PAST_DUE"; reason?: string }
      | { action: "EXTEND_TRIAL"; extraDays: number; reason?: string }
      | {
          action: "SET_OVERRIDE";
          overrideKey: string;
          overrideValue: unknown;
          reason: string;
        },
    actor: AuthenticatedPlatformActor
  ) {
    const db = getDb();
    return db.transaction(async (tx) => {
      const [tenant] = await tx
        .select()
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1);
      if (!tenant) {
        throw new DomainError("TENANT_NOT_FOUND", 404, "Tenant not found.");
      }

      if (input.action === "SUSPEND") {
        await tx
          .update(tenants)
          .set({ status: "SUSPENDED", updatedAt: new Date() })
          .where(eq(tenants.id, tenantId));
        await tx
          .update(subscriptions)
          .set({ status: "SUSPENDED", updatedAt: new Date() })
          .where(eq(subscriptions.tenantId, tenantId));
      } else if (input.action === "REACTIVATE") {
        await tx
          .update(tenants)
          .set({ status: "ACTIVE", graceEndsAt: null, updatedAt: new Date() })
          .where(eq(tenants.id, tenantId));
        await tx
          .update(subscriptions)
          .set({ status: "ACTIVE", updatedAt: new Date() })
          .where(eq(subscriptions.tenantId, tenantId));
      } else if (input.action === "MARK_PAST_DUE") {
        const graceEndsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        await tx
          .update(tenants)
          .set({ status: "PAST_DUE", graceEndsAt, updatedAt: new Date() })
          .where(eq(tenants.id, tenantId));
        await tx
          .update(subscriptions)
          .set({ status: "PAST_DUE", updatedAt: new Date() })
          .where(eq(subscriptions.tenantId, tenantId));
      } else if (input.action === "EXTEND_TRIAL") {
        if (tenant.status === "ACTIVE") {
          throw new DomainError(
            "TENANT_ALREADY_ACTIVE",
            409,
            "Cannot extend trial on an active paid school."
          );
        }
        const base =
          tenant.trialEndsAt && tenant.trialEndsAt > new Date()
            ? tenant.trialEndsAt
            : new Date();
        const nextTrial = new Date(
          base.getTime() + input.extraDays * 24 * 60 * 60 * 1000
        );
        const nextGrace = new Date(
          nextTrial.getTime() + 7 * 24 * 60 * 60 * 1000
        );
        await tx
          .update(tenants)
          .set({
            status: "TRIALING",
            trialEndsAt: nextTrial,
            graceEndsAt: nextGrace,
            updatedAt: new Date(),
          })
          .where(eq(tenants.id, tenantId));
        await tx
          .update(subscriptions)
          .set({
            status: "TRIALING",
            currentPeriodEnd: nextTrial,
            updatedAt: new Date(),
          })
          .where(eq(subscriptions.tenantId, tenantId));
      } else if (input.action === "SET_OVERRIDE") {
        await tx
          .insert(tenantEntitlementOverrides)
          .values({
            tenantId,
            overrideKey: input.overrideKey,
            overrideValue: input.overrideValue,
            reason: input.reason,
            createdByPlatformUserId: actor.id,
          })
          .onConflictDoUpdate({
            target: [
              tenantEntitlementOverrides.tenantId,
              tenantEntitlementOverrides.overrideKey,
            ],
            set: {
              overrideValue: input.overrideValue,
              reason: input.reason,
              createdByPlatformUserId: actor.id,
            },
          });
      }

      await tx.insert(platformAuditLogs).values({
        actorPlatformUserId: actor.id,
        targetTenantId: tenantId,
        action: `PLATFORM_${input.action}`,
        entityType: "Tenant",
        entityId: tenantId,
        metadata: input as unknown as Record<string, unknown>,
      });

      return { ok: true };
    });
  },

  async reviewIbftInvoice(
    invoiceId: string,
    decision: "APPROVE" | "REJECT",
    reviewNotes: string,
    actor: AuthenticatedPlatformActor
  ) {
    const db = getDb();
    return db.transaction(async (tx) => {
      const [inv] = await tx
        .select()
        .from(billingInvoices)
        .where(eq(billingInvoices.id, invoiceId))
        .limit(1)
        .for("update");

      if (!inv) {
        throw new DomainError("INVOICE_NOT_FOUND", 404, "Billing invoice not found.");
      }
      // Only a submitted transfer slip can be approved or rejected, exactly once.
      if (inv.status !== "SUBMITTED_FOR_REVIEW") {
        throw new DomainError(
          "INVOICE_STATE_CONFLICT",
          409,
          `Invoice ${inv.invoiceNo} is ${inv.status}; only invoices awaiting review can be ${decision === "APPROVE" ? "approved" : "rejected"}.`
        );
      }

      const now = new Date();
      if (decision === "REJECT") {
        await tx
          .update(billingInvoices)
          .set({
            status: "FAILED",
            reviewedByPlatformUserId: actor.id,
            reviewedAt: now,
            reviewNotes,
            updatedAt: now,
          })
          .where(eq(billingInvoices.id, invoiceId));
      } else {
        const [sub] = await tx
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.id, inv.subscriptionId))
          .limit(1)
          .for("update");

        // Renewal paid early extends from the current paid-up date instead of
        // discarding the remaining days; trials and lapsed plans start today.
        const periodStart =
          sub && sub.status === "ACTIVE" && sub.currentPeriodEnd > now
            ? sub.currentPeriodEnd
            : now;
        const periodEnd = new Date(periodStart);
        if (inv.billingCycle === "ANNUAL") {
          periodEnd.setUTCFullYear(periodEnd.getUTCFullYear() + 1);
        } else {
          periodEnd.setUTCMonth(periodEnd.getUTCMonth() + 1);
        }

        await tx
          .update(billingInvoices)
          .set({
            status: "PAID",
            paidAt: now,
            reviewedByPlatformUserId: actor.id,
            reviewedAt: now,
            reviewNotes,
            updatedAt: now,
          })
          .where(eq(billingInvoices.id, invoiceId));

        await tx
          .update(subscriptions)
          .set({
            planId: inv.planId,
            billingCycle: inv.billingCycle,
            status: "ACTIVE",
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            updatedAt: now,
          })
          .where(eq(subscriptions.id, inv.subscriptionId));

        await tx
          .update(tenants)
          .set({
            status: "ACTIVE",
            graceEndsAt: null,
            updatedAt: now,
          })
          .where(eq(tenants.id, inv.tenantId));
      }

      await tx.insert(platformAuditLogs).values({
        actorPlatformUserId: actor.id,
        targetTenantId: inv.tenantId,
        action:
          decision === "APPROVE"
            ? "IBFT_INVOICE_APPROVED"
            : "IBFT_INVOICE_REJECTED",
        entityType: "BillingInvoice",
        entityId: inv.id,
        metadata: {
          invoiceNo: inv.invoiceNo,
          amountMinor: inv.amountMinor,
          ibftReferenceNo: inv.ibftReferenceNo,
          reviewNotes,
        },
      });

      return { ok: true };
    });
  },

  async provisionTenantAsPlatformAdmin(
    input: ProvisionSchoolInput & { initialStatus?: "TRIALING" | "ACTIVE" },
    actor: AuthenticatedPlatformActor
  ) {
    // Tenant creation, activation and the audit entry commit or roll back together.
    const provisioned = await provisionSchoolTenant(input, {
      afterCreate: async (tx, result) => {
        if (input.initialStatus === "ACTIVE") {
          const now = new Date();
          const periodEnd = new Date(now);
          if (input.billingCycle === "ANNUAL") {
            periodEnd.setUTCFullYear(periodEnd.getUTCFullYear() + 1);
          } else {
            periodEnd.setUTCMonth(periodEnd.getUTCMonth() + 1);
          }
          await tx
            .update(tenants)
            .set({ status: "ACTIVE", graceEndsAt: null, updatedAt: now })
            .where(eq(tenants.id, result.tenant.id));
          await tx
            .update(subscriptions)
            .set({
              status: "ACTIVE",
              currentPeriodStart: now,
              currentPeriodEnd: periodEnd,
              updatedAt: now,
            })
            .where(eq(subscriptions.tenantId, result.tenant.id));
          result.tenant = { ...result.tenant, status: "ACTIVE", graceEndsAt: null };
        }

        await tx.insert(platformAuditLogs).values({
          actorPlatformUserId: actor.id,
          targetTenantId: result.tenant.id,
          action: "PLATFORM_PROVISIONED_TENANT",
          entityType: "Tenant",
          entityId: result.tenant.id,
          metadata: {
            slug: result.tenant.slug,
            planCode: input.planCode,
            initialStatus: input.initialStatus || "TRIALING",
          },
        });
      },
    });

    return provisioned;
  },

  async updateTenantDetails(
    tenantId: string,
    input: {
      name?: string;
      customDomain?: string | null;
      planCode?: PlanCode;
      billingCycle?: BillingCycle;
    },
    actor: AuthenticatedPlatformActor
  ) {
    const db = getDb();
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1);
      if (!existing) {
        throw new DomainError("TENANT_NOT_FOUND", 404, "Tenant not found.");
      }

      const nextCustomDomain =
        input.customDomain !== undefined
          ? input.customDomain?.trim().toLowerCase() || null
          : existing.customDomain;
      const domainChanged = nextCustomDomain !== existing.customDomain;

      const [updated] = await tx
        .update(tenants)
        .set({
          name: input.name?.trim() || existing.name,
          customDomain: nextCustomDomain,
          ...(domainChanged ? { customDomainVerifiedAt: null } : {}),
          updatedAt: new Date(),
        })
        .where(eq(tenants.id, tenantId))
        .returning();

      if (input.planCode || input.billingCycle) {
        let nextPlanId: string | undefined;
        if (input.planCode) {
          const [plan] = await tx
            .select()
            .from(plans)
            .where(eq(plans.code, input.planCode))
            .limit(1);
          if (!plan) {
            throw new DomainError("PLAN_NOT_FOUND", 404, "Plan not found.");
          }
          nextPlanId = plan.id;
        }

        const [sub] = await tx
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.tenantId, tenantId))
          .limit(1);
        if (sub) {
          await tx
            .update(subscriptions)
            .set({
              planId: nextPlanId ?? sub.planId,
              billingCycle: input.billingCycle ?? sub.billingCycle,
              updatedAt: new Date(),
            })
            .where(eq(subscriptions.id, sub.id));
        }
      }

      await tx.insert(platformAuditLogs).values({
        actorPlatformUserId: actor.id,
        targetTenantId: tenantId,
        action: "PLATFORM_UPDATE_TENANT",
        entityType: "Tenant",
        entityId: tenantId,
        metadata: input as unknown as Record<string, unknown>,
      });

      return updated;
    });
  },

  async deleteTenant(tenantId: string, actor: AuthenticatedPlatformActor) {
    const db = getDb();
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1);
      if (!existing) {
        throw new DomainError("TENANT_NOT_FOUND", 404, "Tenant not found.");
      }

      // Authorise the cascade through the append-only ledger guards (transaction-local).
      await tx.execute(sql`SELECT set_config('app.allow_ledger_purge', 'on', true)`);
      await tx.delete(tenants).where(eq(tenants.id, tenantId));

      await tx.insert(platformAuditLogs).values({
        actorPlatformUserId: actor.id,
        action: "PLATFORM_DELETE_TENANT",
        entityType: "Tenant",
        entityId: tenantId,
        metadata: { slug: existing.slug, name: existing.name },
      });

      return { ok: true };
    });
  },
};
