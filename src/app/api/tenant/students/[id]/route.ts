import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { SisService } from "@/modules/sis/sis.service";

const UpdateStudentSchema = z.object({
  firstName: z.string().trim().min(1).max(160).optional(),
  lastName: z.string().trim().max(80).optional(),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).nullable().optional(),
  bFormNo: z.string().max(40).optional(),
  bloodGroup: z.string().max(10).optional(),
  status: z.literal("ACTIVE").optional(),
  classId: z.string().uuid().optional(),
  sectionId: z.string().uuid().optional(),
  studyGroupId: z.string().uuid().nullable().optional(),
  rollNumber: z.string().max(20).optional(),
  guardian: z
    .object({
      fullName: z.string().trim().min(2).max(100).optional(),
      phone: z.string().trim().min(5).max(30).optional(),
      address: z.string().max(240).optional(),
    })
    .optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return tenantRoute("sis:students:write", "write", async ({ tx, actor }) => {
    const studentId = z.string().uuid().parse(id);
    const parsed = UpdateStudentSchema.parse(await readJson(req));
    const student = await SisService.updateStudent(tx, actor.tenantId, studentId, parsed, actor);
    return { student };
  });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return tenantRoute("sis:students:write", "write", ({ tx, actor }) =>
    SisService.deleteStudent(tx, actor.tenantId, z.string().uuid().parse(id), actor)
  );
}
