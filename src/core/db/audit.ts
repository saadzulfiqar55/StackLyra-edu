import type { DbTransaction } from "@/db";
import { tenantAuditLogs } from "@/db/schema/tenant";

export async function appendTenantAuditLog(
  tx: DbTransaction,
  entry: {
    tenantId: string;
    actorUserId?: string | null;
    actorName: string;
    actorRole: string;
    module: string;
    action: string;
    entityType: string;
    entityId?: string | null;
    summary: string;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await tx.insert(tenantAuditLogs).values({
    tenantId: entry.tenantId,
    actorUserId: entry.actorUserId ?? null,
    actorName: entry.actorName,
    actorRole: entry.actorRole,
    module: entry.module,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    summary: entry.summary,
    metadata: entry.metadata ?? {},
  });
}
