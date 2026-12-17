import { and, asc, eq, inArray, ne, notInArray, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import {
  timetablePeriods,
  timetables,
  timetableSlots,
  type TimetablePeriodKind,
} from "@/db/schema/timetable";
import { classes, sections, studyGroups } from "@/db/schema/sis";
import { classSubjects, subjects } from "@/db/schema/academics";
import { users } from "@/db/schema/tenant";
import type { AuthenticatedTenantActor } from "@/core/auth/session";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError } from "@/core/db/http-errors";

export const DAY_NAMES = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export const DEFAULT_WORKING_DAYS = [1, 2, 3, 4, 5, 6];
const TEACHING_ROLES = ["TEACHER", "PRINCIPAL", "TENANT_OWNER"] as const;

export const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const fromMinutes = (mins: number) =>
  `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;

/** ISO weekday (1 = Monday ... 7 = Sunday) of a YYYY-MM-DD date. */
export function isoWeekday(isoDate: string): number {
  const d = new Date(`${isoDate}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

export interface PeriodInput {
  id?: string;
  label: string;
  kind: TimetablePeriodKind;
  startTime: string;
  endTime: string;
  days: number[];
}

/** A common Pakistani school day: 8 periods of 40 minutes from 8:00, a 20-minute break after period 4. */
export function standardBellSchedule(workingDays: number[]): PeriodInput[] {
  const out: PeriodInput[] = [];
  let t = toMinutes("08:00");
  for (let i = 1; i <= 8; i++) {
    out.push({ label: `Period ${i}`, kind: "PERIOD", startTime: fromMinutes(t), endTime: fromMinutes(t + 40), days: workingDays });
    t += 40;
    if (i === 4) {
      out.push({ label: "Break", kind: "BREAK", startTime: fromMinutes(t), endTime: fromMinutes(t + 20), days: workingDays });
      t += 20;
    }
  }
  return out;
}

/**
 * Two periods that run on a common day must not overlap in time.
 * Returns a human-readable problem, or null when the schedule is valid.
 */
export function findPeriodOverlap(periods: PeriodInput[]): string | null {
  for (let i = 0; i < periods.length; i++) {
    const a = periods[i];
    if (toMinutes(a.startTime) >= toMinutes(a.endTime)) return `"${a.label}" must end after it starts.`;
    for (let j = i + 1; j < periods.length; j++) {
      const b = periods[j];
      const sharedDay = a.days.find((d) => b.days.includes(d));
      if (sharedDay === undefined) continue;
      if (toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime)) {
        return `"${a.label}" (${a.startTime}–${a.endTime}) overlaps "${b.label}" (${b.startTime}–${b.endTime}) on ${DAY_NAMES[sharedDay]}.`;
      }
    }
  }
  return null;
}

async function assertTimetable(tx: DbTransaction, tenantId: string, timetableId: string) {
  const [tt] = await tx
    .select()
    .from(timetables)
    .where(and(eq(timetables.tenantId, tenantId), eq(timetables.id, timetableId)))
    .limit(1);
  if (!tt) throw new DomainError("TIMETABLE_NOT_FOUND", 404, "Timetable not found.");
  return tt;
}

function normaliseDays(days: number[]) {
  return Array.from(new Set(days.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))).sort((a, b) => a - b);
}

async function insertPeriods(tx: DbTransaction, tenantId: string, timetableId: string, periods: PeriodInput[]) {
  const sorted = [...periods].sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime));
  if (sorted.length === 0) return [];
  return tx
    .insert(timetablePeriods)
    .values(
      sorted.map((p, i) => ({
        tenantId,
        timetableId,
        label: p.label.trim(),
        kind: p.kind,
        startTime: p.startTime,
        endTime: p.endTime,
        days: normaliseDays(p.days),
        sortOrder: i + 1,
      }))
    )
    .returning();
}

function validatePeriods(periods: PeriodInput[], workingDays: number[]) {
  for (const p of periods) {
    if (!p.label.trim()) throw new DomainError("PERIOD_LABEL_REQUIRED", 400, "Every period needs a name.");
    const days = normaliseDays(p.days);
    if (days.length === 0) throw new DomainError("PERIOD_DAYS_REQUIRED", 400, `Choose at least one day for "${p.label}".`);
    const off = days.filter((d) => !workingDays.includes(d));
    if (off.length) {
      throw new DomainError(
        "PERIOD_DAY_NOT_WORKING",
        400,
        `"${p.label}" is set for ${off.map((d) => DAY_NAMES[d]).join(", ")}, which is not a working day of this timetable.`
      );
    }
  }
  const overlap = findPeriodOverlap(periods.map((p) => ({ ...p, days: normaliseDays(p.days) })));
  if (overlap) throw new DomainError("PERIOD_OVERLAP", 400, overlap);
}

export interface SlotInput {
  periodId: string;
  dayOfWeek: number;
  sectionId: string;
  studyGroupId?: string | null;
  subjectId: string;
  teacherUserId?: string | null;
  room?: string;
}

export const TimetableService = {
  async listTimetables(tx: DbTransaction, tenantId: string) {
    const rows = await tx
      .select({
        id: timetables.id,
        name: timetables.name,
        workingDays: timetables.workingDays,
        effectiveFrom: timetables.effectiveFrom,
        isActive: timetables.isActive,
        slotCount: sql<number>`(SELECT count(*)::int FROM timetable_slots s WHERE s.timetable_id = ${timetables.id})`,
      })
      .from(timetables)
      .where(eq(timetables.tenantId, tenantId))
      .orderBy(asc(timetables.createdAt));
    return rows;
  },

  /** Everything the timetable editor and printouts need, in one response. */
  async getTimetable(tx: DbTransaction, tenantId: string, timetableId: string) {
    const tt = await assertTimetable(tx, tenantId, timetableId);
    const [periodRows, slotRows, sectionRows, subjectRows, groupRows, teacherRows, classSubjectRows] = [
      await tx
        .select()
        .from(timetablePeriods)
        .where(and(eq(timetablePeriods.tenantId, tenantId), eq(timetablePeriods.timetableId, tt.id)))
        .orderBy(asc(timetablePeriods.sortOrder), asc(timetablePeriods.startTime)),
      await tx
        .select({
          id: timetableSlots.id,
          periodId: timetableSlots.periodId,
          dayOfWeek: timetableSlots.dayOfWeek,
          sectionId: timetableSlots.sectionId,
          studyGroupId: timetableSlots.studyGroupId,
          subjectId: timetableSlots.subjectId,
          teacherUserId: timetableSlots.teacherUserId,
          room: timetableSlots.room,
        })
        .from(timetableSlots)
        .where(and(eq(timetableSlots.tenantId, tenantId), eq(timetableSlots.timetableId, tt.id))),
      await tx
        .select({
          id: sections.id,
          name: sections.name,
          classId: classes.id,
          className: classes.name,
          classOrder: classes.displayOrder,
          classTeacherUserId: sections.classTeacherUserId,
        })
        .from(sections)
        .innerJoin(classes, eq(sections.classId, classes.id))
        .where(eq(sections.tenantId, tenantId))
        .orderBy(asc(classes.displayOrder), asc(classes.name), asc(sections.name)),
      await tx
        .select({ id: subjects.id, name: subjects.name, code: subjects.code })
        .from(subjects)
        .where(and(eq(subjects.tenantId, tenantId), eq(subjects.isActive, true)))
        .orderBy(asc(subjects.displayOrder), asc(subjects.name)),
      await tx
        .select({ id: studyGroups.id, classId: studyGroups.classId, name: studyGroups.name })
        .from(studyGroups)
        .where(eq(studyGroups.tenantId, tenantId))
        .orderBy(asc(studyGroups.name)),
      await tx
        .select({ id: users.id, fullName: users.fullName, role: users.role })
        .from(users)
        .where(and(eq(users.tenantId, tenantId), eq(users.isActive, true), inArray(users.role, [...TEACHING_ROLES])))
        .orderBy(asc(users.fullName)),
      await tx
        .select({
          classId: classSubjects.classId,
          subjectId: classSubjects.subjectId,
          studyGroupId: classSubjects.studyGroupId,
          teacherUserId: classSubjects.teacherUserId,
        })
        .from(classSubjects)
        .where(eq(classSubjects.tenantId, tenantId))
        .orderBy(asc(classSubjects.displayOrder)),
    ];
    return {
      timetable: tt,
      periods: periodRows,
      slots: slotRows,
      sections: sectionRows,
      subjects: subjectRows,
      studyGroups: groupRows,
      teachers: teacherRows,
      classSubjects: classSubjectRows,
    };
  },

  async createTimetable(
    tx: DbTransaction,
    tenantId: string,
    input: { name: string; workingDays: number[]; effectiveFrom?: string | null; copyFromId?: string | null },
    actor: AuthenticatedTenantActor
  ) {
    const name = input.name.trim();
    const workingDays = normaliseDays(input.workingDays);
    if (!name) throw new DomainError("TIMETABLE_NAME_REQUIRED", 400, "Give the timetable a name.");
    if (workingDays.length === 0) throw new DomainError("WORKING_DAYS_REQUIRED", 400, "Choose at least one working day.");

    const [dup] = await tx
      .select({ id: timetables.id })
      .from(timetables)
      .where(and(eq(timetables.tenantId, tenantId), sql`lower(${timetables.name}) = lower(${name})`))
      .limit(1);
    if (dup) throw new DomainError("TIMETABLE_EXISTS", 409, `A timetable named "${name}" already exists.`);

    const [hasActive] = await tx
      .select({ id: timetables.id })
      .from(timetables)
      .where(and(eq(timetables.tenantId, tenantId), eq(timetables.isActive, true)))
      .limit(1);

    const [tt] = await tx
      .insert(timetables)
      .values({
        tenantId,
        name,
        workingDays,
        effectiveFrom: input.effectiveFrom || null,
        // The school's first timetable becomes the active one straight away.
        isActive: !hasActive,
      })
      .returning();

    let copiedSlots = 0;
    if (input.copyFromId) {
      const source = await assertTimetable(tx, tenantId, input.copyFromId);
      const srcPeriods = await tx
        .select()
        .from(timetablePeriods)
        .where(and(eq(timetablePeriods.tenantId, tenantId), eq(timetablePeriods.timetableId, source.id)))
        .orderBy(asc(timetablePeriods.sortOrder));
      const keptPeriods = srcPeriods
        .map((p) => ({ ...p, days: p.days.filter((d) => workingDays.includes(d)) }))
        .filter((p) => p.days.length > 0);
      const idMap = new Map<string, string>();
      if (keptPeriods.length) {
        const inserted = await tx
          .insert(timetablePeriods)
          .values(
            keptPeriods.map((p) => ({
              tenantId,
              timetableId: tt.id,
              label: p.label,
              kind: p.kind,
              startTime: p.startTime,
              endTime: p.endTime,
              days: p.days,
              sortOrder: p.sortOrder,
            }))
          )
          .returning({ id: timetablePeriods.id });
        keptPeriods.forEach((p, i) => idMap.set(p.id, inserted[i].id));
      }
      const keptDays = new Map(keptPeriods.map((p) => [p.id, p.days]));
      const srcSlots = await tx
        .select()
        .from(timetableSlots)
        .where(and(eq(timetableSlots.tenantId, tenantId), eq(timetableSlots.timetableId, source.id)));
      const toCopy = srcSlots.filter((s) => idMap.has(s.periodId) && keptDays.get(s.periodId)!.includes(s.dayOfWeek));
      if (toCopy.length) {
        await tx.insert(timetableSlots).values(
          toCopy.map((s) => ({
            tenantId,
            timetableId: tt.id,
            periodId: idMap.get(s.periodId)!,
            dayOfWeek: s.dayOfWeek,
            sectionId: s.sectionId,
            studyGroupId: s.studyGroupId,
            subjectId: s.subjectId,
            teacherUserId: s.teacherUserId,
            room: s.room,
          }))
        );
      }
      copiedSlots = toCopy.length;
    } else {
      await insertPeriods(tx, tenantId, tt.id, standardBellSchedule(workingDays));
    }

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "TIMETABLE",
      action: "CREATE_TIMETABLE",
      entityType: "Timetable",
      entityId: tt.id,
      summary: input.copyFromId
        ? `Created timetable "${name}" as a copy (${copiedSlots} classes copied).`
        : `Created timetable "${name}".`,
    });
    return { ...tt, copiedSlots };
  },

  async updateTimetable(
    tx: DbTransaction,
    tenantId: string,
    timetableId: string,
    input: { name?: string; workingDays?: number[]; effectiveFrom?: string | null },
    actor: AuthenticatedTenantActor
  ) {
    const tt = await assertTimetable(tx, tenantId, timetableId);
    const name = input.name?.trim() || tt.name;
    if (name.toLowerCase() !== tt.name.toLowerCase()) {
      const [dup] = await tx
        .select({ id: timetables.id })
        .from(timetables)
        .where(and(eq(timetables.tenantId, tenantId), ne(timetables.id, tt.id), sql`lower(${timetables.name}) = lower(${name})`))
        .limit(1);
      if (dup) throw new DomainError("TIMETABLE_EXISTS", 409, `A timetable named "${name}" already exists.`);
    }
    const workingDays = input.workingDays ? normaliseDays(input.workingDays) : tt.workingDays;
    if (workingDays.length === 0) throw new DomainError("WORKING_DAYS_REQUIRED", 400, "Choose at least one working day.");

    const removedDays = tt.workingDays.filter((d) => !workingDays.includes(d));
    if (removedDays.length) {
      // Drop the removed days from every period, deleting periods left with no day,
      // and remove the classes scheduled on those days.
      await tx
        .delete(timetableSlots)
        .where(
          and(
            eq(timetableSlots.tenantId, tenantId),
            eq(timetableSlots.timetableId, tt.id),
            inArray(timetableSlots.dayOfWeek, removedDays)
          )
        );
      const periods = await tx
        .select()
        .from(timetablePeriods)
        .where(and(eq(timetablePeriods.tenantId, tenantId), eq(timetablePeriods.timetableId, tt.id)));
      for (const p of periods) {
        const days = p.days.filter((d) => workingDays.includes(d));
        if (days.length === 0) await tx.delete(timetablePeriods).where(eq(timetablePeriods.id, p.id));
        else if (days.length !== p.days.length) await tx.update(timetablePeriods).set({ days }).where(eq(timetablePeriods.id, p.id));
      }
    }

    const [updated] = await tx
      .update(timetables)
      .set({
        name,
        workingDays,
        effectiveFrom: input.effectiveFrom !== undefined ? input.effectiveFrom || null : tt.effectiveFrom,
        updatedAt: new Date(),
      })
      .where(eq(timetables.id, tt.id))
      .returning();

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "TIMETABLE",
      action: "UPDATE_TIMETABLE",
      entityType: "Timetable",
      entityId: tt.id,
      summary: `Updated timetable "${name}".`,
    });
    return updated;
  },

  async activateTimetable(tx: DbTransaction, tenantId: string, timetableId: string, actor: AuthenticatedTenantActor) {
    const tt = await assertTimetable(tx, tenantId, timetableId);
    // Clear the old active one first: the partial unique index allows only one.
    await tx
      .update(timetables)
      .set({ isActive: false, updatedAt: new Date() })
      .where(and(eq(timetables.tenantId, tenantId), eq(timetables.isActive, true), ne(timetables.id, tt.id)));
    await tx.update(timetables).set({ isActive: true, updatedAt: new Date() }).where(eq(timetables.id, tt.id));
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "TIMETABLE",
      action: "ACTIVATE_TIMETABLE",
      entityType: "Timetable",
      entityId: tt.id,
      summary: `Made "${tt.name}" the active timetable.`,
    });
    return { ok: true };
  },

  async deleteTimetable(tx: DbTransaction, tenantId: string, timetableId: string, actor: AuthenticatedTenantActor) {
    const tt = await assertTimetable(tx, tenantId, timetableId);
    if (tt.isActive) {
      throw new DomainError(
        "TIMETABLE_ACTIVE",
        409,
        "This is the active timetable. Make another timetable active before deleting this one."
      );
    }
    await tx.delete(timetables).where(eq(timetables.id, tt.id));
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "TIMETABLE",
      action: "DELETE_TIMETABLE",
      entityType: "Timetable",
      entityId: tt.id,
      summary: `Deleted timetable "${tt.name}".`,
    });
    return { ok: true };
  },

  /**
   * Replaces the bell schedule. Periods sent with an id are updated in place (their
   * classes are kept); periods left out are deleted along with their classes.
   */
  async savePeriods(
    tx: DbTransaction,
    tenantId: string,
    timetableId: string,
    periods: PeriodInput[],
    actor: AuthenticatedTenantActor
  ) {
    const tt = await assertTimetable(tx, tenantId, timetableId);
    validatePeriods(periods, tt.workingDays);

    const existing = await tx
      .select()
      .from(timetablePeriods)
      .where(and(eq(timetablePeriods.tenantId, tenantId), eq(timetablePeriods.timetableId, tt.id)));
    const existingIds = new Set(existing.map((p) => p.id));
    for (const p of periods) {
      if (p.id && !existingIds.has(p.id)) throw new DomainError("PERIOD_NOT_FOUND", 404, `Period "${p.label}" was not found.`);
    }

    const keepIds = new Set(periods.filter((p) => p.id).map((p) => p.id!));
    const removed = existing.filter((p) => !keepIds.has(p.id));
    if (removed.length) {
      await tx.delete(timetablePeriods).where(inArray(timetablePeriods.id, removed.map((p) => p.id)));
    }

    const sorted = [...periods].sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime));
    let removedSlots = 0;
    for (let i = 0; i < sorted.length; i++) {
      const p = sorted[i];
      const days = normaliseDays(p.days);
      if (p.id) {
        // A period turned into a break, or taken off some days, loses those classes.
        const dropped = await tx
          .delete(timetableSlots)
          .where(
            and(
              eq(timetableSlots.tenantId, tenantId),
              eq(timetableSlots.periodId, p.id),
              p.kind === "BREAK" ? undefined : notInArray(timetableSlots.dayOfWeek, days)
            )
          )
          .returning({ id: timetableSlots.id });
        removedSlots += dropped.length;
        await tx
          .update(timetablePeriods)
          .set({ label: p.label.trim(), kind: p.kind, startTime: p.startTime, endTime: p.endTime, days, sortOrder: i + 1 })
          .where(and(eq(timetablePeriods.tenantId, tenantId), eq(timetablePeriods.id, p.id)));
      } else {
        await tx.insert(timetablePeriods).values({
          tenantId,
          timetableId: tt.id,
          label: p.label.trim(),
          kind: p.kind,
          startTime: p.startTime,
          endTime: p.endTime,
          days,
          sortOrder: i + 1,
        });
      }
    }

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "TIMETABLE",
      action: "SAVE_BELL_SCHEDULE",
      entityType: "Timetable",
      entityId: tt.id,
      summary: `Saved ${periods.length} periods for "${tt.name}"${removedSlots ? `; ${removedSlots} classes removed` : ""}.`,
    });
    return { ok: true, removedSlots };
  },

  /** Puts a class in a period, or replaces what was there. Refuses teacher and room double-booking. */
  async setSlot(
    tx: DbTransaction,
    tenantId: string,
    timetableId: string,
    input: SlotInput,
    actor: AuthenticatedTenantActor
  ) {
    const tt = await assertTimetable(tx, tenantId, timetableId);
    const studyGroupId = input.studyGroupId || null;
    const teacherUserId = input.teacherUserId || null;
    const room = (input.room ?? "").trim();

    if (!tt.workingDays.includes(input.dayOfWeek)) {
      throw new DomainError("DAY_NOT_WORKING", 400, `${DAY_NAMES[input.dayOfWeek] ?? "That day"} is not a working day of this timetable.`);
    }
    const [period] = await tx
      .select()
      .from(timetablePeriods)
      .where(and(eq(timetablePeriods.tenantId, tenantId), eq(timetablePeriods.id, input.periodId), eq(timetablePeriods.timetableId, tt.id)))
      .limit(1);
    if (!period) throw new DomainError("PERIOD_NOT_FOUND", 404, "Period not found.");
    if (period.kind === "BREAK") throw new DomainError("PERIOD_IS_BREAK", 400, `"${period.label}" is a break; classes can't be scheduled in it.`);
    if (!period.days.includes(input.dayOfWeek)) {
      throw new DomainError("PERIOD_NOT_ON_DAY", 400, `"${period.label}" does not run on ${DAY_NAMES[input.dayOfWeek]}.`);
    }

    const [section] = await tx
      .select({ id: sections.id, name: sections.name, classId: sections.classId, className: classes.name })
      .from(sections)
      .innerJoin(classes, eq(sections.classId, classes.id))
      .where(and(eq(sections.tenantId, tenantId), eq(sections.id, input.sectionId)))
      .limit(1);
    if (!section) throw new DomainError("SECTION_NOT_FOUND", 404, "Section not found.");

    const [subject] = await tx
      .select({ id: subjects.id, name: subjects.name })
      .from(subjects)
      .where(and(eq(subjects.tenantId, tenantId), eq(subjects.id, input.subjectId)))
      .limit(1);
    if (!subject) throw new DomainError("SUBJECT_NOT_FOUND", 404, "Subject not found.");

    if (studyGroupId) {
      const [g] = await tx
        .select({ id: studyGroups.id })
        .from(studyGroups)
        .where(and(eq(studyGroups.tenantId, tenantId), eq(studyGroups.id, studyGroupId), eq(studyGroups.classId, section.classId)))
        .limit(1);
      if (!g) throw new DomainError("STUDY_GROUP_NOT_FOUND", 400, "That study group does not belong to this class.");
    }

    if (teacherUserId) {
      const [t] = await tx
        .select({ id: users.id })
        .from(users)
        .where(
          and(eq(users.tenantId, tenantId), eq(users.id, teacherUserId), eq(users.isActive, true), inArray(users.role, [...TEACHING_ROLES]))
        )
        .limit(1);
      if (!t) throw new DomainError("TEACHER_NOT_FOUND", 400, "Choose an active teacher.");
    }

    // Everything already booked in this period on this day, across the school.
    const busy = await tx
      .select({
        id: timetableSlots.id,
        sectionId: timetableSlots.sectionId,
        studyGroupId: timetableSlots.studyGroupId,
        teacherUserId: timetableSlots.teacherUserId,
        room: timetableSlots.room,
        sectionName: sections.name,
        className: classes.name,
        subjectName: subjects.name,
        teacherName: users.fullName,
      })
      .from(timetableSlots)
      .innerJoin(sections, eq(timetableSlots.sectionId, sections.id))
      .innerJoin(classes, eq(sections.classId, classes.id))
      .innerJoin(subjects, eq(timetableSlots.subjectId, subjects.id))
      .leftJoin(users, eq(timetableSlots.teacherUserId, users.id))
      .where(
        and(
          eq(timetableSlots.tenantId, tenantId),
          eq(timetableSlots.timetableId, tt.id),
          eq(timetableSlots.periodId, period.id),
          eq(timetableSlots.dayOfWeek, input.dayOfWeek)
        )
      );

    const when = `${period.label} on ${DAY_NAMES[input.dayOfWeek]}`;
    const sameCell = busy.find((b) => b.sectionId === section.id && (b.studyGroupId ?? null) === studyGroupId);
    const others = busy.filter((b) => b.id !== sameCell?.id);

    const sectionRows = others.filter((b) => b.sectionId === section.id);
    if (!studyGroupId && sectionRows.length) {
      throw new DomainError(
        "SLOT_HAS_GROUP_CLASSES",
        409,
        `${section.className}-${section.name} already has group-wise classes in ${when}. Remove them first, or schedule this class for a study group.`
      );
    }
    if (studyGroupId && sectionRows.some((b) => !b.studyGroupId)) {
      throw new DomainError(
        "SLOT_HAS_WHOLE_SECTION",
        409,
        `${section.className}-${section.name} already has a whole-section class in ${when}. Remove it first.`
      );
    }
    const teacherClash = teacherUserId ? others.find((b) => b.teacherUserId === teacherUserId) : undefined;
    if (teacherClash) {
      throw new DomainError(
        "TEACHER_CLASH",
        409,
        `${teacherClash.teacherName} already teaches ${teacherClash.className}-${teacherClash.sectionName} (${teacherClash.subjectName}) in ${when}.`
      );
    }
    const roomClash = room ? others.find((b) => b.room.toLowerCase() === room.toLowerCase()) : undefined;
    if (roomClash) {
      throw new DomainError(
        "ROOM_CLASH",
        409,
        `Room "${room}" is already used by ${roomClash.className}-${roomClash.sectionName} (${roomClash.subjectName}) in ${when}.`
      );
    }

    const values = { subjectId: subject.id, teacherUserId, room, updatedAt: new Date() };
    const [slot] = sameCell
      ? await tx.update(timetableSlots).set(values).where(eq(timetableSlots.id, sameCell.id)).returning()
      : await tx
          .insert(timetableSlots)
          .values({
            tenantId,
            timetableId: tt.id,
            periodId: period.id,
            dayOfWeek: input.dayOfWeek,
            sectionId: section.id,
            studyGroupId,
            ...values,
          })
          .returning();
    return slot;
  },

  async deleteSlot(tx: DbTransaction, tenantId: string, slotId: string) {
    const deleted = await tx
      .delete(timetableSlots)
      .where(and(eq(timetableSlots.tenantId, tenantId), eq(timetableSlots.id, slotId)))
      .returning({ id: timetableSlots.id });
    if (!deleted.length) throw new DomainError("SLOT_NOT_FOUND", 404, "That class is no longer in the timetable.");
    return { ok: true };
  },

  /**
   * Copies one section's day to other days (e.g. Monday → Tuesday–Thursday), replacing
   * what the section had on those days. Classes that would double-book a teacher or room,
   * or that fall in a period not running that day, are skipped and reported.
   */
  async copyDay(
    tx: DbTransaction,
    tenantId: string,
    timetableId: string,
    input: { sectionId: string; fromDay: number; toDays: number[] },
    actor: AuthenticatedTenantActor
  ) {
    const tt = await assertTimetable(tx, tenantId, timetableId);
    const toDays = normaliseDays(input.toDays).filter((d) => d !== input.fromDay && tt.workingDays.includes(d));
    if (toDays.length === 0) throw new DomainError("NO_TARGET_DAYS", 400, "Choose at least one other working day.");

    const source = await tx
      .select()
      .from(timetableSlots)
      .where(
        and(
          eq(timetableSlots.tenantId, tenantId),
          eq(timetableSlots.timetableId, tt.id),
          eq(timetableSlots.sectionId, input.sectionId),
          eq(timetableSlots.dayOfWeek, input.fromDay)
        )
      );
    if (source.length === 0) throw new DomainError("NOTHING_TO_COPY", 400, `This section has no classes on ${DAY_NAMES[input.fromDay]}.`);

    await tx
      .delete(timetableSlots)
      .where(
        and(
          eq(timetableSlots.tenantId, tenantId),
          eq(timetableSlots.timetableId, tt.id),
          eq(timetableSlots.sectionId, input.sectionId),
          inArray(timetableSlots.dayOfWeek, toDays)
        )
      );

    let copied = 0;
    const skipped: string[] = [];
    for (const day of toDays) {
      for (const s of source) {
        try {
          await this.setSlot(
            tx,
            tenantId,
            tt.id,
            {
              periodId: s.periodId,
              dayOfWeek: day,
              sectionId: s.sectionId,
              studyGroupId: s.studyGroupId,
              subjectId: s.subjectId,
              teacherUserId: s.teacherUserId,
              room: s.room,
            },
            actor
          );
          copied++;
        } catch (e) {
          // setSlot only throws DomainErrors from its checks, before writing, so the
          // transaction is still usable.
          if (e instanceof DomainError) skipped.push(`${DAY_NAMES[day]}: ${e.message}`);
          else throw e;
        }
      }
    }

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "TIMETABLE",
      action: "COPY_DAY",
      entityType: "Timetable",
      entityId: tt.id,
      summary: `Copied ${DAY_NAMES[input.fromDay]} to ${toDays.map((d) => DAY_NAMES[d]).join(", ")} for one section (${copied} classes, ${skipped.length} skipped).`,
    });
    return { copied, skipped };
  },

  async clearSection(tx: DbTransaction, tenantId: string, timetableId: string, sectionId: string, actor: AuthenticatedTenantActor) {
    const tt = await assertTimetable(tx, tenantId, timetableId);
    const deleted = await tx
      .delete(timetableSlots)
      .where(and(eq(timetableSlots.tenantId, tenantId), eq(timetableSlots.timetableId, tt.id), eq(timetableSlots.sectionId, sectionId)))
      .returning({ id: timetableSlots.id });
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "TIMETABLE",
      action: "CLEAR_SECTION",
      entityType: "Timetable",
      entityId: tt.id,
      summary: `Cleared ${deleted.length} classes of one section from "${tt.name}".`,
    });
    return { removed: deleted.length };
  },

  /** The active timetable's id, or null when the school hasn't made one yet. */
  async activeTimetableId(tx: DbTransaction, tenantId: string) {
    const [row] = await tx
      .select({ id: timetables.id })
      .from(timetables)
      .where(and(eq(timetables.tenantId, tenantId), eq(timetables.isActive, true)))
      .limit(1);
    return row?.id ?? null;
  },
};
