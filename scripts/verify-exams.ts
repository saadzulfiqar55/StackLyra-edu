import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
import { sql } from "drizzle-orm";
import { getDb } from "../src/db";
import { withTenantDb } from "../src/core/db/tenant-db";
import { provisionSchoolTenant } from "../src/core/saas/provision.service";
import { SisService } from "../src/modules/sis/sis.service";
import { AcademicsService } from "../src/modules/academics/academics.service";
import { ExamsService } from "../src/modules/exams/exams.service";
import { computeClassResults, DEFAULT_GRADE_BANDS } from "../src/modules/exams/results";
import { PlatformService } from "../src/modules/platform/platform.service";
import { platformUsers } from "../src/db/schema/platform";
import { users } from "../src/db/schema/tenant";
import { hashPassword } from "../src/core/auth/password";
import type { AuthenticatedTenantActor } from "../src/core/auth/session";

const results: string[] = [];
const check = (name: string, ok: boolean, detail = "") =>
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " -- " + detail : ""}`);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const code = (e: any) => e?.code || e?.cause?.code || String(e?.message).slice(0, 90);
const W = { mode: "write" as const };

async function main() {
  // ---- pure computation
  const r = computeClassResults(
    [
      { paperId: "p1", subjectId: "s1", subjectName: "Math", totalMarks: 100, passMarks: 33, studyGroupId: null, displayOrder: 1 },
      { paperId: "p2", subjectId: "s2", subjectName: "English", totalMarks: 50, passMarks: 17, studyGroupId: null, displayOrder: 2 },
      { paperId: "p3", subjectId: "s3", subjectName: "Biology", totalMarks: 50, passMarks: 17, studyGroupId: "sci", displayOrder: 3 },
    ],
    [
      { studentId: "a", name: "A", admissionNo: "1", rollNumber: "01", sectionId: "x", sectionName: "A", studyGroupId: "sci" },
      { studentId: "b", name: "B", admissionNo: "2", rollNumber: "02", sectionId: "x", sectionName: "A", studyGroupId: null },
      { studentId: "c", name: "C", admissionNo: "3", rollNumber: "03", sectionId: "y", sectionName: "B", studyGroupId: null },
      { studentId: "d", name: "D", admissionNo: "4", rollNumber: "04", sectionId: "y", sectionName: "B", studyGroupId: null },
    ],
    [
      { paperId: "p1", studentId: "a", obtained: 90, isAbsent: false, remarks: "" },
      { paperId: "p2", studentId: "a", obtained: 45, isAbsent: false, remarks: "" },
      { paperId: "p3", studentId: "a", obtained: 45, isAbsent: false, remarks: "" },
      { paperId: "p1", studentId: "b", obtained: 60, isAbsent: false, remarks: "" },
      { paperId: "p2", studentId: "b", obtained: 30, isAbsent: false, remarks: "" },
      { paperId: "p1", studentId: "c", obtained: 60, isAbsent: false, remarks: "" },
      { paperId: "p2", studentId: "c", obtained: 30, isAbsent: false, remarks: "" },
      { paperId: "p1", studentId: "d", obtained: 20, isAbsent: false, remarks: "" },
      { paperId: "p2", studentId: "d", obtained: 0, isAbsent: true, remarks: "" },
    ],
    DEFAULT_GRADE_BANDS
  );
  const by = Object.fromEntries(r.map((x) => [x.studentId, x]));
  check("group paper only counts for its group", by.a.totalMarks === 200 && by.b.totalMarks === 150);
  check("percent + grade", by.a.percent === 90 && by.a.grade === "A+", `${by.a.percent} ${by.a.grade}`);
  check("tied students share class position", by.b.classPosition === 2 && by.c.classPosition === 2 && by.d.classPosition === 4,
    `${by.b.classPosition},${by.c.classPosition},${by.d.classPosition}`);
  check("section position separate", by.c.sectionPosition === 1 && by.b.sectionPosition === 2);
  check("absent + low marks = FAIL", by.d.status === "FAIL" && by.d.failedSubjects === 2);

  // ---- database flow
  const db = getDb();
  const [admin] = await db.select().from(platformUsers).limit(1);
  const stamp = Date.now();
  const p = await provisionSchoolTenant({ schoolName: "Exams Test", slug: `exams-test-${stamp}`, planCode: "GROWTH", billingCycle: "MONTHLY", ownerFullName: "Owner", ownerUsername: "owner", ownerEmail: `ex-${stamp}@example.com`, ownerPassword: "TestPassword123!" });
  const T = p.tenant.id;
  const owner: AuthenticatedTenantActor = { id: p.owner.id, tenantId: T, tenantSlug: p.tenant.slug, campusId: p.owner.campusId, username: "owner", fullName: "Owner", email: p.owner.email, role: "TENANT_OWNER" };
  try {
    const setup = await withTenantDb(T, async (tx) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cls: any = await SisService.createClass(tx, T, { name: "Grade 9", monthlyTuitionMinor: 0, defaultSections: ["A", "B"] }, owner);
      const classId = cls.classRow.id;
      const secA = cls.sections[0].id, secB = cls.sections[1].id;
      const ids: string[] = [];
      for (const [i, sec] of [secA, secA, secB].entries()) {
        const a = await SisService.admitStudent(tx, T, { classId, sectionId: sec, firstName: `S${i}`, lastName: "T", guardian: { fullName: "G", phone: "0300" } }, owner);
        ids.push(a.student.id);
      }
      const [teacher] = await tx.insert(users).values({ tenantId: T, campusId: p.owner.campusId, username: "teach", email: `t-${stamp}@example.com`, fullName: "Teacher One", passwordHash: await hashPassword("x-not-used-123"), role: "TEACHER" }).returning();
      const { created } = await AcademicsService.createSubjects(tx, T, ["Mathematics", "English", "Biology", "mathematics"], owner);
      const math = created.find((s) => s.name === "Mathematics")!, eng = created.find((s) => s.name === "English")!, bio = created.find((s) => s.name === "Biology")!;
      const sci = await AcademicsService.createStudyGroup(tx, T, { classId, name: "Science" }, owner);
      await AcademicsService.assignStudyGroup(tx, T, { studyGroupId: sci.id, studentIds: [ids[0]] }, owner);
      await AcademicsService.setClassSubjects(tx, T, { classId, items: [
        { subjectId: math.id, studyGroupId: null, teacherUserId: teacher.id },
        { subjectId: eng.id, studyGroupId: null, teacherUserId: null },
        { subjectId: bio.id, studyGroupId: sci.id, teacherUserId: null },
      ] }, owner);
      return { classId, secA, ids, teacher, createdCount: created.length };
    }, W);
    check("duplicate subject names skipped", setup.createdCount === 3);
    const teacherActor: AuthenticatedTenantActor = { ...owner, id: setup.teacher.id, username: "teach", fullName: "Teacher One", role: "TEACHER" };

    const term = await withTenantDb(T, (tx) => ExamsService.createTerm(tx, T, { name: "First Term" }, owner), W);
    const gen = await withTenantDb(T, (tx) => ExamsService.generatePapers(tx, T, term.id, { classId: setup.classId, totalMarks: 100, passPercent: 33 }, owner), W);
    const gen2 = await withTenantDb(T, (tx) => ExamsService.generatePapers(tx, T, term.id, { classId: setup.classId, totalMarks: 100, passPercent: 33 }, owner), W);
    check("papers generated once", gen.created === 3 && gen2.created === 0, `${gen.created}/${gen2.created}`);

    const papers = await withTenantDb(T, (tx) => ExamsService.listPapers(tx, T, term.id, { classId: setup.classId }));
    const math = papers.find((x) => x.subjectName === "Mathematics")!;
    const eng = papers.find((x) => x.subjectName === "English")!;
    const bio = papers.find((x) => x.subjectName === "Biology")!;
    check("pass marks = 33%", math.passMarks === 33 && math.teacherName === "Teacher One");

    // teacher scoping
    try { await withTenantDb(T, (tx) => ExamsService.saveMarks(tx, T, eng.id, [{ studentId: setup.ids[0], obtained: 50, isAbsent: false }], teacherActor), W); check("teacher blocked on unassigned paper", false); }
    catch (e) { check("teacher blocked on unassigned paper", code(e) === "NOT_YOUR_PAPER", code(e)); }
    await withTenantDb(T, (tx) => ExamsService.saveMarks(tx, T, math.id, setup.ids.map((id, i) => ({ studentId: id, obtained: [95, 70, 70][i], isAbsent: false })), teacherActor), W);
    check("teacher saves marks on own paper", true);

    // validation
    try { await withTenantDb(T, (tx) => ExamsService.saveMarks(tx, T, math.id, [{ studentId: setup.ids[0], obtained: 101, isAbsent: false }], owner), W); check("marks > total rejected", false); }
    catch (e) { check("marks > total rejected", code(e) === "INVALID_MARKS"); }
    try { await withTenantDb(T, (tx) => ExamsService.saveMarks(tx, T, bio.id, [{ studentId: setup.ids[1], obtained: 40, isAbsent: false }], owner), W); check("non-group student rejected on group paper", false); }
    catch (e) { check("non-group student rejected on group paper", code(e) === "STUDENT_NOT_ON_PAPER"); }

    await withTenantDb(T, (tx) => ExamsService.saveMarks(tx, T, eng.id, [
      { studentId: setup.ids[0], obtained: 80, isAbsent: false },
      { studentId: setup.ids[1], obtained: 60, isAbsent: false },
      { studentId: setup.ids[2], obtained: null, isAbsent: true },
    ], owner), W);
    await withTenantDb(T, (tx) => ExamsService.saveMarks(tx, T, bio.id, [{ studentId: setup.ids[0], obtained: 90, isAbsent: false }], owner), W);

    const res = await withTenantDb(T, async (tx, tenant) => ExamsService.getClassResults(tx, T, term.id, setup.classId, null, tenant));
    const s0 = res.results.find((x) => x.studentId === setup.ids[0])!;
    const s2 = res.results.find((x) => x.studentId === setup.ids[2])!;
    check("results computed", s0.totalMarks === 300 && s0.obtainedMarks === 265 && s0.classPosition === 1 && s0.status === "PASS",
      `${s0.obtainedMarks}/${s0.totalMarks} pos ${s0.classPosition} ${s0.status}`);
    check("absent student fails", s2.status === "FAIL", s2.status);
    const resA = await withTenantDb(T, async (tx, tenant) => ExamsService.getClassResults(tx, T, term.id, setup.classId, setup.secA, tenant));
    check("section filter keeps class positions", resA.results.length === 2 && resA.results.every((x) => x.classPosition !== null));

    // lock
    await withTenantDb(T, (tx) => ExamsService.updateTerm(tx, T, term.id, { marksLocked: true }, owner), W);
    try { await withTenantDb(T, (tx) => ExamsService.saveMarks(tx, T, math.id, [{ studentId: setup.ids[0], obtained: 10, isAbsent: false }], owner), W); check("locked term blocks edits", false); }
    catch (e) { check("locked term blocks edits", code(e) === "MARKS_LOCKED"); }
    try { await withTenantDb(T, (tx) => ExamsService.deleteTerm(tx, T, term.id, owner), W); check("term with marks not deletable", false); }
    catch (e) { check("term with marks not deletable", code(e) === "TERM_HAS_MARKS"); }

    // remarks: teacher cannot overwrite principal remarks
    await withTenantDb(T, (tx) => ExamsService.saveResultRemarks(tx, T, term.id, { studentId: setup.ids[0], teacherRemarks: "Good", principalRemarks: "Excellent work" }, owner), W);
    await withTenantDb(T, (tx) => ExamsService.saveResultRemarks(tx, T, term.id, { studentId: setup.ids[0], teacherRemarks: "Very good", principalRemarks: undefined }, teacherActor), W);
    const res2 = await withTenantDb(T, async (tx, tenant) => ExamsService.getClassResults(tx, T, term.id, setup.classId, null, tenant));
    const s0b = res2.results.find((x) => x.studentId === setup.ids[0])!;
    check("remarks saved, principal remarks kept", s0b.teacherRemarks === "Very good" && s0b.principalRemarks === "Excellent work");

    // RLS: another school can't see these papers
    const other = await provisionSchoolTenant({ schoolName: "Other", slug: `exams-other-${stamp}`, planCode: "STARTER", billingCycle: "MONTHLY", ownerFullName: "O", ownerUsername: "owner", ownerEmail: `eo-${stamp}@example.com`, ownerPassword: "TestPassword123!" });
    const leak = await withTenantDb(other.tenant.id, (tx) => tx.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM exam_papers`));
    check("RLS hides other school's papers", Number(leak.rows[0].n) === 0, `saw ${leak.rows[0].n}`);
    await PlatformService.deleteTenant(other.tenant.id, { id: admin.id, username: admin.username, fullName: admin.fullName, email: admin.email, role: admin.role });

    const ds = await withTenantDb(T, async (tx, tenant) => ExamsService.getDateSheet(tx, T, term.id, null, tenant));
    check("date sheet lists papers", ds.papers.length === 3);
  } finally {
    await PlatformService.deleteTenant(T, { id: admin.id, username: admin.username, fullName: admin.fullName, email: admin.email, role: admin.role });
    const left = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM tenants WHERE slug LIKE 'exams-%'`);
    results.push(left.rows[0].n === 0 ? "     test schools cleaned up" : `     WARNING: ${left.rows[0].n} test school(s) left`);
    console.log(results.join("\n"));
    await globalThis.__stacklyraEduPool?.end();
  }
}
main().catch((e) => { console.log(results.join("\n")); console.error("SCRIPT ERROR", e?.cause?.message ?? e?.message); process.exit(1); });
