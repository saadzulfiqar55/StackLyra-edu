import { z } from "zod";

export const FieldBody = z.object({
  label: z.string().trim().min(1, "Give the field a name.").max(60),
  fieldType: z.enum(["TEXT", "NUMBER", "DATE", "SELECT"]),
  options: z.array(z.string().max(60)).max(30).optional(),
  isActive: z.boolean().optional(),
  displayOrder: z.number().int().min(1).max(100).optional(),
});
