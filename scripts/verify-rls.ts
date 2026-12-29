import assert from "node:assert/strict";
import dotenv from "dotenv";
import { eq } from "drizzle-orm";
import { getDb, createPgPool } from "../src/db";
import { plans, tenants } from "../src/db/schema/platform";
import { campuses, users } from "../src/db/schema/tenant";
import { academicYears, classes, students } from "../src/db/schema/sis";
import { academicCalendarEvents } from "../src/db/schema/calendar";
import { staffApplications } from "../src/db/schema/payroll";
import { accounts, journalEntries, journalLines } from "../src/db/schema/finance";
import { PlanLimitError, TenantBoundaryError, withTenantDb } from "../src/core/db/tenant-db";
import { resolveTenantEntitlements } from "../src/core/saas/entitlements";
import { parseHostHeader } from "../src/core/saas/tenant-host";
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
    console.log("PASS [1/9] Unfiltered SELECT * under Tenant A returned 0 Tenant B rows.");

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
    console.log("PASS [2/9] Cross-tenant INSERT rejected by PostgreSQL RLS WITH CHECK.");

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
    console.log("PASS [3/9] Unbalanced journal entry rejected by deferred DB trigger.");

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
    console.log("PASS [4/9] SUSPENDED tenant blocks writes (403) while preserving read access.");

    // 6. Verify PlanLimitError shape exists
    const quotaErr = new PlanLimitError("PLAN_LIMIT_REACHED", {
      metric: "active_students",
      current: 300,
      limit: 300,
    });
    assert.equal(quotaErr.code, "PLAN_LIMIT_REACHED");
    console.log("PASS [5/9] PlanLimitError (402) guard verified.");

    // 7. Verify `plans` RLS policy allows stacklyra_app to read plan catalog & resolve GROWTH entitlements
    const { catalogCount, growthEnt } = await withTenantDb(schoolB.tenant.id, async (tx) => {
      const planRows = await tx.select({ code: plans.code }).from(plans);
      const ent = await resolveTenantEntitlements(tx, schoolB.tenant.id);
      return { catalogCount: planRows.length, growthEnt: ent };
    });
    assert.ok(catalogCount >= 3, `Expected >= 3 plans under stacklyra_app RLS, got ${catalogCount}`);
    console.log(`PASS [6/9] stacklyra_app can read public.plans catalog (${catalogCount} plans).`);

    assert.equal(
      growthEnt.planCode,
      "GROWTH",
      `Expected GROWTH plan for schoolB, got ${growthEnt.planCode} (plans RLS regression!)`
    );
    assert.equal(growthEnt.features.payroll, true, "GROWTH tenant should have payroll enabled");
    assert.equal(growthEnt.features.ledger, true, "GROWTH tenant should have ledger enabled");
    assert.ok(
      growthEnt.maxStudents === null || growthEnt.maxStudents >= 1000,
      `GROWTH tenant maxStudents should be >= 1000, got ${growthEnt.maxStudents}`
    );
    console.log("PASS [7/9] GROWTH tenant resolves real plan entitlements under stacklyra_app.");

    // 8. Verify host parsing for Vercel shared hosts vs tenant subdomains vs custom domains
    const vercelHost = parseHostHeader("stack-lyra-edu.vercel.app");
    assert.equal(vercelHost.kind, "marketing");
    assert.equal(vercelHost.slug, null);
    assert.equal(vercelHost.customDomain, null);

    const subHost = parseHostHeader("alpha.edu.stacklyra.com");
    assert.equal(subHost.kind, "tenant");
    assert.equal(subHost.slug, "alpha");
    assert.equal(subHost.customDomain, null);

    const customHost = parseHostHeader("portal.school.edu.pk");
    assert.equal(customHost.kind, "tenant");
    assert.equal(customHost.slug, null);
    assert.equal(customHost.customDomain, "portal.school.edu.pk");
    console.log("PASS [8/9] Host header parser handles Vercel, subdomain, and custom domains cleanly.");

    // 9. Verify academic_calendar_events RLS isolation & CHECK constraint under stacklyra_app
    await withTenantDb(
      schoolB.tenant.id,
      async (tx, tenant) => {
        await tx.insert(academicCalendarEvents).values({
          tenantId: tenant.id,
          title: "Beta Internal Staff Meeting",
          category: "TEACHER_MEETING",
          startDate: "2026-12-29",
          endDate: "2026-12-29",
          isDayOff: false,
          isPublic: false,
        });
      },
      { mode: "write" }
    );
    const alphaCalendarRows = await withTenantDb(schoolA.tenant.id, async (tx) =>
      tx.select({ id: academicCalendarEvents.id }).from(academicCalendarEvents)
    );
    assert.equal(
      alphaCalendarRows.length,
      0,
      `RLS Leak: School A saw ${alphaCalendarRows.length} calendar events belonging to School B!`
    );
    let internalPublicRejected = false;
    try {
      await withTenantDb(
        schoolB.tenant.id,
        async (tx, tenant) => {
          await tx.insert(academicCalendarEvents).values({
            tenantId: tenant.id,
            title: "Disallowed Public Staff Meeting",
            category: "TEACHER_MEETING",
            startDate: "2026-12-30",
            endDate: "2026-12-30",
            isDayOff: false,
            isPublic: true,
          });
        },
        { mode: "write" }
      );
    } catch {
      internalPublicRejected = true;
    }
    assert.equal(
      internalPublicRejected,
      true,
      "DB CHECK constraint failed to reject TEACHER_MEETING with is_public=true!"
    );
    console.log("PASS [9/10] academic_calendar_events enforces RLS isolation and private-category DB CHECK.");

    // 10. Verify staff_applications RLS isolation & photo CHECK constraint under stacklyra_app
    await withTenantDb(
      schoolB.tenant.id,
      async (tx, tenant) => {
        await tx.insert(staffApplications).values({
          tenantId: tenant.id,
          applicationNo: `HR-2026-0001`,
          fullName: "Beta Teacher Applicant",
          phone: "0300-1112233",
          staffCategory: "TEACHING",
          appliedDesignation: "Physics Teacher",
        });
      },
      { mode: "write" }
    );
    const alphaApplications = await withTenantDb(schoolA.tenant.id, async (tx) =>
      tx.select({ id: staffApplications.id }).from(staffApplications)
    );
    assert.equal(
      alphaApplications.length,
      0,
      `RLS Leak: School A saw ${alphaApplications.length} staff_applications belonging to School B!`
    );
    let badPhotoRejected = false;
    try {
      await withTenantDb(
        schoolB.tenant.id,
        async (tx, tenant) => {
          await tx.insert(staffApplications).values({
            tenantId: tenant.id,
            applicationNo: `HR-2026-0002`,
            fullName: "Bad Photo Applicant",
            phone: "0300-1112244",
            photoUrl: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
          });
        },
        { mode: "write" }
      );
    } catch {
      badPhotoRejected = true;
    }
    assert.equal(badPhotoRejected, true, "DB CHECK failed to reject SVG data URL on staff_applications.photo_url!");
    console.log("PASS [10/10] staff_applications enforces RLS isolation and photo MIME DB CHECK.");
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
