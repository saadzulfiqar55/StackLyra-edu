import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePlatformSession } from "@/core/auth/session";
import { DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import { ALLOWED_OVERRIDE_KEYS } from "@/core/saas/entitlements";
import { PlatformService } from "@/modules/platform/platform.service";

const SetOverrideSchema = z
  .object({
    action: z.literal("SET_OVERRIDE"),
    overrideKey: z.enum(ALLOWED_OVERRIDE_KEYS),
    overrideValue: z.union([z.number().int().min(0).max(1_000_000), z.boolean(), z.null()]),
    reason: z.string().trim().min(2).max(240),
  })
  .superRefine((val, ctx) => {
    if (val.overrideKey.startsWith("feature:")) {
      if (typeof val.overrideValue !== "boolean") {
        ctx.addIssue({
          code: "custom",
          path: ["overrideValue"],
          message: "Feature overrides must be true or false.",
        });
      }
    } else if (val.overrideValue !== null && typeof val.overrideValue !== "number") {
      ctx.addIssue({
        code: "custom",
        path: ["overrideValue"],
        message: "Quota overrides must be a non-negative integer or null (unlimited).",
      });
    }
  });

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
  SetOverrideSchema,
]);

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requirePlatformSession("PLATFORM_SUPER_ADMIN");
    const id = z.string().uuid().parse((await context.params).id);
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      throw new DomainError("INVALID_JSON", 400, "Request body must be valid JSON.");
    }
    const parsed = ActionSchema.parse(body);

    const result = await PlatformService.performTenantAction(id, parsed, admin);
    return NextResponse.json(result);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
