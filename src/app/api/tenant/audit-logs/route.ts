import { NextRequest } from "next/server";
import { and, desc, eq, ilike, ne, or, sql } from "drizzle-orm";
import { hasTenantPermission } from "@/core/auth/permissions";
import { tenantRoute } from "@/core/http/tenant-route";
import { tenantAuditLogs } from "@/db/schema/tenant";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const rawPage = Number(sp.get("page") ?? 1);
  const rawLimit = Number(sp.get("limit") ?? 25);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(100, Math.floor(rawLimit)) : 25;
  const offset = (page - 1) * limit;
  const moduleFilter = (sp.get("module") || "").trim().toUpperCase().slice(0, 40);
  const rawSearch = (sp.get("search") || "").trim().slice(0, 120);

  return tenantRoute("accounting:ledger:view", "read", async ({ tx, actor }) => {
    const canViewPayroll = hasTenantPermission(actor.role, "payroll:view");
    const canManageStaff = hasTenantPermission(actor.role, "staff:manage");
    const conditions = [eq(tenantAuditLogs.tenantId, actor.tenantId)];

    if (!canViewPayroll) {
      conditions.push(ne(tenantAuditLogs.module, "PAYROLL"));
    }
    if (!canManageStaff) {
      conditions.push(ne(tenantAuditLogs.module, "HR"));
    }
    if (moduleFilter && moduleFilter !== "ALL") {
      if ((moduleFilter === "PAYROLL" && !canViewPayroll) || (moduleFilter === "HR" && !canManageStaff)) {
        return {
          logs: [],
          pagination: { page, limit, total: 0, totalPages: 1 },
        };
      }
      conditions.push(eq(tenantAuditLogs.module, moduleFilter));
    }
    if (rawSearch) {
      const escaped = rawSearch.replace(/[%_\\]/g, "\\$&");
      const pattern = `%${escaped}%`;
      conditions.push(
        or(
          ilike(tenantAuditLogs.actorName, pattern),
          ilike(tenantAuditLogs.action, pattern),
          ilike(tenantAuditLogs.module, pattern),
          ilike(tenantAuditLogs.summary, pattern)
        )!
      );
    }

    const whereClause = and(...conditions);

    const [countRow] = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(tenantAuditLogs)
      .where(whereClause);
    const total = Number(countRow?.total ?? 0);

    const logs = await tx
      .select()
      .from(tenantAuditLogs)
      .where(whereClause)
      .orderBy(desc(tenantAuditLogs.createdAt))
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
  });
}
