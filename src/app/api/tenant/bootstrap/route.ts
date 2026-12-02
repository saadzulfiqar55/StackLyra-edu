import { NextResponse } from "next/server";
import { and, desc, eq, ne } from "drizzle-orm";
import { requireTenantSession } from "@/core/auth/session";
import { hasTenantPermission } from "@/core/auth/permissions";
import type { TenantRole } from "@/db/schema/tenant";
import { sanitizeUserRow } from "@/core/auth/state-scoper";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { isTenantReadOnlyLocked, withTenantDb } from "@/core/db/tenant-db";
import { schoolTodayIso } from "@/core/time";
import type { DbTransaction } from "@/db";
import { resolveTenantEntitlements } from "@/core/saas/entitlements";
import { billingInvoices, plans, subscriptions } from "@/db/schema/platform";
import { campuses, tenantAuditLogs, users } from "@/db/schema/tenant";
import { schoolPreferences } from "@/db/schema/admissions";
import { attendanceRecords, attendanceSessions } from "@/db/schema/attendance";
import { SisService } from "@/modules/sis/sis.service";
import { FeesService } from "@/modules/fees/fees.service";
import { AccountingService } from "@/modules/accounting/accounting.service";
import { teacherSectionScope } from "@/modules/timetable/teacher-scope";

const EMPTY_FEES = { feeHeads: [], structures: [], discounts: [], challans: [], payments: [] };
const EMPTY_LEDGER = {
  accounts: [],
  entries: [],
  fiscalPeriods: [],
  pagination: { page: 1, limit: 100, total: 0, totalPages: 1 },
};
const EMPTY_DIRECTORY = { classes: [], sections: [], students: [] };

/**
 * Loads the workspace for an ALREADY-VERIFIED signed-in user.
 * Uses at most 2 parallel read transactions so a single load never saturates
 * Vercel's small per-instance Postgres connection pool.
 */
async function loadWorkspace(tenantId: string, userId: string, role: TenantRole) {
  const read = <T,>(fn: (tx: DbTransaction) => Promise<T>) =>
    withTenantDb(tenantId, (tx) => fn(tx), { mode: "read", actorUserId: userId });

  const canViewStudents = hasTenantPermission(role, "sis:students:view");
  const canViewFees = hasTenantPermission(role, "fees:challan:view");
  const canViewLedgerRole = hasTenantPermission(role, "accounting:ledger:view");
  const canManageUsers = hasTenantPermission(role, "users:manage");
  const canViewAttendance = hasTenantPermission(role, "attendance:view");
  const canManageBilling = hasTenantPermission(role, "billing:manage");
  const canManageSettings = hasTenantPermission(role, "settings:manage");
  const canViewPayroll = hasTenantPermission(role, "payroll:view");
  const todayIso = schoolTodayIso();

  const [core, finance] = await Promise.all([
    // TX 1: Tenant, entitlements, billing metadata, campuses, staff, directory & today's attendance
    withTenantDb(
      tenantId,
      async (tx, tenant) => {
        const entitlements = await resolveTenantEntitlements(tx, tenantId);
        const [prefRow] = await tx
          .select({
            useCustomBranding: schoolPreferences.useCustomBranding,
            brandName: schoolPreferences.brandName,
            brandLogoUrl: schoolPreferences.brandLogoUrl,
          })
          .from(schoolPreferences)
          .where(eq(schoolPreferences.tenantId, tenantId))
          .limit(1);
        const branding = {
          useCustomBranding: prefRow?.useCustomBranding ?? false,
          brandName: prefRow?.brandName ?? "",
          brandLogoUrl: prefRow?.brandLogoUrl ?? "",
        };
        const campusRows = await tx.select().from(campuses).where(eq(campuses.tenantId, tenantId));
        const [subRow] = await tx
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.tenantId, tenantId))
          .limit(1);
        const allPlans = canManageBilling
          ? await tx.select().from(plans).where(eq(plans.isActive, true))
          : [];
        const invoices = canManageBilling
          ? await tx
              .select()
              .from(billingInvoices)
              .where(eq(billingInvoices.tenantId, tenantId))
              .orderBy(desc(billingInvoices.createdAt))
          : [];
        const userRows = canManageUsers
          ? (
              await tx
                .select()
                .from(users)
                .where(eq(users.tenantId, tenantId))
                .orderBy(desc(users.createdAt))
            ).map(sanitizeUserRow)
          : [];

        let directory = EMPTY_DIRECTORY as Awaited<ReturnType<typeof SisService.listDirectory>>;
        let sessions: Array<typeof attendanceSessions.$inferSelect> = [];
        let records: Array<typeof attendanceRecords.$inferSelect> = [];

        if (canViewStudents || canViewAttendance) {
          const sectionScope = await teacherSectionScope(tx, tenantId, { id: userId, role });
          if (canViewStudents) {
            directory = await SisService.listDirectory(tx, tenantId, {
              includeSensitive: hasTenantPermission(role, "sis:students:write"),
              sectionScope,
            });
          }
          if (canViewAttendance) {
            const rawSessions = await tx
              .select()
              .from(attendanceSessions)
              .where(
                and(
                  eq(attendanceSessions.tenantId, tenantId),
                  eq(attendanceSessions.attendanceDate, todayIso)
                )
              );
            const recordRows = await tx
              .select({ record: attendanceRecords })
              .from(attendanceRecords)
              .innerJoin(attendanceSessions, eq(attendanceRecords.sessionId, attendanceSessions.id))
              .where(
                and(
                  eq(attendanceRecords.tenantId, tenantId),
                  eq(attendanceSessions.attendanceDate, todayIso)
                )
              );
            if (sectionScope) {
              sessions = rawSessions.filter((x) => sectionScope.has(x.sectionId));
              const allowedIds = new Set(sessions.map((x) => x.id));
              records = recordRows.map((r) => r.record).filter((r) => allowedIds.has(r.sessionId));
            } else {
              sessions = rawSessions;
              records = recordRows.map((r) => r.record);
            }
          }
        }

        const safeTenant =
          canManageSettings || canManageBilling
            ? tenant
            : {
                ...tenant,
                settings: {
                  ...tenant.settings,
                  email: undefined,
                  phone: undefined,
                },
              };

        const safeSub = subRow
          ? canManageBilling
            ? subRow
            : {
                ...subRow,
                providerCustomerId: null,
                providerSubscriptionId: null,
              }
          : null;

        return {
          tenant: safeTenant,
          branding,
          entitlements,
          campusRows,
          subRow: safeSub,
          allPlans,
          invoices,
          userRows,
          directory,
          sessions,
          records,
        };
      },
      { mode: "read", actorUserId: userId }
    ),

    // TX 2: Fees + Ledger + Audit Trail (only if role has fee or ledger access)
    canViewFees || canViewLedgerRole
      ? read(async (tx) => {
          const fees = canViewFees
            ? await FeesService.listFeesSnapshot(tx, tenantId)
            : EMPTY_FEES;
          let ledger: Awaited<ReturnType<typeof AccountingService.listLedgerWithBalances>> = EMPTY_LEDGER;
          let auditLogs: Array<typeof tenantAuditLogs.$inferSelect> = [];
          if (canViewLedgerRole) {
            const ent = await resolveTenantEntitlements(tx, tenantId);
            if (ent.features.ledger) {
              ledger = await AccountingService.listLedgerWithBalances(tx, tenantId, {
                includePayrollDetails: canViewPayroll,
              });
              auditLogs = await tx
                .select()
                .from(tenantAuditLogs)
                .where(
                  canViewPayroll
                    ? eq(tenantAuditLogs.tenantId, tenantId)
                    : and(eq(tenantAuditLogs.tenantId, tenantId), ne(tenantAuditLogs.module, "PAYROLL"))
                )
                .orderBy(desc(tenantAuditLogs.createdAt))
                .limit(50);
            }
          }
          return { fees, ledger, auditLogs };
        })
      : Promise.resolve({ fees: EMPTY_FEES, ledger: EMPTY_LEDGER, auditLogs: [] }),
  ]);

  return {
    tenant: { ...core.tenant, isReadOnlyLocked: isTenantReadOnlyLocked(core.tenant) },
    branding: core.branding,
    entitlements: core.entitlements,
    subscription: core.subRow,
    plans: core.allPlans,
    billingInvoices: core.invoices,
    campuses: core.campusRows,
    classes: core.directory.classes,
    sections: core.directory.sections,
    students: core.directory.students,
    fees: finance.fees,
    ledger: finance.ledger,
    users: core.userRows,
    attendanceToday: {
      date: todayIso,
      sessions: core.sessions,
      records: core.records,
    },
    auditLogs: finance.auditLogs,
  };
}

export async function GET() {
  try {
    const actor = await requireTenantSession();
    const workspace = await loadWorkspace(actor.tenantId, actor.id, actor.role);
    return NextResponse.json({ actor, ...workspace });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
