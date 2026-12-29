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
  type StaffLoginRole,
  type StaffShift,
} from "@/db/schema/payroll";
import { hasTenantPermission } from "@/core/auth/permissions";
import type { AuthenticatedTenantActor } from "@/core/auth/session";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError } from "@/core/db/http-errors";
import { nextDocumentNumber } from "@/core/db/sequences";
import { schoolTodayIso } from "@/core/time";
import {
  StaffService,
  sanitizeEducationHistory,
  sanitizeExperienceHistory,
  type ProvisionStaffLoginInput,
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
  requestedLoginRole?: StaffLoginRole | null;
  requestedUsername?: string;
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
  requestedLoginRole?: StaffLoginRole | null;
  requestedUsername?: string;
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
  async getHiringSettings(tx: DbTransaction, tenantId: string, tenantSlug = "") {
    const [prefs] = await tx
      .select({
        onlineHiringEnabled: schoolPreferences.onlineHiringEnabled,
        onlineHiringNote: schoolPreferences.onlineHiringNote,
      })
      .from(schoolPreferences)
      .where(eq(schoolPreferences.tenantId, tenantId))
      .limit(1);
    return {
      slug: tenantSlug,
      onlineHiringEnabled: Boolean(prefs?.onlineHiringEnabled),
      onlineHiringNote: prefs?.onlineHiringNote ?? "",
    };
  },

  async updateHiringSettings(
    tx: DbTransaction,
    tenantId: string,
    input: { onlineHiringEnabled: boolean; onlineHiringNote: string },
    actor: AuthenticatedTenantActor,
    tenantSlug = ""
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
    return HrHiringService.getHiringSettings(tx, tenantId, tenantSlug);
  },

  async listApplications(
    tx: DbTransaction,
    tenantId: string,
    opts: { includeSalary: boolean; tenantSlug?: string }
  ) {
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
      PENDING_APPROVAL: 0,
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
        expectedSalaryMinor: opts.includeSalary ? app.expectedSalaryMinor : 0,
        offeredBasicMinor: opts.includeSalary ? app.offeredBasicMinor : 0,
        offeredAllowances: opts.includeSalary && Array.isArray(app.offeredAllowances) ? app.offeredAllowances : [],
        offeredPaymentMode: app.offeredPaymentMode,
        offeredBankName: opts.includeSalary ? app.offeredBankName : "",
        offeredBankAccount: opts.includeSalary ? app.offeredBankAccount : "",
        source: app.source,
        status: app.status,
        ownerDecision: app.ownerDecision,
        ownerDecidedAt: app.ownerDecidedAt ? app.ownerDecidedAt.toISOString() : null,
        ownerDecisionNote: app.ownerDecisionNote,
        requestedLoginRole: app.requestedLoginRole,
        requestedUsername: app.requestedUsername,
        interviewDate: app.interviewDate,
        interviewNotes: app.interviewNotes,
        notes: app.notes,
        hiredStaffId: app.hiredStaffId,
        hiredEmployeeCode: hiredEmployeeCode ?? null,
        createdAt: app.createdAt.toISOString(),
        updatedAt: app.updatedAt.toISOString(),
      };
    });

    const settings = await HrHiringService.getHiringSettings(tx, tenantId, opts.tenantSlug ?? "");
    return { applications, pipelineCounts, components, settings, canViewSalary: opts.includeSalary };
  },

  async createApplication(
    tx: DbTransaction,
    tenantId: string,
    input: StaffApplicationInput,
    actor: AuthenticatedTenantActor | null,
    opts?: { canSetSalary?: boolean }
  ) {
    const allowOfferWrite = opts?.canSetSalary ?? Boolean(actor);
    const hasOfferFields =
      (input.offeredBasicMinor ?? 0) > 0 || (input.offeredAllowances?.length ?? 0) > 0;
    if (hasOfferFields && !allowOfferWrite) {
      throw new DomainError(
        "PAYROLL_PERMISSION_REQUIRED",
        403,
        "You need payroll management permission on a Growth plan to set offered salary packages."
      );
    }
    const safeStatus: HiringStatus =
      input.status && ["APPLIED", "SHORTLISTED", "INTERVIEW", "DEMO_CLASS", "OFFERED", "REJECTED"].includes(input.status)
        ? input.status
        : "APPLIED";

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
        offeredBasicMinor: allowOfferWrite ? Math.max(0, Math.round(input.offeredBasicMinor ?? 0)) : 0,
        offeredAllowances: allowOfferWrite ? sanitizeOfferedAllowances(input.offeredAllowances) : [],
        offeredPaymentMode: input.offeredPaymentMode ?? "CASH",
        offeredBankName: allowOfferWrite ? (input.offeredBankName?.trim() ?? "") : "",
        offeredBankAccount: allowOfferWrite ? (input.offeredBankAccount?.trim() ?? "") : "",
        source: input.source ?? (actor ? "WALK_IN" : "ONLINE"),
        status: safeStatus,
        requestedLoginRole: input.requestedLoginRole ?? null,
        requestedUsername: input.requestedUsername?.trim().toLowerCase() ?? "",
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
    actor: AuthenticatedTenantActor,
    opts?: { canSetSalary?: boolean }
  ) {
    const [existing] = await tx
      .select()
      .from(staffApplications)
      .where(and(eq(staffApplications.tenantId, tenantId), eq(staffApplications.id, applicationId)))
      .for("update")
      .limit(1);
    if (!existing) throw new DomainError("APPLICATION_NOT_FOUND", 404, "Hiring application not found.");
    if (existing.status === "HIRED") {
      throw new DomainError(
        "ALREADY_HIRED",
        409,
        "This candidate has already been hired. Manage them under the Staff Directory."
      );
    }
    const isOwnerApprover = hasTenantPermission(actor.role, "hr:approve");
    if (!isOwnerApprover && (existing.status === "PENDING_APPROVAL" || existing.ownerDecision === "REJECTED")) {
      throw new DomainError(
        "OWNER_REVIEW_LOCKED",
        403,
        existing.status === "PENDING_APPROVAL"
          ? "This application is locked while awaiting School Owner approval."
          : "This application was rejected by the School Owner and cannot be edited by HR."
      );
    }
    if (input.status === "HIRED" || input.status === "PENDING_APPROVAL") {
      throw new DomainError(
        "INVALID_STATUS_TRANSITION",
        400,
        "Use the Submit to Owner / Approve & Hire workflow instead of setting this status directly."
      );
    }
    const allowOfferWrite = opts?.canSetSalary ?? true;
    const writesOffer =
      input.offeredBasicMinor !== undefined ||
      input.offeredAllowances !== undefined ||
      input.offeredBankName !== undefined ||
      input.offeredBankAccount !== undefined;
    if (writesOffer && !allowOfferWrite) {
      throw new DomainError(
        "PAYROLL_PERMISSION_REQUIRED",
        403,
        "You need payroll management permission on a Growth plan to edit offered salary packages."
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
    if (input.requestedLoginRole !== undefined) patch.requestedLoginRole = input.requestedLoginRole || null;
    if (input.requestedUsername !== undefined) patch.requestedUsername = input.requestedUsername.trim().toLowerCase();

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
      .for("update")
      .limit(1);
    if (!existing) throw new DomainError("APPLICATION_NOT_FOUND", 404, "Hiring application not found.");
    if (existing.status === "HIRED") {
      throw new DomainError(
        "ALREADY_HIRED",
        409,
        "Hired applications are kept for HR records and cannot be deleted."
      );
    }
    const isOwnerApprover = hasTenantPermission(actor.role, "hr:approve");
    if (!isOwnerApprover && (existing.status === "PENDING_APPROVAL" || existing.ownerDecision === "REJECTED")) {
      throw new DomainError(
        "OWNER_REVIEW_LOCKED",
        403,
        "Applications awaiting or decided by the School Owner cannot be deleted by HR."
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
   * Governance-aware hiring:
   * - If actor is HR (lacks `hr:approve`): saves proposed role, salary package & requested login,
   *   and moves the application to `PENDING_APPROVAL` for the School Owner to approve or reject.
   * - If actor is School Owner (`hr:approve`): atomically hires & onboards into `staff_members`,
   *   applies salary package, and optionally provisions their school login.
   */
  async hireApplication(
    tx: DbTransaction,
    tenantId: string,
    applicationId: string,
    overrides: HireApplicationInput,
    actor: AuthenticatedTenantActor,
    opts: { canSetSalary: boolean; createLogin?: ProvisionStaffLoginInput }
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

    const isOwnerApprover = hasTenantPermission(actor.role, "hr:approve");

    // HR submission path: stage proposed placement + salary package and await Owner approval
    if (!isOwnerApprover) {
      if (app.status === "PENDING_APPROVAL" || app.ownerDecision === "REJECTED") {
        throw new DomainError(
          "OWNER_REVIEW_LOCKED",
          403,
          "This application is locked while awaiting or after School Owner review."
        );
      }
      if (overrides.salaryPackage && !opts.canSetSalary) {
        throw new DomainError(
          "PAYROLL_PERMISSION_REQUIRED",
          403,
          "You need payroll management permission on a Growth plan to set a salary package."
        );
      }
      let offeredAllowances = Array.isArray(app.offeredAllowances) ? app.offeredAllowances : [];
      if (overrides.salaryPackage?.items) {
        const compIds = overrides.salaryPackage.items.map((i) => i.componentId);
        const comps = compIds.length
          ? await tx
              .select({ id: salaryComponents.id, name: salaryComponents.name, kind: salaryComponents.kind })
              .from(salaryComponents)
              .where(and(eq(salaryComponents.tenantId, tenantId), inArray(salaryComponents.id, compIds)))
          : [];
        const byId = new Map(comps.map((c) => [c.id, c]));
        offeredAllowances = overrides.salaryPackage.items
          .filter((i) => i.amountMinor > 0 && byId.has(i.componentId))
          .map((i) => {
            const c = byId.get(i.componentId)!;
            return { componentId: c.id, name: c.name, kind: c.kind, amountMinor: i.amountMinor };
          });
      }

      const [pendingApp] = await tx
        .update(staffApplications)
        .set({
          staffCategory: overrides.staffCategory ?? app.staffCategory,
          appliedDesignation: overrides.designation?.trim() || app.appliedDesignation,
          department: overrides.department?.trim() || app.department,
          employmentType: overrides.employmentType ?? app.employmentType,
          shift: overrides.shift ?? app.shift,
          availableFrom: overrides.joinDate || app.availableFrom,
          requestedLoginRole:
            overrides.requestedLoginRole !== undefined ? overrides.requestedLoginRole : app.requestedLoginRole,
          requestedUsername:
            overrides.requestedUsername !== undefined
              ? overrides.requestedUsername.trim().toLowerCase()
              : app.requestedUsername,
          offeredBasicMinor: overrides.salaryPackage
            ? overrides.salaryPackage.basicMinor
            : app.offeredBasicMinor,
          offeredAllowances,
          offeredPaymentMode: overrides.salaryPackage
            ? overrides.salaryPackage.paymentMode
            : app.offeredPaymentMode,
          offeredBankName: overrides.salaryPackage
            ? (overrides.salaryPackage.bankName ?? "")
            : app.offeredBankName,
          offeredBankAccount: overrides.salaryPackage
            ? (overrides.salaryPackage.bankAccount ?? "")
            : app.offeredBankAccount,
          notes: overrides.notes?.trim() || app.notes,
          status: "PENDING_APPROVAL",
          ownerDecision: "PENDING",
          ownerDecisionNote: "",
          updatedAt: new Date(),
        })
        .where(and(eq(staffApplications.tenantId, tenantId), eq(staffApplications.id, applicationId)))
        .returning();

      await audit(
        tx,
        actor,
        tenantId,
        "SUBMIT_HIRING_FOR_APPROVAL",
        app.id,
        `HR submitted ${app.fullName} (${app.applicationNo}) for School Owner hiring approval`
      );

      return {
        submittedForApproval: true,
        application: pendingApp,
        staff: null,
        salaryApplied: false,
      };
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
        requestedLoginRole: overrides.requestedLoginRole ?? app.requestedLoginRole,
        requestedUsername: overrides.requestedUsername ?? app.requestedUsername,
        status: "ACTIVE",
        notes: overrides.notes?.trim() || app.notes,
        salaryPackage: resolvedSalaryPkg,
      },
      actor,
      { canSetSalary: opts.canSetSalary, createLogin: opts.createLogin }
    );

    let syncedOfferedAllowances = Array.isArray(app.offeredAllowances) ? app.offeredAllowances : [];
    if (resolvedSalaryPkg?.items) {
      const compIds = resolvedSalaryPkg.items.map((i) => i.componentId);
      const comps = compIds.length
        ? await tx
            .select({ id: salaryComponents.id, name: salaryComponents.name, kind: salaryComponents.kind })
            .from(salaryComponents)
            .where(and(eq(salaryComponents.tenantId, tenantId), inArray(salaryComponents.id, compIds)))
        : [];
      const byId = new Map(comps.map((c) => [c.id, c]));
      syncedOfferedAllowances = resolvedSalaryPkg.items
        .filter((i) => i.amountMinor > 0 && byId.has(i.componentId))
        .map((i) => {
          const c = byId.get(i.componentId)!;
          return { componentId: c.id, name: c.name, kind: c.kind, amountMinor: i.amountMinor };
        });
    }

    const [updatedApp] = await tx
      .update(staffApplications)
      .set({
        status: "HIRED",
        ownerDecision: "APPROVED",
        ownerDecidedByUserId: actor.id,
        ownerDecidedAt: new Date(),
        ownerDecisionNote: "",
        hiredStaffId: staff.id,
        offeredBasicMinor: resolvedSalaryPkg ? resolvedSalaryPkg.basicMinor : app.offeredBasicMinor,
        offeredAllowances: syncedOfferedAllowances,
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
      `Owner approved & hired ${app.fullName} (${app.applicationNo}) as ${staff.employeeCode}`,
      { staffId: staff.id, employeeCode: staff.employeeCode, salaryApplied: Boolean(resolvedSalaryPkg) }
    );

    return {
      submittedForApproval: false,
      application: updatedApp,
      staff,
      salaryApplied: Boolean(resolvedSalaryPkg),
    };
  },

  async rejectApplicationByOwner(
    tx: DbTransaction,
    tenantId: string,
    applicationId: string,
    reason: string,
    actor: AuthenticatedTenantActor
  ) {
    const [app] = await tx
      .select()
      .from(staffApplications)
      .where(and(eq(staffApplications.tenantId, tenantId), eq(staffApplications.id, applicationId)))
      .for("update")
      .limit(1);
    if (!app) throw new DomainError("APPLICATION_NOT_FOUND", 404, "Hiring application not found.");
    if (app.status === "HIRED") {
      throw new DomainError("ALREADY_HIRED", 409, "Cannot reject an already hired applicant.");
    }
    const cleanReason = reason.trim() || "Rejected by School Owner";
    const [updated] = await tx
      .update(staffApplications)
      .set({
        status: "REJECTED",
        ownerDecision: "REJECTED",
        ownerDecidedByUserId: actor.id,
        ownerDecidedAt: new Date(),
        ownerDecisionNote: cleanReason,
        updatedAt: new Date(),
      })
      .where(and(eq(staffApplications.tenantId, tenantId), eq(staffApplications.id, applicationId)))
      .returning();
    await audit(
      tx,
      actor,
      tenantId,
      "REJECT_HIRING_APPLICATION",
      applicationId,
      `Owner rejected hiring application ${app.applicationNo} (${app.fullName}): ${cleanReason}`
    );
    return { application: updated };
  },
};
