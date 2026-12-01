import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { tenants } from "@/db/schema/platform";
import { DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { clientIp, enforceRateLimit } from "@/core/security/rate-limit";
import { AdmissionsService } from "@/modules/admissions/admissions.service";
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";
import { InquiryBody } from "@/app/api/tenant/admissions/schema";

type Ctx = { params: Promise<{ slug: string }> };

/**
 * The school's public admission form. No sign-in: it can only read the school's
 * name and class list, and only create an inquiry, and only while the school has
 * switched the form on. Submissions are rate limited per IP and per school.
 */
async function resolveSchool(slug: string) {
  const clean = slug.trim().toLowerCase();
  if (!/^[a-z0-9-]{2,63}$/.test(clean)) throw new DomainError("FORM_NOT_FOUND", 404, "Admission form not found.");
  const [t] = await getDb()
    .select({ id: tenants.id, name: tenants.name, status: tenants.status })
    .from(tenants)
    .where(eq(tenants.slug, clean))
    .limit(1);
  if (!t || !["TRIALING", "ACTIVE", "PAST_DUE"].includes(t.status)) throw new DomainError("FORM_NOT_FOUND", 404, "Admission form not found.");
  return t;
}

export async function GET(_req: NextRequest, ctx: Ctx) {
  try {
    const school = await resolveSchool((await ctx.params).slug);
    const data = await withTenantDb(school.id, async (tx) => {
      const prefs = await FeeExtrasService.getPreferences(tx, school.id);
      if (!prefs.onlineAdmissionEnabled) throw new DomainError("FORM_CLOSED", 404, "Online admissions are closed for this school.");
      return { schoolName: school.name, note: prefs.onlineAdmissionNote, classes: await AdmissionsService.classesForForm(tx, school.id) };
    });
    return NextResponse.json(data);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const school = await resolveSchool((await ctx.params).slug);
    const ip = clientIp(req);
    await enforceRateLimit(`apply:ip:${ip}`, 5, 3600, "applications from this connection");
    await enforceRateLimit(`apply:school:${school.id}`, 200, 86_400, "applications today");
    const raw = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    // Honeypot: real visitors never see or fill this field.
    if (typeof raw.website === "string" && raw.website.trim() !== "") {
      return NextResponse.json({ ok: true, inquiryNo: "" }, { status: 201 });
    }
    const b = InquiryBody.omit({ source: true, nextFollowUp: true, notes: true }).extend({ message: InquiryBody.shape.notes }).parse(raw);
    const res = await withTenantDb(
      school.id,
      async (tx) => {
        const prefs = await FeeExtrasService.getPreferences(tx, school.id);
        if (!prefs.onlineAdmissionEnabled) throw new DomainError("FORM_CLOSED", 404, "Online admissions are closed for this school.");
        return AdmissionsService.createInquiry(
          tx,
          school.id,
          {
            studentName: b.studentName,
            gender: b.gender ?? null,
            dateOfBirth: b.dateOfBirth || null,
            classId: b.classId || null,
            previousSchool: b.previousSchool,
            guardianName: b.guardianName,
            guardianPhone: b.guardianPhone,
            guardianEmail: b.guardianEmail || "",
            address: b.address,
            source: "ONLINE",
            notes: b.message ? `Message from parent: ${b.message}` : "",
          },
          null
        );
      },
      { mode: "write" }
    );
    return NextResponse.json({ ok: true, inquiryNo: res.inquiry.inquiryNo }, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
