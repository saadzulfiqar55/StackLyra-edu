"use client";

export { examApi as staffApi, inputClass } from "@/components/exams/exam-api";

export type PaymentMode = "CASH" | "BANK_TRANSFER";
export type AttendanceStatus = "PRESENT" | "ABSENT" | "LATE" | "HALF_DAY" | "LEAVE";

export interface SalaryComponent {
  id: string;
  name: string;
  kind: "EARNING" | "DEDUCTION";
  isActive: boolean;
}

export interface StaffMember {
  id: string;
  employeeCode: string;
  fullName: string;
  fatherName: string;
  cnic: string;
  phone: string;
  email: string;
  address: string;
  designation: string;
  department: string;
  joinDate: string | null;
  leaveDate: string | null;
  status: "ACTIVE" | "LEFT";
  notes: string;
  userId: string | null;
  login: { username: string | null; role: string | null; isActive: boolean | null } | null;
  salary: {
    basicMinor: number;
    paymentMode: PaymentMode;
    bankName: string;
    bankAccount: string;
    items: Array<{ componentId: string; amountMinor: number }>;
    advanceOutstandingMinor: number;
  } | null;
}

export interface StaffDirectory {
  staff: StaffMember[];
  loginUsers: Array<{ id: string; fullName: string; username: string; role: string }>;
  components: SalaryComponent[];
  commonComponents: Array<{ name: string; kind: "EARNING" | "DEDUCTION" }>;
}

export interface PayrollRunSummary {
  id: string;
  periodKey: string;
  label: string;
  status: "DRAFT" | "FINALIZED";
  postingDate: string;
  finalizedAt: string | null;
  staffCount: number;
  grossMinor: number;
  netMinor: number;
  paidMinor: number;
}

export interface Payslip {
  id: string;
  runId: string;
  staffId: string;
  employeeCode: string;
  staffName: string;
  designation: string;
  department: string;
  cnic: string;
  paymentMode: PaymentMode;
  bankName: string;
  bankAccount: string;
  basicMinor: number;
  allowancesMinor: number;
  unpaidDays: number;
  absenceDeductionMinor: number;
  bonusMinor: number;
  withholdingsMinor: number;
  otherDeductionMinor: number;
  advanceRecoveryMinor: number;
  grossMinor: number;
  netMinor: number;
  paidMinor: number;
  status: "UNPAID" | "PARTIAL" | "PAID";
  attendance: { present: number; absent: number; late: number; halfDay: number; leave: number; unmarked: number };
  lines: Array<{ name: string; kind: "EARNING" | "DEDUCTION"; amountMinor: number }>;
  remarks: string;
}

export interface PayrollRunDetail {
  school: { name: string; address: string; phone: string } | null;
  run: {
    id: string;
    periodKey: string;
    label: string;
    status: "DRAFT" | "FINALIZED";
    daysInPeriod: number;
    deductAbsences: boolean;
    postingDate: string;
  };
  totals: { grossMinor: number; deductionsMinor: number; netMinor: number; paidMinor: number };
  payslips: Payslip[];
  payments: Array<{
    id: string;
    payslipId: string;
    staffName: string;
    amountMinor: number;
    paymentMode: PaymentMode;
    referenceNo: string;
    paidOn: string;
  }>;
}

export interface StaffAdvance {
  id: string;
  staffId: string;
  staffName: string;
  employeeCode: string;
  issuedOn: string;
  amountMinor: number;
  monthlyInstallmentMinor: number;
  recoveredMinor: number;
  outstandingMinor: number;
  paymentMode: PaymentMode;
  notes: string;
}

/** "PKR 12,500" from paisa. */
export const pkr = (minor: number) =>
  `PKR ${(Math.round(minor) / 100).toLocaleString("en-PK", { maximumFractionDigits: 2 })}`;

/** Plain number for inputs, from paisa. */
export const toRupeeInput = (minor: number) => (minor ? String(Math.round(minor) / 100) : "");

/** Paisa from a rupee input; NaN when the text isn't a valid non-negative amount. */
export const fromRupeeInput = (text: string) => {
  const t = text.replace(/,/g, "").trim();
  if (t === "") return 0;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
};

export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const newIdempotencyKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export const MODE_LABEL: Record<PaymentMode, string> = { CASH: "Cash", BANK_TRANSFER: "Bank transfer" };
