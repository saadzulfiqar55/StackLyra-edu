import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { FieldBody } from "./schema";
import { AdmissionsService } from "@/modules/admissions/admissions.service";


export async function GET() {
  return tenantRoute("sis:students:view", "read", async ({ tx, actor }) => ({
    fields: await AdmissionsService.listCustomFields(tx, actor.tenantId),
  }));
}

export async function POST(req: NextRequest) {
  return tenantRoute(
    "settings:manage",
    "write",
    async ({ tx, actor }) => AdmissionsService.saveCustomField(tx, actor.tenantId, FieldBody.parse(await readJson(req)), actor),
    201
  );
}
