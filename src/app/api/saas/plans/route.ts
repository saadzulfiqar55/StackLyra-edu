import { NextRequest, NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { plans } from "@/db/schema/platform";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { isPublicSignupEnabled } from "@/core/saas/signup-gate";
import { clientIp, enforceRateLimit } from "@/core/security/rate-limit";

const DEFAULT_PUBLIC_PLANS = [
  {
    code: "STARTER",
    name: "Starter",
    description:
      "Essential SIS, fee challans, POS receipts & daily attendance for growing schools.",
    monthlyPriceMinor: 750_000,
    annualPriceMinor: 7_500_000,
    currency: "PKR",
    maxStudents: 300,
    maxStaff: 30,
    maxCampuses: 1,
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
    description:
      "Full double-entry ledger, staff payroll, parent portal & automated fee notifications.",
    monthlyPriceMinor: 1_800_000,
    annualPriceMinor: 18_000_000,
    currency: "PKR",
    maxStudents: 1200,
    maxStaff: 120,
    maxCampuses: 2,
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
    description:
      "Unlimited students, multi-campus switching, transport, library & custom school domain.",
    monthlyPriceMinor: 4_000_000,
    annualPriceMinor: 40_000_000,
    currency: "PKR",
    maxStudents: null,
    maxStaff: null,
    maxCampuses: null,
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

const PLANS_CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
};

export async function GET(req: NextRequest) {
  try {
    const publicSignupEnabled = isPublicSignupEnabled();
    if (!process.env.DATABASE_URL?.trim()) {
      return NextResponse.json(
        {
          plans: DEFAULT_PUBLIC_PLANS,
          source: "defaults",
          publicSignupEnabled,
        },
        { headers: PLANS_CACHE_HEADERS }
      );
    }
    await enforceRateLimit(`plans:ip:${clientIp(req)}`, 60, 60, "plan lookups");
    const db = getDb();
    const rows = await db
      .select()
      .from(plans)
      .where(eq(plans.isActive, true))
      .orderBy(asc(plans.monthlyPriceMinor));

    return NextResponse.json(
      {
        plans: rows.length > 0 ? rows : DEFAULT_PUBLIC_PLANS,
        source: rows.length > 0 ? "database" : "defaults",
        publicSignupEnabled,
      },
      { headers: PLANS_CACHE_HEADERS }
    );
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
