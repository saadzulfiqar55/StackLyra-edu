"use client";

export { examApi as staffApi, inputClass, textareaClass } from "@/components/exams/exam-api";

export type PaymentMode = "CASH" | "BANK_TRANSFER";
export type AttendanceStatus = "PRESENT" | "ABSENT" | "LATE" | "HALF_DAY" | "LEAVE";
export type ApprovalStatus = "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
export type StaffLoginRole = "PRINCIPAL" | "ACCOUNTANT" | "TEACHER";
export type OwnerDecision = "PENDING" | "APPROVED" | "REJECTED";
export type StaffCategory = "TEACHING" | "ADMIN" | "SUPPORT";
export type EmploymentType = "FULL_TIME" | "PART_TIME" | "CONTRACT" | "VISITING" | "PROBATION";
export type StaffShift = "MORNING" | "EVENING" | "FLEXIBLE";
export type StaffGender = "MALE" | "FEMALE" | "OTHER";
export type HiringSource = "WALK_IN" | "ONLINE" | "REFERRAL" | "JOB_BOARD" | "OTHER";
export type HiringStatus =
  | "APPLIED"
  | "SHORTLISTED"
  | "INTERVIEW"
  | "DEMO_CLASS"
  | "OFFERED"
  | "PENDING_APPROVAL"
  | "HIRED"
  | "REJECTED";

export interface StaffEducationEntry {
  degree: string;
  institution: string;
  fieldOfStudy: string;
  year: string;
  grade: string;
}

export interface StaffExperienceEntry {
  organization: string;
  role: string;
  fromYear: string;
  toYear: string;
  highlights: string;
}

export interface OfferedAllowanceEntry {
  componentId?: string;
  name: string;
  kind: "EARNING" | "DEDUCTION";
  amountMinor: number;
}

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
  gender: StaffGender | null;
  dateOfBirth: string | null;
  cnic: string;
  phone: string;
  email: string;
  address: string;
  photoUrl: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  staffCategory: StaffCategory;
  employmentType: EmploymentType;
  shift: StaffShift;
  designation: string;
  department: string;
  highestQualification: string;
  subjectsSpecialty: string;
  experienceYears: number;
  educationHistory: StaffEducationEntry[];
  experienceHistory: StaffExperienceEntry[];
  probationEndDate: string | null;
  contractEndDate: string | null;
  joinDate: string | null;
  leaveDate: string | null;
  status: "ACTIVE" | "LEFT";
  approvalStatus: ApprovalStatus;
  approvedAt: string | null;
  rejectionReason: string;
  requestedLoginRole: StaffLoginRole | null;
  requestedUsername: string;
  notes: string;
  userId: string | null;
  hasLogin?: boolean;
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

export interface HrSummary {
  total: number;
  active: number;
  left: number;
  pendingApproval: number;
  teaching: number;
  admin: number;
  support: number;
  probation: number;
  contract: number;
  departments: Array<{
    name: string;
    count: number;
    teaching: number;
    admin: number;
    support: number;
  }>;
  monthlyPayrollMinor: number | null;
}

export interface StaffDirectory {
  staff: StaffMember[];
  hrSummary: HrSummary;
  pendingCounts?: {
    staff: number;
    hiring: number;
    payroll: number;
    advances: number;
  };
  loginUsers: Array<{ id: string; fullName: string; username: string; role: string }>;
  components: SalaryComponent[];
  commonComponents: Array<{ name: string; kind: "EARNING" | "DEDUCTION" }>;
}

export interface StaffApplication {
  id: string;
  applicationNo: string;
  fullName: string;
  fatherName: string;
  gender: StaffGender | null;
  dateOfBirth: string | null;
  cnic: string;
  phone: string;
  alternatePhone: string;
  email: string;
  address: string;
  photoUrl: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  staffCategory: StaffCategory;
  appliedDesignation: string;
  department: string;
  employmentType: EmploymentType;
  shift: StaffShift;
  subjectsSpecialty: string;
  availableFrom: string | null;
  highestQualification: string;
  educationHistory: StaffEducationEntry[];
  experienceYears: number;
  experienceHistory: StaffExperienceEntry[];
  expectedSalaryMinor: number;
  offeredBasicMinor: number;
  offeredAllowances: OfferedAllowanceEntry[];
  offeredPaymentMode: PaymentMode;
  offeredBankName: string;
  offeredBankAccount: string;
  source: HiringSource;
  status: HiringStatus;
  ownerDecision: OwnerDecision;
  ownerDecidedAt: string | null;
  ownerDecisionNote: string;
  requestedLoginRole: StaffLoginRole | null;
  requestedUsername: string;
  interviewDate: string | null;
  interviewNotes: string;
  notes: string;
  hiredStaffId: string | null;
  hiredEmployeeCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HiringWorkspace {
  applications: StaffApplication[];
  pipelineCounts: Record<HiringStatus, number>;
  components: SalaryComponent[];
  canViewSalary?: boolean;
  settings: {
    slug: string;
    onlineHiringEnabled: boolean;
    onlineHiringNote: string;
  };
}

export interface PayrollRunSummary {
  id: string;
  periodKey: string;
  label: string;
  status: "DRAFT" | "PENDING_APPROVAL" | "FINALIZED" | "REJECTED";
  postingDate: string;
  finalizedAt: string | null;
  submittedAt?: string | null;
  rejectionReason?: string;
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
    status: "DRAFT" | "PENDING_APPROVAL" | "FINALIZED" | "REJECTED";
    daysInPeriod: number;
    deductAbsences: boolean;
    postingDate: string;
    rejectionReason?: string;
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
  approvalStatus: ApprovalStatus;
  rejectionReason: string;
  notes: string;
}

export const CATEGORY_LABEL: Record<StaffCategory, string> = {
  TEACHING: "Teaching Faculty",
  ADMIN: "Administration",
  SUPPORT: "Support Staff",
};

export const EMPLOYMENT_TYPE_LABEL: Record<EmploymentType, string> = {
  FULL_TIME: "Full-time",
  PART_TIME: "Part-time",
  CONTRACT: "Contract",
  VISITING: "Visiting",
  PROBATION: "Probation",
};

export const SHIFT_LABEL: Record<StaffShift, string> = {
  MORNING: "Morning",
  EVENING: "Evening",
  FLEXIBLE: "Flexible",
};

export const HIRING_STATUS_LABEL: Record<HiringStatus, string> = {
  APPLIED: "Applied",
  SHORTLISTED: "Shortlisted",
  INTERVIEW: "Interview",
  DEMO_CLASS: "Demo Class",
  OFFERED: "Offered",
  PENDING_APPROVAL: "Awaiting Owner",
  HIRED: "Hired",
  REJECTED: "Rejected",
};

export const APPROVAL_STATUS_LABEL: Record<ApprovalStatus, string> = {
  PENDING_APPROVAL: "Pending Owner",
  APPROVED: "Approved",
  REJECTED: "Rejected",
};

export const HIRING_SOURCE_LABEL: Record<HiringSource, string> = {
  WALK_IN: "Walk-in / HR Form",
  ONLINE: "Online Form",
  REFERRAL: "Referral",
  JOB_BOARD: "Job Board",
  OTHER: "Other",
};

export const DEPARTMENT_PRESETS: Record<StaffCategory, string[]> = {
  TEACHING: ["Academics", "Science", "Mathematics", "Computer Science", "Languages", "Islamic & Pak Studies", "Early Years / Montessori", "Sports & Physical Ed"],
  ADMIN: ["Administration", "Accounts & Finance", "Admissions & Front Desk", "Examinations", "IT & Labs", "HR & Operations"],
  SUPPORT: ["Security", "Housekeeping & Maintenance", "Transport", "Library", "Lab Assistant"],
};

export const DESIGNATION_PRESETS: Record<StaffCategory, string[]> = {
  TEACHING: ["Senior Subject Teacher", "Subject Teacher", "Montessori / Primary Teacher", "Science Teacher", "Computer Science Teacher", "Head of Department", "Sports Coach", "Qari / Islamiat Teacher"],
  ADMIN: ["Principal", "Vice Principal", "Academic Coordinator", "Accountant", "Admin Officer", "Receptionist / Front Desk", "Exam Controller", "IT Coordinator"],
  SUPPORT: ["Lab Assistant", "Librarian", "Office Clerk", "Security Guard", "Office Boy / Peon", "Driver", "Janitor / Sweeper"],
};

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

export const currentMonthIso = () => todayIso().slice(0, 7);

export const newIdempotencyKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export const MODE_LABEL: Record<PaymentMode, string> = { CASH: "Cash", BANK_TRANSFER: "Bank transfer" };
