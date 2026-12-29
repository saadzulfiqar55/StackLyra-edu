import { z } from "zod";
import { isValidIsoDate } from "@/core/time";
import { isValidTypedDataUrl } from "@/lib/bank-receipt";

const isoDate = z.string().refine(isValidIsoDate, "Use a valid calendar date.");
const PHOTO_MIMES = ["image/png", "image/jpeg", "image/webp"] as const;

export const StaffPhotoSchema = z
  .string()
  .trim()
  .max(180_000, "Photo is too large (max ~100 KB after optimization).")
  .refine(
    (v) => v === "" || isValidTypedDataUrl(v, PHOTO_MIMES, 135_000, 180_000),
    "Photo must be a valid PNG, JPEG, or WebP image."
  )
  .optional();

export const EducationEntrySchema = z.object({
  degree: z.string().trim().max(100),
  institution: z.string().trim().max(140).default(""),
  fieldOfStudy: z.string().trim().max(100).default(""),
  year: z.string().trim().max(20).default(""),
  grade: z.string().trim().max(40).default(""),
});

export const ExperienceEntrySchema = z.object({
  organization: z.string().trim().max(140),
  role: z.string().trim().max(100).default(""),
  fromYear: z.string().trim().max(20).default(""),
  toYear: z.string().trim().max(20).default(""),
  highlights: z.string().trim().max(240).default(""),
});

export const SalaryPackageSchema = z.object({
  basicMinor: z.number().int("Amounts must be whole paisa.").min(0).max(100_000_000_000),
  paymentMode: z.enum(["CASH", "BANK_TRANSFER"]).default("CASH"),
  bankName: z.string().trim().max(80).default(""),
  bankAccount: z.string().trim().max(40).default(""),
  items: z
    .array(
      z.object({
        componentId: z.string().uuid(),
        amountMinor: z.number().int("Amounts must be whole paisa.").min(0).max(100_000_000_000),
      })
    )
    .max(40)
    .default([]),
});

export const ProvisionStaffLoginSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/, "Username may only contain letters, digits, ., _ or -."),
  email: z.string().trim().email("Enter a valid email address.").max(120),
  role: z.enum(["PRINCIPAL", "ACCOUNTANT", "TEACHER"]),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128),
});

export const StaffBody = z.object({
  employeeCode: z.string().trim().max(30).optional(),
  fullName: z.string().trim().min(2, "Enter the staff member's name.").max(120),
  fatherName: z.string().trim().max(120).optional(),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).nullable().optional(),
  dateOfBirth: isoDate.nullable().optional().or(z.literal("")),
  cnic: z
    .string()
    .trim()
    .regex(/^(\d{5}-?\d{7}-?\d|)$/, "CNIC should look like 12345-1234567-1.")
    .optional(),
  phone: z.string().trim().max(30).optional(),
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
  staffCategory: z.enum(["TEACHING", "ADMIN", "SUPPORT"]).optional(),
  employmentType: z.enum(["FULL_TIME", "PART_TIME", "CONTRACT", "VISITING", "PROBATION"]).optional(),
  shift: z.enum(["MORNING", "EVENING", "FLEXIBLE"]).optional(),
  designation: z.string().trim().max(80).optional(),
  department: z.string().trim().max(80).optional(),
  highestQualification: z.string().trim().max(120).optional(),
  subjectsSpecialty: z.string().trim().max(200).optional(),
  experienceYears: z.number().min(0).max(70).optional(),
  educationHistory: z.array(EducationEntrySchema).max(12).optional(),
  experienceHistory: z.array(ExperienceEntrySchema).max(12).optional(),
  probationEndDate: isoDate.nullable().optional().or(z.literal("")),
  contractEndDate: isoDate.nullable().optional().or(z.literal("")),
  joinDate: isoDate.nullable().optional().or(z.literal("")),
  leaveDate: isoDate.nullable().optional().or(z.literal("")),
  status: z.enum(["ACTIVE", "LEFT"]).optional(),
  requestedLoginRole: z.enum(["PRINCIPAL", "ACCOUNTANT", "TEACHER"]).nullable().optional(),
  requestedUsername: z
    .string()
    .trim()
    .max(40)
    .refine((v) => v === "" || /^[a-zA-Z0-9._-]{3,40}$/.test(v), "Username must be 3-40 letters, digits, ., _ or -.")
    .optional(),
  userId: z.string().uuid().nullable().optional(),
  notes: z.string().trim().max(1000).optional(),
  salaryPackage: SalaryPackageSchema.optional(),
  createLogin: ProvisionStaffLoginSchema.optional(),
});

export const StaffApprovalDecisionBody = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  reason: z.string().trim().max(400).optional(),
  createLogin: ProvisionStaffLoginSchema.optional(),
});
