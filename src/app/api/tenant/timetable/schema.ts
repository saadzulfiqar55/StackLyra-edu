import { z } from "zod";
import { isValidIsoDate } from "@/core/time";

const time = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, "Use a time like 08:30.");
const day = z.number().int().min(1).max(7);
const isoDate = z.string().refine(isValidIsoDate, "Use a valid calendar date.");

export const TimetableBody = z.object({
  name: z.string().trim().min(1, "Give the timetable a name.").max(80),
  workingDays: z.array(day).min(1, "Choose at least one working day.").max(7),
  effectiveFrom: isoDate.nullable().optional(),
  copyFromId: z.string().uuid().nullable().optional(),
});

export const TimetablePatch = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  workingDays: z.array(day).min(1).max(7).optional(),
  effectiveFrom: isoDate.nullable().optional(),
});

export const PeriodsBody = z.object({
  periods: z
    .array(
      z.object({
        id: z.string().uuid().optional(),
        label: z.string().trim().min(1, "Every period needs a name.").max(40),
        kind: z.enum(["PERIOD", "BREAK"]),
        startTime: time,
        endTime: time,
        days: z.array(day).min(1).max(7),
      })
    )
    .max(20, "A day can have at most 20 periods."),
});

export const SlotBody = z.object({
  periodId: z.string().uuid(),
  dayOfWeek: day,
  sectionId: z.string().uuid(),
  studyGroupId: z.string().uuid().nullable().optional(),
  subjectId: z.string().uuid({ message: "Choose a subject." }),
  teacherUserId: z.string().uuid().nullable().optional(),
  room: z.string().trim().max(30).optional(),
});

export const CopyDayBody = z.object({
  sectionId: z.string().uuid(),
  fromDay: day,
  toDays: z.array(day).min(1).max(7),
});
