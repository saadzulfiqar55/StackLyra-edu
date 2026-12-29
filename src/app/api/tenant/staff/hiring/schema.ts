import { z } from "zod";
import { isValidIsoDate } from "@/core/time";
import {
  EducationEntrySchema,
  ExperienceEntrySchema,
  ProvisionStaffLoginSchema,
  SalaryPackageSchema,
  StaffPhotoSchema,
} from "../schema";

const isoDate = z.string().refine(isValidIsoDate, "Use a valid calendar date.");
const phone = z
  .string()
  .trim()
  .min(7, "Enter a valid phone number.")
  .max(30)
  .regex(/^[0-9+\-\s()]+$/, "Enter a valid phone number.");

export const OfferedAllowanceSchema = z.object({
  componentId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(80),
  kind: z.enum(["EARNING", "DEDUCTION"]).default("EARNING"),
  amountMinor: z.number().int().min(0).max(100_000_000_000),
});

export const HiringApplicationBody = z.object({
  fullName: z.string().trim().min(2, "Enter the applicant's full name.").max(120),
  fatherName: z.string().trim().max(120).optional(),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).nullable().optional(),
  dateOfBirth: isoDate.nullable().optional().or(z.literal("")),
  cnic: z
    .string()
    .trim()
    .regex(/^(\d{5}-?\d{7}-?\d|)$/, "CNIC should look like 12345-1234567-1.")
    .optional(),
  phone,
  alternatePhone: z.string().trim().max(30).optional(),
  email: z
    .string()
    .trim()
    .max(120)
    .refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Enter a valid email address.")
    .optional(),
  address: z.string().trim().max(300).optional(),
  photoUrl: StaffPhotoSchema,
  emergencyContactName: z.string().trim().max(120).optional(),
  emergencyContactPhone: z.string().trim().max(30).optional(),
  staffCategory: z.enum(["TEACHING", "ADMIN", "SUPPORT"]).default("TEACHING"),
  appliedDesignation: z.string().trim().max(80).optional(),
  department: z.string().trim().max(80).optional(),
  employmentType: z.enum(["FULL_TIME", "PART_TIME", "CONTRACT", "VISITING", "PROBATION"]).default("FULL_TIME"),
  shift: z.enum(["MORNING", "EVENING", "FLEXIBLE"]).default("MORNING"),
  subjectsSpecialty: z.string().trim().max(200).optional(),
  availableFrom: isoDate.nullable().optional().or(z.literal("")),
  highestQualification: z.string().trim().max(120).optional(),
  educationHistory: z.array(EducationEntrySchema).max(12).optional(),
  experienceYears: z.number().min(0).max(70).optional(),
  experienceHistory: z.array(ExperienceEntrySchema).max(12).optional(),
  expectedSalaryMinor: z.number().int().min(0).max(100_000_000_000).optional(),
  offeredBasicMinor: z.number().int().min(0).max(100_000_000_000).optional(),
  offeredAllowances: z.array(OfferedAllowanceSchema).max(25).optional(),
  offeredPaymentMode: z.enum(["CASH", "BANK_TRANSFER"]).optional(),
  offeredBankName: z.string().trim().max(80).optional(),
  offeredBankAccount: z.string().trim().max(40).optional(),
  source: z.enum(["WALK_IN", "ONLINE", "REFERRAL", "JOB_BOARD", "OTHER"]).optional(),
  status: z
    .enum(["APPLIED", "SHORTLISTED", "INTERVIEW", "DEMO_CLASS", "OFFERED", "PENDING_APPROVAL", "HIRED", "REJECTED"])
    .optional(),
  requestedLoginRole: z.enum(["PRINCIPAL", "ACCOUNTANT", "TEACHER"]).nullable().optional(),
  requestedUsername: z
    .string()
    .trim()
    .max(40)
    .refine((v) => v === "" || /^[a-zA-Z0-9._-]{3,40}$/.test(v), "Username must be 3-40 letters, digits, ., _ or -.")
    .optional(),
  interviewDate: isoDate.nullable().optional().or(z.literal("")),
  interviewNotes: z.string().trim().max(1500).optional(),
  notes: z.string().trim().max(1500).optional(),
});

export const HiringApplicationPatch = HiringApplicationBody.partial();

export const HireApplicationBody = z.object({
  employeeCode: z.string().trim().max(30).optional(),
  staffCategory: z.enum(["TEACHING", "ADMIN", "SUPPORT"]).optional(),
  designation: z.string().trim().max(80).optional(),
  department: z.string().trim().max(80).optional(),
  employmentType: z.enum(["FULL_TIME", "PART_TIME", "CONTRACT", "VISITING", "PROBATION"]).optional(),
  shift: z.enum(["MORNING", "EVENING", "FLEXIBLE"]).optional(),
  joinDate: isoDate.nullable().optional().or(z.literal("")),
  probationEndDate: isoDate.nullable().optional().or(z.literal("")),
  contractEndDate: isoDate.nullable().optional().or(z.literal("")),
  requestedLoginRole: z.enum(["PRINCIPAL", "ACCOUNTANT", "TEACHER"]).nullable().optional(),
  requestedUsername: z
    .string()
    .trim()
    .max(40)
    .refine((v) => v === "" || /^[a-zA-Z0-9._-]{3,40}$/.test(v), "Username must be 3-40 letters, digits, ., _ or -.")
    .optional(),
  notes: z.string().trim().max(1000).optional(),
  salaryPackage: SalaryPackageSchema.optional(),
  createLogin: ProvisionStaffLoginSchema.optional(),
});

export const HiringOwnerDecisionBody = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  reason: z.string().trim().max(400).optional(),
  hireOverrides: HireApplicationBody.omit({ createLogin: true }).optional(),
  createLogin: ProvisionStaffLoginSchema.optional(),
});

export const HiringSettingsBody = z.object({
  onlineHiringEnabled: z.boolean(),
  onlineHiringNote: z.string().trim().max(1000).default(""),
});
