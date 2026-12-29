import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { tenants } from "@/db/schema/platform";
import { campuses } from "@/db/schema/tenant";
import { DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import { isTenantReadOnlyLocked, withTenantDb } from "@/core/db/tenant-db";
import { readBoundedText } from "@/core/http/tenant-route";
import { clientIp, enforceRateLimit } from "@/core/security/rate-limit";
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";
import { HrHiringService } from "@/modules/payroll/hr-hiring.service";
import { HiringApplicationBody } from "@/app/api/tenant/staff/hiring/schema";

type Ctx = { params: Promise<{ slug: string }> };

async function resolveSchool(slug: string) {
  const clean = slug.trim().toLowerCase();
  if (!/^[a-z0-9-]{2,63}$/.test(clean)) {
    throw new DomainError("FORM_NOT_FOUND", 404, "Job application form not found.");
  }
  const [t] = await getDb()
    .select()
    .from(tenants)
    .where(eq(tenants.slug, clean))
    .limit(1);
  if (!t || !["TRIALING", "ACTIVE", "PAST_DUE"].includes(t.status) || isTenantReadOnlyLocked(t)) {
    throw new DomainError("FORM_NOT_FOUND", 404, "Job application form not found.");
  }
  return t;
}

export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    await enforceRateLimit(`hire:get:ip:${clientIp(req)}`, 30, 60, "hiring form loads");
    const school = await resolveSchool((await ctx.params).slug);
    const data = await withTenantDb(school.id, async (tx) => {
      const prefs = await FeeExtrasService.getPreferences(tx, school.id);
      if (!prefs.onlineHiringEnabled) {
        throw new DomainError("FORM_NOT_FOUND", 404, "Job application form not found.");
      }
      const [primaryCampus] = await tx
        .select({ address: campuses.address, phone: campuses.phone })
        .from(campuses)
        .where(and(eq(campuses.tenantId, school.id), eq(campuses.isActive, true)))
        .orderBy(desc(campuses.isPrimary))
        .limit(1);
      return {
        schoolName:
          prefs.useCustomBranding && prefs.brandName.trim() ? prefs.brandName.trim() : school.name,
        logoUrl: prefs.useCustomBranding ? prefs.brandLogoUrl : "",
        schoolAddress: primaryCampus?.address || school.settings?.address || "",
        schoolPhone: primaryCampus?.phone || school.settings?.phone || "",
        note: prefs.onlineHiringNote || "",
      };
    });
    return NextResponse.json(data);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

const MAX_PUBLIC_BODY_BYTES = 280 * 1024;

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const ip = clientIp(req);
    await enforceRateLimit(`hire:ip:${ip}`, 5, 3600, "job applications from this connection");
    const school = await resolveSchool((await ctx.params).slug);

    // Check enabled BEFORE JSON/Zod parsing so disabled forms and nonexistent slugs both return identical 404.
    const isEnabled = await withTenantDb(school.id, async (tx) => {
      const prefs = await FeeExtrasService.getPreferences(tx, school.id);
      return Boolean(prefs.onlineHiringEnabled);
    });
    if (!isEnabled) {
      throw new DomainError("FORM_NOT_FOUND", 404, "Job application form not found.");
    }

    const rawText = await readBoundedText(req, MAX_PUBLIC_BODY_BYTES);
    let raw: Record<string, unknown>;
    try {
      const parsed = rawText.trim() ? JSON.parse(rawText) : {};
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("not object");
      }
      raw = parsed as Record<string, unknown>;
    } catch {
      throw new DomainError("INVALID_JSON", 400, "Request body must be valid JSON.");
    }

    // Honeypot
    if (typeof raw.website === "string" && raw.website.trim() !== "") {
      return NextResponse.json({ ok: true, applicationNo: "" }, { status: 201 });
    }

    const parsed = HiringApplicationBody.omit({
      source: true,
      status: true,
      offeredBasicMinor: true,
      offeredAllowances: true,
      offeredPaymentMode: true,
      offeredBankName: true,
      offeredBankAccount: true,
      requestedLoginRole: true,
      requestedUsername: true,
      interviewDate: true,
      interviewNotes: true,
    }).parse(raw);

    const phoneKey = parsed.phone.replace(/\D+/g, "").slice(-10);
    if (phoneKey.length >= 7) {
      await enforceRateLimit(
        `hire:phone:${school.id}:${phoneKey}`,
        3,
        86_400,
        "job applications for this phone number today"
      );
    }

    const created = await withTenantDb(
      school.id,
      async (tx) => {
        const prefs = await FeeExtrasService.getPreferences(tx, school.id);
        if (!prefs.onlineHiringEnabled) {
          throw new DomainError("FORM_NOT_FOUND", 404, "Job application form not found.");
        }
        await enforceRateLimit(`hire:school:${school.id}`, 200, 86_400, "job applications today");
        return HrHiringService.createApplication(
          tx,
          school.id,
          { ...parsed, source: "ONLINE", status: "APPLIED" },
          null
        );
      },
      { mode: "write" }
    );

    return NextResponse.json({ ok: true, applicationNo: created.applicationNo }, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
