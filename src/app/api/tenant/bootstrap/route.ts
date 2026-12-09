import { NextResponse } from "next/server";
import { and, desc, eq, ne } from "drizzle-orm";
import { withAuthenticatedTenantDb } from "@/core/auth/session";
import { hasTenantPermission } from "@/core/auth/permissions";
import { sanitizeUserRow } from "@/core/auth/state-scoper";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { isTenantReadOnlyLocked } from "@/core/db/tenant-db";
import { schoolTodayIso } from "@/core/time";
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
 * Loads the workspace in ONE single authenticated RLS transaction:
 * eliminates separate session-check & parallel transactions and avoids
 * querying `resolveTenantEntitlements()` twice, keeping pool pressure to 1 slot.
 */
export async function GET() {
  try {
    const payload = await withAuthenticatedTenantDb(
      { mode: "read" },
      async ({ tx, actor, tenant }) => {
        const tenantId = actor.tenantId;
        const role = actor.role;

        const canViewStudents = hasTenantPermission(role, "sis:students:view");
        const canViewFees = hasTenantPermission(role, "fees:challan:view");
        const canViewLedgerRole = hasTenantPermission(role, "accounting:ledger:view");
        const canManageUsers = hasTenantPermission(role, "users:manage");
        const canViewAttendance = hasTenantPermission(role, "attendance:view");
        const canManageBilling = hasTenantPermission(role, "billing:manage");
        const canManageSettings = hasTenantPermission(role, "settings:manage");
        const canViewPayroll = hasTenantPermission(role, "payroll:view");
        const todayIso = schoolTodayIso();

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

        const campusRows = await tx
          .select()
          .from(campuses)
          .where(eq(campuses.tenantId, tenantId));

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
          const sectionScope = await teacherSectionScope(tx, tenantId, { id: actor.id, role });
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

        const fees = canViewFees
          ? await FeesService.listFeesSnapshot(tx, tenantId)
          : EMPTY_FEES;

        let ledger: Awaited<ReturnType<typeof AccountingService.listLedgerWithBalances>> =
          EMPTY_LEDGER;
        let auditLogs: Array<typeof tenantAuditLogs.$inferSelect> = [];
        if (canViewLedgerRole && entitlements.features.ledger) {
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
          actor,
          tenant: { ...safeTenant, isReadOnlyLocked: isTenantReadOnlyLocked(safeTenant) },
          branding,
          entitlements,
          subscription: safeSub,
          plans: allPlans,
          billingInvoices: invoices,
          campuses: campusRows,
          classes: directory.classes,
          sections: directory.sections,
          students: directory.students,
          fees,
          ledger,
          users: userRows,
          attendanceToday: {
            date: todayIso,
            sessions,
            records,
          },
          auditLogs,
        };
      }
    );

    return NextResponse.json(payload);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
