import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { SisService } from "@/modules/sis/sis.service";

const UpdateStudentSchema = z.object({
  firstName: z.string().min(1).max(80).optional(),
  lastName: z.string().min(1).max(80).optional(),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).nullable().optional(),
  bFormNo: z.string().max(40).optional(),
  bloodGroup: z.string().max(10).optional(),
  status: z.enum(["ACTIVE", "TRANSFERRED", "GRADUATED", "WITHDRAWN"]).optional(),
  classId: z.string().uuid().optional(),
  sectionId: z.string().uuid().optional(),
  rollNumber: z.string().max(20).optional(),
  guardian: z
    .object({
      fullName: z.string().min(2).max(100).optional(),
      phone: z.string().min(5).max(30).optional(),
      address: z.string().max(240).optional(),
    })
    .optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireTenantSession("sis:students:write");
    const { id } = await context.params;
    const body = await req.json();
    const parsed = UpdateStudentSchema.parse(body);

    const student = await withTenantDb(
      actor.tenantId,
      (tx) => SisService.updateStudent(tx, actor.tenantId, id, parsed, actor),
      { mode: "write", actorUserId: actor.id }
    );
    return NextResponse.json({ student });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireTenantSession("sis:students:write");
    const { id } = await context.params;

    const result = await withTenantDb(
      actor.tenantId,
      (tx) => SisService.deleteStudent(tx, actor.tenantId, id, actor),
      { mode: "write", actorUserId: actor.id }
    );
    return NextResponse.json(result);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
