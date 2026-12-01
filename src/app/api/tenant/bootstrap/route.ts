import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { readTenantSessionClaims, requireTenantSession } from "@/core/auth/session";
import { hasTenantPermission } from "@/core/auth/permissions";
import type { TenantRole } from "@/db/schema/tenant";
import { sanitizeUserRow } from "@/core/auth/state-scoper";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { isTenantReadOnlyLocked, withTenantDb } from "@/core/db/tenant-db";
import type { DbTransaction } from "@/db";
import { resolveTenantEntitlements } from "@/core/saas/entitlements";
import { billingInvoices, plans, subscriptions } from "@/db/schema/platform";
import { campuses, tenantAuditLogs, users } from "@/db/schema/tenant";
import { attendanceRecords, attendanceSessions } from "@/db/schema/attendance";
import { SisService } from "@/modules/sis/sis.service";
import { FeesService } from "@/modules/fees/fees.service";
import { AccountingService } from "@/modules/accounting/accounting.service";
import { teacherSectionScope } from "@/modules/timetable/teacher-scope";

const EMPTY_FEES = { feeHeads: [], structures: [], discounts: [], challans: [], payments: [] };
const EMPTY_LEDGER = { accounts: [], entries: [], fiscalPeriods: [] };
const EMPTY_DIRECTORY = { classes: [], sections: [], students: [] };

/**
 * Loads the whole workspace for the signed-in user.
 *
 * Performance: every query is a network round trip to Postgres, and queries on one
 * connection run one after another. Independent parts are therefore loaded in
 * parallel read-only transactions (each with its own RLS context), so the response
 * time is the slowest group instead of the sum of ~25 queries.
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
    const todayIso = new Date().toISOString().slice(0, 10);

    const [meta, directoryAndAttendance, fees, ledgerAndAudit] = await Promise.all([
      // 1. Tenant, plan, billing, campuses, staff
      withTenantDb(
        tenantId,
        async (tx, tenant) => {
          const entitlements = await resolveTenantEntitlements(tx, tenantId);
          const campusRows = await tx.select().from(campuses).where(eq(campuses.tenantId, tenantId));
          const [subRow] = await tx
            .select()
            .from(subscriptions)
            .where(eq(subscriptions.tenantId, tenantId))
            .limit(1);
          const allPlans = await tx.select().from(plans);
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
          return { tenant, entitlements, campusRows, subRow, allPlans, invoices, userRows };
        },
        { mode: "read", actorUserId: userId }
      ),

      // 2. Classes, sections, students + today's attendance
      canViewStudents || canViewAttendance
        ? read(async (tx) => {
            const sectionScope = await teacherSectionScope(tx, tenantId, { id: userId, role });
            const directory = canViewStudents
              ? await SisService.listDirectory(tx, tenantId, {
                  includeSensitive: hasTenantPermission(role, "sis:students:write"),
                  sectionScope,
                })
              : EMPTY_DIRECTORY;
            if (!canViewAttendance) return { directory, sessions: [], records: [] };
            const sessions = await tx
              .select()
              .from(attendanceSessions)
              .where(
                and(
                  eq(attendanceSessions.tenantId, tenantId),
                  eq(attendanceSessions.attendanceDate, todayIso)
                )
              );
            // Today's records via a join, so it doesn't wait on the session IDs above.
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
              const allowed = sessions.filter((x) => sectionScope.has(x.sectionId));
              const allowedIds = new Set(allowed.map((x) => x.id));
              return {
                directory,
                sessions: allowed,
                records: recordRows.map((r) => r.record).filter((r) => allowedIds.has(r.sessionId)),
              };
            }
            return { directory, sessions, records: recordRows.map((r) => r.record) };
          })
        : Promise.resolve({ directory: EMPTY_DIRECTORY, sessions: [], records: [] }),

      // 3. Fees
      canViewFees ? read((tx) => FeesService.listFeesSnapshot(tx, tenantId)) : Promise.resolve(EMPTY_FEES),

      // 4. Ledger + audit trail (ledger is a plan feature, checked in the same transaction)
      canViewLedgerRole
        ? read(async (tx) => {
            const ent = await resolveTenantEntitlements(tx, tenantId);
            if (!ent.features.ledger) return { ledger: EMPTY_LEDGER, auditLogs: [] };
            const ledger = await AccountingService.listLedgerWithBalances(tx, tenantId);
            const auditLogs = await tx
              .select()
              .from(tenantAuditLogs)
              .where(eq(tenantAuditLogs.tenantId, tenantId))
              .orderBy(desc(tenantAuditLogs.createdAt))
              .limit(50);
            return { ledger, auditLogs };
          })
        : Promise.resolve({ ledger: EMPTY_LEDGER, auditLogs: [] }),
    ]);

    return {
      tenant: { ...meta.tenant, isReadOnlyLocked: isTenantReadOnlyLocked(meta.tenant) },
      entitlements: meta.entitlements,
      subscription: meta.subRow || null,
      plans: meta.allPlans,
      billingInvoices: meta.invoices,
      campuses: meta.campusRows,
      classes: directoryAndAttendance.directory.classes,
      sections: directoryAndAttendance.directory.sections,
      students: directoryAndAttendance.directory.students,
      fees,
      ledger: ledgerAndAudit.ledger,
      users: meta.userRows,
      attendanceToday: {
        date: todayIso,
        sessions: directoryAndAttendance.sessions,
        records: directoryAndAttendance.records,
      },
      auditLogs: ledgerAndAudit.auditLogs,
    };
}

export async function GET() {
  try {
    // The signed session cookie already names the school and role, so start
    // loading in parallel with the DB session check instead of after it.
    // Nothing is returned until the check passes; if the stored role changed
    // since sign-in, the workspace is reloaded with the current role.
    const claims = await readTenantSessionClaims();
    if (!claims) {
      await requireTenantSession(); // throws the standard 401
    }
    const early = claims
      ? loadWorkspace(claims.tenantId, claims.userId, claims.role)
      : null;
    early?.catch(() => undefined); // surfaced below if it's actually used

    const actor = await requireTenantSession();
    const sameIdentity =
      claims &&
      claims.userId === actor.id &&
      claims.tenantId === actor.tenantId &&
      claims.role === actor.role;
    const workspace =
      sameIdentity && early
        ? await early
        : await loadWorkspace(actor.tenantId, actor.id, actor.role);

    return NextResponse.json({ actor, ...workspace });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
