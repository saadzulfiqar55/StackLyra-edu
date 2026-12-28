import { and, asc, desc, eq, gte, inArray, lte, or } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import {
  academicCalendarEvents,
  STRICTLY_INTERNAL_CALENDAR_CATEGORIES,
  type CalendarEventCategory,
} from "@/db/schema/calendar";
import { examPapers, examTerms, subjects } from "@/db/schema/academics";
import { academicYears, classes, studyGroups } from "@/db/schema/sis";
import { campuses } from "@/db/schema/tenant";
import { schoolPreferences } from "@/db/schema/admissions";
import type { AuthenticatedTenantActor } from "@/core/auth/session";
import type { TenantRow } from "@/core/db/tenant-db";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError } from "@/core/db/http-errors";
import { SisService } from "@/modules/sis/sis.service";

export type UnifiedCalendarCategory = CalendarEventCategory | "EXAM";

export interface CalendarExamPaperBrief {
  id: string;
  examDate: string;
  className: string;
  subjectName: string;
  studyGroupName: string | null;
  startTime: string | null;
  endTime: string | null;
}

export interface UnifiedCalendarItem {
  id: string;
  source: "CALENDAR" | "EXAM";
  title: string;
  category: UnifiedCalendarCategory;
  startDate: string;
  endDate: string;
  isDayOff: boolean;
  description: string;
  isPublic: boolean;
  /** Populated for source === "EXAM" entries coming from the Exams portal. */
  examStatus?: "DRAFT" | "PUBLISHED";
  paperCount?: number;
  papers?: CalendarExamPaperBrief[];
}

export interface AcademicCalendarPayload {
  school: {
    name: string;
    slug: string;
    logoUrl: string;
    address: string;
    phone: string;
  };
  settings: {
    publicCalendarEnabled: boolean;
    publicCalendarNote: string;
  };
  academicYears: Array<{
    id: string;
    name: string;
    startDate: string;
    endDate: string;
    isCurrent: boolean;
  }>;
  activeYear: {
    id: string;
    name: string;
    startDate: string;
    endDate: string;
    isCurrent: boolean;
  } | null;
  events: UnifiedCalendarItem[];
}

export interface CreateCalendarEventInput {
  academicYearId?: string | null;
  title: string;
  category: CalendarEventCategory;
  startDate: string;
  endDate: string;
  isDayOff?: boolean;
  description?: string;
  isPublic?: boolean;
}

/**
 * Generates Pakistan's fixed-date National Holidays that fall inside [startDate, endDate]
 * of the chosen academic year (e.g. 2026-04-01 -> 2027-03-31).
 */
export function buildPakistanNationalHolidaysForRange(
  rangeStart: string,
  rangeEnd: string
): Array<{
  title: string;
  category: CalendarEventCategory;
  startDate: string;
  endDate: string;
  isDayOff: boolean;
  description: string;
}> {
  const startYear = Number(rangeStart.slice(0, 4));
  const endYear = Number(rangeEnd.slice(0, 4));
  if (!Number.isFinite(startYear) || !Number.isFinite(endYear) || endYear - startYear > 3) {
    return [];
  }

  const fixedSpecs: Array<{
    month: string;
    day: string;
    title: string;
    category: CalendarEventCategory;
    isDayOff: boolean;
    description: string;
  }> = [
    {
      month: "02",
      day: "05",
      title: "Kashmir Solidarity Day",
      category: "NATIONAL_HOLIDAY",
      isDayOff: true,
      description: "National holiday across Pakistan.",
    },
    {
      month: "03",
      day: "23",
      title: "Pakistan Day",
      category: "NATIONAL_HOLIDAY",
      isDayOff: true,
      description: "Commemorating the Lahore Resolution (23rd March).",
    },
    {
      month: "05",
      day: "01",
      title: "Labour Day",
      category: "NATIONAL_HOLIDAY",
      isDayOff: true,
      description: "International Workers' Day — school closed.",
    },
    {
      month: "08",
      day: "14",
      title: "Independence Day (14th August)",
      category: "NATIONAL_HOLIDAY",
      isDayOff: true,
      description: "Pakistan Independence Day celebration & national holiday.",
    },
    {
      month: "09",
      day: "06",
      title: "Defence Day of Pakistan",
      category: "SCHOOL_EVENT",
      isDayOff: false,
      description: "Special morning assembly & tributes to national heroes.",
    },
    {
      month: "11",
      day: "09",
      title: "Iqbal Day",
      category: "NATIONAL_HOLIDAY",
      isDayOff: true,
      description: "Birth anniversary of Allama Muhammad Iqbal.",
    },
    {
      month: "12",
      day: "25",
      title: "Quaid-e-Azam Day & Christmas",
      category: "NATIONAL_HOLIDAY",
      isDayOff: true,
      description: "Birth anniversary of Quaid-e-Azam Muhammad Ali Jinnah.",
    },
  ];

  const out: Array<{
    title: string;
    category: CalendarEventCategory;
    startDate: string;
    endDate: string;
    isDayOff: boolean;
    description: string;
  }> = [];

  for (let y = startYear; y <= endYear; y++) {
    for (const spec of fixedSpecs) {
      const iso = `${y}-${spec.month}-${spec.day}`;
      if (iso >= rangeStart && iso <= rangeEnd) {
        out.push({
          title: spec.title,
          category: spec.category,
          startDate: iso,
          endDate: iso,
          isDayOff: spec.isDayOff,
          description: spec.description,
        });
      }
    }
  }

  return out;
}

export const CalendarService = {
  async getCalendar(
    tx: DbTransaction,
    tenant: TenantRow,
    options: {
      academicYearId?: string | null;
      yearName?: string | null;
      publicOnly?: boolean;
    } = {}
  ): Promise<AcademicCalendarPayload> {
    const tenantId = tenant.id;

    const [pref] = await tx
      .select({
        useCustomBranding: schoolPreferences.useCustomBranding,
        brandName: schoolPreferences.brandName,
        brandLogoUrl: schoolPreferences.brandLogoUrl,
        publicCalendarEnabled: schoolPreferences.publicCalendarEnabled,
        publicCalendarNote: schoolPreferences.publicCalendarNote,
      })
      .from(schoolPreferences)
      .where(eq(schoolPreferences.tenantId, tenantId))
      .limit(1);

    const [primaryCampus] = await tx
      .select({ address: campuses.address, phone: campuses.phone })
      .from(campuses)
      .where(eq(campuses.tenantId, tenantId))
      .orderBy(desc(campuses.isPrimary), asc(campuses.createdAt))
      .limit(1);

    const publicCalendarEnabled = pref?.publicCalendarEnabled ?? true;
    if (options.publicOnly && !publicCalendarEnabled) {
      throw new DomainError("CALENDAR_NOT_FOUND", 404, "Academic calendar not found.");
    }

    const school = {
      name:
        pref?.useCustomBranding && pref.brandName?.trim()
          ? pref.brandName.trim()
          : tenant.name,
      slug: tenant.slug,
      logoUrl:
        pref?.useCustomBranding && pref.brandLogoUrl?.trim()
          ? pref.brandLogoUrl.trim()
          : "",
      address: primaryCampus?.address || tenant.settings?.address || "",
      phone: primaryCampus?.phone || tenant.settings?.phone || "",
    };

    const yearRows = await tx
      .select({
        id: academicYears.id,
        name: academicYears.name,
        startDate: academicYears.startDate,
        endDate: academicYears.endDate,
        isCurrent: academicYears.isCurrent,
      })
      .from(academicYears)
      .where(eq(academicYears.tenantId, tenantId))
      .orderBy(desc(academicYears.isCurrent), desc(academicYears.startDate));

    let activeYear = yearRows[0] ?? null;
    if (options.academicYearId) {
      const found = yearRows.find((y) => y.id === options.academicYearId);
      if (found) activeYear = found;
    } else if (options.yearName) {
      const target = options.yearName.trim().toLowerCase();
      const found = yearRows.find(
        (y) =>
          y.name.trim().toLowerCase() === target ||
          y.name.replace(/\s+/g, "").toLowerCase() === target
      );
      if (found) activeYear = found;
    }

    // 1. Custom academic calendar events (holidays, festivals, vacations, events, PTMs)
    const rawEvents = await tx
      .select()
      .from(academicCalendarEvents)
      .where(
        and(
          eq(academicCalendarEvents.tenantId, tenantId),
          options.publicOnly ? eq(academicCalendarEvents.isPublic, true) : undefined,
          activeYear
            ? or(
                eq(academicCalendarEvents.academicYearId, activeYear.id),
                and(
                  gte(academicCalendarEvents.endDate, activeYear.startDate),
                  lte(academicCalendarEvents.startDate, activeYear.endDate)
                )
              )
            : undefined
        )
      )
      .orderBy(asc(academicCalendarEvents.startDate), asc(academicCalendarEvents.title));

    const filteredCustomEvents: UnifiedCalendarItem[] = rawEvents
      .filter((ev) => {
        if (options.publicOnly) {
          if (!ev.isPublic || STRICTLY_INTERNAL_CALENDAR_CATEGORIES.has(ev.category)) {
            return false;
          }
        }
        return true;
      })
      .map((ev, idx) => ({
        id: options.publicOnly ? `ev-${idx + 1}` : ev.id,
        source: "CALENDAR",
        title: ev.title,
        category: ev.category,
        startDate: ev.startDate,
        endDate: ev.endDate,
        isDayOff: ev.isDayOff,
        description: ev.description,
        isPublic: ev.isPublic,
      }));

    // 2. Live Exam Terms & Dated Papers created through the Exams portal
    // Public calendar only exposes PUBLISHED exam terms (never unpublished DRAFT exams).
    const termRows = activeYear
      ? await tx
          .select()
          .from(examTerms)
          .where(
            and(
              eq(examTerms.tenantId, tenantId),
              eq(examTerms.academicYearId, activeYear.id),
              options.publicOnly ? eq(examTerms.status, "PUBLISHED") : undefined
            )
          )
          .orderBy(asc(examTerms.startDate), asc(examTerms.displayOrder), asc(examTerms.name))
      : await tx
          .select()
          .from(examTerms)
          .where(
            and(
              eq(examTerms.tenantId, tenantId),
              options.publicOnly ? eq(examTerms.status, "PUBLISHED") : undefined
            )
          )
          .orderBy(asc(examTerms.startDate), asc(examTerms.displayOrder), asc(examTerms.name));

    const termIds = termRows.map((t) => t.id);
    const paperRows =
      termIds.length > 0
        ? await tx
            .select({
              id: examPapers.id,
              termId: examPapers.termId,
              examDate: examPapers.examDate,
              startTime: examPapers.startTime,
              endTime: examPapers.endTime,
              className: classes.name,
              subjectName: subjects.name,
              studyGroupName: studyGroups.name,
            })
            .from(examPapers)
            .innerJoin(classes, eq(examPapers.classId, classes.id))
            .innerJoin(subjects, eq(examPapers.subjectId, subjects.id))
            .leftJoin(studyGroups, eq(examPapers.studyGroupId, studyGroups.id))
            .where(
              and(
                eq(examPapers.tenantId, tenantId),
                inArray(examPapers.termId, termIds)
              )
            )
            .orderBy(asc(examPapers.examDate), asc(classes.displayOrder), asc(subjects.name))
        : [];

    const papersByTerm = new Map<string, CalendarExamPaperBrief[]>();
    const totalPaperCountByTerm = new Map<string, number>();
    let publicPaperSeq = 0;
    for (const p of paperRows) {
      totalPaperCountByTerm.set(p.termId, (totalPaperCountByTerm.get(p.termId) ?? 0) + 1);
      if (p.examDate) {
        publicPaperSeq += 1;
        const list = papersByTerm.get(p.termId) ?? [];
        list.push({
          id: options.publicOnly ? `paper-${publicPaperSeq}` : p.id,
          examDate: p.examDate,
          className: p.className,
          subjectName: p.subjectName,
          studyGroupName: p.studyGroupName ?? null,
          startTime: p.startTime ?? null,
          endTime: p.endTime ?? null,
        });
        papersByTerm.set(p.termId, list);
      }
    }

    const examItems: UnifiedCalendarItem[] = [];
    let publicExamSeq = 0;
    for (const term of termRows) {
      const datedPapers = papersByTerm.get(term.id) ?? [];
      const paperDates = datedPapers.map((p) => p.examDate).sort();
      const startDate = term.startDate || paperDates[0] || null;
      const endDate =
        term.endDate || paperDates[paperDates.length - 1] || startDate;

      // Only plot exams that have at least a start date or scheduled paper date
      if (!startDate || !endDate) continue;

      publicExamSeq += 1;
      const totalPapers = totalPaperCountByTerm.get(term.id) ?? 0;
      const distinctClasses = Array.from(new Set(datedPapers.map((p) => p.className)));
      const description =
        datedPapers.length > 0
          ? `${datedPapers.length} scheduled paper(s)${
              distinctClasses.length > 0 ? ` across ${distinctClasses.join(", ")}` : ""
            }.`
          : totalPapers > 0
          ? `${totalPapers} exam paper(s) configured in Exams portal.`
          : "Scheduled examination term from Exams portal.";

      examItems.push({
        id: options.publicOnly ? `exam-${publicExamSeq}` : `exam-term:${term.id}`,
        source: "EXAM",
        title: term.name,
        category: "EXAM",
        startDate,
        endDate: endDate >= startDate ? endDate : startDate,
        isDayOff: false,
        description,
        isPublic: term.status === "PUBLISHED",
        ...(options.publicOnly ? {} : { examStatus: term.status }),
        paperCount: totalPapers,
        papers: datedPapers,
      });
    }

    const events = [...filteredCustomEvents, ...examItems].sort((a, b) => {
      const dateCmp = a.startDate.localeCompare(b.startDate);
      if (dateCmp !== 0) return dateCmp;
      return a.title.localeCompare(b.title);
    });

    const exposedYears = options.publicOnly
      ? yearRows.map((y) => ({ ...y, id: y.name }))
      : yearRows;
    const exposedActiveYear = activeYear
      ? options.publicOnly
        ? { ...activeYear, id: activeYear.name }
        : activeYear
      : null;

    return {
      school,
      settings: {
        publicCalendarEnabled,
        publicCalendarNote: pref?.publicCalendarNote ?? "",
      },
      academicYears: exposedYears,
      activeYear: exposedActiveYear,
      events,
    };
  },

  async createEvent(
    tx: DbTransaction,
    tenantId: string,
    input: CreateCalendarEventInput,
    actor: AuthenticatedTenantActor
  ) {
    const title = input.title.trim();
    if (title.length < 2) {
      throw new DomainError("TITLE_REQUIRED", 400, "Enter an event or holiday title.");
    }
    if (input.endDate < input.startDate) {
      throw new DomainError(
        "INVALID_DATE_RANGE",
        400,
        "End date must be on or after the start date."
      );
    }

    let academicYearId = input.academicYearId ?? null;
    if (academicYearId) {
      const [ay] = await tx
        .select({ id: academicYears.id })
        .from(academicYears)
        .where(and(eq(academicYears.tenantId, tenantId), eq(academicYears.id, academicYearId)))
        .limit(1);
      if (!ay) throw new DomainError("ACADEMIC_YEAR_NOT_FOUND", 404, "Academic year not found.");
    } else {
      try {
        academicYearId = (await SisService.getCurrentAcademicYear(tx, tenantId)).id;
      } catch {
        academicYearId = null;
      }
    }

    const strictlyInternal = STRICTLY_INTERNAL_CALENDAR_CATEGORIES.has(input.category);
    const effectivePublic = strictlyInternal ? false : (input.isPublic ?? true);

    const [created] = await tx
      .insert(academicCalendarEvents)
      .values({
        tenantId,
        academicYearId,
        title,
        category: input.category,
        startDate: input.startDate,
        endDate: input.endDate,
        isDayOff:
          input.isDayOff !== undefined
            ? input.isDayOff
            : input.category === "NATIONAL_HOLIDAY" ||
              input.category === "FESTIVAL" ||
              input.category === "VACATION",
        description: input.description?.trim() || "",
        isPublic: effectivePublic,
        createdByUserId: actor.id,
      })
      .returning();

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "ACADEMICS",
      action: "CREATE_CALENDAR_EVENT",
      entityType: "AcademicCalendarEvent",
      entityId: created.id,
      summary: `Added ${created.category} "${created.title}" (${created.startDate}${
        created.endDate !== created.startDate ? ` to ${created.endDate}` : ""
      }).`,
    });

    return created;
  },

  async updateEvent(
    tx: DbTransaction,
    tenantId: string,
    id: string,
    input: Partial<CreateCalendarEventInput>,
    actor: AuthenticatedTenantActor
  ) {
    const [existing] = await tx
      .select()
      .from(academicCalendarEvents)
      .where(
        and(eq(academicCalendarEvents.tenantId, tenantId), eq(academicCalendarEvents.id, id))
      )
      .limit(1);
    if (!existing) {
      throw new DomainError("CALENDAR_EVENT_NOT_FOUND", 404, "Calendar event not found.");
    }

    const nextStart = input.startDate ?? existing.startDate;
    const nextEnd = input.endDate ?? existing.endDate;
    if (nextEnd < nextStart) {
      throw new DomainError(
        "INVALID_DATE_RANGE",
        400,
        "End date must be on or after the start date."
      );
    }

    const nextTitle = input.title !== undefined ? input.title.trim() : existing.title;
    if (nextTitle.length < 2) {
      throw new DomainError("TITLE_REQUIRED", 400, "Enter an event or holiday title.");
    }

    const nextCategory = input.category ?? existing.category;
    const nextPublic = STRICTLY_INTERNAL_CALENDAR_CATEGORIES.has(nextCategory)
      ? false
      : (input.isPublic ?? existing.isPublic);

    const [updated] = await tx
      .update(academicCalendarEvents)
      .set({
        title: nextTitle,
        category: nextCategory,
        startDate: nextStart,
        endDate: nextEnd,
        isDayOff: input.isDayOff ?? existing.isDayOff,
        description:
          input.description !== undefined ? input.description.trim() : existing.description,
        isPublic: nextPublic,
        updatedAt: new Date(),
      })
      .where(
        and(eq(academicCalendarEvents.tenantId, tenantId), eq(academicCalendarEvents.id, id))
      )
      .returning();

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "ACADEMICS",
      action: "UPDATE_CALENDAR_EVENT",
      entityType: "AcademicCalendarEvent",
      entityId: updated.id,
      summary: `Updated calendar event "${updated.title}" (${updated.startDate} to ${updated.endDate}).`,
    });

    return updated;
  },

  async deleteEvent(
    tx: DbTransaction,
    tenantId: string,
    id: string,
    actor: AuthenticatedTenantActor
  ) {
    const [existing] = await tx
      .select()
      .from(academicCalendarEvents)
      .where(
        and(eq(academicCalendarEvents.tenantId, tenantId), eq(academicCalendarEvents.id, id))
      )
      .limit(1);
    if (!existing) {
      throw new DomainError("CALENDAR_EVENT_NOT_FOUND", 404, "Calendar event not found.");
    }

    await tx
      .delete(academicCalendarEvents)
      .where(
        and(eq(academicCalendarEvents.tenantId, tenantId), eq(academicCalendarEvents.id, id))
      );

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "ACADEMICS",
      action: "DELETE_CALENDAR_EVENT",
      entityType: "AcademicCalendarEvent",
      entityId: existing.id,
      summary: `Deleted calendar event "${existing.title}".`,
    });

    return { ok: true };
  },

  async seedPakistanHolidays(
    tx: DbTransaction,
    tenantId: string,
    academicYearId: string | null | undefined,
    actor: AuthenticatedTenantActor
  ) {
    const yearRow = academicYearId
      ? (
          await tx
            .select()
            .from(academicYears)
            .where(and(eq(academicYears.tenantId, tenantId), eq(academicYears.id, academicYearId)))
            .limit(1)
        )[0]
      : await SisService.getCurrentAcademicYear(tx, tenantId);

    if (!yearRow) {
      throw new DomainError("ACADEMIC_YEAR_NOT_FOUND", 404, "Academic year not found.");
    }

    const candidates = buildPakistanNationalHolidaysForRange(
      yearRow.startDate,
      yearRow.endDate
    );
    const existing = await tx
      .select({
        title: academicCalendarEvents.title,
        startDate: academicCalendarEvents.startDate,
      })
      .from(academicCalendarEvents)
      .where(eq(academicCalendarEvents.tenantId, tenantId));

    const existingKeys = new Set(
      existing.map((e) => `${e.startDate}::${e.title.trim().toLowerCase()}`)
    );

    const toInsert = candidates.filter(
      (c) => !existingKeys.has(`${c.startDate}::${c.title.toLowerCase()}`)
    );

    if (toInsert.length > 0) {
      await tx.insert(academicCalendarEvents).values(
        toInsert.map((c) => ({
          tenantId,
          academicYearId: yearRow.id,
          title: c.title,
          category: c.category,
          startDate: c.startDate,
          endDate: c.endDate,
          isDayOff: c.isDayOff,
          description: c.description,
          isPublic: true,
          createdByUserId: actor.id,
        }))
      );

      await appendTenantAuditLog(tx, {
        tenantId,
        actorUserId: actor.id,
        actorName: actor.fullName,
        actorRole: actor.role,
        module: "ACADEMICS",
        action: "SEED_PAKISTAN_HOLIDAYS",
        entityType: "AcademicYear",
        entityId: yearRow.id,
        summary: `Loaded ${toInsert.length} Pakistan national holiday(s) for ${yearRow.name}.`,
      });
    }

    return { created: toInsert.length, skipped: candidates.length - toInsert.length };
  },

  /**
   * Batch-creates academic calendar entries from the Academic Calendar Studio builder
   * (holidays, festivals, PTMs, public notices, internal teacher meetings, internal events),
   * deduplicating by (startDate, lower(title)) and strictly locking internal categories private.
   */
  async batchCreateEvents(
    tx: DbTransaction,
    tenantId: string,
    input: {
      academicYearId?: string | null;
      items: Array<Omit<CreateCalendarEventInput, "academicYearId">>;
    },
    actor: AuthenticatedTenantActor
  ) {
    if (input.items.length === 0) return { created: 0, skipped: 0 };

    let academicYearId = input.academicYearId ?? null;
    if (academicYearId) {
      const [ay] = await tx
        .select({ id: academicYears.id })
        .from(academicYears)
        .where(and(eq(academicYears.tenantId, tenantId), eq(academicYears.id, academicYearId)))
        .limit(1);
      if (!ay) throw new DomainError("ACADEMIC_YEAR_NOT_FOUND", 404, "Academic year not found.");
    } else {
      try {
        academicYearId = (await SisService.getCurrentAcademicYear(tx, tenantId)).id;
      } catch {
        academicYearId = null;
      }
    }

    const existing = await tx
      .select({
        title: academicCalendarEvents.title,
        startDate: academicCalendarEvents.startDate,
      })
      .from(academicCalendarEvents)
      .where(eq(academicCalendarEvents.tenantId, tenantId));

    const existingKeys = new Set(
      existing.map((e) => `${e.startDate}::${e.title.trim().toLowerCase()}`)
    );

    const toInsert: Array<typeof academicCalendarEvents.$inferInsert> = [];
    let skipped = 0;

    for (const item of input.items) {
      const title = item.title.trim();
      if (title.length < 2 || item.endDate < item.startDate) {
        skipped += 1;
        continue;
      }
      const key = `${item.startDate}::${title.toLowerCase()}`;
      if (existingKeys.has(key)) {
        skipped += 1;
        continue;
      }
      existingKeys.add(key);

      const strictlyInternal = STRICTLY_INTERNAL_CALENDAR_CATEGORIES.has(item.category);
      toInsert.push({
        tenantId,
        academicYearId,
        title,
        category: item.category,
        startDate: item.startDate,
        endDate: item.endDate,
        isDayOff:
          item.isDayOff !== undefined
            ? item.isDayOff
            : item.category === "NATIONAL_HOLIDAY" ||
              item.category === "FESTIVAL" ||
              item.category === "VACATION",
        description: item.description?.trim() || "",
        isPublic: strictlyInternal ? false : (item.isPublic ?? true),
        createdByUserId: actor.id,
      });
    }

    if (toInsert.length > 0) {
      await tx.insert(academicCalendarEvents).values(toInsert);
      await appendTenantAuditLog(tx, {
        tenantId,
        actorUserId: actor.id,
        actorName: actor.fullName,
        actorRole: actor.role,
        module: "ACADEMICS",
        action: "BATCH_CREATE_CALENDAR_EVENTS",
        entityType: "AcademicCalendarEvent",
        summary: `Created ${toInsert.length} academic calendar studio event(s) (${skipped} skipped).`,
      });
    }

    return { created: toInsert.length, skipped };
  },

  async updatePublicSettings(
    tx: DbTransaction,
    tenantId: string,
    input: { publicCalendarEnabled?: boolean; publicCalendarNote?: string },
    actor: AuthenticatedTenantActor
  ) {
    await tx
      .insert(schoolPreferences)
      .values({
        tenantId,
        publicCalendarEnabled: input.publicCalendarEnabled ?? true,
        publicCalendarNote: input.publicCalendarNote?.trim() ?? "",
      })
      .onConflictDoUpdate({
        target: schoolPreferences.tenantId,
        set: {
          ...(input.publicCalendarEnabled !== undefined
            ? { publicCalendarEnabled: input.publicCalendarEnabled }
            : {}),
          ...(input.publicCalendarNote !== undefined
            ? { publicCalendarNote: input.publicCalendarNote.trim() }
            : {}),
          updatedAt: new Date(),
        },
      });

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "ACADEMICS",
      action: "UPDATE_CALENDAR_SETTINGS",
      entityType: "SchoolPreferences",
      entityId: tenantId,
      summary: `Updated public academic calendar settings (enabled: ${
        input.publicCalendarEnabled ?? true
      }).`,
    });

    return { ok: true };
  },
};
