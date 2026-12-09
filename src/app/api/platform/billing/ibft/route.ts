import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePlatformSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { readJson } from "@/core/http/tenant-route";
import { PlatformService } from "@/modules/platform/platform.service";

const ReviewIbftSchema = z.object({
  invoiceId: z.string().uuid(),
  decision: z.enum(["APPROVE", "REJECT"]),
  reviewNotes: z.string().max(300).default(""),
});

export async function POST(req: NextRequest) {
  try {
    const admin = await requirePlatformSession("PLATFORM_SUPER_ADMIN");
    const body = await readJson(req);
    const parsed = ReviewIbftSchema.parse(body);

    const result = await PlatformService.reviewIbftInvoice(
      parsed.invoiceId,
      parsed.decision,
      parsed.reviewNotes,
      admin
    );
    return NextResponse.json(result);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
