import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { AdmissionsService } from "@/modules/admissions/admissions.service";
import { InquiryPatch } from "../../schema";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("admissions:manage", "read", ({ tx, actor }) => AdmissionsService.getInquiry(tx, actor.tenantId, z.string().uuid().parse(id)));
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("admissions:manage", "write", async ({ tx, actor }) => {
    const b = InquiryPatch.parse(await readJson(req));
    return AdmissionsService.updateInquiry(
      tx,
      actor.tenantId,
      z.string().uuid().parse(id),
      {
        ...b,
        ...(b.classId !== undefined ? { classId: b.classId || null } : {}),
        ...(b.sectionId !== undefined ? { sectionId: b.sectionId || null } : {}),
        ...(b.studyGroupId !== undefined ? { studyGroupId: b.studyGroupId || null } : {}),
        ...(b.dateOfBirth !== undefined ? { dateOfBirth: b.dateOfBirth || null } : {}),
        ...(b.nextFollowUp !== undefined ? { nextFollowUp: b.nextFollowUp || null } : {}),
      },
      actor
    );
  });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return tenantRoute("admissions:manage", "write", ({ tx, actor }) => AdmissionsService.deleteInquiry(tx, actor.tenantId, z.string().uuid().parse(id), actor));
}
