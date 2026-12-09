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
    .select({ id: tenants.id, name: tenants.name, status: tenants.status, settings: tenants.settings })
    .from(tenants)
    .where(eq(tenants.slug, clean))
    .limit(1);
  if (!t || !["TRIALING", "ACTIVE", "PAST_DUE"].includes(t.status)) throw new DomainError("FORM_NOT_FOUND", 404, "Admission form not found.");
  return t;
}

export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    await enforceRateLimit(`apply:get:ip:${clientIp(req)}`, 30, 60, "form loads");
    const school = await resolveSchool((await ctx.params).slug);
    const data = await withTenantDb(school.id, async (tx) => {
      const prefs = await FeeExtrasService.getPreferences(tx, school.id);
      if (!prefs.onlineAdmissionEnabled) {
        // Return identical error code/message as nonexistent school to prevent slug enumeration.
        throw new DomainError("FORM_NOT_FOUND", 404, "Admission form not found.");
      }
      const catalog = await AdmissionsService.publicFormCatalog(tx, school.id);
      return {
        schoolName: prefs.useCustomBranding && prefs.brandName.trim() ? prefs.brandName.trim() : school.name,
        logoUrl: prefs.useCustomBranding ? prefs.brandLogoUrl : "",
        schoolAddress: catalog.campusAddress || school.settings?.address || "",
        schoolPhone: catalog.campusPhone || school.settings?.phone || "",
        note: prefs.onlineAdmissionNote,
        classes: catalog.classes,
        sections: catalog.sections,
        studyGroups: catalog.studyGroups,
        classSubjects: catalog.classSubjects,
        feeStructures: catalog.feeStructures,
      };
    });
    return NextResponse.json(data);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

const MAX_PUBLIC_BODY_BYTES = 256 * 1024; // 256 KB max (covers ~180 KB photo + form fields)

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const contentLength = Number(req.headers.get("content-length") || 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_PUBLIC_BODY_BYTES) {
      throw new DomainError("PAYLOAD_TOO_LARGE", 413, "Submission is too large. Please upload a smaller student photo.");
    }

    const ip = clientIp(req);
    await enforceRateLimit(`apply:ip:${ip}`, 5, 3600, "applications from this connection");
    const school = await resolveSchool((await ctx.params).slug);

    const rawText = await req.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_PUBLIC_BODY_BYTES) {
      throw new DomainError("PAYLOAD_TOO_LARGE", 413, "Submission is too large. Please upload a smaller student photo.");
    }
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
    // Honeypot: check before burning the school's daily quota.
    if (typeof raw.website === "string" && raw.website.trim() !== "") {
      return NextResponse.json({ ok: true, inquiryNo: "" }, { status: 201 });
    }
    const b = InquiryBody.omit({ source: true, nextFollowUp: true, notes: true }).extend({ message: InquiryBody.shape.notes }).parse(raw);
    const res = await withTenantDb(
      school.id,
      async (tx) => {
        const prefs = await FeeExtrasService.getPreferences(tx, school.id);
        if (!prefs.onlineAdmissionEnabled) {
          throw new DomainError("FORM_NOT_FOUND", 404, "Admission form not found.");
        }
        await enforceRateLimit(`apply:school:${school.id}`, 200, 86_400, "applications today");
        return AdmissionsService.createInquiry(
          tx,
          school.id,
          {
            studentName: b.studentName,
            gender: b.gender ?? null,
            dateOfBirth: b.dateOfBirth || null,
            bFormNo: b.bFormNo || "",
            classId: b.classId || null,
            sectionId: b.sectionId || null,
            studyGroupId: b.studyGroupId || null,
            photoUrl: b.photoUrl || "",
            previousSchool: b.previousSchool || "",
            guardianName: b.guardianName,
            guardianPhone: b.guardianPhone,
            alternatePhone: b.alternatePhone || "",
            guardianOccupation: b.guardianOccupation || "",
            guardianEmail: b.guardianEmail || "",
            address: b.address || "",
            province: b.province || "",
            city: b.city || "",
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
