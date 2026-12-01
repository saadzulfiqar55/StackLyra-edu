import { NextRequest } from "next/server";
import { z } from "zod";
import { hasTenantPermission } from "@/core/auth/permissions";
import { DomainError } from "@/core/db/http-errors";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { AdmissionsService } from "@/modules/admissions/admissions.service";
import { assertSectionInScope, teacherSectionScope } from "@/modules/timetable/teacher-scope";
import { enrollments } from "@/db/schema/sis";
import { and, eq } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import type { AuthenticatedTenantActor } from "@/core/auth/session";

type Ctx = { params: Promise<{ id: string }> };

/** Teachers may only open students of the sections they teach. */
async function assertCanSee(tx: DbTransaction, actor: AuthenticatedTenantActor, studentId: string) {
  const scope = await teacherSectionScope(tx, actor.tenantId, actor);
  if (!scope) return null;
  const [enr] = await tx
    .select({ sectionId: enrollments.sectionId })
    .from(enrollments)
    .where(and(eq(enrollments.tenantId, actor.tenantId), eq(enrollments.studentId, studentId), eq(enrollments.status, "ENROLLED")))
    .limit(1);
  assertSectionInScope(scope, enr?.sectionId ?? "");
  return scope;
}

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("sis:students:view", "read", async ({ tx, actor }) => {
    const studentId = z.string().uuid().parse(id);
    const scope = await assertCanSee(tx, actor, studentId);
    const extras = await AdmissionsService.getStudentExtras(tx, actor.tenantId, studentId);
    if (!hasTenantPermission(actor.role, "sis:students:write") && scope) {
      return {
        ...extras,
        family: extras.family ? { ...extras.family, phone: "" } : null,
        siblings: [],
      };
    }
    return extras;
  });
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("sis:students:write", "write", async ({ tx, actor }) => {
    const { values } = z.object({ values: z.record(z.string(), z.string().max(500)) }).parse(await readJson(req));
    if (Object.keys(values).length > 50) {
      throw new DomainError("TOO_MANY_FIELDS", 400, "At most 50 custom field values may be updated at once.");
    }
    return AdmissionsService.setStudentCustomFields(tx, actor.tenantId, z.string().uuid().parse(id), values, actor);
  });
}
