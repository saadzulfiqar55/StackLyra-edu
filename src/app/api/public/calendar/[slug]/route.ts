import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { tenants } from "@/db/schema/platform";
import { DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import { isTenantReadOnlyLocked, withTenantDb } from "@/core/db/tenant-db";
import { clientIp, enforceRateLimit } from "@/core/security/rate-limit";
import { CalendarService } from "@/modules/calendar/calendar.service";

type Ctx = { params: Promise<{ slug: string }> };

/**
 * Public read-only Academic Calendar API (`/api/public/calendar/[slug]`).
 * Returns the school's branded academic calendar (National Holidays, Festivals,
 * Vacations, School Events, and Exam Schedules created in the Exams portal).
 */
export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    await enforceRateLimit(`calendar:get:ip:${clientIp(req)}`, 60, 60, "calendar loads");
    const slug = (await ctx.params).slug.trim().toLowerCase();
    if (!/^[a-z0-9-]{2,63}$/.test(slug)) {
      throw new DomainError("CALENDAR_NOT_FOUND", 404, "Academic calendar not found.");
    }

    const [school] = await getDb()
      .select()
      .from(tenants)
      .where(eq(tenants.slug, slug))
      .limit(1);

    if (
      !school ||
      !["TRIALING", "ACTIVE", "PAST_DUE"].includes(school.status) ||
      isTenantReadOnlyLocked(school)
    ) {
      throw new DomainError("CALENDAR_NOT_FOUND", 404, "Academic calendar not found.");
    }

    const rawYear = req.nextUrl.searchParams.get("year")?.trim() || "";
    const yearName = rawYear ? rawYear.slice(0, 60) : null;

    const payload = await withTenantDb(school.id, async (tx, tenant) =>
      CalendarService.getCalendar(tx, tenant, {
        yearName,
        publicOnly: true,
      })
    );

    return NextResponse.json(payload);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
