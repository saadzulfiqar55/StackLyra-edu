import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { AdmissionsService } from "@/modules/admissions/admissions.service";

const Body = z.object({ templateId: z.string().uuid({ message: "Choose a template." }), studentId: z.string().uuid({ message: "Choose a student." }) });

export async function POST(req: NextRequest) {
  return tenantRoute("sis:students:write", "read", async ({ tx, actor, tenant }) => {
    const b = Body.parse(await readJson(req));
    const p = await AdmissionsService.previewCertificate(tx, actor.tenantId, b.templateId, b.studentId, tenant.name);
    return { title: p.title, body: p.body };
  });
}
