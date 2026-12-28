import { NextRequest } from "next/server";
import { z } from "zod";
import { hasTenantPermission } from "@/core/auth/permissions";
import { DomainError } from "@/core/db/http-errors";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { toMinorUnits } from "@/core/money";
import { isValidIsoDate } from "@/core/time";
import { teacherSectionScope } from "@/modules/timetable/teacher-scope";
import { SisService } from "@/modules/sis/sis.service";
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";
import { AdmissionFeePackageSchema } from "../fees/admission-package-schema";

const OptionalIsoDate = z
  .string()
  .trim()
  .refine((v) => !v || isValidIsoDate(v), "Use valid YYYY-MM-DD calendar date")
  .transform((v) => v || undefined)
  .optional();

const AdmitStudentSchema = z.object({
  classId: z.string().uuid(),
  sectionId: z.string().uuid(),
  studyGroupId: z.string().uuid().nullable().optional(),
  firstName: z.string().trim().min(1, "Enter the student's full name.").max(160),
  lastName: z.string().trim().max(80).optional().default(""),
  dateOfBirth: OptionalIsoDate,
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
  bFormNo: z.string().trim().max(40).optional(),
  bloodGroup: z.string().trim().max(10).optional(),
  admissionDate: OptionalIsoDate,
  rollNumber: z.string().trim().max(20).optional(),
  existingGuardianId: z.string().uuid().optional(),
  guardian: z.object({
    fullName: z.string().trim().min(2).max(100),
    phone: z.string().trim().min(5).max(30),
    whatsappPhone: z.string().trim().max(30).optional(),
    cnic: z.string().trim().max(30).optional(),
    email: z.string().trim().max(120).optional(),
    address: z.string().trim().max(240).optional(),
    relationship: z.enum(["FATHER", "MOTHER", "GUARDIAN"]).optional(),
  }),
  admissionFeePackage: AdmissionFeePackageSchema.optional(),
});

export async function GET() {
  return tenantRoute("sis:students:view", "read", async ({ tx, actor }) =>
    SisService.listDirectory(tx, actor.tenantId, {
      includeSensitive: hasTenantPermission(actor.role, "sis:students:write"),
      sectionScope: await teacherSectionScope(tx, actor.tenantId, actor),
    })
  );
}

export async function POST(req: NextRequest) {
  return tenantRoute(
    "sis:students:write",
    "write",
    async ({ tx, actor }) => {
      const parsed = AdmitStudentSchema.parse(await readJson(req));
      const { admissionFeePackage, ...studentInput } = parsed;
      if (admissionFeePackage && !hasTenantPermission(actor.role, "fees:challan:generate")) {
        throw new DomainError(
          "FORBIDDEN",
          403,
          "Your role cannot schedule admission fee packages or issue vouchers."
        );
      }
      const admitted = await SisService.admitStudent(tx, actor.tenantId, studentInput, actor);
      let feePackage = null;
      if (admissionFeePackage) {
        feePackage = await FeeExtrasService.createAdmissionFeePackage(
          tx,
          actor.tenantId,
          {
            studentId: admitted.student.id,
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
      return { ...admitted, feePackage };
    },
    201
  );
}
