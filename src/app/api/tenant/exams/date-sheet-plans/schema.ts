import { z } from "zod";
import { isValidIsoDate } from "@/core/time";

const IsoDate = z.string().refine(isValidIsoDate, "Use a valid YYYY-MM-DD date.");
const OptionalTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour) format.")
  .or(z.literal(""));

export const HolidaySchema = z.object({
  from: IsoDate,
  to: IsoDate,
  label: z.string().trim().max(80).default("Holiday"),
});

export const StudioSubjectSchema = z.object({
  id: z.string().min(1).max(80),
  subjectId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1).max(120),
  studyGroupId: z.string().uuid().nullable().optional(),
  studyGroupName: z.string().max(80).nullable().optional(),
  marks: z.number().min(0).max(1000).default(100),
  passPercent: z.number().min(0).max(100).optional(),
  totalTests: z.number().int().min(0).max(100).default(1),
  isHeavy: z.boolean().optional(),
  syllabusText: z.string().max(4000).default(""),
  room: z.string().max(80).optional(),
  rollRange: z.string().max(80).optional(),
  teacherUserId: z.string().uuid().nullable().optional(),
});

export const PrintSettingsSchema = z.object({
  theme: z.enum(["navy", "expressive", "emerald", "bw"]).default("navy"),
  heading: z.string().max(120).default("EXAMINATION / TEST DATE SHEET"),
  subtitle: z.string().max(140).default("Academic Assessment Schedule"),
  defaultRoom: z.string().max(80).default(""),
  defaultRollRange: z.string().max(80).default(""),
  showMarks: z.boolean().default(true),
  showTiming: z.boolean().default(true),
  showRoom: z.boolean().default(true),
  showRollRange: z.boolean().default(false),
  showInstructions: z.boolean().default(true),
  showSignatures: z.boolean().default(true),
  instructions: z.string().max(2000).default(""),
  leftSignature: z.string().max(80).default("Controller of Examinations"),
  rightSignature: z.string().max(80).default("Principal"),
});

export const DateSheetConfigSchema = z.object({
  mode: z.enum(["EXAM", "TEST_SERIES", "AUTO_FILL"]).default("EXAM"),
  startDate: IsoDate,
  endDate: IsoDate,
  defaultStartTime: OptionalTime.default("09:00"),
  defaultEndTime: OptionalTime.default("12:00"),
  offDays: z.array(z.number().int().min(0).max(6)).max(7).default([0]),
  holidays: z.array(HolidaySchema).max(60).default([]),
  gapWorkingDays: z.number().int().min(1).max(30).default(1),
  extraPrepForHeavy: z.boolean().default(false),
  parallelStudyGroups: z.boolean().default(true),
  syllabusSplitMode: z.enum(["AUTO_SPLIT", "ONE_PER_TEST", "FULL_EACH"]).default("AUTO_SPLIT"),
  grandEveryRounds: z.number().int().min(0).max(20).default(0),
  includeFinalGrandTest: z.boolean().default(false),
  grandTestName: z.string().max(100).default("Grand Comprehensive Test"),
  subjects: z.array(StudioSubjectSchema).max(80).default([]),
  print: PrintSettingsSchema,
});

export const ScheduledRowSchema = z.object({
  id: z.string().min(1).max(100),
  date: IsoDate,
  startTime: OptionalTime.default("09:00"),
  endTime: OptionalTime.default("12:00"),
  subjectKey: z.string().max(100).default(""),
  subjectId: z.string().uuid().nullable().default(null),
  subjectName: z.string().trim().min(1).max(140),
  studyGroupId: z.string().uuid().nullable().default(null),
  studyGroupName: z.string().max(80).nullable().default(null),
  teacherUserId: z.string().uuid().nullable().default(null),
  marks: z.number().min(0).max(1000).default(100),
  passMarks: z.number().min(0).max(1000).default(33),
  syllabus: z.string().max(2000).default(""),
  room: z.string().max(80).default(""),
  rollRange: z.string().max(80).default(""),
  status: z.enum(["Scheduled", "Conducted", "Postponed", "Result Declared"]).default("Scheduled"),
  isGrand: z.boolean().default(false),
  occurrence: z.number().int().min(1).max(200).default(1),
});

export const PlanSaveSchema = z.object({
  name: z.string().trim().min(2, "Give this date-sheet plan a name.").max(140),
  classId: z.string().uuid().nullable().optional(),
  termId: z.string().uuid().nullable().optional(),
  mode: z.enum(["EXAM", "TEST_SERIES", "AUTO_FILL"]),
  config: DateSheetConfigSchema,
  rows: z.array(ScheduledRowSchema).max(500),
});

export const ApplyPlanSchema = z.object({
  classId: z.string().uuid({ message: "Choose a class to sync papers for." }),
  termId: z.string().uuid().nullable().optional(),
  newTermName: z.string().trim().min(2).max(120).optional(),
});
