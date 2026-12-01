import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "../src/db";
import { withTenantDb } from "../src/core/db/tenant-db";
import { provisionSchoolTenant } from "../src/core/saas/provision.service";
import { SisService } from "../src/modules/sis/sis.service";
import { AcademicsService } from "../src/modules/academics/academics.service";
import { PlatformService } from "../src/modules/platform/platform.service";
import {
  findPeriodOverlap,
  isoWeekday,
  standardBellSchedule,
  TimetableService,
} from "../src/modules/timetable/timetable.service";
import { LectureAttendanceService } from "../src/modules/timetable/lecture-attendance.service";
import { assertSectionInScope, teacherSectionScope } from "../src/modules/timetable/teacher-scope";
import { hasTenantPermission } from "../src/core/auth/permissions";
import { schoolTodayIso } from "../src/core/time";
import { platformUsers } from "../src/db/schema/platform";
import { users } from "../src/db/schema/tenant";
import { lectureAttendanceSessions } from "../src/db/schema/timetable";
import { hashPassword } from "../src/core/auth/password";
import type { AuthenticatedTenantActor } from "../src/core/auth/session";

const results: string[] = [];
const check = (name: string, ok: boolean, detail = "") =>
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " -- " + detail : ""}`);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const code = (e: any) => e?.code || e?.cause?.code || String(e?.message).slice(0, 90);
const W = { mode: "write" as const };

async function expectError(name: string, expected: string, fn: () => Promise<unknown>) {
  try {
    await fn();
    check(name, false, "no error");
  } catch (e) {
    check(name, code(e) === expected, code(e));
  }
}

const isoDay = (offsetDays: number) => {
  const base = Date.parse(`${schoolTodayIso()}T00:00:00Z`);
  return new Date(base + offsetDays * 86_400_000).toISOString().slice(0, 10);
};

async function main() {
  // ---------------------------------------------------------------- pure helpers
  const std = standardBellSchedule([1, 2, 3, 4, 5, 6]);
  check(
    "standard day: 8 periods + break, 08:00 to 13:40",
    std.length === 9 && std[0].startTime === "08:00" && std[4].kind === "BREAK" && std[8].endTime === "13:40",
    `${std.length} ${std[8].endTime}`
  );
  check(
    "overlap found only on a shared day",
    findPeriodOverlap([
      { label: "P1", kind: "PERIOD", startTime: "08:00", endTime: "08:40", days: [1, 2] },
      { label: "Fri P1", kind: "PERIOD", startTime: "08:20", endTime: "09:00", days: [5] },
    ]) === null &&
      findPeriodOverlap([
        { label: "P1", kind: "PERIOD", startTime: "08:00", endTime: "08:40", days: [1, 5] },
        { label: "Fri P1", kind: "PERIOD", startTime: "08:20", endTime: "09:00", days: [5] },
      ]) !== null
  );
  check("ISO weekday (2026-12-01 is Tuesday, 2026-12-06 is Sunday)", isoWeekday("2026-12-01") === 2 && isoWeekday("2026-12-06") === 7);
  check(
    "permissions: principal manages, teacher views, accountant neither",
    hasTenantPermission("PRINCIPAL", "timetable:manage") &&
      hasTenantPermission("TEACHER", "timetable:view") &&
      !hasTenantPermission("TEACHER", "timetable:manage") &&
      !hasTenantPermission("ACCOUNTANT", "timetable:view")
  );

  // ---------------------------------------------------------------- database
  const db = getDb();
  const [admin] = await db.select().from(platformUsers).limit(1);
  const stamp = Date.now();
  const p = await provisionSchoolTenant({ schoolName: "Timetable Test", slug: `tt-test-${stamp}`, planCode: "GROWTH", billingCycle: "MONTHLY", ownerFullName: "Owner", ownerUsername: "owner", ownerEmail: `tt-${stamp}@example.com`, ownerPassword: "TestPassword123!" });
  const T = p.tenant.id;
  const owner: AuthenticatedTenantActor = { id: p.owner.id, tenantId: T, tenantSlug: p.tenant.slug, campusId: p.owner.campusId, username: "owner", fullName: "Owner", email: p.owner.email, role: "TENANT_OWNER" };
  try {
    const s = await withTenantDb(T, async (tx) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cls: any = await SisService.createClass(tx, T, { name: "Grade 9", monthlyTuitionMinor: 0, defaultSections: ["A", "B"] }, owner);
      const classId = cls.classRow.id;
      const secA = cls.sections[0].id, secB = cls.sections[1].id;
      const ids: string[] = [];
      for (let i = 0; i < 3; i++) {
        const a = await SisService.admitStudent(tx, T, { classId, sectionId: secA, firstName: `S${i}`, lastName: "T", guardian: { fullName: "G", phone: "0300" } }, owner);
        ids.push(a.student.id);
      }
      const mk = async (u: string, name: string) =>
        (await tx.insert(users).values({ tenantId: T, campusId: p.owner.campusId, username: u, email: `${u}-${stamp}@example.com`, fullName: name, passwordHash: await hashPassword("x-not-used-123"), role: "TEACHER" }).returning())[0];
      const t1 = await mk("t1", "Ali Raza");
      const t2 = await mk("t2", "Sana Khan");
      const t3 = await mk("t3", "Unassigned Teacher");
      const { created } = await AcademicsService.createSubjects(tx, T, ["Mathematics", "English", "Biology"], owner);
      const sci = await AcademicsService.createStudyGroup(tx, T, { classId, name: "Science" }, owner);
      await AcademicsService.assignStudyGroup(tx, T, { studyGroupId: sci.id, studentIds: [ids[0]] }, owner);
      const sub = (n: string) => created.find((x) => x.name === n)!.id;
      return { classId, secA, secB, ids, t1, t2, t3, math: sub("Mathematics"), eng: sub("English"), bio: sub("Biology"), sci: sci.id };
    }, W);
    const actor = (u: { id: string; fullName: string }): AuthenticatedTenantActor => ({ ...owner, id: u.id, fullName: u.fullName, username: u.fullName, role: "TEACHER" });
    const T1 = actor(s.t1), T2 = actor(s.t2), T3 = actor(s.t3);

    // ---- timetable + bell schedule
    const main = await withTenantDb(T, (tx) => TimetableService.createTimetable(tx, T, { name: "Main", workingDays: [1, 2, 3, 4, 5, 6, 7] }, owner), W);
    check("first timetable is active", main.isActive === true);
    await expectError("duplicate timetable name rejected", "TIMETABLE_EXISTS", () =>
      withTenantDb(T, (tx) => TimetableService.createTimetable(tx, T, { name: "main", workingDays: [1] }, owner), W)
    );
    let d = await withTenantDb(T, (tx) => TimetableService.getTimetable(tx, T, main.id));
    check("standard bell schedule created", d.periods.length === 9);
    const P1 = d.periods.find((x) => x.label === "Period 1")!;
    const P2 = d.periods.find((x) => x.label === "Period 2")!;
    const BRK = d.periods.find((x) => x.kind === "BREAK")!;

    const D = isoWeekday(isoDay(0)); // today, so lecture attendance can be taken
    const D2 = D === 7 ? 1 : D + 1;
    const set = (input: Parameters<typeof TimetableService.setSlot>[3]) =>
      withTenantDb(T, (tx) => TimetableService.setSlot(tx, T, main.id, input, owner), W);

    await set({ periodId: P1.id, dayOfWeek: D, sectionId: s.secA, subjectId: s.math, teacherUserId: s.t1.id, room: "12" });
    check("class scheduled", true);
    await expectError("teacher double-booking refused", "TEACHER_CLASH", () =>
      set({ periodId: P1.id, dayOfWeek: D, sectionId: s.secB, subjectId: s.eng, teacherUserId: s.t1.id })
    );
    await expectError("room double-booking refused (case-insensitive)", "ROOM_CLASH", () =>
      set({ periodId: P1.id, dayOfWeek: D, sectionId: s.secB, subjectId: s.eng, teacherUserId: s.t2.id, room: " 12 " })
    );
    await set({ periodId: P1.id, dayOfWeek: D, sectionId: s.secB, subjectId: s.eng, teacherUserId: s.t2.id, room: "13" });
    await expectError("classes can't go in a break", "PERIOD_IS_BREAK", () =>
      set({ periodId: BRK.id, dayOfWeek: D, sectionId: s.secA, subjectId: s.math })
    );
    // Replacing what a section has in a period edits the same entry.
    await set({ periodId: P1.id, dayOfWeek: D, sectionId: s.secA, subjectId: s.eng, teacherUserId: s.t1.id, room: "12" });
    d = await withTenantDb(T, (tx) => TimetableService.getTimetable(tx, T, main.id));
    const aP1 = d.slots.filter((x) => x.sectionId === s.secA && x.periodId === P1.id && x.dayOfWeek === D);
    check("re-saving a period replaces it", aP1.length === 1 && aP1[0].subjectId === s.eng);

    await set({ periodId: P2.id, dayOfWeek: D, sectionId: s.secA, studyGroupId: s.sci, subjectId: s.bio });
    await expectError("whole-section class refused where group classes exist", "SLOT_HAS_GROUP_CLASSES", () =>
      set({ periodId: P2.id, dayOfWeek: D, sectionId: s.secA, subjectId: s.math })
    );

    // A raw insert that bypasses the service still can't double-book a teacher (DB unique index).
    await expectError("database also blocks teacher double-booking", "23505", () =>
      withTenantDb(T, (tx) =>
        tx.execute(sql`INSERT INTO timetable_slots (tenant_id, timetable_id, period_id, day_of_week, section_id, subject_id, teacher_user_id)
                       VALUES (${T}, ${main.id}, ${P1.id}, ${D}, ${s.secB}, ${s.math}, ${s.t1.id})`), W)
    );

    await expectError("overlapping periods rejected", "PERIOD_OVERLAP", () =>
      withTenantDb(T, (tx) => TimetableService.savePeriods(tx, T, main.id, [
        { id: P1.id, label: "Period 1", kind: "PERIOD", startTime: "08:00", endTime: "08:50", days: [1, 2, 3, 4, 5, 6, 7] },
        { id: P2.id, label: "Period 2", kind: "PERIOD", startTime: "08:40", endTime: "09:20", days: [1, 2, 3, 4, 5, 6, 7] },
      ], owner), W)
    );

    // ---- copy a day: B already has Ali in Period 1 on D2, so that class is skipped
    await set({ periodId: P1.id, dayOfWeek: D2, sectionId: s.secB, subjectId: s.eng, teacherUserId: s.t1.id });
    const copy = await withTenantDb(T, (tx) => TimetableService.copyDay(tx, T, main.id, { sectionId: s.secA, fromDay: D, toDays: [D2] }, owner), W);
    check("copy day skips clashes and copies the rest", copy.copied === 1 && copy.skipped.length === 1, JSON.stringify(copy));

    // ---- teacher scope
    const scope = (a: AuthenticatedTenantActor) => withTenantDb(T, (tx) => teacherSectionScope(tx, T, a));
    const sc1 = await scope(T1), sc2 = await scope(T2), sc3 = await scope(T3);
    check("teacher scope follows the timetable", sc1!.has(s.secA) && sc1!.has(s.secB) && sc2!.has(s.secB) && !sc2!.has(s.secA) && sc3!.size === 0);
    check("owner is not scoped", (await scope(owner)) === null);
    const dir2 = await withTenantDb(T, (tx) => SisService.listDirectory(tx, T, { includeSensitive: false, sectionScope: sc2 }));
    check("scoped directory hides other sections' students", dir2.sections.length === 1 && dir2.students.length === 0 && dir2.classes.length === 1);
    let blocked = false;
    try { assertSectionInScope(sc2, s.secA); } catch (e) { blocked = code(e) === "SECTION_NOT_ASSIGNED"; }
    check("daily attendance blocked outside scope", blocked);

    // ---- lecture (subject-wise) attendance
    const today = isoDay(0);
    const l1 = await withTenantDb(T, (tx) => LectureAttendanceService.listLectures(tx, T, T1, today, null));
    const lec = l1.lectures.find((x) => x.sectionId === s.secA && x.periodId === P1.id)!;
    check("teacher sees own classes today", !!lec && l1.lectures.every((x) => x.teacherUserId === s.t1.id), `${l1.lectures.length}`);
    await expectError("other teacher can't take this roll call", "NOT_YOUR_CLASS", () =>
      withTenantDb(T, (tx) => LectureAttendanceService.saveLecture(tx, T, T2, lec.slotId, { date: today, records: [] }), W)
    );
    await expectError("future date refused", "FUTURE_DATE", () =>
      withTenantDb(T, (tx) => LectureAttendanceService.saveLecture(tx, T, T1, lec.slotId, { date: isoDay(1), records: [] }), W)
    );
    await expectError("date on a different weekday refused", "WRONG_DAY", () =>
      withTenantDb(T, (tx) => LectureAttendanceService.saveLecture(tx, T, T1, lec.slotId, { date: isoDay(-1), records: [] }), W)
    );
    const rec = (statuses: string[]) => s.ids.map((id, i) => ({ studentId: id, status: statuses[i] as "PRESENT" | "ABSENT" }));
    await withTenantDb(T, (tx) => LectureAttendanceService.saveLecture(tx, T, T1, lec.slotId, { date: today, records: rec(["PRESENT", "PRESENT", "PRESENT"]) }), W);
    const saved = await withTenantDb(T, (tx) => LectureAttendanceService.saveLecture(tx, T, T1, lec.slotId, { date: today, records: rec(["PRESENT", "ABSENT", "PRESENT"]) }), W);
    const sessions = await withTenantDb(T, (tx) => tx.select().from(lectureAttendanceSessions).where(eq(lectureAttendanceSessions.tenantId, T)));
    check("re-saving updates the same roll call", sessions.length === 1 && saved.absent === 1);
    await expectError("student outside the class refused", "STUDENT_NOT_IN_CLASS", () =>
      withTenantDb(T, (tx) => LectureAttendanceService.saveLecture(tx, T, T1, lec.slotId, { date: today, records: [{ studentId: randomUUID(), status: "PRESENT" }] }), W)
    );
    const bioLec = (await withTenantDb(T, (tx) => LectureAttendanceService.listLectures(tx, T, owner, today, s.secA))).lectures.find((x) => x.periodId === P2.id)!;
    const bioSheet = await withTenantDb(T, (tx) => LectureAttendanceService.getLecture(tx, T, owner, bioLec.slotId, today));
    check("group class roster has only the group's students", bioSheet.roster.length === 1 && bioSheet.roster[0].studentId === s.ids[0]);

    const report = await withTenantDb(T, (tx) => LectureAttendanceService.subjectReport(tx, T, owner, { sectionId: s.secA, from: today, to: today }));
    const absentee = report.students.find((x) => x.studentId === s.ids[1])!;
    check(
      "subject report: per-student percentage",
      report.subjects.length === 1 && absentee.subjects[s.eng].percent === 0 && report.students[0].subjects[s.eng].percent === 100,
      JSON.stringify(absentee.subjects[s.eng])
    );
    await expectError("teacher can't open another section's report", "SECTION_NOT_ASSIGNED", () =>
      withTenantDb(T, (tx) => LectureAttendanceService.subjectReport(tx, T, T2, { sectionId: s.secA, from: today, to: today }))
    );

    // ---- versions: copy, activate, delete
    const winter = await withTenantDb(T, (tx) => TimetableService.createTimetable(tx, T, { name: "Winter", workingDays: [1, 2, 3, 4, 5, 6, 7], copyFromId: main.id }, owner), W);
    d = await withTenantDb(T, (tx) => TimetableService.getTimetable(tx, T, main.id));
    check("copy keeps every class and starts as a draft", winter.copiedSlots === d.slots.length && !winter.isActive, `${winter.copiedSlots}/${d.slots.length}`);
    await expectError("active timetable can't be deleted", "TIMETABLE_ACTIVE", () =>
      withTenantDb(T, (tx) => TimetableService.deleteTimetable(tx, T, main.id, owner), W)
    );
    await withTenantDb(T, (tx) => TimetableService.activateTimetable(tx, T, winter.id, owner), W);
    const list = await withTenantDb(T, (tx) => TimetableService.listTimetables(tx, T));
    check("exactly one active timetable after switching", list.filter((x) => x.isActive).length === 1 && list.find((x) => x.isActive)!.id === winter.id);
    await withTenantDb(T, (tx) => TimetableService.deleteTimetable(tx, T, main.id, owner), W);
    const kept = await withTenantDb(T, (tx) => tx.select().from(lectureAttendanceSessions).where(and(eq(lectureAttendanceSessions.tenantId, T))));
    check("attendance history survives deleting its timetable", kept.length === 1 && kept[0].periodId === null && kept[0].periodLabel === "Period 1");

    // ---- working days: removing a day removes its classes
    const before = (await withTenantDb(T, (tx) => TimetableService.getTimetable(tx, T, winter.id))).slots.filter((x) => x.dayOfWeek === D2).length;
    await withTenantDb(T, (tx) => TimetableService.updateTimetable(tx, T, winter.id, { workingDays: [1, 2, 3, 4, 5, 6, 7].filter((x) => x !== D2) }, owner), W);
    const after = await withTenantDb(T, (tx) => TimetableService.getTimetable(tx, T, winter.id));
    check(
      "removing a working day clears its classes and period days",
      before > 0 && after.slots.every((x) => x.dayOfWeek !== D2) && after.periods.every((x) => !x.days.includes(D2))
    );

    // ---- RLS: another school's context sees nothing
    const leaked = await db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL ROLE stacklyra_app`);
      await tx.execute(sql`SELECT set_config('app.current_tenant', ${randomUUID()}, true)`);
      const r = await tx.execute<{ n: number }>(sql`SELECT
        (SELECT count(*) FROM timetables)::int + (SELECT count(*) FROM timetable_periods)::int +
        (SELECT count(*) FROM timetable_slots)::int + (SELECT count(*) FROM lecture_attendance_sessions)::int +
        (SELECT count(*) FROM lecture_attendance_records)::int AS n`);
      return r.rows[0].n;
    });
    check("RLS hides timetable data from other schools", leaked === 0, String(leaked));
  } finally {
    await PlatformService.deleteTenant(T, { id: admin.id, username: admin.username, fullName: admin.fullName, email: admin.email, role: admin.role });
  }

  console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
