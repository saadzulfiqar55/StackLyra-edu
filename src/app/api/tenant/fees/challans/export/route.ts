import { NextRequest } from "next/server";
import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { feeChallanLines, feeChallans } from "@/db/schema/finance";
import { schoolPreferences } from "@/db/schema/admissions";
import { classes, enrollments, guardians, sections, studentGuardians, students } from "@/db/schema/sis";
import { tenantRoute } from "@/core/http/tenant-route";
import { enforceRateLimit } from "@/core/security/rate-limit";
import { isValidBillingMonth } from "@/core/time";
import { formatStudentName } from "@/lib/student-name";

/**
 * Returns complete, enriched fee challan data (single or batch up to 1,000)
 * for generating 3-copy Bank/School/Parent PDF challans with itemized fee lines
 * and school custom branding. Filters by classId and student/challan search in SQL
 * before applying LIMIT 1000.
 */
export async function GET(req: NextRequest) {
  return tenantRoute("fees:challan:view", "read", async ({ tx, actor, tenant }) => {
    await enforceRateLimit(
      `fees:challan-export:${actor.tenantId}:${actor.id}`,
      20,
      60,
      "challan PDF exports"
    );
    const sp = req.nextUrl.searchParams;
    const rawId = sp.get("id")?.trim() || "";
    const id = rawId ? z.string().uuid().parse(rawId) : null;
    const rawClassId = sp.get("classId")?.trim() || "";
    const classId = rawClassId && rawClassId !== "ALL" ? z.string().uuid().parse(rawClassId) : null;
    const billingMonth = sp.get("billingMonth")?.trim() || "";
    const status = sp.get("status")?.trim().toUpperCase() || "OPEN";
    const search = sp.get("search")?.trim() || "";

    const tenantId = actor.tenantId;

    const [pref] = await tx
      .select({
        useCustomBranding: schoolPreferences.useCustomBranding,
        brandName: schoolPreferences.brandName,
        brandLogoUrl: schoolPreferences.brandLogoUrl,
      })
      .from(schoolPreferences)
      .where(eq(schoolPreferences.tenantId, tenantId))
      .limit(1);

    const school = {
      name:
        pref?.useCustomBranding && pref.brandName?.trim()
          ? pref.brandName.trim()
          : tenant.name,
      logoUrl:
        pref?.useCustomBranding && pref.brandLogoUrl?.trim()
          ? pref.brandLogoUrl.trim()
          : "",
      address: tenant.settings?.address || "",
      phone: tenant.settings?.phone || "",
      email: tenant.settings?.email || "",
    };

    const filters = [eq(feeChallans.tenantId, tenantId), eq(students.tenantId, tenantId)];
    if (id) {
      filters.push(eq(feeChallans.id, id));
    } else {
      if (status === "OPEN") {
        filters.push(inArray(feeChallans.status, ["UNPAID", "PARTIAL"]));
      } else if (["UNPAID", "PARTIAL", "PAID", "VOID"].includes(status)) {
        filters.push(eq(feeChallans.status, status as "UNPAID" | "PARTIAL" | "PAID" | "VOID"));
      }
      if (billingMonth && isValidBillingMonth(billingMonth)) {
        filters.push(eq(feeChallans.billingMonth, billingMonth));
      }
      if (classId) {
        filters.push(
          sql`EXISTS (
            SELECT 1 FROM enrollments e
             WHERE e.tenant_id = ${tenantId}::uuid
               AND e.class_id = ${classId}::uuid
               AND (
                 e.id = ${feeChallans.enrollmentId}
                 OR (${feeChallans.enrollmentId} IS NULL AND e.student_id = ${feeChallans.studentId} AND e.status = 'ENROLLED')
               )
          )`
        );
      }
      if (search) {
        const clean = search.slice(0, 100).replace(/[%_\\]/g, "\\$&");
        if (clean) {
          const pattern = `%${clean}%`;
          filters.push(
            or(
              ilike(feeChallans.challanNo, pattern),
              ilike(feeChallans.billingMonth, pattern),
              ilike(students.admissionNo, pattern),
              ilike(students.firstName, pattern),
              ilike(students.lastName, pattern),
              sql`btrim(concat_ws(' ', ${students.firstName}, nullif(nullif(trim(${students.lastName}), ''), '-'))) ILIKE ${pattern}`
            )!
          );
        }
      }
    }

    const joinedRows = await tx
      .select({
        challan: feeChallans,
        student: {
          id: students.id,
          firstName: students.firstName,
          lastName: students.lastName,
          admissionNo: students.admissionNo,
        },
      })
      .from(feeChallans)
      .innerJoin(students, eq(feeChallans.studentId, students.id))
      .where(and(...filters))
      .orderBy(desc(feeChallans.createdAt))
      .limit(1000);

    if (joinedRows.length === 0) {
      return { school, challans: [] };
    }

    const challanIds = joinedRows.map((r) => r.challan.id);
    const studentIds = Array.from(new Set(joinedRows.map((r) => r.challan.studentId)));

    // Run sequentially on the same transaction client (pg executes one query at a time per client).
    const lineRows = await tx
      .select()
      .from(feeChallanLines)
      .where(
        and(
          eq(feeChallanLines.tenantId, tenantId),
          inArray(feeChallanLines.challanId, challanIds)
        )
      );
    const enrollmentRows = await tx
      .select()
      .from(enrollments)
      .where(and(eq(enrollments.tenantId, tenantId), inArray(enrollments.studentId, studentIds)))
      .orderBy(desc(enrollments.createdAt));
    const guardianLinks = await tx
      .select({
        studentId: studentGuardians.studentId,
        isPrimary: studentGuardians.isPrimary,
        fullName: guardians.fullName,
        phone: guardians.phone,
        familyCode: guardians.familyCode,
      })
      .from(studentGuardians)
      .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
      .where(
        and(
          eq(studentGuardians.tenantId, tenantId),
          inArray(studentGuardians.studentId, studentIds)
        )
      );
    const classRows = await tx.select().from(classes).where(eq(classes.tenantId, tenantId));
    const sectionRows = await tx.select().from(sections).where(eq(sections.tenantId, tenantId));

    const linesByChallan = new Map<string, typeof lineRows>();
    for (const l of lineRows) {
      const arr = linesByChallan.get(l.challanId) ?? [];
      arr.push(l);
      linesByChallan.set(l.challanId, arr);
    }

    const classMap = new Map(classRows.map((c) => [c.id, c]));
    const sectionMap = new Map(sectionRows.map((s) => [s.id, s]));

    const enrollmentById = new Map(enrollmentRows.map((e) => [e.id, e]));
    const enrollmentByStudent = new Map<string, (typeof enrollmentRows)[number]>();
    for (const e of enrollmentRows) {
      if (!enrollmentByStudent.has(e.studentId) || e.status === "ENROLLED") {
        enrollmentByStudent.set(e.studentId, e);
      }
    }

    const guardianByStudent = new Map<
      string,
      { fullName: string; phone: string; familyCode: string }
    >();
    for (const g of guardianLinks) {
      if (!guardianByStudent.has(g.studentId) || g.isPrimary) {
        guardianByStudent.set(g.studentId, {
          fullName: g.fullName,
          phone: g.phone,
          familyCode: g.familyCode,
        });
      }
    }

    const enriched = joinedRows.map(({ challan: c, student: stu }) => {
      const enr =
        (c.enrollmentId ? enrollmentById.get(c.enrollmentId) : undefined) ??
        enrollmentByStudent.get(c.studentId);
      const cls = enr ? classMap.get(enr.classId) : undefined;
      const sec = enr ? sectionMap.get(enr.sectionId) : undefined;
      const g = guardianByStudent.get(c.studentId);

      return {
        id: c.id,
        challanNo: c.challanNo,
        billingMonth: c.billingMonth,
        issueDate: c.issueDate,
        dueDate: c.dueDate,
        status: c.status,
        grossAmountMinor: c.grossAmountMinor,
        discountMinor: c.discountMinor,
        lateFeeMinor: c.lateFeeMinor,
        lateFeeWaivedMinor: c.lateFeeWaivedMinor,
        netPayableMinor: c.netPayableMinor,
        paidMinor: c.paidMinor,
        balanceMinor: c.balanceMinor,
        student: {
          id: c.studentId,
          name: formatStudentName(stu.firstName, stu.lastName),
          admissionNo: stu.admissionNo,
          rollNumber: enr?.rollNumber ?? "",
          classId: enr?.classId ?? "",
          className: cls?.name ?? "",
          sectionName: sec?.name ?? "",
        },
        guardian: g ?? { fullName: "", phone: "", familyCode: "" },
        lines: (linesByChallan.get(c.id) ?? []).map((l) => ({
          description: l.description,
          grossMinor: l.grossMinor,
          discountMinor: l.discountMinor,
          netMinor: l.netMinor,
        })),
      };
    });

    return { school, challans: enriched };
  });
}
