import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";

const Body = z.object({ keepGuardianId: z.string().uuid(), mergeGuardianIds: z.array(z.string().uuid()).min(1).max(10) });

export async function POST(req: NextRequest) {
  return tenantRoute("sis:students:write", "write", async ({ tx, actor }) =>
    FeeExtrasService.mergeFamilies(tx, actor.tenantId, Body.parse(await readJson(req)), actor)
  );
}
