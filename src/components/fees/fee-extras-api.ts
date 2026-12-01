"use client";

export { examApi as feeApi, inputClass } from "@/components/exams/exam-api";
export { pkr, fromRupeeInput, todayIso } from "@/components/staff/staff-api";

export const COUNTER_MODES = [
  { value: "CASH", label: "Cash" },
  { value: "BANK_TRANSFER", label: "Bank transfer" },
  { value: "IBFT", label: "IBFT" },
  { value: "MOBILE_WALLET", label: "JazzCash / Easypaisa" },
  { value: "CHEQUE", label: "Cheque" },
  { value: "CARD", label: "Card" },
];

export const newIdempotencyKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export interface FamilySummary {
  guardianId: string;
  familyCode: string;
  guardianName: string;
  phone: string;
  dueMinor: number;
  children: Array<{ studentId: string; name: string; admissionNo: string; status: string; dueMinor: number }>;
}

export interface FamilyDetail {
  school: { name: string; address: string; phone: string };
  guardian: { id: string; familyCode: string; fullName: string; phone: string; cnic: string; address: string };
  children: Array<{ studentId: string; name: string; admissionNo: string; status: string; className: string | null; sectionName: string | null; advanceMinor: number }>;
  challans: Array<{
    id: string;
    studentId: string;
    challanNo: string;
    billingMonth: string;
    dueDate: string;
    netPayableMinor: number;
    lateFeeMinor: number;
    paidMinor: number;
    balanceMinor: number;
    status: string;
  }>;
  totalDueMinor: number;
}

export interface StudentAccount {
  items: Array<{ id: string; feeHeadId: string; feeHeadName: string; billingMonth: string; amountMinor: number; description: string; challanId: string | null; challanNo: string | null }>;
  wallet: {
    advanceMinor: number;
    depositHeldMinor: number;
    depositPaidMinor: number;
    entries: Array<{ id: string; kind: string; amountMinor: number; paymentMode: string; note: string; createdAt: string; challanNo: string | null }>;
  };
}

export const WALLET_KIND_LABEL: Record<string, string> = {
  ADVANCE_IN: "Advance received",
  ADVANCE_APPLIED: "Advance used",
  ADVANCE_RESTORED: "Advance returned (receipt reversed)",
  ADVANCE_REFUND: "Advance refunded",
  DEPOSIT_REFUND: "Deposit refunded",
};

/** "2026-12" → "Dec 2026" */
export const monthLabel = (m: string) => {
  const [y, mm] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mm - 1, 1)).toLocaleString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
};
