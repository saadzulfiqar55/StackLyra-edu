import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { AdmissionsService } from "@/modules/admissions/admissions.service";

type Ctx = { params: Promise<{ id: string }> };
const Body = z.object({
  classId: z.string().uuid({ message: "Choose a class." }),
  sectionId: z.string().uuid({ message: "Choose a section." }),
  firstName: z.string().trim().min(1, "Enter the first name.").max(80),
  lastName: z.string().trim().min(1, "Enter the last name.").max(80),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  existingGuardianId: z.string().uuid().optional(),
});

export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute(
    "sis:students:write",
    "write",
    async ({ tx, actor }) => {
      const b = Body.parse(await readJson(req));
      const res = await AdmissionsService.admitFromInquiry(tx, actor.tenantId, z.string().uuid().parse(id), { ...b, dateOfBirth: b.dateOfBirth || undefined }, actor);
      return { studentId: res.student.id, admissionNo: res.student.admissionNo, familyCode: res.guardian.familyCode };
    },
    201
  );
}
