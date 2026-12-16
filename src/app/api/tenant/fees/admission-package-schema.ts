import { z } from "zod";
import { isValidBillingMonth, isValidIsoDate } from "@/core/time";

const NonNegPkr = z.coerce.number().finite().min(0).max(50_000_000).default(0);

export const AdmissionFeePackageSchema = z
  .object({
    admissionFeePkr: NonNegPkr,
    registrationFeePkr: NonNegPkr,
    annualDuesPkr: NonNegPkr,
    acChargesPkr: NonNegPkr,
    securityFeePkr: NonNegPkr,
    installments: z.coerce.number().int().min(1).max(3).default(1),
    startMonth: z.string().refine(isValidBillingMonth, "Use YYYY-MM format (month 01-12)"),
    dueDate: z
      .string()
      .refine(isValidIsoDate, "Valid YYYY-MM-DD voucher due date is required")
      .optional(),
    issueFirstVoucherNow: z.boolean().default(true),
    includeMonthlyTuition: z.boolean().default(false),
  })
  .refine(
    (d) =>
      d.admissionFeePkr +
        d.registrationFeePkr +
        d.annualDuesPkr +
        d.acChargesPkr +
        d.securityFeePkr >
      0,
    { message: "Enter at least one admission fee amount." }
  )
  .refine((d) => !d.issueFirstVoucherNow || Boolean(d.dueDate), {
    message: "Select a due date for the fee voucher.",
    path: ["dueDate"],
  });

export type AdmissionFeePackagePayload = z.infer<typeof AdmissionFeePackageSchema>;
