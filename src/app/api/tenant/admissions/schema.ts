import { z } from "zod";
import { isValidIsoDate } from "@/core/time";
import { isValidTypedDataUrl } from "@/lib/bank-receipt";

const phone = z.string().trim().min(7, "Enter a valid phone number.").max(30).regex(/^[0-9+\-\s()]+$/, "Enter a valid phone number.");
const optionalPhone = z
  .string()
  .trim()
  .max(30)
  .refine((v) => v === "" || (v.replace(/\D/g, "").length >= 7 && /^[0-9+\-\s()]+$/.test(v)), "Enter a valid contact number.")
  .optional();
const isoDate = z.string().refine(isValidIsoDate, "Use a valid calendar date.");
const PHOTO_MIMES = ["image/png", "image/jpeg", "image/webp"] as const;
const optionalPhoto = z
  .string()
  .trim()
  .max(180_000, "Student picture is too large (max ~100 KB after optimization).")
  .refine(
    (v) => v === "" || isValidTypedDataUrl(v, PHOTO_MIMES, 135_000, 180_000),
    "Picture must be a valid PNG, JPEG, or WebP image."
  )
  .optional();

export const InquiryBody = z.object({
  studentName: z.string().trim().min(2, "Enter the student's full name.").max(120),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).nullable().optional(),
  dateOfBirth: isoDate.nullable().optional().or(z.literal("")),
  bFormNo: z.string().trim().max(40).optional(),
  classId: z.string().uuid().nullable().optional().or(z.literal("")),
  sectionId: z.string().uuid().nullable().optional().or(z.literal("")),
  studyGroupId: z.string().uuid().nullable().optional().or(z.literal("")),
  photoUrl: optionalPhoto,
  previousSchool: z.string().trim().max(160).optional(),
  guardianName: z.string().trim().min(2, "Enter the father / guardian's name.").max(120),
  guardianPhone: phone,
  alternatePhone: optionalPhone,
  guardianOccupation: z.string().trim().max(100).optional(),
  guardianEmail: z.string().trim().max(120).email("Enter a valid email.").optional().or(z.literal("")),
  address: z.string().trim().max(300).optional(),
  province: z.string().trim().max(60).optional(),
  city: z.string().trim().max(80).optional(),
  source: z.enum(["WALK_IN", "PHONE", "ONLINE", "REFERRAL", "SOCIAL", "OTHER"]).optional(),
  nextFollowUp: isoDate.nullable().optional().or(z.literal("")),
  notes: z.string().max(2000).optional(),
});

export const InquiryPatch = InquiryBody.partial().extend({
  status: z.enum(["NEW", "FOLLOW_UP", "VISITED", "TEST", "ADMITTED", "CLOSED"]).optional(),
});
