import type { PlanCode, PlanFeatures, TenantStatus, BillingCycle, BillingInvoiceStatus, BillingProviderType } from "@/db/schema/platform";
import type { TenantRole } from "@/db/schema/tenant";
import type { AttendanceStatus } from "@/db/schema/attendance";
import type { EduPermission } from "@/core/auth/permissions";
import type { TenantBranding } from "@/core/branding";

export type WorkspaceTab =
  | "dashboard"
  | "students"
  | "fees"
  | "attendance"
  | "ledger"
  | "users"
  | "branding"
  | "billing"
  | "exams"
  | "timetable"
  | "calendar"
  | "admissions"
  | "staff"
  | "about";

export interface WorkspaceBootstrapData {
  actor: {
    id: string;
    tenantId: string;
    tenantSlug: string;
    campusId: string | null;
    username: string;
    fullName: string;
    email: string;
    role: TenantRole;
  };
  tenant: {
    id: string;
    slug: string;
    name: string;
    status: TenantStatus;
    trialEndsAt: string | null;
    graceEndsAt: string | null;
    currency: string;
    isReadOnlyLocked: boolean;
    settings?: {
      address?: string;
      phone?: string;
      email?: string;
      principalName?: string;
    };
  };
  branding?: TenantBranding;
  entitlements: {
    planCode: PlanCode;
    planName: string;
    maxStudents: number | null;
    maxStaff: number | null;
    maxCampuses: number | null;
    features: PlanFeatures;
  };
  subscription: {
    id: string;
    billingCycle: BillingCycle;
    status: TenantStatus;
    currentPeriodEnd: string;
  } | null;
  plans: Array<{
    id: string;
    code: PlanCode;
    name: string;
    description: string;
    monthlyPriceMinor: number;
    annualPriceMinor: number;
    maxStudents: number | null;
    features: PlanFeatures;
  }>;
  billingInvoices: Array<{
    id: string;
    invoiceNo: string;
    amountMinor: number;
    billingCycle: BillingCycle;
    provider: BillingProviderType;
    status: BillingInvoiceStatus;
    dueDate: string;
    ibftReferenceNo: string | null;
    ibftBankName: string | null;
    reviewNotes?: string | null;
    createdAt: string;
  }>;
  campuses: Array<{
    id: string;
    code: string;
    name: string;
    isPrimary: boolean;
  }>;
  classes: Array<{
    id: string;
    campusId: string;
    name: string;
    displayOrder: number;
    monthlyTuitionMinor: number;
  }>;
  sections: Array<{
    id: string;
    classId: string;
    name: string;
    capacity: number;
  }>;
  studyGroups?: Array<{
    id: string;
    classId: string;
    name: string;
  }>;
  students: Array<{
    id: string;
    admissionNo: string;
    firstName: string;
    lastName: string;
    gender: "MALE" | "FEMALE" | "OTHER" | null;
    bFormNo: string;
    bloodGroup: string;
    status: "ACTIVE" | "TRANSFERRED" | "GRADUATED" | "WITHDRAWN";
    admissionDate: string;
    classId: string | null;
    className: string;
    sectionId: string | null;
    studyGroupId: string | null;
    sectionName: string;
    rollNumber: string;
    guardianName: string;
    guardianPhone: string;
    guardianAddress: string;
    guardianRelationship: string;
  }>;
  fees: {
    feeHeads: Array<{
      id: string;
      code: string;
      name: string;
      isRecurring: boolean;
      defaultAmountMinor?: number;
    }>;
    structures: Array<{
      id: string;
      classId: string;
      feeHeadId: string;
      amountMinor: number;
      frequency: "MONTHLY" | "ANNUAL" | "ONE_TIME";
    }>;
    discounts: Array<{
      id: string;
      studentId: string;
      discountType: "PERCENT" | "FIXED_MINOR";
      value: number;
      reason: string;
    }>;
    challans: Array<{
      id: string;
      studentId: string;
      challanNo: string;
      billingMonth: string;
      issueDate: string;
      dueDate: string;
      grossAmountMinor: number;
      discountMinor: number;
      lateFeeMinor?: number;
      lateFeeWaivedMinor?: number;
      netPayableMinor: number;
      paidMinor: number;
      balanceMinor: number;
      status: "UNPAID" | "PARTIAL" | "PAID" | "VOID";
      lines: Array<{
        id: string;
        description: string;
        grossMinor: number;
        discountMinor: number;
        netMinor: number;
      }>;
    }>;
    payments: Array<{
      id: string;
      challanId: string;
      challanNo?: string | null;
      studentId: string;
      receiptNo: string;
      amountMinor: number;
      paymentMode: string;
      referenceNo: string;
      hasBankReceipt?: boolean;
      bankReceiptName?: string;
      collectedByName?: string | null;
      collectedAt: string;
      isReversed?: boolean;
    }>;
  };
  ledger: {
    accounts: Array<{
      id: string;
      code: string;
      name: string;
      type: string;
      totalDebitMinor: number;
      totalCreditMinor: number;
      netBalanceMinor: number;
    }>;
    entries: Array<{
      id: string;
      voucherNo: string;
      entryDate: string;
      fiscalPeriodKey: string;
      description: string;
      sourceType: string;
      isReversed: boolean;
      lines: Array<{
        id: string;
        accountLabel: string;
        debitMinor: number;
        creditMinor: number;
        memo: string;
      }>;
    }>;
    fiscalPeriods: Array<{
      id: string;
      periodKey: string;
      label: string;
      isLocked: boolean;
    }>;
    pagination?: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
    };
  };
  users: Array<{
    id: string;
    username: string;
    email: string;
    fullName: string;
    phone: string;
    role: TenantRole;
    isActive: boolean;
  }>;
  attendanceToday: {
    date: string;
    sessions: Array<{ id: string; sectionId: string; attendanceDate: string }>;
    records: Array<{
      sessionId: string;
      studentId: string;
      status: AttendanceStatus;
    }>;
  };
  auditLogs?: Array<{
    id: string;
    actorName: string;
    actorRole: string;
    module: string;
    action: string;
    summary: string;
    createdAt: string;
  }>;
}

export interface NavEntry {
  key: WorkspaceTab;
  label: string;
  permission?: EduPermission;
}
