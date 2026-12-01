import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { createPgPool } from "../src/db";
import { hashPassword } from "../src/core/auth/password";

dotenv.config({ path: ".env.local" });
dotenv.config();

async function main() {
  const migrationUrl =
    process.env.DATABASE_MIGRATION_URL?.trim() ||
    process.env.DATABASE_URL?.trim();

  if (!migrationUrl) {
    console.error(
      "Missing DATABASE_MIGRATION_URL or DATABASE_URL in .env.local."
    );
    process.exit(1);
  }

  const pool = createPgPool(migrationUrl);
  const client = await pool.connect();

  try {
    console.log("[db:migrate] Connected to PostgreSQL.");

    await client.query(`
      CREATE TABLE IF NOT EXISTS _stacklyra_migrations (
        id serial PRIMARY KEY,
        filename text NOT NULL UNIQUE,
        applied_at timestamptz NOT NULL DEFAULT now()
      );
    `);

    // Create the non-bypass runtime role first: migrations reference it in policies.
    // Ensure non-bypass runtime role `stacklyra_app` exists and current user can SET LOCAL ROLE to it
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stacklyra_app') THEN
          CREATE ROLE stacklyra_app NOLOGIN;
        END IF;
        EXECUTE format('GRANT stacklyra_app TO %I', current_user);
      END $$;
    `);
    const drizzleDir = path.join(process.cwd(), "drizzle");
    const sqlFiles = fs
      .readdirSync(drizzleDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    if (sqlFiles.length === 0) {
      throw new Error(
        "No SQL migrations found in drizzle/. Run `npm run db:generate` first."
      );
    }

    const appliedRes = await client.query<{ filename: string }>(
      "SELECT filename FROM _stacklyra_migrations"
    );
    const appliedSet = new Set(appliedRes.rows.map((r) => r.filename));

    for (const filename of sqlFiles) {
      if (appliedSet.has(filename)) {
        console.log(`[db:migrate] Skipping already applied: ${filename}`);
        continue;
      }

      const sqlText = fs.readFileSync(path.join(drizzleDir, filename), "utf-8");
      console.log(`[db:migrate] Applying ${filename}...`);
      await client.query("BEGIN");
      try {
        await client.query(sqlText);
        await client.query(
          "INSERT INTO _stacklyra_migrations (filename) VALUES ($1)",
          [filename]
        );
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    }

    await client.query(`
      GRANT USAGE ON SCHEMA public TO stacklyra_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO stacklyra_app;
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO stacklyra_app;

      -- Platform/control-plane tables: tenant code gets no access at all
      -- (platform_users holds the super-admin password hashes).
      REVOKE ALL ON
        platform_users, platform_audit_logs, billing_webhook_events, tenants,
        rate_limit_buckets, revoked_sessions, _stacklyra_migrations
      FROM stacklyra_app;
      REVOKE USAGE, SELECT ON SEQUENCE billing_invoice_no_seq FROM stacklyra_app;

      -- Append-only audit logs: tenant code may read & append, never mutate or delete.
      REVOKE UPDATE, DELETE ON tenant_audit_logs FROM stacklyra_app;

      -- Billing tables tenants need to see: read-only, row-scoped by RLS (migration 0003).
      REVOKE ALL ON subscriptions, billing_invoices, tenant_entitlement_overrides, plans FROM stacklyra_app;
      GRANT SELECT ON subscriptions, billing_invoices, tenant_entitlement_overrides, plans TO stacklyra_app;

      -- Aggregate counts for the platform console only; tenants must not enumerate other schools.
      REVOKE EXECUTE ON FUNCTION platform_tenant_usage_summary() FROM PUBLIC, stacklyra_app;
    `);
    console.log("[db:migrate] Configured NOBYPASSRLS role `stacklyra_app` and permissions.");

    // Seed SaaS Plans (idempotent upsert)
    const plansSeed = [
      {
        code: "STARTER",
        name: "Starter",
        description: "Essential SIS, fee challans, POS receipts & daily attendance for growing schools.",
        monthly_price_minor: 750_000, // PKR 7,500
        annual_price_minor: 7_500_000, // PKR 75,000
        max_students: 300,
        max_staff: 30,
        max_campuses: 1,
        features: {
          payroll: false,
          ledger: false,
          parentPortal: false,
          notifications: false,
          multiCampus: false,
          transport: false,
          library: false,
          customDomain: false,
        },
      },
      {
        code: "GROWTH",
        name: "Growth",
        description: "Full double-entry ledger, staff payroll, parent portal & automated fee notifications.",
        monthly_price_minor: 1_800_000, // PKR 18,000
        annual_price_minor: 18_000_000, // PKR 180,000
        max_students: 1200,
        max_staff: 120,
        max_campuses: 2,
        features: {
          payroll: true,
          ledger: true,
          parentPortal: true,
          notifications: true,
          multiCampus: false,
          transport: false,
          library: false,
          customDomain: false,
        },
      },
      {
        code: "ENTERPRISE",
        name: "Enterprise",
        description: "Unlimited students, multi-campus switching, transport, library & custom school domain.",
        monthly_price_minor: 4_000_000, // PKR 40,000
        annual_price_minor: 40_000_000, // PKR 400,000
        max_students: null,
        max_staff: null,
        max_campuses: null,
        features: {
          payroll: true,
          ledger: true,
          parentPortal: true,
          notifications: true,
          multiCampus: true,
          transport: true,
          library: true,
          customDomain: true,
        },
      },
    ];

    for (const p of plansSeed) {
      await client.query(
        `
        INSERT INTO plans (code, name, description, monthly_price_minor, annual_price_minor, currency, max_students, max_staff, max_campuses, features, is_active)
        VALUES ($1, $2, $3, $4, $5, 'PKR', $6, $7, $8, $9::jsonb, true)
        ON CONFLICT (code) DO UPDATE SET
          name = EXCLUDED.name,
          description = EXCLUDED.description,
          monthly_price_minor = EXCLUDED.monthly_price_minor,
          annual_price_minor = EXCLUDED.annual_price_minor,
          max_students = EXCLUDED.max_students,
          max_staff = EXCLUDED.max_staff,
          max_campuses = EXCLUDED.max_campuses,
          features = EXCLUDED.features,
          is_active = true;
        `,
        [
          p.code,
          p.name,
          p.description,
          p.monthly_price_minor,
          p.annual_price_minor,
          p.max_students,
          p.max_staff,
          p.max_campuses,
          JSON.stringify(p.features),
        ]
      );
    }
    console.log("[db:migrate] Seeded SaaS plans: STARTER, GROWTH, ENTERPRISE.");

    // Bootstrap Platform Super Admin (`saad`): created once, never silently overwritten.
    const existingAdmin = await client.query<{ id: string }>(
      "SELECT id FROM platform_users WHERE username = 'saad' LIMIT 1"
    );
    const adminPass = process.env.PLATFORM_ADMIN_PASSWORD?.trim() || "";
    const rotate = process.env.PLATFORM_ADMIN_RESET_PASSWORD?.trim() === "true";

    if (existingAdmin.rowCount === 0 || rotate) {
      if (adminPass.length < 12) {
        throw new Error(
          existingAdmin.rowCount === 0
            ? "PLATFORM_ADMIN_PASSWORD (min 12 chars) is required to bootstrap the platform super admin."
            : "PLATFORM_ADMIN_RESET_PASSWORD=true requires PLATFORM_ADMIN_PASSWORD (min 12 chars)."
        );
      }
      const passwordHash = await hashPassword(adminPass);
      if (existingAdmin.rowCount === 0) {
        await client.query(
          `
          INSERT INTO platform_users (username, email, full_name, password_hash, role, is_active)
          VALUES ('saad', 'saad@stacklyra.com', 'Saad (Platform Owner)', $1, 'PLATFORM_SUPER_ADMIN', true)
          `,
          [passwordHash]
        );
        console.log("[db:migrate] Bootstrapped Platform Super Admin: `saad`.");
      } else {
        await client.query(
          "UPDATE platform_users SET password_hash = $1 WHERE username = 'saad'",
          [passwordHash]
        );
        console.log("[db:migrate] Rotated Platform Super Admin password (PLATFORM_ADMIN_RESET_PASSWORD=true).");
      }
    } else {
      console.log("[db:migrate] Platform Super Admin exists; password left unchanged.");
    }
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("[db:migrate] Failed:", err);
  process.exit(1);
});
