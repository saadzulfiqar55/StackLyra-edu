import { z } from "zod";

export const TemplateBody = z.object({
  name: z.string().trim().min(2, "Give the template a name.").max(80),
  title: z.string().trim().min(2, "Enter the certificate heading.").max(120),
  body: z.string().trim().min(10, "Write the certificate text.").max(5000),
  leftSignature: z.string().max(60).default(""),
  rightSignature: z.string().max(60).default("Principal"),
  showWatermark: z.boolean().default(true),
});
