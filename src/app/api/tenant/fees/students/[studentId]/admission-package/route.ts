import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { toMinorUnits } from "@/core/money";
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";
import { AdmissionFeePackageSchema } from "@/app/api/tenant/fees/admission-package-schema";

type Ctx = { params: Promise<{ studentId: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { studentId } = await ctx.params;
  return tenantRoute(
    "fees:challan:generate",
    "write",
    async ({ tx, actor }) => {
      const id = z.string().uuid().parse(studentId);
      const parsed = AdmissionFeePackageSchema.parse(await readJson(req));
      return FeeExtrasService.createAdmissionFeePackage(
        tx,
        actor.tenantId,
        {
          studentId: id,
          admissionFeeMinor: toMinorUnits(parsed.admissionFeePkr),
          registrationFeeMinor: toMinorUnits(parsed.registrationFeePkr),
          annualDuesMinor: toMinorUnits(parsed.annualDuesPkr),
          acChargesMinor: toMinorUnits(parsed.acChargesPkr),
          securityFeeMinor: toMinorUnits(parsed.securityFeePkr),
          installments: parsed.installments,
          startMonth: parsed.startMonth,
          dueDate: parsed.dueDate,
          issueFirstVoucherNow: parsed.issueFirstVoucherNow,
          includeMonthlyTuition: parsed.includeMonthlyTuition,
        },
        actor
      );
    },
    201
  );
}
