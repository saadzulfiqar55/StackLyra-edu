import { and, asc, count, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import {
  admissionInquiries,
  certificateTemplates,
  certificatesIssued,
  customFieldDefs,
  inquiryFollowups,
  type CustomFieldType,
  type InquirySource,
  type InquiryStatus,
} from "@/db/schema/admissions";
import { classes, enrollments, guardians, sections, studentGuardians, students, studyGroups } from "@/db/schema/sis";
import { classSubjects, subjects } from "@/db/schema/academics";
import { classFeeStructures, feeHeads } from "@/db/schema/finance";
import { campuses, users } from "@/db/schema/tenant";
import type { AuthenticatedTenantActor } from "@/core/auth/session";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError } from "@/core/db/http-errors";
import { nextDocumentNumber } from "@/core/db/sequences";
import { isValidIsoDate, schoolTodayIso } from "@/core/time";
import { formatStudentName } from "@/lib/student-name";
import { SisService, type CreateStudentInput } from "@/modules/sis/sis.service";
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";

export interface InquiryInput {
  studentName: string;
  gender?: "MALE" | "FEMALE" | "OTHER" | null;
  dateOfBirth?: string | null;
  bFormNo?: string;
  classId?: string | null;
  sectionId?: string | null;
  studyGroupId?: string | null;
  photoUrl?: string;
  previousSchool?: string;
  guardianName: string;
  guardianPhone: string;
  alternatePhone?: string;
  guardianOccupation?: string;
  guardianEmail?: string;
  address?: string;
  province?: string;
  city?: string;
  source?: InquirySource;
  nextFollowUp?: string | null;
  notes?: string;
}

const OPEN_STATUSES: InquiryStatus[] = ["NEW", "FOLLOW_UP", "VISITED", "TEST"];
const phoneKey = (p: string) => p.replace(/\D/g, "").slice(-10);

// ------------------------------------------------------------------ certificates

/** Placeholders a certificate body may use, with a plain description each. */
export const CERTIFICATE_PLACEHOLDERS: Array<{ key: string; label: string }> = [
  { key: "student_name", label: "Student's full name" },
  { key: "father_name", label: "Father's / guardian's name" },
  { key: "son_daughter", label: "son / daughter (from gender)" },
  { key: "he_she", label: "he / she" },
  { key: "his_her", label: "his / her" },
  { key: "admission_no", label: "Admission number" },
  { key: "class", label: "Class" },
  { key: "section", label: "Section" },
  { key: "roll_no", label: "Roll number" },
  { key: "date_of_birth", label: "Date of birth" },
  { key: "b_form", label: "B-Form number" },
  { key: "admission_date", label: "Date of admission" },
  { key: "leaving_date", label: "Date of leaving" },
  { key: "leaving_reason", label: "Reason for leaving" },
  { key: "session", label: "Current session" },
  { key: "school_name", label: "School name" },
  { key: "today", label: "Today's date" },
];

export const DEFAULT_CERTIFICATES = [
  {
    name: "School Leaving Certificate",
    title: "School Leaving Certificate",
    body:
      "This is to certify that {{student_name}}, {{son_daughter}} of {{father_name}}, Admission No. {{admission_no}}, was a bona fide student of this school from {{admission_date}} to {{leaving_date}}.\n\nAt the time of leaving, {{he_she}} was studying in {{class}}. {{his_her}} date of birth according to the school record is {{date_of_birth}}.\n\nReason for leaving: {{leaving_reason}}. {{he_she}} has cleared all school dues and bears a good moral character. We wish {{his_her}} success in the future.",
    leftSignature: "Class Teacher",
    rightSignature: "Principal",
  },
  {
    name: "Character Certificate",
    title: "Character Certificate",
    body:
      "This is to certify that {{student_name}}, {{son_daughter}} of {{father_name}}, Admission No. {{admission_no}}, is / was a student of this school in {{class}}.\n\nDuring {{his_her}} stay at this school, {{he_she}} remained regular, obedient and well-behaved. To the best of my knowledge {{he_she}} bears a good moral character. I wish {{his_her}} every success in life.",
    leftSignature: "Class Teacher",
    rightSignature: "Principal",
  },
  {
    name: "Bonafide Certificate",
    title: "Bonafide Student Certificate",
    body:
      "This is to certify that {{student_name}}, {{son_daughter}} of {{father_name}}, Admission No. {{admission_no}}, is a bona fide student of this school, currently studying in {{class}}, Section {{section}}, in the session {{session}}.\n\n{{his_her}} date of birth according to the school record is {{date_of_birth}}.\n\nThis certificate is issued on request for whatever purpose it may serve.",
    leftSignature: "Office",
    rightSignature: "Principal",
  },
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 2026-12-01 → 01-Dec-2026 */
export function formatCertDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}-${MONTHS[Number(m) - 1] ?? m}-${y}`;
}

/** Replaces {{placeholders}}; unknown ones are left as typed so a typo is visible on the preview. */
export function renderTemplate(text: string, values: Record<string, string>) {
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, key: string) => (key in values ? values[key] : m));
}

const capitalise = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export const AdmissionsService = {
  // ---------------------------------------------------------------- inquiries
  async listInquiries(tx: DbTransaction, tenantId: string) {
    // Omit inline base64 `photoUrl` (up to 180 KB each) from list payload to prevent
    // multi-MB/90MB response DoS; full photo is returned by `getInquiry()`.
    const rows = await tx
      .select({
        id: admissionInquiries.id,
        tenantId: admissionInquiries.tenantId,
        inquiryNo: admissionInquiries.inquiryNo,
        studentName: admissionInquiries.studentName,
        gender: admissionInquiries.gender,
        dateOfBirth: admissionInquiries.dateOfBirth,
        bFormNo: admissionInquiries.bFormNo,
        classId: admissionInquiries.classId,
        sectionId: admissionInquiries.sectionId,
        studyGroupId: admissionInquiries.studyGroupId,
        hasPhoto: sql<boolean>`length(${admissionInquiries.photoUrl}) > 0`,
        previousSchool: admissionInquiries.previousSchool,
        guardianName: admissionInquiries.guardianName,
        guardianPhone: admissionInquiries.guardianPhone,
        alternatePhone: admissionInquiries.alternatePhone,
        guardianOccupation: admissionInquiries.guardianOccupation,
        guardianEmail: admissionInquiries.guardianEmail,
        address: admissionInquiries.address,
        province: admissionInquiries.province,
        city: admissionInquiries.city,
        source: admissionInquiries.source,
        status: admissionInquiries.status,
        nextFollowUp: admissionInquiries.nextFollowUp,
        notes: admissionInquiries.notes,
        admittedStudentId: admissionInquiries.admittedStudentId,
        createdByUserId: admissionInquiries.createdByUserId,
        createdAt: admissionInquiries.createdAt,
        updatedAt: admissionInquiries.updatedAt,
        className: classes.name,
        studyGroupName: studyGroups.name,
        followUps: sql<number>`(SELECT count(*)::int FROM inquiry_followups f WHERE f.tenant_id = ${tenantId}::uuid AND f.inquiry_id = ${admissionInquiries.id})`,
      })
      .from(admissionInquiries)
      .leftJoin(classes, eq(admissionInquiries.classId, classes.id))
      .leftJoin(studyGroups, eq(admissionInquiries.studyGroupId, studyGroups.id))
      .where(eq(admissionInquiries.tenantId, tenantId))
      .orderBy(desc(admissionInquiries.createdAt))
      .limit(200);
    return rows.map((r) => ({ ...r, photoUrl: "" }));
  },

  async getInquiry(tx: DbTransaction, tenantId: string, id: string) {
    const [row] = await tx
      .select()
      .from(admissionInquiries)
      .where(and(eq(admissionInquiries.tenantId, tenantId), eq(admissionInquiries.id, id)))
      .limit(1);
    if (!row) throw new DomainError("INQUIRY_NOT_FOUND", 404, "Inquiry not found.");
    let studyGroupName: string | null = null;
    if (row.studyGroupId) {
      const [sg] = await tx
        .select({ name: studyGroups.name })
        .from(studyGroups)
        .where(and(eq(studyGroups.tenantId, tenantId), eq(studyGroups.id, row.studyGroupId)))
        .limit(1);
      studyGroupName = sg?.name ?? null;
    }
    const followUps = await tx
      .select({ id: inquiryFollowups.id, note: inquiryFollowups.note, createdAt: inquiryFollowups.createdAt, by: users.fullName })
      .from(inquiryFollowups)
      .leftJoin(users, eq(inquiryFollowups.createdByUserId, users.id))
      .where(and(eq(inquiryFollowups.tenantId, tenantId), eq(inquiryFollowups.inquiryId, row.id)))
      .orderBy(desc(inquiryFollowups.createdAt));
    const siblings = await FeeExtrasService.findFamiliesByPhone(tx, tenantId, row.guardianPhone);
    return { inquiry: { ...row, studyGroupName }, followUps, siblings };
  },

  /** Other open inquiries and existing families with the same phone number. */
  async findDuplicates(tx: DbTransaction, tenantId: string, phone: string, excludeId?: string) {
    const key = phoneKey(phone);
    if (key.length < 7) return { inquiries: [], families: [] };
    const inquiries = await tx
      .select({ id: admissionInquiries.id, inquiryNo: admissionInquiries.inquiryNo, studentName: admissionInquiries.studentName, status: admissionInquiries.status })
      .from(admissionInquiries)
      .where(
        and(
          eq(admissionInquiries.tenantId, tenantId),
          sql`right(regexp_replace(${admissionInquiries.guardianPhone}, '[^0-9]', '', 'g'), 10) = ${key}`,
          excludeId ? ne(admissionInquiries.id, excludeId) : undefined
        )
      )
      .limit(10);
    const families = await FeeExtrasService.findFamiliesByPhone(tx, tenantId, phone);
    return { inquiries, families };
  },

  async validateClass(tx: DbTransaction, tenantId: string, classId: string | null | undefined) {
    if (!classId) return null;
    const [c] = await tx.select({ id: classes.id }).from(classes).where(and(eq(classes.tenantId, tenantId), eq(classes.id, classId))).limit(1);
    if (!c) throw new DomainError("CLASS_NOT_FOUND", 400, "Choose a valid class.");
    return c.id;
  },

  async validateSection(tx: DbTransaction, tenantId: string, classId: string | null, sectionId: string | null | undefined) {
    if (!sectionId) return null;
    if (!classId) {
      throw new DomainError("CLASS_REQUIRED", 400, "Choose a class before selecting a section.");
    }
    const [sec] = await tx
      .select({ id: sections.id, classId: sections.classId })
      .from(sections)
      .where(and(eq(sections.tenantId, tenantId), eq(sections.id, sectionId)))
      .limit(1);
    if (!sec || sec.classId !== classId) {
      throw new DomainError("SECTION_NOT_FOUND", 400, "Choose a valid section for the selected class.");
    }
    return sec.id;
  },

  async validateStudyGroup(tx: DbTransaction, tenantId: string, classId: string | null, studyGroupId: string | null | undefined) {
    if (!studyGroupId) return null;
    if (!classId) {
      throw new DomainError("CLASS_REQUIRED", 400, "Choose a class before selecting a study group.");
    }
    const [sg] = await tx
      .select({ id: studyGroups.id, classId: studyGroups.classId })
      .from(studyGroups)
      .where(and(eq(studyGroups.tenantId, tenantId), eq(studyGroups.id, studyGroupId)))
      .limit(1);
    if (!sg || sg.classId !== classId) {
      throw new DomainError("STUDY_GROUP_NOT_FOUND", 400, "Choose a valid study group for the selected class.");
    }
    return sg.id;
  },

  async createInquiry(tx: DbTransaction, tenantId: string, input: InquiryInput, actor: AuthenticatedTenantActor | null) {
    const classId = await this.validateClass(tx, tenantId, input.classId);
    const sectionId = await this.validateSection(tx, tenantId, classId, input.sectionId);
    const studyGroupId = await this.validateStudyGroup(tx, tenantId, classId, input.studyGroupId);
    const duplicates = await this.findDuplicates(tx, tenantId, input.guardianPhone);
    const inquiryNo = await nextDocumentNumber(tx, tenantId, "INQ", "INQ");
    const [row] = await tx
      .insert(admissionInquiries)
      .values({
        tenantId,
        inquiryNo,
        studentName: input.studentName.trim(),
        gender: input.gender ?? null,
        dateOfBirth: input.dateOfBirth || null,
        bFormNo: input.bFormNo?.trim() ?? "",
        classId,
        sectionId,
        studyGroupId,
        photoUrl: input.photoUrl?.trim() ?? "",
        previousSchool: input.previousSchool?.trim() ?? "",
        guardianName: input.guardianName.trim(),
        guardianPhone: input.guardianPhone.trim(),
        alternatePhone: input.alternatePhone?.trim() ?? "",
        guardianOccupation: input.guardianOccupation?.trim() ?? "",
        guardianEmail: input.guardianEmail?.trim().toLowerCase() ?? "",
        address: input.address?.trim() ?? "",
        province: input.province?.trim() ?? "",
        city: input.city?.trim() ?? "",
        source: input.source ?? "WALK_IN",
        status: "NEW",
        nextFollowUp: input.nextFollowUp || null,
        notes: input.notes?.trim() ?? "",
        createdByUserId: actor?.id ?? null,
      })
      .returning();
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor?.id ?? null,
      actorName: actor?.fullName ?? "Online admission form",
      actorRole: actor?.role ?? "PUBLIC",
      module: "ADMISSIONS",
      action: "CREATE_INQUIRY",
      entityType: "AdmissionInquiry",
      entityId: row.id,
      summary: `Inquiry ${inquiryNo} for ${row.studentName} (${row.source}).`,
    });
    return { inquiry: row, duplicates };
  },

  async updateInquiry(
    tx: DbTransaction,
    tenantId: string,
    id: string,
    input: Partial<InquiryInput> & { status?: InquiryStatus },
    actor: AuthenticatedTenantActor
  ) {
    const { inquiry } = await this.getInquiry(tx, tenantId, id);
    if (input.status === "ADMITTED" && !inquiry.admittedStudentId) {
      throw new DomainError("USE_ADMIT", 400, "Use Admit to enrol the student; it marks the inquiry as admitted.");
    }
    const classId = input.classId !== undefined ? await this.validateClass(tx, tenantId, input.classId) : undefined;
    const effectiveClassId = classId !== undefined ? classId : inquiry.classId;
    const classChanged = classId !== undefined && classId !== inquiry.classId;
    const sectionId =
      input.sectionId !== undefined
        ? await this.validateSection(tx, tenantId, effectiveClassId, input.sectionId)
        : classChanged
        ? null
        : undefined;
    const studyGroupId =
      input.studyGroupId !== undefined
        ? await this.validateStudyGroup(tx, tenantId, effectiveClassId, input.studyGroupId)
        : classChanged
        ? null
        : undefined;

    const [row] = await tx
      .update(admissionInquiries)
      .set({
        ...(input.studentName !== undefined ? { studentName: input.studentName.trim() } : {}),
        ...(input.gender !== undefined ? { gender: input.gender } : {}),
        ...(input.dateOfBirth !== undefined ? { dateOfBirth: input.dateOfBirth || null } : {}),
        ...(input.bFormNo !== undefined ? { bFormNo: input.bFormNo.trim() } : {}),
        ...(classId !== undefined ? { classId } : {}),
        ...(sectionId !== undefined ? { sectionId } : {}),
        ...(studyGroupId !== undefined ? { studyGroupId } : {}),
        ...(input.photoUrl !== undefined ? { photoUrl: input.photoUrl.trim() } : {}),
        ...(input.previousSchool !== undefined ? { previousSchool: input.previousSchool.trim() } : {}),
        ...(input.guardianName !== undefined ? { guardianName: input.guardianName.trim() } : {}),
        ...(input.guardianPhone !== undefined ? { guardianPhone: input.guardianPhone.trim() } : {}),
        ...(input.alternatePhone !== undefined ? { alternatePhone: input.alternatePhone.trim() } : {}),
        ...(input.guardianOccupation !== undefined ? { guardianOccupation: input.guardianOccupation.trim() } : {}),
        ...(input.guardianEmail !== undefined ? { guardianEmail: input.guardianEmail.trim().toLowerCase() } : {}),
        ...(input.address !== undefined ? { address: input.address.trim() } : {}),
        ...(input.province !== undefined ? { province: input.province.trim() } : {}),
        ...(input.city !== undefined ? { city: input.city.trim() } : {}),
        ...(input.source !== undefined ? { source: input.source } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.nextFollowUp !== undefined ? { nextFollowUp: input.nextFollowUp || null } : {}),
        ...(input.notes !== undefined ? { notes: input.notes.trim() } : {}),
        updatedAt: new Date(),
      })
      .where(eq(admissionInquiries.id, inquiry.id))
      .returning();
    if (input.status && input.status !== inquiry.status) {
      await tx.insert(inquiryFollowups).values({
        tenantId,
        inquiryId: inquiry.id,
        note: `Status changed to ${input.status.replace("_", " ").toLowerCase()}.`,
        createdByUserId: actor.id,
      });
    }
    return row;
  },

  async addFollowUp(
    tx: DbTransaction,
    tenantId: string,
    id: string,
    input: { note: string; nextFollowUp?: string | null; status?: InquiryStatus },
    actor: AuthenticatedTenantActor
  ) {
    const { inquiry } = await this.getInquiry(tx, tenantId, id);
    if (inquiry.status === "ADMITTED") throw new DomainError("INQUIRY_CLOSED", 409, "This inquiry is already admitted.");
    await tx.insert(inquiryFollowups).values({ tenantId, inquiryId: inquiry.id, note: input.note.trim(), createdByUserId: actor.id });
    await tx
      .update(admissionInquiries)
      .set({
        nextFollowUp: input.nextFollowUp === undefined ? inquiry.nextFollowUp : input.nextFollowUp || null,
        status: input.status && input.status !== "ADMITTED" ? input.status : inquiry.status === "NEW" ? "FOLLOW_UP" : inquiry.status,
        updatedAt: new Date(),
      })
      .where(eq(admissionInquiries.id, inquiry.id));
    return { ok: true };
  },

  async deleteInquiry(tx: DbTransaction, tenantId: string, id: string, actor: AuthenticatedTenantActor) {
    const { inquiry } = await this.getInquiry(tx, tenantId, id);
    await tx.delete(admissionInquiries).where(eq(admissionInquiries.id, inquiry.id));
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "ADMISSIONS",
      action: "DELETE_INQUIRY",
      entityType: "AdmissionInquiry",
      entityId: inquiry.id,
      summary: `Deleted inquiry ${inquiry.inquiryNo} (${inquiry.studentName}).`,
    });
    return { ok: true };
  },

  /** Enrols the inquiry's child as a student (optionally into an existing family) and closes the inquiry. */
  async admitFromInquiry(
    tx: DbTransaction,
    tenantId: string,
    id: string,
    input: Omit<CreateStudentInput, "guardian"> & { guardian?: CreateStudentInput["guardian"] },
    actor: AuthenticatedTenantActor
  ) {
    // Lock inquiry row FOR UPDATE so concurrent admit requests cannot create duplicate students.
    const [inquiry] = await tx
      .select()
      .from(admissionInquiries)
      .where(and(eq(admissionInquiries.tenantId, tenantId), eq(admissionInquiries.id, id)))
      .limit(1)
      .for("update");
    if (!inquiry) throw new DomainError("INQUIRY_NOT_FOUND", 404, "Inquiry not found.");
    if (inquiry.admittedStudentId) throw new DomainError("ALREADY_ADMITTED", 409, `${inquiry.studentName} has already been admitted.`);
    const fullAddress = [inquiry.address, inquiry.city, inquiry.province].filter(Boolean).join(", ");
    const effectiveStudyGroupId =
      input.studyGroupId !== undefined
        ? input.studyGroupId
        : input.classId === inquiry.classId
        ? inquiry.studyGroupId
        : null;
    const admitted = await SisService.admitStudent(
      tx,
      tenantId,
      {
        ...input,
        studyGroupId: effectiveStudyGroupId,
        gender: input.gender ?? inquiry.gender ?? undefined,
        dateOfBirth: input.dateOfBirth ?? inquiry.dateOfBirth ?? undefined,
        bFormNo: input.bFormNo ?? (inquiry.bFormNo || undefined),
        photoUrl: input.photoUrl ?? (inquiry.photoUrl || undefined),
        guardian: input.guardian ?? {
          fullName: inquiry.guardianName,
          phone: inquiry.guardianPhone,
          email: inquiry.guardianEmail,
          address: fullAddress,
        },
      },
      actor
    );
    await tx
      .update(admissionInquiries)
      .set({ status: "ADMITTED", admittedStudentId: admitted.student.id, nextFollowUp: null, updatedAt: new Date() })
      .where(and(eq(admissionInquiries.tenantId, tenantId), eq(admissionInquiries.id, inquiry.id)));
    await tx.insert(inquiryFollowups).values({
      tenantId,
      inquiryId: inquiry.id,
      note: `Admitted as ${admitted.student.admissionNo}.`,
      createdByUserId: actor.id,
    });
    return admitted;
  },

  /** Counts for the admissions dashboard. */
  summarise(rows: Array<{ status: InquiryStatus; nextFollowUp: string | null; createdAt: Date; updatedAt: Date }>, todayIso: string) {
    const monthStart = `${todayIso.slice(0, 7)}-01`;
    return {
      open: rows.filter((r) => OPEN_STATUSES.includes(r.status)).length,
      dueToday: rows.filter((r) => OPEN_STATUSES.includes(r.status) && r.nextFollowUp && r.nextFollowUp <= todayIso).length,
      thisMonth: rows.filter((r) => new Date(r.createdAt).toISOString().slice(0, 10) >= monthStart).length,
      admittedThisMonth: rows.filter((r) => r.status === "ADMITTED" && new Date(r.updatedAt).toISOString().slice(0, 10) >= monthStart).length,
    };
  },

  // ---------------------------------------------------------------- custom fields
  async listCustomFields(tx: DbTransaction, tenantId: string) {
    return tx
      .select()
      .from(customFieldDefs)
      .where(eq(customFieldDefs.tenantId, tenantId))
      .orderBy(asc(customFieldDefs.displayOrder), asc(customFieldDefs.label));
  },

  async saveCustomField(
    tx: DbTransaction,
    tenantId: string,
    input: { id?: string; label: string; fieldType: CustomFieldType; options?: string[]; isActive?: boolean; displayOrder?: number },
    actor: AuthenticatedTenantActor
  ) {
    const label = input.label.trim();
    if (!label) throw new DomainError("LABEL_REQUIRED", 400, "Give the field a name.");
    const options = input.fieldType === "SELECT" ? Array.from(new Set((input.options ?? []).map((o) => o.trim()).filter(Boolean))) : [];
    if (input.fieldType === "SELECT" && options.length < 2) throw new DomainError("OPTIONS_REQUIRED", 400, "A list field needs at least two choices.");
    const [dup] = await tx
      .select({ id: customFieldDefs.id })
      .from(customFieldDefs)
      .where(and(eq(customFieldDefs.tenantId, tenantId), sql`lower(${customFieldDefs.label}) = lower(${label})`, input.id ? ne(customFieldDefs.id, input.id) : undefined))
      .limit(1);
    if (dup) throw new DomainError("FIELD_EXISTS", 409, `A field named "${label}" already exists.`);
    let row;
    if (input.id) {
      [row] = await tx
        .update(customFieldDefs)
        .set({ label, fieldType: input.fieldType, options, ...(input.isActive !== undefined ? { isActive: input.isActive } : {}), ...(input.displayOrder !== undefined ? { displayOrder: input.displayOrder } : {}) })
        .where(and(eq(customFieldDefs.tenantId, tenantId), eq(customFieldDefs.id, input.id)))
        .returning();
      if (!row) throw new DomainError("FIELD_NOT_FOUND", 404, "Field not found.");
    } else {
      const [{ n }] = await tx.select({ n: count() }).from(customFieldDefs).where(eq(customFieldDefs.tenantId, tenantId));
      if (n >= 30) throw new DomainError("TOO_MANY_FIELDS", 400, "A school can have up to 30 custom fields.");
      [row] = await tx.insert(customFieldDefs).values({ tenantId, label, fieldType: input.fieldType, options, displayOrder: n + 1 }).returning();
    }
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "SETTINGS",
      action: input.id ? "UPDATE_CUSTOM_FIELD" : "CREATE_CUSTOM_FIELD",
      entityType: "CustomField",
      entityId: row.id,
      summary: `${input.id ? "Updated" : "Added"} student field "${label}".`,
    });
    return row;
  },

  async deleteCustomField(tx: DbTransaction, tenantId: string, id: string, actor?: AuthenticatedTenantActor) {
    const deleted = await tx
      .delete(customFieldDefs)
      .where(and(eq(customFieldDefs.tenantId, tenantId), eq(customFieldDefs.id, id)))
      .returning({ id: customFieldDefs.id, label: customFieldDefs.label });
    if (!deleted.length) throw new DomainError("FIELD_NOT_FOUND", 404, "Field not found.");

    // Strip the deleted custom field key from all tenant students' JSONB payload so no stale data remains.
    await tx
      .update(students)
      .set({ customFields: sql`${students.customFields} - ${id}`, updatedAt: new Date() })
      .where(and(eq(students.tenantId, tenantId), sql`${students.customFields} ? ${id}`));

    if (actor) {
      await appendTenantAuditLog(tx, {
        tenantId,
        actorUserId: actor.id,
        actorName: actor.fullName,
        actorRole: actor.role,
        module: "SETTINGS",
        action: "DELETE_CUSTOM_FIELD",
        entityType: "CustomField",
        entityId: id,
        summary: `Deleted student field "${deleted[0].label}".`,
      });
    }
    return { ok: true };
  },

  /** A student's extra details: custom field values, family and siblings. */
  async getStudentExtras(tx: DbTransaction, tenantId: string, studentId: string) {
    const [stu] = await tx.select().from(students).where(and(eq(students.tenantId, tenantId), eq(students.id, studentId))).limit(1);
    if (!stu) throw new DomainError("STUDENT_NOT_FOUND", 404, "Student not found.");
    const fields = (await this.listCustomFields(tx, tenantId)).filter((f) => f.isActive);
    const [family] = await tx
      .select({ guardianId: guardians.id, familyCode: guardians.familyCode, fullName: guardians.fullName, phone: guardians.phone })
      .from(studentGuardians)
      .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
      .where(and(eq(studentGuardians.tenantId, tenantId), eq(studentGuardians.studentId, stu.id)))
      .limit(1);
    const siblings = family
      ? await tx
          .select({ id: students.id, name: sql<string>`btrim(concat_ws(' ', ${students.firstName}, nullif(nullif(trim(${students.lastName}), ''), '-')))`, admissionNo: students.admissionNo, status: students.status })
          .from(studentGuardians)
          .innerJoin(students, eq(studentGuardians.studentId, students.id))
          .where(and(eq(studentGuardians.tenantId, tenantId), eq(studentGuardians.guardianId, family.guardianId), ne(students.id, stu.id)))
      : [];
    return { fields, values: stu.customFields ?? {}, family: family ?? null, siblings };
  },

  async setStudentCustomFields(tx: DbTransaction, tenantId: string, studentId: string, values: Record<string, string>, actor: AuthenticatedTenantActor) {
    const [stu] = await tx.select({ id: students.id, customFields: students.customFields }).from(students).where(and(eq(students.tenantId, tenantId), eq(students.id, studentId))).limit(1);
    if (!stu) throw new DomainError("STUDENT_NOT_FOUND", 404, "Student not found.");
    const defs = new Map((await this.listCustomFields(tx, tenantId)).map((d) => [d.id, d]));
    const clean: Record<string, string> = { ...(stu.customFields ?? {}) };
    for (const [id, raw] of Object.entries(values)) {
      const def = defs.get(id);
      if (!def) continue;
      const v = String(raw ?? "").trim().slice(0, 500);
      if (!v) {
        delete clean[id];
        continue;
      }
      if (def.fieldType === "NUMBER" && !/^-?\d+(\.\d+)?$/.test(v)) throw new DomainError("INVALID_FIELD", 400, `"${def.label}" must be a number.`);
      if (def.fieldType === "DATE" && !isValidIsoDate(v)) throw new DomainError("INVALID_FIELD", 400, `"${def.label}" must be a valid calendar date.`);
      if (def.fieldType === "SELECT" && !def.options.includes(v)) throw new DomainError("INVALID_FIELD", 400, `Choose one of the options for "${def.label}".`);
      clean[id] = v;
    }
    await tx.update(students).set({ customFields: clean, updatedAt: new Date() }).where(and(eq(students.tenantId, tenantId), eq(students.id, stu.id)));
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "SIS",
      action: "UPDATE_CUSTOM_FIELDS",
      entityType: "Student",
      entityId: stu.id,
      summary: "Updated extra student details.",
    });
    return { values: clean };
  },

  // ---------------------------------------------------------------- certificates
  async listCertificates(tx: DbTransaction, tenantId: string) {
    const templates = await tx.select().from(certificateTemplates).where(eq(certificateTemplates.tenantId, tenantId)).orderBy(asc(certificateTemplates.name));
    const issued = await tx
      .select({
        id: certificatesIssued.id,
        certificateNo: certificatesIssued.certificateNo,
        title: certificatesIssued.title,
        issuedAt: certificatesIssued.issuedAt,
        studentName: sql<string>`btrim(concat_ws(' ', ${students.firstName}, nullif(nullif(trim(${students.lastName}), ''), '-')))`,
        admissionNo: students.admissionNo,
        issuedBy: users.fullName,
      })
      .from(certificatesIssued)
      .innerJoin(students, eq(certificatesIssued.studentId, students.id))
      .leftJoin(users, eq(certificatesIssued.issuedByUserId, users.id))
      .where(eq(certificatesIssued.tenantId, tenantId))
      .orderBy(desc(certificatesIssued.issuedAt))
      .limit(200);
    return { templates, issued, placeholders: CERTIFICATE_PLACEHOLDERS };
  },

  async addDefaultTemplates(tx: DbTransaction, tenantId: string, actor?: AuthenticatedTenantActor) {
    const existing = new Set(
      (await tx.select({ name: certificateTemplates.name }).from(certificateTemplates).where(eq(certificateTemplates.tenantId, tenantId))).map((t) => t.name.toLowerCase())
    );
    const toAdd = DEFAULT_CERTIFICATES.filter((d) => !existing.has(d.name.toLowerCase()));
    if (toAdd.length) {
      await tx.insert(certificateTemplates).values(toAdd.map((d) => ({ tenantId, ...d })));
      if (actor) {
        await appendTenantAuditLog(tx, {
          tenantId,
          actorUserId: actor.id,
          actorName: actor.fullName,
          actorRole: actor.role,
          module: "SIS",
          action: "ADD_DEFAULT_CERT_TEMPLATES",
          entityType: "CertificateTemplate",
          summary: `Added ${toAdd.length} default certificate template(s).`,
        });
      }
    }
    return { added: toAdd.length };
  },

  async saveTemplate(
    tx: DbTransaction,
    tenantId: string,
    input: { id?: string; name: string; title: string; body: string; leftSignature: string; rightSignature: string; showWatermark: boolean },
    actor?: AuthenticatedTenantActor
  ) {
    const name = input.name.trim();
    const [dup] = await tx
      .select({ id: certificateTemplates.id })
      .from(certificateTemplates)
      .where(and(eq(certificateTemplates.tenantId, tenantId), sql`lower(${certificateTemplates.name}) = lower(${name})`, input.id ? ne(certificateTemplates.id, input.id) : undefined))
      .limit(1);
    if (dup) throw new DomainError("TEMPLATE_EXISTS", 409, `A template named "${name}" already exists.`);
    const values = {
      name,
      title: input.title.trim(),
      body: input.body.trim(),
      leftSignature: input.leftSignature.trim(),
      rightSignature: input.rightSignature.trim(),
      showWatermark: input.showWatermark,
      updatedAt: new Date(),
    };
    let row;
    if (input.id) {
      [row] = await tx.update(certificateTemplates).set(values).where(and(eq(certificateTemplates.tenantId, tenantId), eq(certificateTemplates.id, input.id))).returning();
      if (!row) throw new DomainError("TEMPLATE_NOT_FOUND", 404, "Template not found.");
    } else {
      [row] = await tx.insert(certificateTemplates).values({ tenantId, ...values }).returning();
    }
    if (actor) {
      await appendTenantAuditLog(tx, {
        tenantId,
        actorUserId: actor.id,
        actorName: actor.fullName,
        actorRole: actor.role,
        module: "SIS",
        action: input.id ? "UPDATE_CERT_TEMPLATE" : "CREATE_CERT_TEMPLATE",
        entityType: "CertificateTemplate",
        entityId: row.id,
        summary: `${input.id ? "Updated" : "Created"} certificate template "${row.name}".`,
      });
    }
    return row;
  },

  async deleteTemplate(tx: DbTransaction, tenantId: string, id: string, actor?: AuthenticatedTenantActor) {
    const deleted = await tx
      .delete(certificateTemplates)
      .where(and(eq(certificateTemplates.tenantId, tenantId), eq(certificateTemplates.id, id)))
      .returning({ id: certificateTemplates.id, name: certificateTemplates.name });
    if (!deleted.length) throw new DomainError("TEMPLATE_NOT_FOUND", 404, "Template not found.");
    if (actor) {
      await appendTenantAuditLog(tx, {
        tenantId,
        actorUserId: actor.id,
        actorName: actor.fullName,
        actorRole: actor.role,
        module: "SIS",
        action: "DELETE_CERT_TEMPLATE",
        entityType: "CertificateTemplate",
        entityId: id,
        summary: `Deleted certificate template "${deleted[0].name}".`,
      });
    }
    return { ok: true };
  },

  /** Values for every placeholder, from the student's record. */
  async certificateValues(tx: DbTransaction, tenantId: string, studentId: string, schoolName: string) {
    const [stu] = await tx.select().from(students).where(and(eq(students.tenantId, tenantId), eq(students.id, studentId))).limit(1);
    if (!stu) throw new DomainError("STUDENT_NOT_FOUND", 404, "Student not found.");
    const [enr] = await tx
      .select({ className: classes.name, sectionName: sections.name, rollNumber: enrollments.rollNumber })
      .from(enrollments)
      .innerJoin(classes, eq(enrollments.classId, classes.id))
      .innerJoin(sections, eq(enrollments.sectionId, sections.id))
      .where(and(eq(enrollments.tenantId, tenantId), eq(enrollments.studentId, stu.id)))
      .orderBy(desc(enrollments.createdAt))
      .limit(1);
    const [g] = await tx
      .select({ fullName: guardians.fullName })
      .from(studentGuardians)
      .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
      .where(and(eq(studentGuardians.tenantId, tenantId), eq(studentGuardians.studentId, stu.id)))
      .limit(1);
    let session = "";
    try {
      session = (await SisService.getCurrentAcademicYear(tx, tenantId)).name;
    } catch {
      session = "";
    }
    const female = stu.gender === "FEMALE";
    return {
      student_name: formatStudentName(stu.firstName, stu.lastName),
      father_name: g?.fullName ?? "—",
      son_daughter: female ? "daughter" : "son",
      he_she: female ? "she" : "he",
      his_her: female ? "her" : "his",
      admission_no: stu.admissionNo,
      // "7" or "VII" reads as "Class 7"; "Class 7", "Grade 7" or "Nursery" are kept as named.
      class: enr?.className ? (/^(\d+|[IVX]+)$/i.test(enr.className.trim()) ? `Class ${enr.className.trim()}` : enr.className) : "—",
      section: enr?.sectionName ?? "—",
      roll_no: enr?.rollNumber ?? "—",
      date_of_birth: formatCertDate(stu.dateOfBirth),
      b_form: stu.bFormNo || "—",
      admission_date: formatCertDate(stu.admissionDate),
      leaving_date: formatCertDate(stu.leavingDate),
      leaving_reason: stu.leavingReason || "—",
      session: session || "—",
      school_name: schoolName,
      today: formatCertDate(schoolTodayIso()),
    };
  },

  /** Renders a template for a student; sentence-start placeholders are capitalised without corrupting abbreviations like "No. adm-1". */
  async previewCertificate(tx: DbTransaction, tenantId: string, templateId: string, studentId: string, schoolName: string) {
    const [tpl] = await tx.select().from(certificateTemplates).where(and(eq(certificateTemplates.tenantId, tenantId), eq(certificateTemplates.id, templateId))).limit(1);
    if (!tpl) throw new DomainError("TEMPLATE_NOT_FOUND", 404, "Template not found.");
    const values = await this.certificateValues(tx, tenantId, studentId, schoolName);
    const rendered = renderTemplate(tpl.body, values);
    const body = rendered.replace(/(^|[.!?]\s+|\n\s*)([a-z])/g, (match, pre: string, ch: string, offset: number, full: string) => {
      if (pre.startsWith(".")) {
        const beforeDot = full.slice(Math.max(0, offset - 12), offset);
        if (/\b(?:no|mr|mrs|ms|dr|sr|jr|st|prof|vs|etc)$/i.test(beforeDot)) {
          return match;
        }
      }
      return pre + capitalise(ch);
    });
    return { template: tpl, title: renderTemplate(tpl.title, values), body };
  },

  /** Issues a numbered certificate. The text is saved as issued, so reprints never change. */
  async issueCertificate(
    tx: DbTransaction,
    tenantId: string,
    input: { templateId: string; studentId: string; title: string; body: string },
    schoolName: string,
    actor: AuthenticatedTenantActor
  ) {
    const preview = await this.previewCertificate(tx, tenantId, input.templateId, input.studentId, schoolName);
    const certificateNo = await nextDocumentNumber(tx, tenantId, "CRT", "CRT");
    const [row] = await tx
      .insert(certificatesIssued)
      .values({
        tenantId,
        certificateNo,
        templateId: preview.template.id,
        studentId: input.studentId,
        title: input.title.trim() || preview.title,
        body: input.body.trim() || preview.body,
        leftSignature: preview.template.leftSignature,
        rightSignature: preview.template.rightSignature,
        showWatermark: preview.template.showWatermark,
        issuedByUserId: actor.id,
      })
      .returning();
    await appendTenantAuditLog(tx, {
      tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "SIS",
      action: "ISSUE_CERTIFICATE",
      entityType: "Student",
      entityId: input.studentId,
      summary: `Issued ${row.title} ${certificateNo}.`,
    });
    return row;
  },

  async getIssuedCertificate(tx: DbTransaction, tenantId: string, id: string) {
    const [row] = await tx
      .select({
        cert: certificatesIssued,
        studentName: sql<string>`btrim(concat_ws(' ', ${students.firstName}, nullif(nullif(trim(${students.lastName}), ''), '-')))`,
        admissionNo: students.admissionNo,
      })
      .from(certificatesIssued)
      .innerJoin(students, eq(certificatesIssued.studentId, students.id))
      .where(and(eq(certificatesIssued.tenantId, tenantId), eq(certificatesIssued.id, id)))
      .limit(1);
    if (!row) throw new DomainError("CERTIFICATE_NOT_FOUND", 404, "Certificate not found.");
    return { ...row.cert, studentName: row.studentName, admissionNo: row.admissionNo };
  },

  /** Inquiry counts per class, used to show demand on the online form list. */
  async classesForForm(tx: DbTransaction, tenantId: string) {
    return tx.select({ id: classes.id, name: classes.name }).from(classes).where(eq(classes.tenantId, tenantId)).orderBy(asc(classes.displayOrder), asc(classes.name));
  },

  async studyGroupsForForm(tx: DbTransaction, tenantId: string) {
    return tx
      .select({ id: studyGroups.id, classId: studyGroups.classId, name: studyGroups.name })
      .from(studyGroups)
      .where(eq(studyGroups.tenantId, tenantId))
      .orderBy(asc(studyGroups.name));
  },

  /** Full read-only catalog for the public online admission form (classes, sections, groups, subjects, fee structures, primary campus). */
  async publicFormCatalog(tx: DbTransaction, tenantId: string) {
    const [primaryCampus] = await tx
      .select({ name: campuses.name, address: campuses.address, phone: campuses.phone })
      .from(campuses)
      .where(eq(campuses.tenantId, tenantId))
      .orderBy(desc(campuses.isPrimary), asc(campuses.createdAt))
      .limit(1);

    const classRows = await tx
      .select({
        id: classes.id,
        name: classes.name,
        monthlyTuitionMinor: classes.monthlyTuitionMinor,
      })
      .from(classes)
      .where(eq(classes.tenantId, tenantId))
      .orderBy(asc(classes.displayOrder), asc(classes.name));

    const sectionRows = await tx
      .select({
        id: sections.id,
        classId: sections.classId,
        name: sections.name,
      })
      .from(sections)
      .where(eq(sections.tenantId, tenantId))
      .orderBy(asc(sections.name));

    const groupRows = await tx
      .select({
        id: studyGroups.id,
        classId: studyGroups.classId,
        name: studyGroups.name,
      })
      .from(studyGroups)
      .where(eq(studyGroups.tenantId, tenantId))
      .orderBy(asc(studyGroups.name));

    const subjectRows = await tx
      .select({
        classId: classSubjects.classId,
        studyGroupId: classSubjects.studyGroupId,
        subjectId: subjects.id,
        subjectName: subjects.name,
        subjectCode: subjects.code,
      })
      .from(classSubjects)
      .innerJoin(subjects, eq(classSubjects.subjectId, subjects.id))
      .where(and(eq(classSubjects.tenantId, tenantId), eq(subjects.isActive, true)))
      .orderBy(asc(classSubjects.displayOrder), asc(subjects.displayOrder), asc(subjects.name));

    let currentYearId: string | null = null;
    try {
      currentYearId = (await SisService.getCurrentAcademicYear(tx, tenantId)).id;
    } catch {
      currentYearId = null;
    }

    const feeRows = await tx
      .select({
        classId: classFeeStructures.classId,
        feeHeadId: feeHeads.id,
        feeHeadName: feeHeads.name,
        feeHeadCode: feeHeads.code,
        frequency: classFeeStructures.frequency,
        amountMinor: classFeeStructures.amountMinor,
      })
      .from(classFeeStructures)
      .innerJoin(feeHeads, eq(classFeeStructures.feeHeadId, feeHeads.id))
      .where(
        and(
          eq(classFeeStructures.tenantId, tenantId),
          currentYearId ? eq(classFeeStructures.academicYearId, currentYearId) : undefined
        )
      )
      .orderBy(asc(feeHeads.name));

    const feeHeadRows = await tx
      .select({
        id: feeHeads.id,
        code: feeHeads.code,
        name: feeHeads.name,
        isRecurring: feeHeads.isRecurring,
        defaultAmountMinor: feeHeads.defaultAmountMinor,
      })
      .from(feeHeads)
      .where(and(eq(feeHeads.tenantId, tenantId), eq(feeHeads.isActive, true)))
      .orderBy(asc(feeHeads.name));

    return {
      campusAddress: primaryCampus?.address ?? "",
      campusPhone: primaryCampus?.phone ?? "",
      classes: classRows,
      sections: sectionRows,
      studyGroups: groupRows,
      classSubjects: subjectRows,
      feeStructures: feeRows,
      feeHeads: feeHeadRows,
    };
  },

  async studentsByIds(tx: DbTransaction, tenantId: string, ids: string[]) {
    if (!ids.length) return [];
    return tx.select().from(students).where(and(eq(students.tenantId, tenantId), inArray(students.id, ids)));
  },
};
