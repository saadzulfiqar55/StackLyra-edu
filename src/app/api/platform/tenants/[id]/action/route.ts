import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePlatformSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { PlatformService } from "@/modules/platform/platform.service";

const ActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.enum(["SUSPEND", "REACTIVATE", "MARK_PAST_DUE"]),
    reason: z.string().max(240).optional(),
  }),
  z.object({
    action: z.literal("EXTEND_TRIAL"),
    extraDays: z.number().int().min(1).max(365),
    reason: z.string().max(240).optional(),
  }),
  z.object({
    action: z.literal("SET_OVERRIDE"),
    overrideKey: z.string().min(2).max(80),
    overrideValue: z.union([z.number(), z.boolean(), z.string(), z.null()]),
    reason: z.string().min(2).max(240),
  }),
]);

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requirePlatformSession("PLATFORM_SUPER_ADMIN");
    const { id } = await context.params;
    const body = await req.json();
    const parsed = ActionSchema.parse(body);

    const result = await PlatformService.performTenantAction(id, parsed, admin);
    return NextResponse.json(result);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
