import { NextRequest } from "next/server";
import { z } from "zod";
import { runIdempotent } from "@/core/db/idempotency";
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
      const raw = await readJson(req, 64 * 1024);
      const parsed = AdmissionFeePackageSchema.parse(raw);
      const bodyKey =
        raw && typeof raw === "object" && "idempotencyKey" in raw && typeof (raw as { idempotencyKey?: unknown }).idempotencyKey === "string"
          ? (raw as { idempotencyKey: string }).idempotencyKey.trim()
          : "";
      const idempotencyKey = bodyKey || req.headers.get("idempotency-key")?.trim() || "";

      const run = () =>
        FeeExtrasService.createAdmissionFeePackage(
          tx,
          actor.tenantId,
          {
            studentId: id,
            tuitionFeeMinor: toMinorUnits(parsed.tuitionFeePkr),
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

      if (idempotencyKey && idempotencyKey.length <= 120) {
        return runIdempotent(tx, actor.tenantId, "ADMISSION_PACKAGE", idempotencyKey, 201, run);
      }
      return run();
    },
    201
  );
}
