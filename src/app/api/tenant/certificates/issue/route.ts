import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { AdmissionsService } from "@/modules/admissions/admissions.service";

const Body = z.object({
  templateId: z.string().uuid({ message: "Choose a template." }),
  studentId: z.string().uuid({ message: "Choose a student." }),
  title: z.string().max(120).default(""),
  body: z.string().max(6000).default(""),
});

export async function POST(req: NextRequest) {
  return tenantRoute(
    "sis:students:write",
    "write",
    async ({ tx, actor, tenant }) => AdmissionsService.issueCertificate(tx, actor.tenantId, Body.parse(await readJson(req)), tenant.name, actor),
    201
  );
}
