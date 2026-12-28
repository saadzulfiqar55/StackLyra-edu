import { NextRequest } from "next/server";
import { z } from "zod";
import { hasTenantPermission } from "@/core/auth/permissions";
import { DomainError } from "@/core/db/http-errors";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { toMinorUnits } from "@/core/money";
import { isValidIsoDate } from "@/core/time";
import { AdmissionsService } from "@/modules/admissions/admissions.service";
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";
import { AdmissionFeePackageSchema } from "../../../../fees/admission-package-schema";

type Ctx = { params: Promise<{ id: string }> };

const Body = z.object({
  classId: z.string().uuid({ message: "Choose a class." }),
  sectionId: z.string().uuid({ message: "Choose a section." }),
  studyGroupId: z.string().uuid().nullable().optional().or(z.literal("")),
  firstName: z.string().trim().min(1, "Enter the student's full name.").max(160),
  lastName: z.string().trim().max(80).optional().default(""),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
  dateOfBirth: z
    .string()
    .trim()
    .refine((v) => !v || isValidIsoDate(v), "Use valid YYYY-MM-DD calendar date")
    .optional(),
  existingGuardianId: z.string().uuid().optional(),
  admissionFeePackage: AdmissionFeePackageSchema.optional(),
});

export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute(
    "sis:students:write",
    "write",
    async ({ tx, actor }) => {
      const b = Body.parse(await readJson(req));
      const { admissionFeePackage, ...admitInput } = b;
      if (admissionFeePackage && !hasTenantPermission(actor.role, "fees:challan:generate")) {
        throw new DomainError(
          "FORBIDDEN",
          403,
          "Your role cannot schedule admission fee packages or issue vouchers."
        );
      }
      const res = await AdmissionsService.admitFromInquiry(
        tx,
        actor.tenantId,
        z.string().uuid().parse(id),
        {
          ...admitInput,
          studyGroupId:
            admitInput.studyGroupId === "" ? null : admitInput.studyGroupId,
          dateOfBirth: admitInput.dateOfBirth || undefined,
        },
        actor
      );
      let feePackage = null;
      if (admissionFeePackage) {
        feePackage = await FeeExtrasService.createAdmissionFeePackage(
          tx,
          actor.tenantId,
          {
            studentId: res.student.id,
            tuitionFeeMinor: toMinorUnits(admissionFeePackage.tuitionFeePkr),
            admissionFeeMinor: toMinorUnits(admissionFeePackage.admissionFeePkr),
            registrationFeeMinor: toMinorUnits(admissionFeePackage.registrationFeePkr),
            annualDuesMinor: toMinorUnits(admissionFeePackage.annualDuesPkr),
            acChargesMinor: toMinorUnits(admissionFeePackage.acChargesPkr),
            securityFeeMinor: toMinorUnits(admissionFeePackage.securityFeePkr),
            installments: admissionFeePackage.installments,
            startMonth: admissionFeePackage.startMonth,
            dueDate: admissionFeePackage.dueDate,
            issueFirstVoucherNow: admissionFeePackage.issueFirstVoucherNow,
            includeMonthlyTuition: admissionFeePackage.includeMonthlyTuition,
          },
          actor
        );
      }
      return {
        studentId: res.student.id,
        admissionNo: res.student.admissionNo,
        familyCode: res.guardian.familyCode,
        feePackage,
      };
    },
    201
  );
}
