import { z } from "zod";

const phone = z.string().trim().min(7, "Enter a valid phone number.").max(30).regex(/^[0-9+\-\s()]+$/, "Enter a valid phone number.");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.");

export const InquiryBody = z.object({
  studentName: z.string().trim().min(2, "Enter the child's name.").max(120),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).nullable().optional(),
  dateOfBirth: isoDate.nullable().optional().or(z.literal("")),
  classId: z.string().uuid().nullable().optional().or(z.literal("")),
  previousSchool: z.string().max(160).optional(),
  guardianName: z.string().trim().min(2, "Enter the parent's name.").max(120),
  guardianPhone: phone,
  guardianEmail: z.string().trim().max(120).email("Enter a valid email.").optional().or(z.literal("")),
  address: z.string().max(300).optional(),
  source: z.enum(["WALK_IN", "PHONE", "ONLINE", "REFERRAL", "SOCIAL", "OTHER"]).optional(),
  nextFollowUp: isoDate.nullable().optional().or(z.literal("")),
  notes: z.string().max(2000).optional(),
});

export const InquiryPatch = InquiryBody.partial().extend({
  status: z.enum(["NEW", "FOLLOW_UP", "VISITED", "TEST", "ADMITTED", "CLOSED"]).optional(),
});
