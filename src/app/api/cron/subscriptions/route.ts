import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { runSubscriptionLifecycle } from "@/modules/platform/subscription-lifecycle";

export const dynamic = "force-dynamic";

/**
 * Daily subscription expiry job. Vercel Cron calls this with
 * `Authorization: Bearer $CRON_SECRET` (set CRON_SECRET in the Vercel project).
 */
export async function GET(req: NextRequest) {
  try {
    const secret = process.env.CRON_SECRET?.trim();
    if (!secret) {
      return NextResponse.json(
        { error: "CRON_SECRET is not configured.", code: "CRON_NOT_CONFIGURED" },
        { status: 503 }
      );
    }
    const expectedHash = crypto.createHash("sha256").update(`Bearer ${secret}`).digest();
    const actualHash = crypto
      .createHash("sha256")
      .update(req.headers.get("authorization") ?? "")
      .digest();
    if (!crypto.timingSafeEqual(expectedHash, actualHash)) {
      return NextResponse.json({ error: "Unauthorized.", code: "UNAUTHENTICATED" }, { status: 401 });
    }

    const result = await runSubscriptionLifecycle();
    console.log("[cron:subscriptions]", result);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
