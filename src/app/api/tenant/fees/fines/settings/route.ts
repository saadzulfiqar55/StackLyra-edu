import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";

const Body = z.object({
  lateFineMode: z.enum(["NONE", "FIXED", "PER_DAY"]),
  lateFineAmountPkr: z.number().min(0).max(100_000),
  lateFineGraceDays: z.number().int().min(0).max(60),
  lateFineMaxPkr: z.number().min(0).max(1_000_000),
});

export async function PUT(req: NextRequest) {
  return tenantRoute("fees:structure:manage", "write", async ({ tx, actor }) => {
    const b = Body.parse(await readJson(req));
    return FeeExtrasService.updatePreferences(
      tx,
      actor.tenantId,
      {
        lateFineMode: b.lateFineMode,
        lateFineAmountMinor: Math.round(b.lateFineAmountPkr * 100),
        lateFineGraceDays: b.lateFineGraceDays,
        lateFineMaxMinor: Math.round(b.lateFineMaxPkr * 100),
      },
      actor
    );
  });
}
