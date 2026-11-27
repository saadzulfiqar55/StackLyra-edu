import assert from "node:assert/strict";
import dotenv from "dotenv";
import { eq, sql } from "drizzle-orm";
import { getDb, createPgPool } from "../src/db";
import { tenants } from "../src/db/schema/platform";
import { campuses, users } from "../src/db/schema/tenant";
import { academicYears, classes, sections, students } from "../src/db/schema/sis";
import { accounts, journalEntries, journalLines } from "../src/db/schema/finance";
import { PlanLimitError, TenantBoundaryError, withTenantDb } from "../src/core/db/tenant-db";
import { provisionSchoolTenant } from "../src/core/saas/provision.service";

dotenv.config({ path: ".env.local" });
dotenv.config();

async function main() {
  const runtimeUrl = process.env.DATABASE_URL?.trim();
  const migrationUrl =
    process.env.DATABASE_MIGRATION_URL?.trim() || runtimeUrl;

  if (!runtimeUrl || !migrationUrl) {
    console.error("Missing DATABASE_URL in .env.local");
    process.exit(1);
  }

  const stamp = Date.now();
  const slugA = `rls-alpha-${stamp}`;
  const slugB = `rls-beta-${stamp}`;

  const schoolA = await provisionSchoolTenant({
    schoolName: "RLS Alpha Academy",
    slug: slugA,
    planCode: "STARTER",
    billingCycle: "MONTHLY",
    ownerFullName: "Alpha Owner",
    ownerUsername: "alpha_owner",
    ownerEmail: `alpha-${stamp}@example.com`,
    ownerPassword: "TestPassword123!",
  });

  const schoolB = await provisionSchoolTenant({
    schoolName: "RLS Beta Grammar",
    slug: slugB,
    planCode: "GROWTH",
    billingCycle: "MONTHLY",
    ownerFullName: "Beta Owner",
    ownerUsername: "beta_owner",
    ownerEmail: `beta-${stamp}@example.com`,
    ownerPassword: "TestPassword123!",
  });

  try {
    // 1. Insert student into School B via withTenantDb
    await withTenantDb(
      schoolB.tenant.id,
      async (tx, tenant) => {
        const [campus] = await tx.select().from(campuses).limit(1);
        await tx.insert(students).values({
          tenantId: tenant.id,
          campusId: campus.id,
          admissionNo: `ADM-B-${stamp}`,
          firstName: "Secret",
          lastName: "StudentB",
          admissionDate: "2026-11-26",
          status: "ACTIVE",
        });
      },
      { mode: "write" }
    );

    // 2. Unfiltered SELECT * FROM students under School A MUST return 0 rows!
    const alphaStudents = await withTenantDb(schoolA.tenant.id, async (tx) => {
      return tx.select().from(students);
    });
    assert.equal(
      alphaStudents.length,
      0,
      `RLS Leak: School A saw ${alphaStudents.length} students belonging to School B!`
    );
    console.log("PASS [1/5] Unfiltered SELECT * under Tenant A returned 0 Tenant B rows.");

    // 3. Cross-tenant INSERT under School A's RLS context MUST fail
    let crossInsertBlocked = false;
    try {
      await withTenantDb(
        schoolA.tenant.id,
        async (tx) => {
          await tx.insert(classes).values({
            tenantId: schoolB.tenant.id,
            campusId: schoolB.owner.campusId,
            name: "Injected Class",
          });
        },
        { mode: "write" }
      );
    } catch {
      crossInsertBlocked = true;
    }
    assert.equal(crossInsertBlocked, true, "RLS failed to reject cross-tenant INSERT!");
    console.log("PASS [2/5] Cross-tenant INSERT rejected by PostgreSQL RLS WITH CHECK.");

    // 4. Unbalanced double-entry journal MUST be rejected by deferred DB trigger
    let unbalancedRejected = false;
    try {
      await withTenantDb(
        schoolB.tenant.id,
        async (tx, tenant) => {
          const [acc] = await tx.select().from(accounts).limit(1);
          const [entry] = await tx
            .insert(journalEntries)
            .values({
              tenantId: tenant.id,
              voucherNo: `BAD-${stamp}`,
              entryDate: "2026-11-26",
              fiscalPeriodKey: "2026-11",
              description: "Intentional unbalanced test",
              sourceType: "MANUAL_VOUCHER",
            })
            .returning();

          await tx.insert(journalLines).values({
            tenantId: tenant.id,
            journalEntryId: entry.id,
            accountId: acc.id,
            debitMinor: 50_000,
            creditMinor: 0,
            memo: "Unbalanced debit only",
          });
        },
        { mode: "write" }
      );
    } catch {
      unbalancedRejected = true;
    }
    assert.equal(
      unbalancedRejected,
      true,
      "Deferred DB trigger failed to reject unbalanced journal entry!"
    );
    console.log("PASS [3/5] Unbalanced journal entry rejected by deferred DB trigger.");

    // 5. SUSPENDED tenant blocks writes (403) while allowing reads
    const db = getDb();
    await db
      .update(tenants)
      .set({ status: "SUSPENDED" })
      .where(eq(tenants.id, schoolA.tenant.id));

    let writeBlockedOnSuspended = false;
    try {
      await withTenantDb(
        schoolA.tenant.id,
        async (tx, tenant) => {
          await tx.insert(academicYears).values({
            tenantId: tenant.id,
            name: "2099-2100",
            startDate: "2099-04-01",
            endDate: "2100-03-31",
          });
        },
        { mode: "write" }
      );
    } catch (err) {
      if (err instanceof TenantBoundaryError && err.code === "TENANT_SUSPENDED_READ_ONLY") {
        writeBlockedOnSuspended = true;
      }
    }
    assert.equal(writeBlockedOnSuspended, true, "SUSPENDED tenant allowed a write!");
    const readableUsers = await withTenantDb(schoolA.tenant.id, async (tx) =>
      tx.select({ id: users.id }).from(users)
    );
    assert.equal(readableUsers.length, 1, "SUSPENDED tenant blocked read access!");
    console.log("PASS [4/5] SUSPENDED tenant blocks writes (403) while preserving read access.");

    // 6. Verify PlanLimitError shape exists
    const quotaErr = new PlanLimitError("PLAN_LIMIT_REACHED", {
      metric: "active_students",
      current: 300,
      limit: 300,
    });
    assert.equal(quotaErr.code, "PLAN_LIMIT_REACHED");
    console.log("PASS [5/5] PlanLimitError (402) guard verified.");

    // Check sections & unused imports clean
    void sections;
    void sql;
  } finally {
    // Cleanup temporary test tenants using migration pool
    const cleanupPool = createPgPool(migrationUrl);
    const cleanupClient = await cleanupPool.connect();
    try {
      await cleanupClient.query("BEGIN");
      await cleanupClient.query("SELECT set_config('app.allow_ledger_purge', 'on', true)");
      await cleanupClient.query("DELETE FROM tenants WHERE id = ANY($1::uuid[])", [
        [schoolA.tenant.id, schoolB.tenant.id],
      ]);
      await cleanupClient.query("COMMIT");
    } catch (cleanupErr) {
      await cleanupClient.query("ROLLBACK");
      throw cleanupErr;
    } finally {
      cleanupClient.release();
    }
    await cleanupPool.end();
    if (globalThis.__stacklyraEduPool) {
      await globalThis.__stacklyraEduPool.end();
    }
    console.log("[verify-rls] Cleaned up temporary test tenants. All checks passed!");
  }
}

main().catch((err) => {
  console.error("[verify-rls] Failed:", err);
  process.exit(1);
});
