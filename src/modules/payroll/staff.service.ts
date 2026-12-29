import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import { accounts } from "@/db/schema/finance";
import {
  payrollRuns,
  salaryComponents,
  staffAdvances,
  staffApplications,
  staffAttendance,
  staffMembers,
  staffSalaryItems,
  payslips,
  type ApprovalStatus,
  type EmploymentType,
  type SalaryComponentKind,
  type SalaryPaymentMode,
  type StaffAttendanceStatus,
  type StaffCategory,
  type StaffEducationEntry,
  type StaffExperienceEntry,
  type StaffGender,
  type StaffLoginRole,
  type StaffShift,
  type StaffStatus,
} from "@/db/schema/payroll";
import { users } from "@/db/schema/tenant";
import { hasTenantPermission } from "@/core/auth/permissions";
import type { AuthenticatedTenantActor } from "@/core/auth/session";
import { appendTenantAuditLog } from "@/core/db/audit";
import { DomainError } from "@/core/db/http-errors";
import { nextEmployeeCodes } from "@/core/db/sequences";
import { assertStaffLoginQuota, assertStaffQuota } from "@/core/saas/entitlements";
import { SisService } from "@/modules/sis/sis.service";
import { schoolTodayIso } from "@/core/time";
import { AccountingService } from "@/modules/accounting/accounting.service";
import { daysInMonth } from "./payslip-calc";

export const PAYROLL_ACCOUNT_CODES = {
  cash: "1010",
  bank: "1020",
  advances: "1300",
  salariesPayable: "2010",
  withholdings: "2020",
  salaryExpense: "5010",
} as const;

/** Common allowances and withholdings in Pakistani schools; offered as a one-click start. */
export const COMMON_SALARY_COMPONENTS: Array<{ name: string; kind: SalaryComponentKind }> = [
  { name: "House Rent Allowance", kind: "EARNING" },
  { name: "Conveyance Allowance", kind: "EARNING" },
  { name: "Medical Allowance", kind: "EARNING" },
  { name: "Utility Allowance", kind: "EARNING" },
  { name: "Income Tax", kind: "DEDUCTION" },
  { name: "EOBI", kind: "DEDUCTION" },
  { name: "Provident Fund", kind: "DEDUCTION" },
];

export interface StaffSalaryPackageInput {
  basicMinor: number;
  paymentMode: SalaryPaymentMode;
  bankName?: string;
  bankAccount?: string;
  items?: Array<{ componentId: string; amountMinor: number }>;
}

export interface StaffInput {
  employeeCode?: string;
  fullName: string;
  fatherName?: string;
  gender?: StaffGender | null;
  dateOfBirth?: string | null;
  cnic?: string;
  phone?: string;
  email?: string;
  address?: string;
  photoUrl?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  staffCategory?: StaffCategory;
  employmentType?: EmploymentType;
  shift?: StaffShift;
  designation?: string;
  department?: string;
  highestQualification?: string;
  subjectsSpecialty?: string;
  experienceYears?: number;
  educationHistory?: StaffEducationEntry[];
  experienceHistory?: StaffExperienceEntry[];
  probationEndDate?: string | null;
  contractEndDate?: string | null;
  joinDate?: string | null;
  leaveDate?: string | null;
  status?: StaffStatus;
  requestedLoginRole?: StaffLoginRole | null;
  requestedUsername?: string;
  userId?: string | null;
  salaryPaymentMode?: SalaryPaymentMode;
  bankName?: string;
  bankAccount?: string;
  notes?: string;
  salaryPackage?: StaffSalaryPackageInput;
}

export interface ProvisionStaffLoginInput {
  username: string;
  email: string;
  role: StaffLoginRole;
  passwordHash: string;
}

export async function provisionAndLinkStaffLogin(
  tx: DbTransaction,
  tenantId: string,
  staffId: string,
  staffFullName: string,
  staffPhone: string,
  login: ProvisionStaffLoginInput,
  actor: AuthenticatedTenantActor
) {
  await assertStaffLoginQuota(tx, tenantId, 1);
  const normalizedUsername = login.username.trim().toLowerCase();
  const [dup] = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.username, normalizedUsername)))
    .limit(1);
  if (dup) {
    throw new DomainError(
      "USERNAME_TAKEN",
      409,
      `Username "${normalizedUsername}" already exists in this school.`
    );
  }
  const campusId = actor.campusId || (await SisService.getPrimaryCampusId(tx, tenantId));
  let createdUser: { id: string; username: string; role: string };
  try {
    const [u] = await tx
      .insert(users)
      .values({
        tenantId,
        campusId,
        username: normalizedUsername,
        email: login.email.trim().toLowerCase(),
        fullName: staffFullName,
        phone: staffPhone,
        passwordHash: login.passwordHash,
        role: login.role,
        isActive: true,
      })
      .returning({ id: users.id, username: users.username, role: users.role });
    createdUser = u;
  } catch (err) {
    const pg =
      (err as { code?: string; cause?: { code?: string } })?.code ??
      (err as { cause?: { code?: string } })?.cause?.code;
    if (pg === "23505") {
      throw new DomainError(
        "USERNAME_TAKEN",
        409,
        `Username "${normalizedUsername}" already exists in this school.`
      );
    }
    throw err;
  }

  await tx
    .update(staffMembers)
    .set({ userId: createdUser.id, updatedAt: new Date() })
    .where(and(eq(staffMembers.tenantId, tenantId), eq(staffMembers.id, staffId)));

  await appendTenantAuditLog(tx, {
    tenantId,
    actorUserId: actor.id,
    actorName: actor.fullName,
    actorRole: actor.role,
    module: "USERS",
    action: "PROVISION_STAFF_LOGIN",
    entityType: "User",
    entityId: createdUser.id,
    summary: `Owner approved and provisioned ${createdUser.role} login "${createdUser.username}" for ${staffFullName}.`,
  });
  return createdUser;
}

export function sanitizeEducationHistory(entries?: StaffEducationEntry[]): StaffEducationEntry[] {
  if (!entries?.length) return [];
  return entries
    .map((e) => ({
      degree: (e.degree ?? "").trim().slice(0, 100),
      institution: (e.institution ?? "").trim().slice(0, 140),
      fieldOfStudy: (e.fieldOfStudy ?? "").trim().slice(0, 100),
      year: (e.year ?? "").trim().slice(0, 20),
      grade: (e.grade ?? "").trim().slice(0, 40),
    }))
    .filter((e) => e.degree || e.institution)
    .slice(0, 12);
}

export function sanitizeExperienceHistory(entries?: StaffExperienceEntry[]): StaffExperienceEntry[] {
  if (!entries?.length) return [];
  return entries
    .map((e) => ({
      organization: (e.organization ?? "").trim().slice(0, 140),
      role: (e.role ?? "").trim().slice(0, 100),
      fromYear: (e.fromYear ?? "").trim().slice(0, 20),
      toYear: (e.toYear ?? "").trim().slice(0, 20),
      highlights: (e.highlights ?? "").trim().slice(0, 240),
    }))
    .filter((e) => e.organization || e.role)
    .slice(0, 12);
}

function normalizeExpYears(val?: number): string {
  if (val === undefined || val === null || !Number.isFinite(val)) return "0";
  const clamped = Math.max(0, Math.min(70, Math.round(val * 10) / 10));
  return clamped.toFixed(1);
}

function audit(
  tx: DbTransaction,
  actor: AuthenticatedTenantActor,
  action: string,
  entityType: string,
  entityId: string | null,
  summary: string,
  metadata?: Record<string, unknown>
) {
  return appendTenantAuditLog(tx, {
    tenantId: actor.tenantId,
    actorUserId: actor.id,
    actorName: actor.fullName,
    actorRole: actor.role,
    module: "PAYROLL",
    action,
    entityType,
    entityId,
    summary,
    metadata,
  });
}

export async function getPayrollAccountIds(tx: DbTransaction, tenantId: string) {
  const rows = await tx
    .select({ id: accounts.id, code: accounts.code })
    .from(accounts)
    .where(
      and(
        eq(accounts.tenantId, tenantId),
        eq(accounts.isActive, true),
        inArray(accounts.code, Object.values(PAYROLL_ACCOUNT_CODES))
      )
    );
  const byCode = new Map(rows.map((r) => [r.code, r.id]));
  const out = {} as Record<keyof typeof PAYROLL_ACCOUNT_CODES, string>;
  for (const [key, code] of Object.entries(PAYROLL_ACCOUNT_CODES)) {
    const id = byCode.get(code);
    if (!id) {
      throw new DomainError(
        "PAYROLL_ACCOUNT_MISSING",
        409,
        `The ledger account ${code} needed for payroll is missing or inactive. Re-activate it under Ledger.`
      );
    }
    out[key as keyof typeof PAYROLL_ACCOUNT_CODES] = id;
  }
  return out;
}

export async function assertStaff(tx: DbTransaction, tenantId: string, staffId: string) {
  const [row] = await tx
    .select()
    .from(staffMembers)
    .where(and(eq(staffMembers.tenantId, tenantId), eq(staffMembers.id, staffId)))
    .limit(1);
  if (!row) throw new DomainError("STAFF_NOT_FOUND", 404, "Staff member not found.");
  return row;
}

async function nextEmployeeCode(tx: DbTransaction, tenantId: string): Promise<string> {
  const [code] = await nextEmployeeCodes(tx, tenantId, 1);
  return code;
}

async function assertUserLinkable(
  tx: DbTransaction,
  tenantId: string,
  userId: string,
  exceptStaffId?: string
) {
  const [u] = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.id, userId)))
    .limit(1);
  if (!u) throw new DomainError("USER_NOT_FOUND", 404, "That login account was not found.");
  const [taken] = await tx
    .select({ id: staffMembers.id, fullName: staffMembers.fullName })
    .from(staffMembers)
    .where(and(eq(staffMembers.tenantId, tenantId), eq(staffMembers.userId, userId)))
    .limit(1);
  if (taken && taken.id !== exceptStaffId) {
    throw new DomainError(
      "USER_ALREADY_LINKED",
      409,
      `That login is already linked to ${taken.fullName}'s staff profile.`
    );
  }
}

function mapUniqueViolation(err: unknown): never {
  const pg =
    (err as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } })?.code
      ? (err as { code?: string; constraint?: string })
      : (err as { cause?: { code?: string; constraint?: string } })?.cause;
  if (pg?.code === "23505") {
    if (pg.constraint === "staff_members_tenant_user_uidx") {
      throw new DomainError("USER_ALREADY_LINKED", 409, "That login account is already linked to another staff profile.");
    }
    throw new DomainError("DUPLICATE_EMPLOYEE_CODE", 409, "Another staff member already uses that employee code.");
  }
  throw err;
}

export const StaffService = {
  // -------------------------------------------------------------- directory
  async listStaff(
    tx: DbTransaction,
    tenantId: string,
    opts: { includeSalary: boolean; includeLogins?: boolean; includePendingCounts?: boolean }
  ) {
    const rows = await tx
      .select({
        staff: staffMembers,
        loginUsername: users.username,
        loginRole: users.role,
        loginActive: users.isActive,
      })
      .from(staffMembers)
      .leftJoin(users, and(eq(users.id, staffMembers.userId), eq(users.tenantId, tenantId)))
      .where(eq(staffMembers.tenantId, tenantId))
      .orderBy(asc(staffMembers.status), asc(staffMembers.fullName));

    const loginUsers =
      opts.includeLogins !== false
        ? await tx
            .select({ id: users.id, fullName: users.fullName, username: users.username, role: users.role })
            .from(users)
            .where(and(eq(users.tenantId, tenantId), eq(users.isActive, true)))
            .orderBy(asc(users.fullName))
        : [];

    let itemsByStaff = new Map<string, Array<{ componentId: string; amountMinor: number }>>();
    let outstandingByStaff = new Map<string, number>();
    let components: Array<typeof salaryComponents.$inferSelect> = [];
    if (opts.includeSalary) {
      const items = await tx
        .select()
        .from(staffSalaryItems)
        .where(eq(staffSalaryItems.tenantId, tenantId));
      itemsByStaff = new Map();
      for (const it of items) {
        const list = itemsByStaff.get(it.staffId) ?? [];
        list.push({ componentId: it.componentId, amountMinor: it.amountMinor });
        itemsByStaff.set(it.staffId, list);
      }
      const adv = await tx
        .select({
          staffId: staffAdvances.staffId,
          outstanding: sql<number>`SUM(${staffAdvances.amountMinor} - ${staffAdvances.recoveredMinor})::bigint`,
        })
        .from(staffAdvances)
        .where(and(eq(staffAdvances.tenantId, tenantId), eq(staffAdvances.approvalStatus, "APPROVED")))
        .groupBy(staffAdvances.staffId);
      outstandingByStaff = new Map(adv.map((a) => [a.staffId, Number(a.outstanding)]));
      components = await tx
        .select()
        .from(salaryComponents)
        .where(eq(salaryComponents.tenantId, tenantId))
        .orderBy(desc(salaryComponents.kind), asc(salaryComponents.name)); // allowances first
    }

    const compKindMap = new Map(components.map((c) => [c.id, c.kind]));
    const staffList = rows.map(({ staff, loginUsername, loginRole, loginActive }) => {
      const base = {
        id: staff.id,
        employeeCode: staff.employeeCode,
        fullName: staff.fullName,
        fatherName: staff.fatherName,
        gender: staff.gender,
        dateOfBirth: staff.dateOfBirth,
        cnic: staff.cnic,
        phone: staff.phone,
        email: staff.email,
        address: staff.address,
        photoUrl: staff.photoUrl,
        emergencyContactName: staff.emergencyContactName,
        emergencyContactPhone: staff.emergencyContactPhone,
        staffCategory: staff.staffCategory,
        employmentType: staff.employmentType,
        shift: staff.shift,
        designation: staff.designation,
        department: staff.department,
        highestQualification: staff.highestQualification,
        subjectsSpecialty: staff.subjectsSpecialty,
        experienceYears: Number(staff.experienceYears ?? 0),
        educationHistory: Array.isArray(staff.educationHistory) ? staff.educationHistory : [],
        experienceHistory: Array.isArray(staff.experienceHistory) ? staff.experienceHistory : [],
        probationEndDate: staff.probationEndDate,
        contractEndDate: staff.contractEndDate,
        joinDate: staff.joinDate,
        leaveDate: staff.leaveDate,
        status: staff.status,
        approvalStatus: staff.approvalStatus,
        approvedAt: staff.approvedAt ? staff.approvedAt.toISOString() : null,
        rejectionReason: staff.rejectionReason,
        requestedLoginRole: staff.requestedLoginRole,
        requestedUsername: staff.requestedUsername,
        notes: staff.notes,
        userId: opts.includeLogins !== false ? staff.userId : null,
        hasLogin: Boolean(staff.userId),
        login: staff.userId ? { username: loginUsername, role: loginRole, isActive: loginActive } : null,
      };
      if (!opts.includeSalary) return { ...base, salary: null };
      return {
        ...base,
        salary: {
          basicMinor: staff.basicSalaryMinor,
          paymentMode: staff.salaryPaymentMode,
          bankName: staff.bankName,
          bankAccount: staff.bankAccount,
          items: itemsByStaff.get(staff.id) ?? [],
          advanceOutstandingMinor: outstandingByStaff.get(staff.id) ?? 0,
        },
      };
    });

    const deptMap = new Map<string, { name: string; count: number; teaching: number; admin: number; support: number }>();
    let activeCount = 0;
    let leftCount = 0;
    let pendingApprovalCount = 0;
    let teachingCount = 0;
    let adminCount = 0;
    let supportCount = 0;
    let probationCount = 0;
    let contractCount = 0;
    let monthlyPayrollMinor = 0;

    for (const s of staffList) {
      if (s.approvalStatus === "PENDING_APPROVAL") {
        pendingApprovalCount++;
      }
      if (s.status === "ACTIVE" && s.approvalStatus === "APPROVED") {
        activeCount++;
        if (s.staffCategory === "TEACHING") teachingCount++;
        else if (s.staffCategory === "ADMIN") adminCount++;
        else supportCount++;
        if (s.employmentType === "PROBATION") probationCount++;
        if (s.employmentType === "CONTRACT") contractCount++;
        const deptName = s.department.trim() || "Unassigned";
        const cur = deptMap.get(deptName) ?? { name: deptName, count: 0, teaching: 0, admin: 0, support: 0 };
        cur.count++;
        if (s.staffCategory === "TEACHING") cur.teaching++;
        else if (s.staffCategory === "ADMIN") cur.admin++;
        else cur.support++;
        deptMap.set(deptName, cur);

        if (opts.includeSalary && s.salary) {
          const earnings = s.salary.items
            .filter((i) => compKindMap.get(i.componentId) === "EARNING")
            .reduce((sum, i) => sum + i.amountMinor, 0);
          monthlyPayrollMinor += s.salary.basicMinor + earnings;
        }
      } else if (s.status === "LEFT") {
        leftCount++;
      }
    }

    let pendingHiring = 0;
    let pendingPayroll = 0;
    let pendingAdvances = 0;
    if (opts.includePendingCounts) {
      const countsRes = await tx.execute<{ hiring: number; payroll: number; advances: number }>(sql`
        SELECT
          (SELECT COUNT(*)::int FROM staff_applications WHERE tenant_id = ${tenantId} AND status = 'PENDING_APPROVAL') AS hiring,
          ${opts.includeSalary ? sql`(SELECT COUNT(*)::int FROM payroll_runs WHERE tenant_id = ${tenantId} AND status = 'PENDING_APPROVAL')` : sql`0`} AS payroll,
          ${opts.includeSalary ? sql`(SELECT COUNT(*)::int FROM staff_advances WHERE tenant_id = ${tenantId} AND approval_status = 'PENDING_APPROVAL')` : sql`0`} AS advances
      `);
      pendingHiring = Number(countsRes.rows[0]?.hiring ?? 0);
      pendingPayroll = Number(countsRes.rows[0]?.payroll ?? 0);
      pendingAdvances = Number(countsRes.rows[0]?.advances ?? 0);
    }

    return {
      staff: staffList,
      hrSummary: {
        total: staffList.length,
        active: activeCount,
        left: leftCount,
        pendingApproval: pendingApprovalCount,
        teaching: teachingCount,
        admin: adminCount,
        support: supportCount,
        probation: probationCount,
        contract: contractCount,
        departments: [...deptMap.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
        monthlyPayrollMinor: opts.includeSalary ? monthlyPayrollMinor : null,
      },
      pendingCounts: {
        staff: pendingApprovalCount,
        hiring: pendingHiring,
        payroll: pendingPayroll,
        advances: pendingAdvances,
      },
      loginUsers,
      components,
      commonComponents: COMMON_SALARY_COMPONENTS,
    };
  },

  async createStaff(
    tx: DbTransaction,
    tenantId: string,
    input: StaffInput,
    actor: AuthenticatedTenantActor,
    opts?: { canSetSalary?: boolean; createLogin?: ProvisionStaffLoginInput }
  ) {
    const isOwnerApprover = hasTenantPermission(actor.role, "hr:approve");
    const approvalStatus: ApprovalStatus = isOwnerApprover ? "APPROVED" : "PENDING_APPROVAL";
    if ((input.status ?? "ACTIVE") === "ACTIVE" && approvalStatus === "APPROVED") {
      await assertStaffQuota(tx, tenantId, 1);
    }
    if (input.userId !== undefined && input.userId !== null) {
      if (!hasTenantPermission(actor.role, "users:manage")) {
        throw new DomainError(
          "FORBIDDEN_LOGIN_LINK",
          403,
          "Only the School Owner can link login accounts to staff profiles."
        );
      }
      await assertUserLinkable(tx, tenantId, input.userId);
    }
    const employeeCode = input.employeeCode?.trim() || (await nextEmployeeCode(tx, tenantId));
    try {
      const [row] = await tx
        .insert(staffMembers)
        .values({
          tenantId,
          campusId: actor.campusId ?? null,
          employeeCode,
          fullName: input.fullName.trim(),
          fatherName: input.fatherName?.trim() ?? "",
          gender: input.gender ?? null,
          dateOfBirth: input.dateOfBirth || null,
          cnic: input.cnic?.trim() ?? "",
          phone: input.phone?.trim() ?? "",
          email: input.email?.trim() ?? "",
          address: input.address?.trim() ?? "",
          photoUrl: input.photoUrl?.trim() ?? "",
          emergencyContactName: input.emergencyContactName?.trim() ?? "",
          emergencyContactPhone: input.emergencyContactPhone?.trim() ?? "",
          staffCategory: input.staffCategory ?? "TEACHING",
          employmentType: input.employmentType ?? "FULL_TIME",
          shift: input.shift ?? "MORNING",
          designation: input.designation?.trim() ?? "",
          department: input.department?.trim() ?? "",
          highestQualification: input.highestQualification?.trim() ?? "",
          subjectsSpecialty: input.subjectsSpecialty?.trim() ?? "",
          experienceYears: normalizeExpYears(input.experienceYears),
          educationHistory: sanitizeEducationHistory(input.educationHistory),
          experienceHistory: sanitizeExperienceHistory(input.experienceHistory),
          probationEndDate: input.probationEndDate || null,
          contractEndDate: input.contractEndDate || null,
          joinDate: input.joinDate || null,
          leaveDate: input.leaveDate || null,
          status: input.status ?? "ACTIVE",
          approvalStatus,
          approvedByUserId: isOwnerApprover ? actor.id : null,
          approvedAt: isOwnerApprover ? new Date() : null,
          requestedLoginRole: input.requestedLoginRole ?? null,
          requestedUsername: input.requestedUsername?.trim().toLowerCase() ?? "",
          userId: input.userId || null,
          notes: input.notes?.trim() ?? "",
        })
        .returning();

      if (input.salaryPackage) {
        if (!opts?.canSetSalary) {
          throw new DomainError(
            "PAYROLL_PERMISSION_REQUIRED",
            403,
            "You need payroll management permission to configure a salary package."
          );
        }
        await StaffService.setSalary(
          tx,
          tenantId,
          row.id,
          {
            basicMinor: input.salaryPackage.basicMinor,
            paymentMode: input.salaryPackage.paymentMode,
            bankName: input.salaryPackage.bankName ?? "",
            bankAccount: input.salaryPackage.bankAccount ?? "",
            items: input.salaryPackage.items ?? [],
          },
          actor
        );
      }

      if (isOwnerApprover && opts?.createLogin) {
        await provisionAndLinkStaffLogin(
          tx,
          tenantId,
          row.id,
          row.fullName,
          row.phone,
          opts.createLogin,
          actor
        );
      }

      await audit(
        tx,
        actor,
        isOwnerApprover ? "CREATE_STAFF" : "SUBMIT_STAFF_FOR_APPROVAL",
        "StaffMember",
        row.id,
        isOwnerApprover
          ? `Added staff member ${row.fullName} (${row.employeeCode})`
          : `Submitted staff member ${row.fullName} (${row.employeeCode}) for Owner approval`
      );
      return row;
    } catch (err) {
      mapUniqueViolation(err);
    }
  },

  async decideStaffApproval(
    tx: DbTransaction,
    tenantId: string,
    staffId: string,
    input: {
      decision: "APPROVE" | "REJECT";
      reason?: string;
      createLogin?: ProvisionStaffLoginInput;
    },
    actor: AuthenticatedTenantActor
  ) {
    const lockRes = await tx.execute<{ id: string }>(sql`
      SELECT id FROM staff_members
      WHERE tenant_id = ${tenantId} AND id = ${staffId}
      FOR UPDATE
    `);
    if (!lockRes.rows.length) throw new DomainError("STAFF_NOT_FOUND", 404, "Staff member not found.");
    const staff = await assertStaff(tx, tenantId, staffId);

    if (input.decision === "APPROVE") {
      const wasApproved = staff.approvalStatus === "APPROVED";
      if (!wasApproved && staff.status === "ACTIVE") {
        await assertStaffQuota(tx, tenantId, 1);
      }
      const [row] = wasApproved
        ? [staff]
        : await tx
            .update(staffMembers)
            .set({
              approvalStatus: "APPROVED",
              approvedByUserId: actor.id,
              approvedAt: new Date(),
              rejectionReason: "",
              updatedAt: new Date(),
            })
            .where(and(eq(staffMembers.tenantId, tenantId), eq(staffMembers.id, staffId)))
            .returning();

      let provisionedLogin: { id: string; username: string; role: string } | null = null;
      if (input.createLogin) {
        if (staff.userId) {
          throw new DomainError("STAFF_ALREADY_HAS_LOGIN", 409, "This staff profile is already linked to a login account.");
        }
        provisionedLogin = await provisionAndLinkStaffLogin(
          tx,
          tenantId,
          staff.id,
          staff.fullName,
          staff.phone,
          input.createLogin,
          actor
        );
      }
      if (!wasApproved) {
        await audit(
          tx,
          actor,
          "APPROVE_STAFF",
          "StaffMember",
          staffId,
          `Owner approved staff profile ${row.fullName} (${row.employeeCode})`
        );
      }
      return { staff: row, provisionedLogin };
    }

    if (staff.approvalStatus !== "PENDING_APPROVAL") {
      throw new DomainError(
        "INVALID_APPROVAL_STATE",
        409,
        "Only staff profiles pending Owner approval can be rejected."
      );
    }

    const reason = input.reason?.trim() || "Rejected by School Owner";
    const [row] = await tx
      .update(staffMembers)
      .set({
        approvalStatus: "REJECTED",
        approvedByUserId: actor.id,
        approvedAt: new Date(),
        rejectionReason: reason,
        updatedAt: new Date(),
      })
      .where(and(eq(staffMembers.tenantId, tenantId), eq(staffMembers.id, staffId)))
      .returning();

    await audit(
      tx,
      actor,
      "REJECT_STAFF",
      "StaffMember",
      staffId,
      `Owner rejected staff profile ${row.fullName} (${row.employeeCode}): ${reason}`
    );
    return { staff: row, provisionedLogin: null };
  },

  async updateStaff(
    tx: DbTransaction,
    tenantId: string,
    staffId: string,
    input: Partial<StaffInput>,
    actor: AuthenticatedTenantActor
  ) {
    const existing = await assertStaff(tx, tenantId, staffId);
    const isOwnerApprover = hasTenantPermission(actor.role, "hr:approve");
    const canManageLogins = hasTenantPermission(actor.role, "users:manage");

    if (input.userId !== undefined && input.userId !== existing.userId) {
      if (!canManageLogins) {
        throw new DomainError(
          "FORBIDDEN_LOGIN_LINK",
          403,
          "Only the School Owner can link or unlink login accounts."
        );
      }
      if (input.userId) await assertUserLinkable(tx, tenantId, input.userId, staffId);
    }

    if (!isOwnerApprover) {
      if (existing.approvalStatus === "REJECTED") {
        throw new DomainError(
          "OWNER_REVIEW_LOCKED",
          403,
          "Rejected staff profiles cannot be edited by HR. Delete and submit a new request or ask the School Owner."
        );
      }
      if (existing.approvalStatus === "APPROVED") {
        const restrictedChanged =
          (input.status !== undefined && input.status !== existing.status) ||
          (input.leaveDate !== undefined && (input.leaveDate || null) !== existing.leaveDate) ||
          (input.employeeCode !== undefined && input.employeeCode.trim() !== existing.employeeCode);
        if (restrictedChanged) {
          throw new DomainError(
            "OWNER_APPROVAL_REQUIRED",
            403,
            "Only the School Owner can change employment status, leave date, or employee code for approved staff."
          );
        }
      }
    }

    if (
      existing.approvalStatus === "APPROVED" &&
      input.status === "ACTIVE" &&
      existing.status !== "ACTIVE"
    ) {
      await assertStaffQuota(tx, tenantId, 1);
    }
    const patch: Partial<typeof staffMembers.$inferInsert> = { updatedAt: new Date() };
    const textFields = [
      "employeeCode",
      "fullName",
      "fatherName",
      "cnic",
      "phone",
      "email",
      "address",
      "photoUrl",
      "emergencyContactName",
      "emergencyContactPhone",
      "designation",
      "department",
      "highestQualification",
      "subjectsSpecialty",
      "notes",
    ] as const;
    for (const f of textFields) {
      if (input[f] !== undefined) (patch as Record<string, unknown>)[f] = (input[f] ?? "").trim();
    }
    if (patch.employeeCode === "") delete patch.employeeCode;
    if (input.gender !== undefined) patch.gender = input.gender || null;
    if (input.dateOfBirth !== undefined) patch.dateOfBirth = input.dateOfBirth || null;
    if (input.staffCategory !== undefined) patch.staffCategory = input.staffCategory;
    if (input.employmentType !== undefined) patch.employmentType = input.employmentType;
    if (input.shift !== undefined) patch.shift = input.shift;
    if (input.experienceYears !== undefined) patch.experienceYears = normalizeExpYears(input.experienceYears);
    if (input.educationHistory !== undefined) patch.educationHistory = sanitizeEducationHistory(input.educationHistory);
    if (input.experienceHistory !== undefined) patch.experienceHistory = sanitizeExperienceHistory(input.experienceHistory);
    if (input.probationEndDate !== undefined) patch.probationEndDate = input.probationEndDate || null;
    if (input.contractEndDate !== undefined) patch.contractEndDate = input.contractEndDate || null;
    if (input.requestedLoginRole !== undefined) patch.requestedLoginRole = input.requestedLoginRole || null;
    if (input.requestedUsername !== undefined) patch.requestedUsername = input.requestedUsername.trim().toLowerCase();
    if (input.joinDate !== undefined) patch.joinDate = input.joinDate || null;
    if (input.leaveDate !== undefined) patch.leaveDate = input.leaveDate || null;
    if (input.status !== undefined) patch.status = input.status;
    if (canManageLogins && input.userId !== undefined) patch.userId = input.userId || null;
    if (patch.status === "LEFT" && !patch.leaveDate && !existing.leaveDate) {
      patch.leaveDate = schoolTodayIso();
    }
    try {
      const [row] = await tx
        .update(staffMembers)
        .set(patch)
        .where(and(eq(staffMembers.tenantId, tenantId), eq(staffMembers.id, staffId)))
        .returning();
      await audit(tx, actor, "UPDATE_STAFF", "StaffMember", staffId, `Updated staff member ${row.fullName}`);
      return row;
    } catch (err) {
      mapUniqueViolation(err);
    }
  },

  /** Deletes a profile that has no payroll history; otherwise asks to mark it as left. */
  async deleteStaff(tx: DbTransaction, tenantId: string, staffId: string, actor: AuthenticatedTenantActor) {
    const lock = await tx.execute<{ id: string }>(sql`
      SELECT id FROM staff_members WHERE tenant_id = ${tenantId} AND id = ${staffId} FOR UPDATE
    `);
    if (!lock.rows.length) throw new DomainError("STAFF_NOT_FOUND", 404, "Staff member not found.");
    const staff = await assertStaff(tx, tenantId, staffId);
    if (staff.approvalStatus === "APPROVED" && !hasTenantPermission(actor.role, "hr:approve")) {
      throw new DomainError(
        "OWNER_APPROVAL_REQUIRED",
        403,
        "Only the School Owner can delete an approved staff profile."
      );
    }
    const [slip] = await tx
      .select({ id: payslips.id })
      .from(payslips)
      .where(and(eq(payslips.tenantId, tenantId), eq(payslips.staffId, staffId)))
      .limit(1);
    const [adv] = await tx
      .select({ id: staffAdvances.id })
      .from(staffAdvances)
      .where(and(eq(staffAdvances.tenantId, tenantId), eq(staffAdvances.staffId, staffId)))
      .limit(1);
    if (slip || adv) {
      throw new DomainError(
        "STAFF_HAS_HISTORY",
        409,
        `${staff.fullName} has payroll history, so the profile can't be deleted. Set the status to "Left" instead.`
      );
    }
    await tx.delete(staffMembers).where(and(eq(staffMembers.tenantId, tenantId), eq(staffMembers.id, staffId)));
    await audit(tx, actor, "DELETE_STAFF", "StaffMember", staffId, `Deleted staff member ${staff.fullName}`);
    return { deleted: true };
  },

  /** Creates a staff profile for every active login that doesn't have one yet. */
  async importFromLogins(tx: DbTransaction, tenantId: string, actor: AuthenticatedTenantActor) {
    const candidates = await tx
      .select({ id: users.id, fullName: users.fullName, email: users.email, phone: users.phone, role: users.role })
      .from(users)
      .leftJoin(staffMembers, and(eq(staffMembers.userId, users.id), eq(staffMembers.tenantId, tenantId)))
      .where(and(eq(users.tenantId, tenantId), eq(users.isActive, true), isNull(staffMembers.id)))
      .orderBy(asc(users.createdAt));
    const toCreate = candidates.filter((u) => u.role !== "PARENT");
    if (toCreate.length > 0) {
      await assertStaffQuota(tx, tenantId, toCreate.length);
    }
    const designationFor: Record<string, string> = {
      TENANT_OWNER: "Director",
      HR: "HR Manager",
      PRINCIPAL: "Principal",
      ACCOUNTANT: "Accountant",
      TEACHER: "Teacher",
    };
    const codes = toCreate.length > 0 ? await nextEmployeeCodes(tx, tenantId, toCreate.length) : [];
    if (toCreate.length > 0) {
      await tx.insert(staffMembers).values(
        toCreate.map((u, idx) => ({
          tenantId,
          campusId: actor.campusId ?? null,
          employeeCode: codes[idx],
          fullName: u.fullName,
          email: u.email,
          phone: u.phone,
          staffCategory: u.role === "TEACHER" ? ("TEACHING" as const) : ("ADMIN" as const),
          designation: designationFor[u.role] ?? "",
          department: u.role === "TEACHER" ? "Academics" : u.role === "ACCOUNTANT" ? "Accounts" : "Administration",
          userId: u.id,
        }))
      );
    }
    const created = toCreate.length;
    if (created) {
      await audit(tx, actor, "IMPORT_STAFF", "StaffMember", null, `Created ${created} staff profile(s) from login accounts`);
    }
    return { created };
  },

  // --------------------------------------------------------- salary structure
  async createComponents(
    tx: DbTransaction,
    tenantId: string,
    list: Array<{ name: string; kind: SalaryComponentKind }>,
    actor: AuthenticatedTenantActor
  ) {
    const seen = new Set<string>();
    const values = [];
    for (const c of list) {
      const name = c.name.trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      values.push({ tenantId, name, kind: c.kind });
    }
    if (!values.length) return { created: 0 };
    const rows = await tx
      .insert(salaryComponents)
      .values(values)
      .onConflictDoNothing()
      .returning({ id: salaryComponents.id });
    await audit(tx, actor, "CREATE_SALARY_COMPONENTS", "SalaryComponent", null, `Added ${rows.length} salary head(s)`);
    return { created: rows.length };
  },

  async deleteComponent(tx: DbTransaction, tenantId: string, componentId: string, actor: AuthenticatedTenantActor) {
    const [comp] = await tx
      .select()
      .from(salaryComponents)
      .where(and(eq(salaryComponents.tenantId, tenantId), eq(salaryComponents.id, componentId)))
      .limit(1);
    if (!comp) throw new DomainError("COMPONENT_NOT_FOUND", 404, "Salary head not found.");
    const [used] = await tx
      .select({ id: staffSalaryItems.id })
      .from(staffSalaryItems)
      .where(and(eq(staffSalaryItems.tenantId, tenantId), eq(staffSalaryItems.componentId, componentId)))
      .limit(1);
    if (used) {
      throw new DomainError(
        "COMPONENT_IN_USE",
        409,
        `"${comp.name}" is part of at least one staff member's salary. Remove it from their salaries first.`
      );
    }
    await tx
      .delete(salaryComponents)
      .where(and(eq(salaryComponents.tenantId, tenantId), eq(salaryComponents.id, componentId)));
    await audit(tx, actor, "DELETE_SALARY_COMPONENT", "SalaryComponent", componentId, `Deleted salary head ${comp.name}`);
    return { deleted: true };
  },

  async setSalary(
    tx: DbTransaction,
    tenantId: string,
    staffId: string,
    input: {
      basicMinor: number;
      paymentMode: SalaryPaymentMode;
      bankName: string;
      bankAccount: string;
      items: Array<{ componentId: string; amountMinor: number }>;
    },
    actor: AuthenticatedTenantActor
  ) {
    const lock = await tx.execute<{ id: string }>(sql`
      SELECT id FROM staff_members WHERE tenant_id = ${tenantId} AND id = ${staffId} FOR UPDATE
    `);
    if (!lock.rows.length) throw new DomainError("STAFF_NOT_FOUND", 404, "Staff member not found.");
    const staff = await assertStaff(tx, tenantId, staffId);
    if (staff.approvalStatus === "REJECTED") {
      throw new DomainError(
        "STAFF_REJECTED",
        409,
        "Salary cannot be edited for a rejected staff profile."
      );
    }
    const items = input.items.filter((i) => i.amountMinor > 0);
    const ids = [...new Set(items.map((i) => i.componentId))];
    if (ids.length !== items.length) {
      throw new DomainError("DUPLICATE_COMPONENT", 400, "Each salary head can only appear once.");
    }
    if (ids.length) {
      const owned = await tx
        .select({ id: salaryComponents.id })
        .from(salaryComponents)
        .where(and(eq(salaryComponents.tenantId, tenantId), inArray(salaryComponents.id, ids)));
      if (owned.length !== ids.length) {
        throw new DomainError("COMPONENT_NOT_FOUND", 404, "One of the salary heads was not found.");
      }
    }
    await tx
      .update(staffMembers)
      .set({
        basicSalaryMinor: input.basicMinor,
        salaryPaymentMode: input.paymentMode,
        bankName: input.bankName.trim(),
        bankAccount: input.bankAccount.trim(),
        updatedAt: new Date(),
      })
      .where(and(eq(staffMembers.tenantId, tenantId), eq(staffMembers.id, staffId)));
    await tx
      .delete(staffSalaryItems)
      .where(and(eq(staffSalaryItems.tenantId, tenantId), eq(staffSalaryItems.staffId, staffId)));
    if (items.length) {
      await tx.insert(staffSalaryItems).values(
        items.map((i) => ({ tenantId, staffId, componentId: i.componentId, amountMinor: i.amountMinor }))
      );
    }
    await audit(tx, actor, "SET_SALARY", "StaffMember", staffId, `Updated salary for ${staff.fullName}`, {
      basicMinor: input.basicMinor,
      items,
    });
    return { saved: true };
  },

  // ---------------------------------------------------------------- attendance
  async getAttendanceDay(tx: DbTransaction, tenantId: string, date: string) {
    const staff = await tx
      .select({
        id: staffMembers.id,
        employeeCode: staffMembers.employeeCode,
        fullName: staffMembers.fullName,
        designation: staffMembers.designation,
        department: staffMembers.department,
        staffCategory: staffMembers.staffCategory,
        employmentType: staffMembers.employmentType,
        shift: staffMembers.shift,
        phone: staffMembers.phone,
      })
      .from(staffMembers)
      .where(
        and(
          eq(staffMembers.tenantId, tenantId),
          eq(staffMembers.approvalStatus, "APPROVED"),
          sql`(${staffMembers.status} = 'ACTIVE' OR ${staffMembers.leaveDate} >= ${date})`,
          sql`(${staffMembers.joinDate} IS NULL OR ${staffMembers.joinDate} <= ${date})`
        )
      )
      .orderBy(asc(staffMembers.staffCategory), asc(staffMembers.fullName));
    const marks = await tx
      .select()
      .from(staffAttendance)
      .where(and(eq(staffAttendance.tenantId, tenantId), eq(staffAttendance.attendanceDate, date)));
    const byStaff = new Map(marks.map((m) => [m.staffId, m]));
    return {
      date,
      rows: staff.map((s) => ({
        ...s,
        status: byStaff.get(s.id)?.status ?? null,
        remarks: byStaff.get(s.id)?.remarks ?? "",
      })),
    };
  },

  async saveAttendance(
    tx: DbTransaction,
    tenantId: string,
    date: string,
    entries: Array<{ staffId: string; status: StaffAttendanceStatus | null; remarks?: string }>,
    actor: AuthenticatedTenantActor
  ) {
    if (date > schoolTodayIso()) {
      throw new DomainError("FUTURE_DATE", 400, "Attendance can't be marked for a future date.");
    }
    const deduped = [...new Map(entries.map((e) => [e.staffId, e])).values()];
    const ids = deduped.map((e) => e.staffId);
    if (ids.length) {
      const owned = await tx
        .select({ id: staffMembers.id })
        .from(staffMembers)
        .where(
          and(
            eq(staffMembers.tenantId, tenantId),
            eq(staffMembers.approvalStatus, "APPROVED"),
            inArray(staffMembers.id, ids)
          )
        );
      if (owned.length !== ids.length) {
        throw new DomainError(
          "STAFF_NOT_FOUND",
          404,
          "One or more staff members were not found or are not yet approved."
        );
      }
    }
    await assertPeriodNotFinalized(tx, tenantId, date.slice(0, 7));

    const toClearIds = deduped.filter((e) => !e.status).map((e) => e.staffId);
    const toSave = deduped.filter((e): e is { staffId: string; status: StaffAttendanceStatus; remarks?: string } => Boolean(e.status));

    let cleared = 0;
    if (toClearIds.length > 0) {
      const res = await tx
        .delete(staffAttendance)
        .where(
          and(
            eq(staffAttendance.tenantId, tenantId),
            eq(staffAttendance.attendanceDate, date),
            inArray(staffAttendance.staffId, toClearIds)
          )
        )
        .returning({ id: staffAttendance.id });
      cleared = res.length;
    }

    if (toSave.length > 0) {
      const now = new Date();
      await tx
        .insert(staffAttendance)
        .values(
          toSave.map((e) => ({
            tenantId,
            staffId: e.staffId,
            attendanceDate: date,
            status: e.status,
            remarks: e.remarks?.trim() ?? "",
            markedByUserId: actor.id,
          }))
        )
        .onConflictDoUpdate({
          target: [staffAttendance.tenantId, staffAttendance.staffId, staffAttendance.attendanceDate],
          set: {
            status: sql`excluded.status`,
            remarks: sql`excluded.remarks`,
            markedByUserId: actor.id,
            updatedAt: now,
          },
        });
    }

    const saved = toSave.length;
    await audit(tx, actor, "MARK_STAFF_ATTENDANCE", "StaffAttendance", null, `Marked staff attendance for ${date} (${saved} saved)`);
    return { saved, cleared };
  },

  async getAttendanceMonth(tx: DbTransaction, tenantId: string, periodKey: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodKey)) {
      throw new DomainError("INVALID_PERIOD", 400, "Choose a valid month (YYYY-MM).");
    }
    const from = `${periodKey}-01`;
    const to = `${periodKey}-${String(daysInMonth(periodKey)).padStart(2, "0")}`;
    const rows = await tx
      .select({
        staffId: staffAttendance.staffId,
        date: staffAttendance.attendanceDate,
        status: staffAttendance.status,
      })
      .from(staffAttendance)
      .where(
        and(
          eq(staffAttendance.tenantId, tenantId),
          gte(staffAttendance.attendanceDate, from),
          lte(staffAttendance.attendanceDate, to)
        )
      );
    return rows;
  },

  async getAttendanceMonthSummary(tx: DbTransaction, tenantId: string, periodKey: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodKey)) {
      throw new DomainError("INVALID_PERIOD", 400, "Choose a valid month (YYYY-MM).");
    }
    const totalDays = daysInMonth(periodKey);
    const from = `${periodKey}-01`;
    const to = `${periodKey}-${String(totalDays).padStart(2, "0")}`;

    const staff = await tx
      .select({
        id: staffMembers.id,
        employeeCode: staffMembers.employeeCode,
        fullName: staffMembers.fullName,
        designation: staffMembers.designation,
        department: staffMembers.department,
        staffCategory: staffMembers.staffCategory,
        employmentType: staffMembers.employmentType,
        phone: staffMembers.phone,
      })
      .from(staffMembers)
      .where(
        and(
          eq(staffMembers.tenantId, tenantId),
          eq(staffMembers.approvalStatus, "APPROVED"),
          sql`(${staffMembers.status} = 'ACTIVE' OR ${staffMembers.leaveDate} >= ${from})`,
          sql`(${staffMembers.joinDate} IS NULL OR ${staffMembers.joinDate} <= ${to})`
        )
      )
      .orderBy(asc(staffMembers.staffCategory), asc(staffMembers.fullName));

    const marks = await tx
      .select({
        staffId: staffAttendance.staffId,
        date: staffAttendance.attendanceDate,
        status: staffAttendance.status,
      })
      .from(staffAttendance)
      .where(
        and(
          eq(staffAttendance.tenantId, tenantId),
          gte(staffAttendance.attendanceDate, from),
          lte(staffAttendance.attendanceDate, to)
        )
      );

    const distinctDays = new Set(marks.map((m) => m.date));
    const countsByStaff = new Map<
      string,
      { present: number; late: number; halfDay: number; leave: number; absent: number }
    >();
    for (const m of marks) {
      const c = countsByStaff.get(m.staffId) ?? { present: 0, late: 0, halfDay: 0, leave: 0, absent: 0 };
      if (m.status === "PRESENT") c.present++;
      else if (m.status === "LATE") c.late++;
      else if (m.status === "HALF_DAY") c.halfDay++;
      else if (m.status === "LEAVE") c.leave++;
      else if (m.status === "ABSENT") c.absent++;
      countsByStaff.set(m.staffId, c);
    }

    const rows = staff.map((s) => {
      const c = countsByStaff.get(s.id) ?? { present: 0, late: 0, halfDay: 0, leave: 0, absent: 0 };
      const marked = c.present + c.late + c.halfDay + c.leave + c.absent;
      const effectivePresent = c.present + c.late + c.halfDay * 0.5;
      const ratePercent = marked > 0 ? Math.round((effectivePresent / marked) * 100) : null;
      return {
        ...s,
        ...c,
        markedDays: marked,
        unpaidDays: Number((c.absent + c.halfDay * 0.5).toFixed(1)),
        ratePercent,
      };
    });

    return {
      month: periodKey,
      fromDate: from,
      toDate: to,
      daysInMonth: totalDays,
      workingDaysMarked: distinctDays.size,
      rows,
    };
  },

  // ------------------------------------------------------------------ advances
  async listAdvances(tx: DbTransaction, tenantId: string) {
    const rows = await tx
      .select({ advance: staffAdvances, staffName: staffMembers.fullName, employeeCode: staffMembers.employeeCode })
      .from(staffAdvances)
      .innerJoin(staffMembers, eq(staffMembers.id, staffAdvances.staffId))
      .where(eq(staffAdvances.tenantId, tenantId))
      .orderBy(desc(staffAdvances.issuedOn), desc(staffAdvances.createdAt));
    return rows.map(({ advance, staffName, employeeCode }) => ({
      ...advance,
      staffName,
      employeeCode,
      outstandingMinor: advance.amountMinor - advance.recoveredMinor,
    }));
  },

  async issueAdvance(
    tx: DbTransaction,
    tenantId: string,
    input: {
      staffId: string;
      amountMinor: number;
      monthlyInstallmentMinor: number;
      issuedOn: string;
      paymentMode: SalaryPaymentMode;
      notes?: string;
    },
    actor: AuthenticatedTenantActor
  ) {
    const staff = await assertStaff(tx, tenantId, input.staffId);
    if (staff.status !== "ACTIVE" || staff.approvalStatus !== "APPROVED") {
      throw new DomainError("STAFF_NOT_ACTIVE", 409, `${staff.fullName} must be an active approved staff member to receive an advance.`);
    }
    if (input.monthlyInstallmentMinor > input.amountMinor) {
      throw new DomainError("INSTALLMENT_TOO_LARGE", 400, "The monthly instalment can't be more than the advance.");
    }
    const isOwnerApprover = hasTenantPermission(actor.role, "hr:approve");
    const [row] = await tx
      .insert(staffAdvances)
      .values({
        tenantId,
        staffId: staff.id,
        issuedOn: input.issuedOn,
        amountMinor: input.amountMinor,
        monthlyInstallmentMinor: input.monthlyInstallmentMinor,
        paymentMode: input.paymentMode,
        notes: input.notes?.trim() ?? "",
        approvalStatus: isOwnerApprover ? "APPROVED" : "PENDING_APPROVAL",
        approvedByUserId: isOwnerApprover ? actor.id : null,
        approvedAt: isOwnerApprover ? new Date() : null,
        issuedByUserId: actor.id,
      })
      .returning();

    if (!isOwnerApprover) {
      await audit(tx, actor, "REQUEST_ADVANCE", "StaffAdvance", row.id, `Requested salary advance for ${staff.fullName} (awaiting Owner approval)`, {
        amountMinor: input.amountMinor,
      });
      return { ...row, journalEntryId: null, voucherNo: null };
    }

    if (staff.status !== "ACTIVE" || staff.approvalStatus !== "APPROVED") {
      throw new DomainError(
        "STAFF_NOT_ACTIVE",
        409,
        `${staff.fullName} is no longer an active approved staff member, so this advance cannot be approved.`
      );
    }

    const acct = await getPayrollAccountIds(tx, tenantId);
    const entry = await AccountingService.postJournalEntry(
      tx,
      {
        tenantId,
        entryDate: input.issuedOn,
        description: `Salary advance to ${staff.fullName} (${staff.employeeCode})`,
        sourceType: "STAFF_ADVANCE",
        sourceId: row.id,
        lines: [
          { accountId: acct.advances, debitMinor: input.amountMinor, creditMinor: 0, memo: staff.fullName },
          {
            accountId: input.paymentMode === "CASH" ? acct.cash : acct.bank,
            debitMinor: 0,
            creditMinor: input.amountMinor,
            memo: `Advance paid by ${input.paymentMode === "CASH" ? "cash" : "bank"}`,
          },
        ],
      },
      actor
    );
    await tx
      .update(staffAdvances)
      .set({ journalEntryId: entry.id })
      .where(and(eq(staffAdvances.tenantId, tenantId), eq(staffAdvances.id, row.id)));
    await audit(tx, actor, "ISSUE_ADVANCE", "StaffAdvance", row.id, `Issued advance to ${staff.fullName}`, {
      amountMinor: input.amountMinor,
    });
    return { ...row, journalEntryId: entry.id, voucherNo: entry.voucherNo };
  },

  async decideAdvance(
    tx: DbTransaction,
    tenantId: string,
    advanceId: string,
    input: { decision: "APPROVE" | "REJECT"; reason?: string },
    actor: AuthenticatedTenantActor
  ) {
    const [adv] = await tx
      .select()
      .from(staffAdvances)
      .where(and(eq(staffAdvances.tenantId, tenantId), eq(staffAdvances.id, advanceId)))
      .for("update")
      .limit(1);
    if (!adv) throw new DomainError("ADVANCE_NOT_FOUND", 404, "Staff advance not found.");
    if (adv.approvalStatus !== "PENDING_APPROVAL") {
      throw new DomainError("ALREADY_DECIDED", 409, "This advance request has already been decided.");
    }
    const staff = await assertStaff(tx, tenantId, adv.staffId);

    if (input.decision === "REJECT") {
      const reason = input.reason?.trim() || "Rejected by School Owner";
      const [row] = await tx
        .update(staffAdvances)
        .set({
          approvalStatus: "REJECTED",
          rejectionReason: reason,
          approvedByUserId: actor.id,
          approvedAt: new Date(),
        })
        .where(and(eq(staffAdvances.tenantId, tenantId), eq(staffAdvances.id, advanceId)))
        .returning();
      await audit(tx, actor, "REJECT_ADVANCE", "StaffAdvance", advanceId, `Owner rejected advance for ${staff.fullName}: ${reason}`);
      return { advance: row, voucherNo: null };
    }

    if (staff.status !== "ACTIVE" || staff.approvalStatus !== "APPROVED") {
      throw new DomainError(
        "STAFF_NOT_ACTIVE",
        409,
        `${staff.fullName} is no longer an active approved staff member, so this advance cannot be approved.`
      );
    }

    const acct = await getPayrollAccountIds(tx, tenantId);
    const entry = await AccountingService.postJournalEntry(
      tx,
      {
        tenantId,
        entryDate: adv.issuedOn,
        description: `Salary advance to ${staff.fullName} (${staff.employeeCode})`,
        sourceType: "STAFF_ADVANCE",
        sourceId: adv.id,
        lines: [
          { accountId: acct.advances, debitMinor: adv.amountMinor, creditMinor: 0, memo: staff.fullName },
          {
            accountId: adv.paymentMode === "CASH" ? acct.cash : acct.bank,
            debitMinor: 0,
            creditMinor: adv.amountMinor,
            memo: `Advance paid by ${adv.paymentMode === "CASH" ? "cash" : "bank"}`,
          },
        ],
      },
      actor
    );
    const [row] = await tx
      .update(staffAdvances)
      .set({
        approvalStatus: "APPROVED",
        approvedByUserId: actor.id,
        approvedAt: new Date(),
        rejectionReason: "",
        journalEntryId: entry.id,
      })
      .where(and(eq(staffAdvances.tenantId, tenantId), eq(staffAdvances.id, advanceId)))
      .returning();
    await audit(tx, actor, "APPROVE_ADVANCE", "StaffAdvance", advanceId, `Owner approved advance for ${staff.fullName} · voucher ${entry.voucherNo}`);
    return { advance: row, voucherNo: entry.voucherNo };
  },
};

/** Attendance for a month that already has a finalised payroll run is frozen. */
export async function assertPeriodNotFinalized(tx: DbTransaction, tenantId: string, periodKey: string) {
  const res = await tx.execute<{ status: string }>(sql`
    SELECT status FROM payroll_runs WHERE tenant_id = ${tenantId} AND period_key = ${periodKey} LIMIT 1 FOR SHARE
  `);
  if (res.rows[0]?.status === "FINALIZED") {
    throw new DomainError(
      "PAYROLL_FINALIZED",
      409,
      `Payroll for ${periodKey} is already finalised, so attendance for that month is locked. Reopen the payroll run first.`
    );
  }
}
