import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import { schoolPreferences } from "@/db/schema/admissions";
import {
  salaryComponents,
  staffApplications,
  staffMembers,
  type EmploymentType,
  type HiringSource,
  type HiringStatus,
  type OfferedAllowanceEntry,
  type SalaryPaymentMode,
  type StaffCategory,
  type StaffEducationEntry,
  type StaffExperienceEntry,
  type StaffGender,
  type StaffShift,
} from "@/db/schema/payroll";
import { tenants } from "@/db/schema/platform";
import type { AuthenticatedTenantActor } from "@/core/auth/session";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError } from "@/core/db/http-errors";
import { nextDocumentNumber } from "@/core/db/sequences";
import { schoolTodayIso } from "@/core/time";
import {
  StaffService,
  sanitizeEducationHistory,
  sanitizeExperienceHistory,
  type StaffSalaryPackageInput,
} from "./staff.service";

export interface StaffApplicationInput {
  fullName: string;
  fatherName?: string;
  gender?: StaffGender | null;
  dateOfBirth?: string | null;
  cnic?: string;
  phone: string;
  alternatePhone?: string;
  email?: string;
  address?: string;
  photoUrl?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  staffCategory?: StaffCategory;
  appliedDesignation?: string;
  department?: string;
  employmentType?: EmploymentType;
  shift?: StaffShift;
  subjectsSpecialty?: string;
  availableFrom?: string | null;
  highestQualification?: string;
  educationHistory?: StaffEducationEntry[];
  experienceYears?: number;
  experienceHistory?: StaffExperienceEntry[];
  expectedSalaryMinor?: number;
  offeredBasicMinor?: number;
  offeredAllowances?: OfferedAllowanceEntry[];
  offeredPaymentMode?: SalaryPaymentMode;
  offeredBankName?: string;
  offeredBankAccount?: string;
  source?: HiringSource;
  status?: HiringStatus;
  interviewDate?: string | null;
  interviewNotes?: string;
  notes?: string;
}

export interface HireApplicationInput {
  employeeCode?: string;
  staffCategory?: StaffCategory;
  designation?: string;
  department?: string;
  employmentType?: EmploymentType;
  shift?: StaffShift;
  joinDate?: string | null;
  probationEndDate?: string | null;
  contractEndDate?: string | null;
  notes?: string;
  salaryPackage?: StaffSalaryPackageInput;
}

function sanitizeOfferedAllowances(entries?: OfferedAllowanceEntry[]): OfferedAllowanceEntry[] {
  if (!entries?.length) return [];
  return entries
    .map((e) => ({
      ...(e.componentId ? { componentId: e.componentId } : {}),
      name: (e.name ?? "").trim().slice(0, 80),
      kind: e.kind === "DEDUCTION" ? ("DEDUCTION" as const) : ("EARNING" as const),
      amountMinor: Math.max(0, Math.round(Number(e.amountMinor) || 0)),
    }))
    .filter((e) => e.name && e.amountMinor > 0)
    .slice(0, 25);
}

function normalizeExpYears(val?: number): string {
  if (val === undefined || val === null || !Number.isFinite(val)) return "0";
  return Math.max(0, Math.min(70, Math.round(val * 10) / 10)).toFixed(1);
}

function audit(
  tx: DbTransaction,
  actor: AuthenticatedTenantActor | null,
  tenantId: string,
  action: string,
  entityId: string | null,
  summary: string,
  metadata?: Record<string, unknown>
) {
  return appendTenantAuditLog(tx, {
    tenantId,
    actorUserId: actor?.id ?? null,
    actorName: actor?.fullName ?? "Public Hiring Form",
    actorRole: actor?.role ?? "PUBLIC",
    module: "HR",
    action,
    entityType: "StaffApplication",
    entityId,
    summary,
    metadata,
  });
}

export const HrHiringService = {
  async getHiringSettings(tx: DbTransaction, tenantId: string) {
    const [tenant] = await tx
      .select({ slug: tenants.slug })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);
    const [prefs] = await tx
      .select({
        onlineHiringEnabled: schoolPreferences.onlineHiringEnabled,
        onlineHiringNote: schoolPreferences.onlineHiringNote,
      })
      .from(schoolPreferences)
      .where(eq(schoolPreferences.tenantId, tenantId))
      .limit(1);
    return {
      slug: tenant?.slug ?? "",
      onlineHiringEnabled: Boolean(prefs?.onlineHiringEnabled),
      onlineHiringNote: prefs?.onlineHiringNote ?? "",
    };
  },

  async updateHiringSettings(
    tx: DbTransaction,
    tenantId: string,
    input: { onlineHiringEnabled: boolean; onlineHiringNote: string },
    actor: AuthenticatedTenantActor
  ) {
    await tx
      .insert(schoolPreferences)
      .values({
        tenantId,
        onlineHiringEnabled: input.onlineHiringEnabled,
        onlineHiringNote: input.onlineHiringNote.trim(),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: schoolPreferences.tenantId,
        set: {
          onlineHiringEnabled: input.onlineHiringEnabled,
          onlineHiringNote: input.onlineHiringNote.trim(),
          updatedAt: new Date(),
        },
      });
    await audit(
      tx,
      actor,
      tenantId,
      "UPDATE_HIRING_SETTINGS",
      null,
      `Online hiring form ${input.onlineHiringEnabled ? "enabled" : "disabled"}`
    );
    return HrHiringService.getHiringSettings(tx, tenantId);
  },

  async listApplications(tx: DbTransaction, tenantId: string, opts: { includeSalary: boolean }) {
    const rows = await tx
      .select({
        app: staffApplications,
        hiredEmployeeCode: staffMembers.employeeCode,
      })
      .from(staffApplications)
      .leftJoin(
        staffMembers,
        and(eq(staffMembers.id, staffApplications.hiredStaffId), eq(staffMembers.tenantId, tenantId))
      )
      .where(eq(staffApplications.tenantId, tenantId))
      .orderBy(desc(staffApplications.createdAt));

    const components = opts.includeSalary
      ? await tx
          .select()
          .from(salaryComponents)
          .where(eq(salaryComponents.tenantId, tenantId))
          .orderBy(desc(salaryComponents.kind), asc(salaryComponents.name))
      : [];

    const pipelineCounts: Record<HiringStatus, number> = {
      APPLIED: 0,
      SHORTLISTED: 0,
      INTERVIEW: 0,
      DEMO_CLASS: 0,
      OFFERED: 0,
      HIRED: 0,
      REJECTED: 0,
    };

    const applications = rows.map(({ app, hiredEmployeeCode }) => {
      pipelineCounts[app.status] = (pipelineCounts[app.status] ?? 0) + 1;
      return {
        id: app.id,
        applicationNo: app.applicationNo,
        fullName: app.fullName,
        fatherName: app.fatherName,
        gender: app.gender,
        dateOfBirth: app.dateOfBirth,
        cnic: app.cnic,
        phone: app.phone,
        alternatePhone: app.alternatePhone,
        email: app.email,
        address: app.address,
        photoUrl: app.photoUrl,
        emergencyContactName: app.emergencyContactName,
        emergencyContactPhone: app.emergencyContactPhone,
        staffCategory: app.staffCategory,
        appliedDesignation: app.appliedDesignation,
        department: app.department,
        employmentType: app.employmentType,
        shift: app.shift,
        subjectsSpecialty: app.subjectsSpecialty,
        availableFrom: app.availableFrom,
        highestQualification: app.highestQualification,
        educationHistory: Array.isArray(app.educationHistory) ? app.educationHistory : [],
        experienceYears: Number(app.experienceYears ?? 0),
        experienceHistory: Array.isArray(app.experienceHistory) ? app.experienceHistory : [],
        expectedSalaryMinor: app.expectedSalaryMinor,
        offeredBasicMinor: app.offeredBasicMinor,
        offeredAllowances: Array.isArray(app.offeredAllowances) ? app.offeredAllowances : [],
        offeredPaymentMode: app.offeredPaymentMode,
        offeredBankName: app.offeredBankName,
        offeredBankAccount: app.offeredBankAccount,
        source: app.source,
        status: app.status,
        interviewDate: app.interviewDate,
        interviewNotes: app.interviewNotes,
        notes: app.notes,
        hiredStaffId: app.hiredStaffId,
        hiredEmployeeCode: hiredEmployeeCode ?? null,
        createdAt: app.createdAt.toISOString(),
        updatedAt: app.updatedAt.toISOString(),
      };
    });

    const settings = await HrHiringService.getHiringSettings(tx, tenantId);
    return { applications, pipelineCounts, components, settings };
  },

  async createApplication(
    tx: DbTransaction,
    tenantId: string,
    input: StaffApplicationInput,
    actor: AuthenticatedTenantActor | null
  ) {
    const applicationNo = await nextDocumentNumber(tx, tenantId, "HR", "HR");
    const [row] = await tx
      .insert(staffApplications)
      .values({
        tenantId,
        applicationNo,
        fullName: input.fullName.trim(),
        fatherName: input.fatherName?.trim() ?? "",
        gender: input.gender ?? null,
        dateOfBirth: input.dateOfBirth || null,
        cnic: input.cnic?.trim() ?? "",
        phone: input.phone.trim(),
        alternatePhone: input.alternatePhone?.trim() ?? "",
        email: input.email?.trim() ?? "",
        address: input.address?.trim() ?? "",
        photoUrl: input.photoUrl?.trim() ?? "",
        emergencyContactName: input.emergencyContactName?.trim() ?? "",
        emergencyContactPhone: input.emergencyContactPhone?.trim() ?? "",
        staffCategory: input.staffCategory ?? "TEACHING",
        appliedDesignation: input.appliedDesignation?.trim() ?? "",
        department: input.department?.trim() ?? "",
        employmentType: input.employmentType ?? "FULL_TIME",
        shift: input.shift ?? "MORNING",
        subjectsSpecialty: input.subjectsSpecialty?.trim() ?? "",
        availableFrom: input.availableFrom || null,
        highestQualification: input.highestQualification?.trim() ?? "",
        educationHistory: sanitizeEducationHistory(input.educationHistory),
        experienceYears: normalizeExpYears(input.experienceYears),
        experienceHistory: sanitizeExperienceHistory(input.experienceHistory),
        expectedSalaryMinor: Math.max(0, Math.round(input.expectedSalaryMinor ?? 0)),
        offeredBasicMinor: Math.max(0, Math.round(input.offeredBasicMinor ?? 0)),
        offeredAllowances: sanitizeOfferedAllowances(input.offeredAllowances),
        offeredPaymentMode: input.offeredPaymentMode ?? "CASH",
        offeredBankName: input.offeredBankName?.trim() ?? "",
        offeredBankAccount: input.offeredBankAccount?.trim() ?? "",
        source: input.source ?? (actor ? "WALK_IN" : "ONLINE"),
        status: input.status ?? "APPLIED",
        interviewDate: input.interviewDate || null,
        interviewNotes: input.interviewNotes?.trim() ?? "",
        notes: input.notes?.trim() ?? "",
        createdByUserId: actor?.id ?? null,
      })
      .returning();

    await audit(
      tx,
      actor,
      tenantId,
      "CREATE_STAFF_APPLICATION",
      row.id,
      `Created hiring application ${row.applicationNo} for ${row.fullName} (${row.staffCategory})`
    );
    return row;
  },

  async updateApplication(
    tx: DbTransaction,
    tenantId: string,
    applicationId: string,
    input: Partial<StaffApplicationInput>,
    actor: AuthenticatedTenantActor
  ) {
    const [existing] = await tx
      .select()
      .from(staffApplications)
      .where(and(eq(staffApplications.tenantId, tenantId), eq(staffApplications.id, applicationId)))
      .limit(1);
    if (!existing) throw new DomainError("APPLICATION_NOT_FOUND", 404, "Hiring application not found.");
    if (existing.status === "HIRED" && input.status && input.status !== "HIRED") {
      throw new DomainError(
        "ALREADY_HIRED",
        409,
        "This candidate has already been hired. Manage them under the Staff Directory."
      );
    }

    const patch: Partial<typeof staffApplications.$inferInsert> = { updatedAt: new Date() };
    const textFields = [
      "fullName",
      "fatherName",
      "cnic",
      "phone",
      "alternatePhone",
      "email",
      "address",
      "photoUrl",
      "emergencyContactName",
      "emergencyContactPhone",
      "appliedDesignation",
      "department",
      "subjectsSpecialty",
      "highestQualification",
      "offeredBankName",
      "offeredBankAccount",
      "interviewNotes",
      "notes",
    ] as const;
    for (const f of textFields) {
      if (input[f] !== undefined) (patch as Record<string, unknown>)[f] = (input[f] ?? "").trim();
    }
    if (input.gender !== undefined) patch.gender = input.gender || null;
    if (input.dateOfBirth !== undefined) patch.dateOfBirth = input.dateOfBirth || null;
    if (input.availableFrom !== undefined) patch.availableFrom = input.availableFrom || null;
    if (input.interviewDate !== undefined) patch.interviewDate = input.interviewDate || null;
    if (input.staffCategory !== undefined) patch.staffCategory = input.staffCategory;
    if (input.employmentType !== undefined) patch.employmentType = input.employmentType;
    if (input.shift !== undefined) patch.shift = input.shift;
    if (input.experienceYears !== undefined) patch.experienceYears = normalizeExpYears(input.experienceYears);
    if (input.educationHistory !== undefined) patch.educationHistory = sanitizeEducationHistory(input.educationHistory);
    if (input.experienceHistory !== undefined) patch.experienceHistory = sanitizeExperienceHistory(input.experienceHistory);
    if (input.expectedSalaryMinor !== undefined) patch.expectedSalaryMinor = Math.max(0, Math.round(input.expectedSalaryMinor));
    if (input.offeredBasicMinor !== undefined) patch.offeredBasicMinor = Math.max(0, Math.round(input.offeredBasicMinor));
    if (input.offeredAllowances !== undefined) patch.offeredAllowances = sanitizeOfferedAllowances(input.offeredAllowances);
    if (input.offeredPaymentMode !== undefined) patch.offeredPaymentMode = input.offeredPaymentMode;
    if (input.source !== undefined) patch.source = input.source;
    if (input.status !== undefined) patch.status = input.status;

    const [row] = await tx
      .update(staffApplications)
      .set(patch)
      .where(and(eq(staffApplications.tenantId, tenantId), eq(staffApplications.id, applicationId)))
      .returning();

    await audit(
      tx,
      actor,
      tenantId,
      "UPDATE_STAFF_APPLICATION",
      row.id,
      `Updated hiring application ${row.applicationNo} (${row.status})`
    );
    return row;
  },

  async deleteApplication(
    tx: DbTransaction,
    tenantId: string,
    applicationId: string,
    actor: AuthenticatedTenantActor
  ) {
    const [existing] = await tx
      .select()
      .from(staffApplications)
      .where(and(eq(staffApplications.tenantId, tenantId), eq(staffApplications.id, applicationId)))
      .limit(1);
    if (!existing) throw new DomainError("APPLICATION_NOT_FOUND", 404, "Hiring application not found.");
    if (existing.status === "HIRED") {
      throw new DomainError(
        "ALREADY_HIRED",
        409,
        "Hired applications are kept for HR records and cannot be deleted."
      );
    }
    await tx
      .delete(staffApplications)
      .where(and(eq(staffApplications.tenantId, tenantId), eq(staffApplications.id, applicationId)));
    await audit(
      tx,
      actor,
      tenantId,
      "DELETE_STAFF_APPLICATION",
      applicationId,
      `Deleted hiring application ${existing.applicationNo} (${existing.fullName})`
    );
    return { deleted: true };
  },

  /**
   * Atomically converts an applicant into an active staff member with full Education,
   * Experience, and Salary Package (when payroll management is permitted).
   * Acquires FOR UPDATE row lock to prevent concurrent double-hiring.
   */
  async hireApplication(
    tx: DbTransaction,
    tenantId: string,
    applicationId: string,
    overrides: HireApplicationInput,
    actor: AuthenticatedTenantActor,
    opts: { canSetSalary: boolean }
  ) {
    const lockRes = await tx.execute<{ id: string }>(sql`
      SELECT id FROM staff_applications
      WHERE tenant_id = ${tenantId} AND id = ${applicationId}
      FOR UPDATE
    `);
    if (!lockRes.rows.length) {
      throw new DomainError("APPLICATION_NOT_FOUND", 404, "Hiring application not found.");
    }

    const [app] = await tx
      .select()
      .from(staffApplications)
      .where(and(eq(staffApplications.tenantId, tenantId), eq(staffApplications.id, applicationId)))
      .limit(1);
    if (!app) throw new DomainError("APPLICATION_NOT_FOUND", 404, "Hiring application not found.");
    if (app.status === "HIRED" || app.hiredStaffId) {
      throw new DomainError("ALREADY_HIRED", 409, "This applicant has already been hired.");
    }
    if (app.status === "REJECTED") {
      throw new DomainError("APPLICATION_REJECTED", 409, "Move this application out of Rejected before hiring.");
    }

    // Build salary package if caller has payroll permission
    let resolvedSalaryPkg: StaffSalaryPackageInput | undefined;
    if (overrides.salaryPackage) {
      if (!opts.canSetSalary) {
        throw new DomainError(
          "PAYROLL_PERMISSION_REQUIRED",
          403,
          "You need payroll management permission to set a salary package."
        );
      }
      resolvedSalaryPkg = overrides.salaryPackage;
    } else if (opts.canSetSalary && (app.offeredBasicMinor > 0 || app.offeredAllowances.length > 0)) {
      const offered = Array.isArray(app.offeredAllowances) ? app.offeredAllowances : [];
      const candidateIds = offered.map((o) => o.componentId).filter((v): v is string => Boolean(v));
      let validIds = new Set<string>();
      if (candidateIds.length > 0) {
        const owned = await tx
          .select({ id: salaryComponents.id })
          .from(salaryComponents)
          .where(and(eq(salaryComponents.tenantId, tenantId), inArray(salaryComponents.id, candidateIds)));
        validIds = new Set(owned.map((r) => r.id));
      }
      resolvedSalaryPkg = {
        basicMinor: app.offeredBasicMinor,
        paymentMode: app.offeredPaymentMode,
        bankName: app.offeredBankName,
        bankAccount: app.offeredBankAccount,
        items: offered
          .filter((o) => o.componentId && validIds.has(o.componentId) && o.amountMinor > 0)
          .map((o) => ({ componentId: o.componentId!, amountMinor: o.amountMinor })),
      };
    }

    const staff = await StaffService.createStaff(
      tx,
      tenantId,
      {
        employeeCode: overrides.employeeCode,
        fullName: app.fullName,
        fatherName: app.fatherName,
        gender: app.gender,
        dateOfBirth: app.dateOfBirth,
        cnic: app.cnic,
        phone: app.phone,
        email: app.email,
        address: app.address,
        photoUrl: app.photoUrl,
        emergencyContactName: app.emergencyContactName,
        emergencyContactPhone: app.emergencyContactPhone,
        staffCategory: overrides.staffCategory ?? app.staffCategory,
        employmentType: overrides.employmentType ?? app.employmentType,
        shift: overrides.shift ?? app.shift,
        designation: overrides.designation?.trim() || app.appliedDesignation,
        department: overrides.department?.trim() || app.department,
        highestQualification: app.highestQualification,
        subjectsSpecialty: app.subjectsSpecialty,
        experienceYears: Number(app.experienceYears ?? 0),
        educationHistory: Array.isArray(app.educationHistory) ? app.educationHistory : [],
        experienceHistory: Array.isArray(app.experienceHistory) ? app.experienceHistory : [],
        joinDate: overrides.joinDate || app.availableFrom || schoolTodayIso(),
        probationEndDate: overrides.probationEndDate || null,
        contractEndDate: overrides.contractEndDate || null,
        status: "ACTIVE",
        notes: overrides.notes?.trim() || app.notes,
        salaryPackage: resolvedSalaryPkg,
      },
      actor,
      { canSetSalary: opts.canSetSalary }
    );

    const [updatedApp] = await tx
      .update(staffApplications)
      .set({
        status: "HIRED",
        hiredStaffId: staff.id,
        offeredBasicMinor: resolvedSalaryPkg ? resolvedSalaryPkg.basicMinor : app.offeredBasicMinor,
        offeredPaymentMode: resolvedSalaryPkg ? resolvedSalaryPkg.paymentMode : app.offeredPaymentMode,
        offeredBankName: resolvedSalaryPkg ? (resolvedSalaryPkg.bankName ?? "") : app.offeredBankName,
        offeredBankAccount: resolvedSalaryPkg ? (resolvedSalaryPkg.bankAccount ?? "") : app.offeredBankAccount,
        updatedAt: new Date(),
      })
      .where(and(eq(staffApplications.tenantId, tenantId), eq(staffApplications.id, applicationId)))
      .returning();

    await audit(
      tx,
      actor,
      tenantId,
      "HIRE_APPLICANT",
      app.id,
      `Hired ${app.fullName} (${app.applicationNo}) as ${staff.employeeCode}`,
      { staffId: staff.id, employeeCode: staff.employeeCode, salaryApplied: Boolean(resolvedSalaryPkg) }
    );

    return {
      application: updatedApp,
      staff,
      salaryApplied: Boolean(resolvedSalaryPkg),
    };
  },
};
