import { z } from "zod";

export const StaffBody = z.object({
  employeeCode: z.string().trim().max(30).optional(),
  fullName: z.string().trim().min(2, "Enter the staff member's name.").max(120),
  fatherName: z.string().trim().max(120).optional(),
  cnic: z.string().trim().regex(/^(\d{5}-?\d{7}-?\d|)$/, "CNIC should look like 12345-1234567-1.").optional(),
  phone: z.string().trim().max(30).optional(),
  email: z.string().trim().max(120).optional(),
  address: z.string().trim().max(300).optional(),
  designation: z.string().trim().max(80).optional(),
  department: z.string().trim().max(80).optional(),
  joinDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.").nullable().optional(),
  leaveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.").nullable().optional(),
  status: z.enum(["ACTIVE", "LEFT"]).optional(),
  userId: z.string().uuid().nullable().optional(),
  notes: z.string().trim().max(500).optional(),
});
