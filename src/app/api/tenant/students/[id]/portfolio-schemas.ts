import { z } from "zod";
import { isValidIsoDate } from "@/core/time";

const OptionalDate = z
  .string()
  .trim()
  .refine((v) => !v || isValidIsoDate(v), "Use valid YYYY-MM-DD calendar date")
  .transform((v) => v || null)
  .nullable()
  .optional();

export const PtmSchema = z.object({
  meetingDate: z.string().refine(isValidIsoDate, "Valid YYYY-MM-DD meetingDate is required"),
  termLabel: z.string().trim().max(80).optional(),
  attendedBy: z.string().trim().min(2).max(120),
  teacherName: z.string().trim().max(100).optional(),
  academicSummary: z.string().trim().max(1000).optional(),
  strengths: z.string().trim().max(800).optional(),
  areasOfImprovement: z.string().trim().max(800).optional(),
  actionItems: z.string().trim().max(800).optional(),
  parentFeedback: z.string().trim().max(800).optional(),
  followUpDate: OptionalDate,
});

export const PatchPtmSchema = PtmSchema.partial();

export const ActivitySchema = z.object({
  category: z.enum(["SPORTS", "EXTRACURRICULAR", "ACHIEVEMENT", "CONDUCT"]),
  title: z.string().trim().min(2).max(120),
  roleOrPosition: z.string().trim().max(80).optional(),
  level: z.enum(["CLASS", "HOUSE", "SCHOOL", "DISTRICT", "PROVINCIAL", "NATIONAL"]).default("SCHOOL"),
  performanceRating: z.string().trim().max(60).optional(),
  activityDate: OptionalDate,
  seasonOrTerm: z.string().trim().max(60).optional(),
  coachOrMentor: z.string().trim().max(100).optional(),
  remarks: z.string().trim().max(800).optional(),
});

export const PatchActivitySchema = ActivitySchema.partial();
