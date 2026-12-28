import { NextRequest } from "next/server";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { schoolTodayIso } from "@/core/time";
import { AdmissionsService } from "@/modules/admissions/admissions.service";
import { InquiryBody } from "../schema";

export async function GET() {
  return tenantRoute("admissions:manage", "read", async ({ tx, actor }) => {
    const inquiries = await AdmissionsService.listInquiries(tx, actor.tenantId);
    return {
      inquiries,
      summary: AdmissionsService.summarise(inquiries, schoolTodayIso()),
      classes: await AdmissionsService.classesForForm(tx, actor.tenantId),
      studyGroups: await AdmissionsService.studyGroupsForForm(tx, actor.tenantId),
    };
  });
}

export async function POST(req: NextRequest) {
  return tenantRoute(
    "admissions:manage",
    "write",
    async ({ tx, actor }) => {
      const b = InquiryBody.parse(await readJson(req));
      return AdmissionsService.createInquiry(
        tx,
        actor.tenantId,
        {
          ...b,
          classId: b.classId || null,
          sectionId: b.sectionId || null,
          studyGroupId: b.studyGroupId || null,
          dateOfBirth: b.dateOfBirth || null,
          nextFollowUp: b.nextFollowUp || null,
          guardianEmail: b.guardianEmail || "",
        },
        actor
      );
    },
    201
  );
}
