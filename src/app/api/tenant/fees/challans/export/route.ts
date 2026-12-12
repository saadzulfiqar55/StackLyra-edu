import { NextRequest } from "next/server";
import { and, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { feeChallanLines, feeChallans } from "@/db/schema/finance";
import { schoolPreferences } from "@/db/schema/admissions";
import { classes, enrollments, guardians, sections, studentGuardians, students } from "@/db/schema/sis";
import { tenantRoute } from "@/core/http/tenant-route";
import { isValidBillingMonth } from "@/core/time";

/**
 * Returns complete, enriched fee challan data (single or batch up to 1,000)
 * for generating 3-copy Bank/School/Parent PDF challans with itemized fee lines
 * and school custom branding.
 */
export async function GET(req: NextRequest) {
  return tenantRoute("fees:challan:view", "read", async ({ tx, actor, tenant }) => {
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

    const filters = [eq(feeChallans.tenantId, tenantId)];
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
      if (search) {
        const pattern = `%${search.replace(/[%_]/g, "")}%`;
        filters.push(or(ilike(feeChallans.challanNo, pattern), ilike(feeChallans.billingMonth, pattern))!);
      }
    }

    const challanRows = await tx
      .select()
      .from(feeChallans)
      .where(and(...filters))
      .orderBy(desc(feeChallans.createdAt))
      .limit(1000);

    if (challanRows.length === 0) {
      return { school, challans: [] };
    }

    const challanIds = challanRows.map((c) => c.id);
    const studentIds = Array.from(new Set(challanRows.map((c) => c.studentId)));

    const [lineRows, studentRows, enrollmentRows, guardianLinks, classRows, sectionRows] =
      await Promise.all([
        tx
          .select()
          .from(feeChallanLines)
          .where(
            and(
              eq(feeChallanLines.tenantId, tenantId),
              inArray(feeChallanLines.challanId, challanIds)
            )
          ),
        tx
          .select()
          .from(students)
          .where(and(eq(students.tenantId, tenantId), inArray(students.id, studentIds))),
        tx
          .select()
          .from(enrollments)
          .where(and(eq(enrollments.tenantId, tenantId), inArray(enrollments.studentId, studentIds))),
        tx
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
          ),
        tx.select().from(classes).where(eq(classes.tenantId, tenantId)),
        tx.select().from(sections).where(eq(sections.tenantId, tenantId)),
      ]);

    const linesByChallan = new Map<string, typeof lineRows>();
    for (const l of lineRows) {
      const arr = linesByChallan.get(l.challanId) ?? [];
      arr.push(l);
      linesByChallan.set(l.challanId, arr);
    }

    const studentMap = new Map(studentRows.map((s) => [s.id, s]));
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

    const enriched = challanRows
      .map((c) => {
        const stu = studentMap.get(c.studentId);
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
            name: stu ? `${stu.firstName} ${stu.lastName}`.trim() : "Student",
            admissionNo: stu?.admissionNo ?? "",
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
      })
      .filter((item) => (!classId ? true : item.student.classId === classId));

    return { school, challans: enriched };
  });
}
