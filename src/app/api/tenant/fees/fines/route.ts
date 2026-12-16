import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { isValidIsoDate, schoolTodayIso } from "@/core/time";
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";

const isoDate = z.string().refine(isValidIsoDate, "Use a valid calendar date.");
const Body = z.object({ asOf: isoDate, challanIds: z.array(z.string().uuid()).max(2000).optional() });

export async function GET(req: NextRequest) {
  const asOf = req.nextUrl.searchParams.get("asOf") || schoolTodayIso();
  return tenantRoute("fees:challan:view", "read", ({ tx, actor }) => FeeExtrasService.listOverdue(tx, actor.tenantId, isoDate.parse(asOf)));
}

export async function POST(req: NextRequest) {
  return tenantRoute("fees:challan:generate", "write", async ({ tx, actor }) =>
    FeeExtrasService.applyLateFines(tx, actor.tenantId, Body.parse(await readJson(req)), actor)
  );
}
