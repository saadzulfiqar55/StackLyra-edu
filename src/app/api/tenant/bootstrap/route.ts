import { NextResponse } from "next/server";
import { and, desc, eq, inArray } from "drizzle-orm";
import { requireTenantSession } from "@/core/auth/session";
import { hasTenantPermission } from "@/core/auth/permissions";
import { sanitizeUserRow } from "@/core/auth/state-scoper";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { isTenantReadOnlyLocked, withTenantDb } from "@/core/db/tenant-db";
import { resolveTenantEntitlements } from "@/core/saas/entitlements";
import { billingInvoices, plans, subscriptions } from "@/db/schema/platform";
import { campuses, tenantAuditLogs, users } from "@/db/schema/tenant";
import { attendanceRecords, attendanceSessions } from "@/db/schema/attendance";
import { SisService } from "@/modules/sis/sis.service";
import { FeesService } from "@/modules/fees/fees.service";
import { AccountingService } from "@/modules/accounting/accounting.service";

export async function GET() {
  try {
    const actor = await requireTenantSession();

    const payload = await withTenantDb(
      actor.tenantId,
      async (tx, tenant) => {
        const entitlements = await resolveTenantEntitlements(tx, tenant.id);
        const campusRows = await tx
          .select()
          .from(campuses)
          .where(eq(campuses.tenantId, tenant.id));

        const canViewStudents = hasTenantPermission(actor.role, "sis:students:view");
        const directory = canViewStudents
          ? await SisService.listDirectory(tx, tenant.id, {
              includeSensitive: hasTenantPermission(actor.role, "sis:students:write"),
            })
          : { classes: [], sections: [], students: [] };

        const canViewFees = hasTenantPermission(actor.role, "fees:challan:view");
        const fees = canViewFees
          ? await FeesService.listFeesSnapshot(tx, tenant.id)
          : {
              feeHeads: [],
              structures: [],
              discounts: [],
              challans: [],
              payments: [],
            };

        const canViewLedger =
          entitlements.features.ledger &&
          hasTenantPermission(actor.role, "accounting:ledger:view");
        const ledger = canViewLedger
          ? await AccountingService.listLedgerWithBalances(tx, tenant.id)
          : { accounts: [], entries: [], fiscalPeriods: [] };

        const canManageUsers = hasTenantPermission(actor.role, "users:manage");
        const userRows = canManageUsers
          ? (
              await tx
                .select()
                .from(users)
                .where(eq(users.tenantId, tenant.id))
                .orderBy(desc(users.createdAt))
            ).map(sanitizeUserRow)
          : [];

        const todayIso = new Date().toISOString().slice(0, 10);
        const canViewAttendance = hasTenantPermission(actor.role, "attendance:view");
        const todaySessions = canViewAttendance
          ? await tx
              .select()
              .from(attendanceSessions)
              .where(
                and(
                  eq(attendanceSessions.tenantId, tenant.id),
                  eq(attendanceSessions.attendanceDate, todayIso)
                )
              )
          : [];

        const todaySessionIds = todaySessions.map((s) => s.id);
        const todayRecords =
          todaySessionIds.length > 0
            ? await tx
                .select()
                .from(attendanceRecords)
                .where(
                  and(
                    eq(attendanceRecords.tenantId, tenant.id),
                    inArray(attendanceRecords.sessionId, todaySessionIds)
                  )
                )
            : [];

        const [subRow] = await tx
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.tenantId, tenant.id))
          .limit(1);

        const allPlans = await tx.select().from(plans);
        const invoices = hasTenantPermission(actor.role, "billing:manage")
          ? await tx
              .select()
              .from(billingInvoices)
              .where(eq(billingInvoices.tenantId, tenant.id))
              .orderBy(desc(billingInvoices.createdAt))
          : [];

        const auditLogs = canViewLedger
          ? await tx
              .select()
              .from(tenantAuditLogs)
              .where(eq(tenantAuditLogs.tenantId, tenant.id))
              .orderBy(desc(tenantAuditLogs.createdAt))
              .limit(50)
          : [];

        return {
          actor,
          tenant: {
            ...tenant,
            isReadOnlyLocked: isTenantReadOnlyLocked(tenant),
          },
          entitlements,
          subscription: subRow || null,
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
            sessions: todaySessions,
            records: todayRecords,
          },
          auditLogs,
        };
      },
      { mode: "read", actorUserId: actor.id }
    );

    return NextResponse.json(payload);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
