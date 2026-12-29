import { and, asc, count, desc, eq, ne, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import {
  academicYears,
  classes,
  enrollments,
  guardians,
  sections,
  studentGuardians,
  students,
  studyGroups,
  type GuardianRelationship,
  type StudentStatus,
} from "@/db/schema/sis";
import { feeChallans, feePayments } from "@/db/schema/finance";
import { certificatesIssued, studentFeeItems, studentWalletEntries } from "@/db/schema/admissions";
import { campuses } from "@/db/schema/tenant";
import { ensureDefaultMatricStudyGroups } from "@/core/academics/matric-groups";
import type { AuthenticatedTenantActor } from "@/core/auth/session";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError } from "@/core/db/http-errors";
import { nextDocumentNumber, nextDocumentNumbers, nextFamilyCode } from "@/core/db/sequences";
import { schoolTodayIso } from "@/core/time";
import { assertStudentQuota } from "@/core/saas/entitlements";
import { formatStudentName } from "@/lib/student-name";

export interface CreateStudentInput {
  campusId?: string;
  classId: string;
  sectionId: string;
  studyGroupId?: string | null;
  firstName: string;
  lastName?: string;
  dateOfBirth?: string;
  gender?: "MALE" | "FEMALE" | "OTHER";
  bFormNo?: string;
  bloodGroup?: string;
  photoUrl?: string;
  admissionDate?: string;
  rollNumber?: string;
  /** Sibling admission: link to this existing guardian (family) instead of creating a new one. */
  existingGuardianId?: string;
  guardian: {
    fullName: string;
    phone: string;
    whatsappPhone?: string;
    cnic?: string;
    email?: string;
    address?: string;
    relationship?: GuardianRelationship;
  };
}

export const SisService = {
  async getPrimaryCampusId(tx: DbTransaction, tenantId: string): Promise<string> {
    const [campus] = await tx
      .select()
      .from(campuses)
      .where(and(eq(campuses.tenantId, tenantId), eq(campuses.isActive, true)))
      .orderBy(desc(campuses.isPrimary))
      .limit(1);
    if (!campus) {
      throw new DomainError("NO_CAMPUS", 400, "No active campus found.");
    }
    return campus.id;
  },

  async getCurrentAcademicYear(tx: DbTransaction, tenantId: string) {
    const [ay] = await tx
      .select()
      .from(academicYears)
      .where(
        and(eq(academicYears.tenantId, tenantId), eq(academicYears.isCurrent, true))
      )
      .limit(1);
    if (!ay) {
      throw new DomainError(
        "NO_ACADEMIC_YEAR",
        400,
        "No current academic year configured."
      );
    }
    return ay;
  },

  async createClass(
    tx: DbTransaction,
    tenantId: string,
    input: {
      name: string;
      displayOrder?: number;
      monthlyTuitionMinor?: number;
      defaultSections?: string[];
      campusId?: string;
    },
    actor: AuthenticatedTenantActor
  ) {
    const campusId =
      input.campusId || actor.campusId || (await this.getPrimaryCampusId(tx, tenantId));

    const [created] = await tx
      .insert(classes)
      .values({
        tenantId,
        campusId,
        name: input.name.trim(),
        displayOrder: input.displayOrder ?? 1,
        monthlyTuitionMinor: Math.max(0, Math.round(input.monthlyTuitionMinor ?? 0)),
      })
      .returning();

    const sectionNames =
      input.defaultSections && input.defaultSections.length > 0
        ? input.defaultSections
        : ["A"];

    const createdSections = await tx
      .insert(sections)
      .values(
        sectionNames.map((sec) => ({
          tenantId,
          campusId,
          classId: created.id,
          name: sec.trim(),
          capacity: 40,
        }))
      )
      .returning();

    await ensureDefaultMatricStudyGroups(tx, tenantId, created.id, created.name);

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "SIS",
      action: "CREATE_CLASS",
      entityType: "Class",
      entityId: created.id,
      summary: `Created class "${created.name}" with sections (${sectionNames.join(", ")}).`,
    });

    return { classRow: created, sections: createdSections };
  },

  async createSection(
    tx: DbTransaction,
    tenantId: string,
    input: { classId: string; name: string; capacity?: number },
    actor: AuthenticatedTenantActor
  ) {
    const [cls] = await tx
      .select()
      .from(classes)
      .where(and(eq(classes.tenantId, tenantId), eq(classes.id, input.classId)))
      .limit(1);

    if (!cls) {
      throw new DomainError("CLASS_NOT_FOUND", 404, "Class not found.");
    }

    const [section] = await tx
      .insert(sections)
      .values({
        tenantId,
        campusId: cls.campusId,
        classId: cls.id,
        name: input.name.trim(),
        capacity: input.capacity ?? 40,
      })
      .returning();

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "SIS",
      action: "CREATE_SECTION",
      entityType: "Section",
      entityId: section.id,
      summary: `Added section "${section.name}" to class "${cls.name}".`,
    });

    return section;
  },

  async admitStudent(
    tx: DbTransaction,
    tenantId: string,
    input: CreateStudentInput,
    actor: AuthenticatedTenantActor
  ) {
    // Enforce SaaS active student quota -> throws PlanLimitError (HTTP 402)
    await assertStudentQuota(tx, tenantId, 1);

    const [section] = await tx
      .select()
      .from(sections)
      .where(
        and(
          eq(sections.tenantId, tenantId),
          eq(sections.id, input.sectionId),
          eq(sections.classId, input.classId)
        )
      )
      .limit(1);

    if (!section) {
      throw new DomainError(
        "SECTION_NOT_FOUND",
        404,
        "Selected class/section was not found."
      );
    }

    let validatedStudyGroupId: string | null = null;
    if (input.studyGroupId) {
      const [sg] = await tx
        .select({ id: studyGroups.id })
        .from(studyGroups)
        .where(
          and(
            eq(studyGroups.tenantId, tenantId),
            eq(studyGroups.id, input.studyGroupId),
            eq(studyGroups.classId, input.classId)
          )
        )
        .limit(1);
      if (!sg) {
        throw new DomainError(
          "STUDY_GROUP_NOT_FOUND",
          400,
          "Selected study group does not belong to the chosen class."
        );
      }
      validatedStudyGroupId = sg.id;
    }

    const ay = await this.getCurrentAcademicYear(tx, tenantId);
    const campusId = input.campusId || section.campusId;
    const admissionNo = await nextDocumentNumber(tx, tenantId, "ADM", "ADM");
    const admissionDate = input.admissionDate || schoolTodayIso();

    const [student] = await tx
      .insert(students)
      .values({
        tenantId,
        campusId,
        admissionNo,
        firstName: input.firstName.trim(),
        lastName: (input.lastName ?? "").trim(),
        dateOfBirth: input.dateOfBirth || null,
        gender: input.gender || null,
        bFormNo: input.bFormNo?.trim() || "",
        bloodGroup: input.bloodGroup?.trim() || "",
        photoUrl: input.photoUrl?.trim() || "",
        admissionDate,
        status: "ACTIVE",
      })
      .returning();

    let guardian: typeof guardians.$inferSelect;
    if (input.existingGuardianId) {
      const [existingGuardian] = await tx
        .select()
        .from(guardians)
        .where(and(eq(guardians.tenantId, tenantId), eq(guardians.id, input.existingGuardianId)))
        .limit(1);
      if (!existingGuardian) {
        throw new DomainError("FAMILY_NOT_FOUND", 404, "The selected family was not found.");
      }
      guardian = existingGuardian;
    } else {
    [guardian] = await tx
      .insert(guardians)
      .values({
        tenantId,
        familyCode: await nextFamilyCode(tx, tenantId),
        fullName: input.guardian.fullName.trim(),
        phone: input.guardian.phone.trim(),
        whatsappPhone:
          input.guardian.whatsappPhone?.trim() || input.guardian.phone.trim(),
        cnic: input.guardian.cnic?.trim() || "",
        email: input.guardian.email?.trim().toLowerCase() || "",
        address: input.guardian.address?.trim() || "",
      })
      .returning();
    }

    await tx.insert(studentGuardians).values({
      tenantId,
      studentId: student.id,
      guardianId: guardian.id,
      relationship: input.guardian.relationship ?? "FATHER",
      isPrimary: true,
      isFeePayer: true,
    });

    // Lock section row so concurrent admissions into the same section cannot collide on rollNumber.
    await tx
      .select({ id: sections.id })
      .from(sections)
      .where(and(eq(sections.tenantId, tenantId), eq(sections.id, section.id)))
      .limit(1)
      .for("update");

    const existingSectionEnrollments = await tx
      .select({ rollNumber: enrollments.rollNumber })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.tenantId, tenantId),
          eq(enrollments.academicYearId, ay.id),
          eq(enrollments.sectionId, section.id)
        )
      );

    let rollNumber = input.rollNumber?.trim() || "";
    if (!rollNumber) {
      const usedRolls = new Set(existingSectionEnrollments.map((e) => e.rollNumber));
      let nextRoll = existingSectionEnrollments.length + 1;
      while (usedRolls.has(String(nextRoll).padStart(2, "0"))) {
        nextRoll += 1;
      }
      rollNumber = String(nextRoll).padStart(2, "0");
    }

    const [enrollment] = await tx
      .insert(enrollments)
      .values({
        tenantId,
        campusId,
        studentId: student.id,
        academicYearId: ay.id,
        classId: input.classId,
        sectionId: section.id,
        studyGroupId: validatedStudyGroupId,
        rollNumber,
        status: "ENROLLED",
      })
      .returning();

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "SIS",
      action: "ADMIT_STUDENT",
      entityType: "Student",
      entityId: student.id,
      summary: `Admitted ${formatStudentName(student.firstName, student.lastName)} (${admissionNo}, Roll #${rollNumber}).`,
    });

    return { student, guardian, enrollment };
  },

  async transferOrWithdrawStudent(
    tx: DbTransaction,
    tenantId: string,
    studentId: string,
    input: {
      status: "TRANSFERRED" | "GRADUATED" | "WITHDRAWN";
      leavingDate?: string;
      leavingReason?: string;
    },
    actor: AuthenticatedTenantActor
  ) {
    const [existing] = await tx
      .select()
      .from(students)
      .where(and(eq(students.tenantId, tenantId), eq(students.id, studentId)))
      .limit(1);

    if (!existing) {
      throw new DomainError("STUDENT_NOT_FOUND", 404, "Student not found.");
    }

    const leavingDate = input.leavingDate || schoolTodayIso();

    const [updated] = await tx
      .update(students)
      .set({
        status: input.status,
        leavingDate,
        leavingReason: input.leavingReason?.trim() || "",
        updatedAt: new Date(),
      })
      .where(and(eq(students.tenantId, tenantId), eq(students.id, studentId)))
      .returning();

    await tx
      .update(enrollments)
      .set({
        status:
          input.status === "TRANSFERRED" ? "TRANSFERRED_OUT" : "DROPPED",
      })
      .where(
        and(
          eq(enrollments.tenantId, tenantId),
          eq(enrollments.studentId, studentId),
          eq(enrollments.status, "ENROLLED")
        )
      );

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "SIS",
      action: "TRANSFER_STUDENT",
      entityType: "Student",
      entityId: studentId,
      summary: `Updated student ${existing.admissionNo} status to ${input.status}.`,
    });

    return updated;
  },

  /**
   * `includeSensitive` controls child/guardian identity data (B-Form number,
   * date of birth, guardian address). Only roles that can edit student records
   * should receive it.
   */
  async listDirectory(
    tx: DbTransaction,
    tenantId: string,
    options: {
      includeSensitive: boolean;
      /** Teachers: only these sections (and their classes and students). null = whole school. */
      sectionScope?: Set<string> | null;
    }
  ) {
    const scope = options.sectionScope ?? null;
    const classRows = await tx
      .select()
      .from(classes)
      .where(eq(classes.tenantId, tenantId))
      .orderBy(asc(classes.displayOrder), asc(classes.name));

    const sectionRows = await tx
      .select()
      .from(sections)
      .where(eq(sections.tenantId, tenantId))
      .orderBy(asc(sections.name));

    // Omit inline base64 `photoUrl` from bulk directory/bootstrap payloads so large
    // schools never exceed serverless response limits; full photos load on demand in
    // the Student Profile dossier (`/api/tenant/students/[id]/profile`).
    const studentRows = await tx
      .select({
        id: students.id,
        tenantId: students.tenantId,
        campusId: students.campusId,
        admissionNo: students.admissionNo,
        firstName: students.firstName,
        lastName: students.lastName,
        dateOfBirth: students.dateOfBirth,
        gender: students.gender,
        bFormNo: students.bFormNo,
        bloodGroup: students.bloodGroup,
        status: students.status,
        admissionDate: students.admissionDate,
        leavingDate: students.leavingDate,
        leavingReason: students.leavingReason,
        customFields: students.customFields,
        createdAt: students.createdAt,
        updatedAt: students.updatedAt,
      })
      .from(students)
      .where(eq(students.tenantId, tenantId))
      .orderBy(desc(students.createdAt));

    const [currentAy] = await tx
      .select({ id: academicYears.id })
      .from(academicYears)
      .where(and(eq(academicYears.tenantId, tenantId), eq(academicYears.isCurrent, true)))
      .limit(1);

    const enrollmentRows = await tx
      .select()
      .from(enrollments)
      .where(eq(enrollments.tenantId, tenantId))
      .orderBy(desc(enrollments.createdAt));

    const sgRows = await tx
      .select({
        studentId: studentGuardians.studentId,
        relationship: studentGuardians.relationship,
        guardianId: guardians.id,
        fullName: guardians.fullName,
        phone: guardians.phone,
        whatsappPhone: guardians.whatsappPhone,
        cnic: guardians.cnic,
        address: guardians.address,
      })
      .from(studentGuardians)
      .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
      .where(eq(studentGuardians.tenantId, tenantId))
      .orderBy(desc(studentGuardians.isPrimary));

    const classMap = new Map(classRows.map((c) => [c.id, c]));
    const sectionMap = new Map(sectionRows.map((s) => [s.id, s]));
    // Prefer the current academic year's enrollment; fall back to the most recent historical enrollment.
    const enrollmentByStudent = new Map<string, (typeof enrollmentRows)[number]>();
    for (const e of enrollmentRows) {
      const existing = enrollmentByStudent.get(e.studentId);
      if (!existing) {
        enrollmentByStudent.set(e.studentId, e);
      } else if (currentAy && e.academicYearId === currentAy.id && existing.academicYearId !== currentAy.id) {
        enrollmentByStudent.set(e.studentId, e);
      }
    }
    const guardianByStudent = new Map<string, (typeof sgRows)[number]>();
    for (const g of sgRows) {
      if (!guardianByStudent.has(g.studentId)) {
        guardianByStudent.set(g.studentId, g);
      }
    }

    const scopedSections = scope ? sectionRows.filter((s) => scope.has(s.id)) : sectionRows;
    const scopedClassIds = new Set(scopedSections.map((s) => s.classId));
    const scopedStudents = scope
      ? studentRows.filter((s) => {
          const enr = enrollmentByStudent.get(s.id);
          return !!enr && scope.has(enr.sectionId);
        })
      : studentRows;

    const studyGroupRows = await tx
      .select({
        id: studyGroups.id,
        classId: studyGroups.classId,
        name: studyGroups.name,
      })
      .from(studyGroups)
      .where(eq(studyGroups.tenantId, tenantId))
      .orderBy(asc(studyGroups.name));

    const scopedClasses = scope ? classRows.filter((c) => scopedClassIds.has(c.id)) : classRows;
    const allowedClassIds = new Set(scopedClasses.map((c) => c.id));

    return {
      classes: scopedClasses,
      sections: scopedSections,
      studyGroups: scope
        ? studyGroupRows.filter((g) => allowedClassIds.has(g.classId))
        : studyGroupRows,
      students: scopedStudents.map((s) => {
        const enr = enrollmentByStudent.get(s.id);
        const cls = enr ? classMap.get(enr.classId) : undefined;
        const sec = enr ? sectionMap.get(enr.sectionId) : undefined;
        const g = guardianByStudent.get(s.id);
        const base = options.includeSensitive
          ? s
          : { ...s, bFormNo: "", dateOfBirth: null };
        return {
          ...base,
          enrollmentId: enr?.id ?? null,
          classId: cls?.id ?? null,
          className: cls?.name ?? "Unassigned",
          sectionId: sec?.id ?? null,
          studyGroupId: enr?.studyGroupId ?? null,
          sectionName: sec?.name ?? "-",
          rollNumber: enr?.rollNumber ?? "-",
          guardianName: g?.fullName ?? "",
          guardianPhone: g?.phone ?? "",
          guardianAddress: options.includeSensitive ? g?.address ?? "" : "",
          guardianRelationship: g?.relationship ?? "FATHER",
        };
      }),
    };
  },

  async updateClass(
    tx: DbTransaction,
    tenantId: string,
    classId: string,
    input: {
      name?: string;
      displayOrder?: number;
      monthlyTuitionMinor?: number;
    },
    actor: AuthenticatedTenantActor
  ) {
    const [existing] = await tx
      .select()
      .from(classes)
      .where(and(eq(classes.tenantId, tenantId), eq(classes.id, classId)))
      .limit(1);

    if (!existing) {
      throw new DomainError("CLASS_NOT_FOUND", 404, "Class not found.");
    }

    const [updated] = await tx
      .update(classes)
      .set({
        name: input.name?.trim() || existing.name,
        displayOrder: input.displayOrder ?? existing.displayOrder,
        monthlyTuitionMinor:
          input.monthlyTuitionMinor !== undefined
            ? Math.max(0, Math.round(input.monthlyTuitionMinor))
            : existing.monthlyTuitionMinor,
      })
      .where(and(eq(classes.tenantId, tenantId), eq(classes.id, classId)))
      .returning();

    await ensureDefaultMatricStudyGroups(tx, tenantId, updated.id, updated.name);

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "SIS",
      action: "UPDATE_CLASS",
      entityType: "Class",
      entityId: classId,
      summary: `Updated class "${updated.name}".`,
    });

    return updated;
  },

  async deleteClass(
    tx: DbTransaction,
    tenantId: string,
    classId: string,
    actor: AuthenticatedTenantActor
  ) {
    const [existing] = await tx
      .select()
      .from(classes)
      .where(and(eq(classes.tenantId, tenantId), eq(classes.id, classId)))
      .limit(1);

    if (!existing) {
      throw new DomainError("CLASS_NOT_FOUND", 404, "Class not found.");
    }

    const [enrCount] = await tx
      .select({ total: count() })
      .from(enrollments)
      .where(and(eq(enrollments.tenantId, tenantId), eq(enrollments.classId, classId)));

    if (Number(enrCount?.total ?? 0) > 0) {
      throw new DomainError(
        "CLASS_HAS_STUDENTS",
        409,
        `Cannot delete "${existing.name}" because ${enrCount.total} student(s) are enrolled in it. Transfer or reassign them first.`
      );
    }

    await tx
      .delete(classes)
      .where(and(eq(classes.tenantId, tenantId), eq(classes.id, classId)));

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "SIS",
      action: "DELETE_CLASS",
      entityType: "Class",
      entityId: classId,
      summary: `Deleted class "${existing.name}".`,
    });

    return { ok: true };
  },

  async updateSection(
    tx: DbTransaction,
    tenantId: string,
    sectionId: string,
    input: { name?: string; capacity?: number },
    actor: AuthenticatedTenantActor
  ) {
    const [existing] = await tx
      .select()
      .from(sections)
      .where(and(eq(sections.tenantId, tenantId), eq(sections.id, sectionId)))
      .limit(1);

    if (!existing) {
      throw new DomainError("SECTION_NOT_FOUND", 404, "Section not found.");
    }

    const [updated] = await tx
      .update(sections)
      .set({
        name: input.name?.trim() || existing.name,
        capacity: input.capacity ?? existing.capacity,
      })
      .where(and(eq(sections.tenantId, tenantId), eq(sections.id, sectionId)))
      .returning();

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "SIS",
      action: "UPDATE_SECTION",
      entityType: "Section",
      entityId: sectionId,
      summary: `Updated section "${updated.name}".`,
    });

    return updated;
  },

  async deleteSection(
    tx: DbTransaction,
    tenantId: string,
    sectionId: string,
    actor: AuthenticatedTenantActor
  ) {
    const [existing] = await tx
      .select()
      .from(sections)
      .where(and(eq(sections.tenantId, tenantId), eq(sections.id, sectionId)))
      .limit(1);

    if (!existing) {
      throw new DomainError("SECTION_NOT_FOUND", 404, "Section not found.");
    }

    const [enrCount] = await tx
      .select({ total: count() })
      .from(enrollments)
      .where(
        and(eq(enrollments.tenantId, tenantId), eq(enrollments.sectionId, sectionId))
      );

    if (Number(enrCount?.total ?? 0) > 0) {
      throw new DomainError(
        "SECTION_HAS_STUDENTS",
        409,
        `Cannot delete section "${existing.name}" because students are enrolled in it.`
      );
    }

    await tx
      .delete(sections)
      .where(and(eq(sections.tenantId, tenantId), eq(sections.id, sectionId)));

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "SIS",
      action: "DELETE_SECTION",
      entityType: "Section",
      entityId: sectionId,
      summary: `Deleted section "${existing.name}".`,
    });

    return { ok: true };
  },

  async bulkImportClasses(
    tx: DbTransaction,
    tenantId: string,
    rows: Array<{
      name: string;
      sections: string[];
      monthlyTuitionMinor: number;
      displayOrder?: number;
    }>,
    actor: AuthenticatedTenantActor
  ) {
    const campusId = actor.campusId || (await this.getPrimaryCampusId(tx, tenantId));
    const existingClasses = await tx
      .select()
      .from(classes)
      .where(and(eq(classes.tenantId, tenantId), eq(classes.campusId, campusId)));

    const classByName = new Map(
      existingClasses.map((c) => [c.name.trim().toLowerCase(), c])
    );

    let createdClasses = 0;
    let updatedClasses = 0;
    let createdSections = 0;

    for (let i = 0; i < rows.length; i++) {
      const item = rows[i];
      const cleanName = item.name.trim();
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      let cls = classByName.get(key);

      if (!cls) {
        [cls] = await tx
          .insert(classes)
          .values({
            tenantId,
            campusId,
            name: cleanName,
            displayOrder: item.displayOrder ?? existingClasses.length + i + 1,
            monthlyTuitionMinor: Math.max(0, Math.round(item.monthlyTuitionMinor)),
          })
          .returning();
        classByName.set(key, cls);
        createdClasses += 1;
      } else {
        [cls] = await tx
          .update(classes)
          .set({
            monthlyTuitionMinor: Math.max(0, Math.round(item.monthlyTuitionMinor)),
            displayOrder: item.displayOrder ?? cls.displayOrder,
          })
          .where(eq(classes.id, cls.id))
          .returning();
        updatedClasses += 1;
      }

      const existingSecs = await tx
        .select()
        .from(sections)
        .where(and(eq(sections.tenantId, tenantId), eq(sections.classId, cls.id)));
      const secSet = new Set(existingSecs.map((s) => s.name.trim().toLowerCase()));
      const targets = item.sections.length > 0 ? item.sections : ["A"];

      for (const secName of targets) {
        const cleanSec = secName.trim();
        if (!cleanSec || secSet.has(cleanSec.toLowerCase())) continue;
        await tx.insert(sections).values({
          tenantId,
          campusId,
          classId: cls.id,
          name: cleanSec,
          capacity: 40,
        });
        secSet.add(cleanSec.toLowerCase());
        createdSections += 1;
      }

      await ensureDefaultMatricStudyGroups(tx, tenantId, cls.id, cls.name);
    }

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "SIS",
      action: "BULK_IMPORT_CLASSES",
      entityType: "Class",
      summary: `Bulk imported classes: ${createdClasses} created, ${updatedClasses} updated, ${createdSections} sections added.`,
    });

    return { createdClasses, updatedClasses, createdSections };
  },

  async updateStudent(
    tx: DbTransaction,
    tenantId: string,
    studentId: string,
    input: {
      firstName?: string;
      lastName?: string;
      gender?: "MALE" | "FEMALE" | "OTHER" | null;
      bFormNo?: string;
      bloodGroup?: string;
      status?: StudentStatus;
      classId?: string;
      sectionId?: string;
      studyGroupId?: string | null;
      rollNumber?: string;
      guardian?: {
        fullName?: string;
        phone?: string;
        address?: string;
      };
    },
    actor: AuthenticatedTenantActor
  ) {
    const [existing] = await tx
      .select()
      .from(students)
      .where(and(eq(students.tenantId, tenantId), eq(students.id, studentId)))
      .limit(1);

    if (!existing) {
      throw new DomainError("STUDENT_NOT_FOUND", 404, "Student not found.");
    }

    const nextStatus = input.status ?? existing.status;
    if (nextStatus !== existing.status) {
      if (nextStatus !== "ACTIVE") {
        throw new DomainError(
          "USE_TRANSFER_FLOW",
          400,
          "Use the Transfer / Withdraw action to change a student's status to transferred, withdrawn, or graduated."
        );
      }
      // Reactivating a previously inactive student counts against the tenant's active student quota.
      await assertStudentQuota(tx, tenantId, 1);
    }

    const [updated] = await tx
      .update(students)
      .set({
        firstName: input.firstName?.trim() || existing.firstName,
        lastName:
          input.lastName !== undefined ? input.lastName.trim() : existing.lastName,
        gender: input.gender !== undefined ? input.gender : existing.gender,
        bFormNo: input.bFormNo !== undefined ? input.bFormNo.trim() : existing.bFormNo,
        bloodGroup:
          input.bloodGroup !== undefined ? input.bloodGroup.trim() : existing.bloodGroup,
        status: nextStatus,
        updatedAt: new Date(),
      })
      .where(and(eq(students.tenantId, tenantId), eq(students.id, studentId)))
      .returning();

    if (input.guardian) {
      const [link] = await tx
        .select()
        .from(studentGuardians)
        .where(
          and(
            eq(studentGuardians.tenantId, tenantId),
            eq(studentGuardians.studentId, studentId)
          )
        )
        .limit(1);
      if (link) {
        const [g] = await tx
          .select()
          .from(guardians)
          .where(and(eq(guardians.tenantId, tenantId), eq(guardians.id, link.guardianId)))
          .limit(1);
        if (g) {
          await tx
            .update(guardians)
            .set({
              fullName: input.guardian.fullName?.trim() || g.fullName,
              phone: input.guardian.phone?.trim() || g.phone,
              whatsappPhone: input.guardian.phone?.trim() || g.whatsappPhone,
              address:
                input.guardian.address !== undefined
                  ? input.guardian.address.trim()
                  : g.address,
            })
            .where(and(eq(guardians.tenantId, tenantId), eq(guardians.id, g.id)));
        }
      }
    }

    const reactivating = nextStatus === "ACTIVE" && existing.status !== "ACTIVE";
    if (
      input.classId ||
      input.sectionId ||
      input.studyGroupId !== undefined ||
      input.rollNumber ||
      reactivating
    ) {
      const ay = await this.getCurrentAcademicYear(tx, tenantId);
      const [enr] = await tx
        .select()
        .from(enrollments)
        .where(
          and(
            eq(enrollments.tenantId, tenantId),
            eq(enrollments.studentId, studentId),
            eq(enrollments.academicYearId, ay.id)
          )
        )
        .limit(1);
      if (enr) {
        const targetClassId = input.classId || enr.classId;
        const targetSectionId = input.sectionId || enr.sectionId;
        let nextCampusId = enr.campusId;

        // Verify target (classId, sectionId) belong to this tenant and match each other
        // (PostgreSQL FK checks bypass RLS, so explicit tenant ownership verification is required).
        if (input.classId || input.sectionId) {
          const [cls] = await tx
            .select({ id: classes.id, campusId: classes.campusId })
            .from(classes)
            .where(and(eq(classes.tenantId, tenantId), eq(classes.id, targetClassId)))
            .limit(1);
          if (!cls) {
            throw new DomainError("CLASS_NOT_FOUND", 404, "Selected class not found.");
          }
          const [sec] = await tx
            .select({ id: sections.id })
            .from(sections)
            .where(
              and(
                eq(sections.tenantId, tenantId),
                eq(sections.id, targetSectionId),
                eq(sections.classId, targetClassId)
              )
            )
            .limit(1);
          if (!sec) {
            throw new DomainError(
              "INVALID_CLASS_SECTION",
              400,
              "Selected section does not belong to the chosen class."
            );
          }
          nextCampusId = cls.campusId;
        }

        const classChanged = targetClassId !== enr.classId;
        let nextStudyGroupId: string | null | undefined = classChanged ? null : undefined;
        if (input.studyGroupId !== undefined) {
          if (!input.studyGroupId) {
            nextStudyGroupId = null;
          } else {
            const [sg] = await tx
              .select({ id: studyGroups.id })
              .from(studyGroups)
              .where(
                and(
                  eq(studyGroups.tenantId, tenantId),
                  eq(studyGroups.id, input.studyGroupId),
                  eq(studyGroups.classId, targetClassId)
                )
              )
              .limit(1);
            if (!sg) {
              throw new DomainError(
                "STUDY_GROUP_NOT_FOUND",
                400,
                "Selected study group does not belong to the chosen class."
              );
            }
            nextStudyGroupId = sg.id;
          }
        }

        await tx
          .update(enrollments)
          .set({
            campusId: nextCampusId,
            classId: targetClassId,
            sectionId: targetSectionId,
            rollNumber: input.rollNumber?.trim() || enr.rollNumber,
            ...(nextStudyGroupId !== undefined ? { studyGroupId: nextStudyGroupId } : {}),
            ...(reactivating ? { status: "ENROLLED" as const } : {}),
          })
          .where(and(eq(enrollments.tenantId, tenantId), eq(enrollments.id, enr.id)));
      }
    }

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "SIS",
      action: "UPDATE_STUDENT",
      entityType: "Student",
      entityId: studentId,
      summary: `Updated student profile ${updated.admissionNo} (${formatStudentName(updated.firstName, updated.lastName)}).`,
    });

    return updated;
  },

  async deleteStudent(
    tx: DbTransaction,
    tenantId: string,
    studentId: string,
    actor: AuthenticatedTenantActor
  ) {
    const [existing] = await tx
      .select()
      .from(students)
      .where(and(eq(students.tenantId, tenantId), eq(students.id, studentId)))
      .limit(1);

    if (!existing) {
      throw new DomainError("STUDENT_NOT_FOUND", 404, "Student not found.");
    }

    const [paymentCount] = await tx
      .select({ total: count() })
      .from(feePayments)
      .where(
        and(eq(feePayments.tenantId, tenantId), eq(feePayments.studentId, studentId))
      );

    const [activeChallanCount] = await tx
      .select({ total: count() })
      .from(feeChallans)
      .where(
        and(
          eq(feeChallans.tenantId, tenantId),
          eq(feeChallans.studentId, studentId),
          ne(feeChallans.status, "VOID")
        )
      );

    const [walletCount] = await tx
      .select({ total: count() })
      .from(studentWalletEntries)
      .where(
        and(eq(studentWalletEntries.tenantId, tenantId), eq(studentWalletEntries.studentId, studentId))
      );

    const [feeItemCount] = await tx
      .select({ total: count() })
      .from(studentFeeItems)
      .where(
        and(eq(studentFeeItems.tenantId, tenantId), eq(studentFeeItems.studentId, studentId))
      );

    const [certCount] = await tx
      .select({ total: count() })
      .from(certificatesIssued)
      .where(
        and(eq(certificatesIssued.tenantId, tenantId), eq(certificatesIssued.studentId, studentId))
      );

    if (
      Number(paymentCount?.total ?? 0) > 0 ||
      Number(activeChallanCount?.total ?? 0) > 0 ||
      Number(walletCount?.total ?? 0) > 0 ||
      Number(feeItemCount?.total ?? 0) > 0 ||
      Number(certCount?.total ?? 0) > 0
    ) {
      throw new DomainError(
        "STUDENT_HAS_FINANCIAL_RECORDS",
        409,
        `Cannot permanently delete ${existing.admissionNo} because fee challans, receipts, wallet entries, scheduled charges, or issued certificates exist. Use Transfer / Withdraw instead.`
      );
    }

    await tx
      .delete(feeChallans)
      .where(
        and(
          eq(feeChallans.tenantId, tenantId),
          eq(feeChallans.studentId, studentId),
          eq(feeChallans.status, "VOID")
        )
      );

    await tx
      .delete(students)
      .where(and(eq(students.tenantId, tenantId), eq(students.id, studentId)));

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "SIS",
      action: "DELETE_STUDENT",
      entityType: "Student",
      entityId: studentId,
      summary: `Deleted student ${existing.admissionNo} (${formatStudentName(existing.firstName, existing.lastName)}).`,
    });

    return { ok: true };
  },

  async bulkImportStudents(
    tx: DbTransaction,
    tenantId: string,
    rows: Array<{
      firstName: string;
      lastName?: string;
      className: string;
      sectionName: string;
      rollNumber?: string;
      gender?: "MALE" | "FEMALE" | "OTHER";
      bFormNo?: string;
      guardianName: string;
      guardianPhone: string;
      guardianAddress?: string;
    }>,
    autoCreateMissingClasses: boolean,
    actor: AuthenticatedTenantActor
  ) {
    if (rows.length === 0) {
      return { imported: 0, skipped: 0, errors: [] as string[] };
    }

    // Enforce plan quota upfront -> throws 402 PLAN_LIMIT_REACHED if batch exceeds limit
    await assertStudentQuota(tx, tenantId, rows.length);

    const campusId = actor.campusId || (await this.getPrimaryCampusId(tx, tenantId));
    const ay = await this.getCurrentAcademicYear(tx, tenantId);

    const existingClasses = await tx
      .select()
      .from(classes)
      .where(eq(classes.tenantId, tenantId));
    const existingSections = await tx
      .select()
      .from(sections)
      .where(eq(sections.tenantId, tenantId));
    const existingEnrollments = await tx
      .select()
      .from(enrollments)
      .where(
        and(eq(enrollments.tenantId, tenantId), eq(enrollments.academicYearId, ay.id))
      );

    const classByName = new Map(
      existingClasses.map((c) => [c.name.trim().toLowerCase(), c])
    );
    const sectionByKey = new Map(
      existingSections.map((s) => [
        `${s.classId}:${s.name.trim().toLowerCase()}`,
        s,
      ])
    );
    const rollCountBySection = new Map<string, number>();
    const usedRollsBySection = new Map<string, Set<string>>();

    for (const e of existingEnrollments) {
      rollCountBySection.set(
        e.sectionId,
        (rollCountBySection.get(e.sectionId) || 0) + 1
      );
      const set = usedRollsBySection.get(e.sectionId) || new Set<string>();
      set.add(e.rollNumber);
      usedRollsBySection.set(e.sectionId, set);
    }

    // Preload all tenant guardians once into an in-memory map (eliminates N unindexed regex table scans).
    const existingGuardians = await tx
      .select()
      .from(guardians)
      .where(eq(guardians.tenantId, tenantId));
    const guardianKey = (fullName: string, phone: string) => {
      const digits = phone.replace(/\D/g, "").slice(-10);
      if (digits.length < 7) return null;
      return `${fullName.trim().toLowerCase()}:${digits}`;
    };
    const guardianByKey = new Map<string, (typeof existingGuardians)[number]>();
    for (const g of existingGuardians) {
      const k = guardianKey(g.fullName, g.phone);
      if (k && !guardianByKey.has(k)) guardianByKey.set(k, g);
    }

    // Pre-allocate admission numbers in one atomic sequence UPDATE instead of N round trips.
    const admissionNos = await nextDocumentNumbers(tx, tenantId, "ADM", "ADM", rows.length);
    let admIdx = 0;

    let imported = 0;
    let skipped = 0;
    const errors: string[] = [];
    const today = schoolTodayIso();

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const clsKey = r.className.trim().toLowerCase();
      let cls = classByName.get(clsKey);

      if (!cls) {
        if (!autoCreateMissingClasses) {
          skipped += 1;
          errors.push(
            `Row ${i + 1} (${formatStudentName(r.firstName, r.lastName)}): Class "${r.className}" not found.`
          );
          continue;
        }
        [cls] = await tx
          .insert(classes)
          .values({
            tenantId,
            campusId,
            name: r.className.trim(),
            displayOrder: classByName.size + 1,
            monthlyTuitionMinor: 0,
          })
          .returning();
        await ensureDefaultMatricStudyGroups(tx, tenantId, cls.id, cls.name);
        classByName.set(clsKey, cls);
      }

      const secClean = (r.sectionName || "A").trim();
      const secKey = `${cls.id}:${secClean.toLowerCase()}`;
      let sec = sectionByKey.get(secKey);

      if (!sec) {
        if (!autoCreateMissingClasses) {
          skipped += 1;
          errors.push(
            `Row ${i + 1} (${formatStudentName(r.firstName, r.lastName)}): Section "${secClean}" not found in "${cls.name}".`
          );
          continue;
        }
        [sec] = await tx
          .insert(sections)
          .values({
            tenantId,
            campusId: cls.campusId,
            classId: cls.id,
            name: secClean,
            capacity: 40,
          })
          .returning();
        sectionByKey.set(secKey, sec);
      }

      const usedRolls = usedRollsBySection.get(sec.id) || new Set<string>();
      let nextSeq = (rollCountBySection.get(sec.id) || 0) + 1;
      let rollNumber = r.rollNumber?.trim() || "";
      if (!rollNumber || usedRolls.has(rollNumber)) {
        while (usedRolls.has(String(nextSeq).padStart(2, "0"))) {
          nextSeq += 1;
        }
        rollNumber = String(nextSeq).padStart(2, "0");
      }
      usedRolls.add(rollNumber);
      usedRollsBySection.set(sec.id, usedRolls);
      rollCountBySection.set(sec.id, nextSeq);

      const admissionNo = admissionNos[admIdx++] ?? (await nextDocumentNumber(tx, tenantId, "ADM", "ADM"));

      const [student] = await tx
        .insert(students)
        .values({
          tenantId,
          campusId: sec.campusId,
          admissionNo,
          firstName: r.firstName.trim(),
          lastName: (r.lastName ?? "").trim(),
          gender: r.gender || null,
          bFormNo: r.bFormNo?.trim() || "",
          admissionDate: today,
          status: "ACTIVE",
        })
        .returning();

      // Siblings: same guardian name and phone number joins the existing family (O(1) preloaded lookup).
      const gKey = guardianKey(r.guardianName, r.guardianPhone);
      const sameFamily = gKey ? guardianByKey.get(gKey) : undefined;
      const [guardian] = sameFamily
        ? [sameFamily]
        : await tx
            .insert(guardians)
            .values({
              tenantId,
              familyCode: await nextFamilyCode(tx, tenantId),
              fullName: r.guardianName.trim(),
              phone: r.guardianPhone.trim(),
              whatsappPhone: r.guardianPhone.trim(),
              address: r.guardianAddress?.trim() || "",
            })
            .returning();
      if (!sameFamily && gKey) {
        guardianByKey.set(gKey, guardian);
      }

      await tx.insert(studentGuardians).values({
        tenantId,
        studentId: student.id,
        guardianId: guardian.id,
        relationship: "FATHER",
        isPrimary: true,
        isFeePayer: true,
      });

      await tx.insert(enrollments).values({
        tenantId,
        campusId: sec.campusId,
        studentId: student.id,
        academicYearId: ay.id,
        classId: cls.id,
        sectionId: sec.id,
        rollNumber,
        status: "ENROLLED",
      });

      imported += 1;
    }

    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "SIS",
      action: "BULK_IMPORT_STUDENTS",
      entityType: "Student",
      summary: `Bulk imported ${imported} students (${skipped} skipped).`,
    });

    return { imported, skipped, errors };
  },
};
