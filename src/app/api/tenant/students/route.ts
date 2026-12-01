import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hasTenantPermission } from "@/core/auth/permissions";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { teacherSectionScope } from "@/modules/timetable/teacher-scope";
import { SisService } from "@/modules/sis/sis.service";

const AdmitStudentSchema = z.object({
  classId: z.string().uuid(),
  sectionId: z.string().uuid(),
  firstName: z.string().min(1).max(80),
  lastName: z.string().min(1).max(80),
  dateOfBirth: z.string().optional(),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
  bFormNo: z.string().max(40).optional(),
  bloodGroup: z.string().max(10).optional(),
  admissionDate: z.string().optional(),
  rollNumber: z.string().max(20).optional(),
  existingGuardianId: z.string().uuid().optional(),
  guardian: z.object({
    fullName: z.string().min(2).max(100),
    phone: z.string().min(5).max(30),
    whatsappPhone: z.string().max(30).optional(),
    cnic: z.string().max(30).optional(),
    email: z.string().max(120).optional(),
    address: z.string().max(240).optional(),
    relationship: z.enum(["FATHER", "MOTHER", "GUARDIAN"]).optional(),
  }),
});

export async function GET() {
  try {
    const actor = await requireTenantSession("sis:students:view");
    const directory = await withTenantDb(
      actor.tenantId,
      async (tx) =>
        SisService.listDirectory(tx, actor.tenantId, {
          includeSensitive: hasTenantPermission(actor.role, "sis:students:write"),
          sectionScope: await teacherSectionScope(tx, actor.tenantId, actor),
        }),
      { mode: "read", actorUserId: actor.id }
    );
    return NextResponse.json(directory);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireTenantSession("sis:students:write");
    const body = await req.json();
    const parsed = AdmitStudentSchema.parse(body);

    const created = await withTenantDb(
      actor.tenantId,
      (tx) => SisService.admitStudent(tx, actor.tenantId, parsed, actor),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
