import { NextRequest } from "next/server";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { HrHiringService } from "@/modules/payroll/hr-hiring.service";
import { HiringSettingsBody } from "../schema";

export async function GET() {
  return tenantRoute("staff:view", "read", ({ tx, actor }) =>
    HrHiringService.getHiringSettings(tx, actor.tenantId)
  );
}

export async function PUT(req: NextRequest) {
  return tenantRoute("staff:manage", "write", async ({ tx, actor }) => {
    const body = HiringSettingsBody.parse(await readJson(req));
    return HrHiringService.updateHiringSettings(tx, actor.tenantId, body, actor);
  });
}
