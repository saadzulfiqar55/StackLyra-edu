import { z } from "zod";
import { isValidIsoDate } from "@/core/time";

const isoDate = z.string().refine(isValidIsoDate, "Use a valid calendar date.");

export const StaffBody = z.object({
  employeeCode: z.string().trim().max(30).optional(),
  fullName: z.string().trim().min(2, "Enter the staff member's name.").max(120),
  fatherName: z.string().trim().max(120).optional(),
  cnic: z.string().trim().regex(/^(\d{5}-?\d{7}-?\d|)$/, "CNIC should look like 12345-1234567-1.").optional(),
  phone: z.string().trim().max(30).optional(),
  email: z.string().trim().max(120).refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Enter a valid email address.").optional(),
  address: z.string().trim().max(300).optional(),
  designation: z.string().trim().max(80).optional(),
  department: z.string().trim().max(80).optional(),
  joinDate: isoDate.nullable().optional(),
  leaveDate: isoDate.nullable().optional(),
  status: z.enum(["ACTIVE", "LEFT"]).optional(),
  userId: z.string().uuid().nullable().optional(),
  notes: z.string().trim().max(500).optional(),
});
