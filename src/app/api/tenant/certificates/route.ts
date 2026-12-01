import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { TemplateBody } from "./schema";
import { AdmissionsService } from "@/modules/admissions/admissions.service";


export async function GET() {
  return tenantRoute("sis:students:write", "read", ({ tx, actor }) => AdmissionsService.listCertificates(tx, actor.tenantId));
}

export async function POST(req: NextRequest) {
  return tenantRoute(
    "sis:students:write",
    "write",
    async ({ tx, actor }) => AdmissionsService.saveTemplate(tx, actor.tenantId, TemplateBody.parse(await readJson(req)), actor),
    201
  );
}
