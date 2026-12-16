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

const ALLOWED_STATUSES = new Set([
  "ALL",
  "PROFORMA_PENDING",
  "SUBMITTED_FOR_REVIEW",
  "PAID",
  "VOID",
  "FAILED",
]);

export async function GET(req: NextRequest) {
  try {
    await requirePlatformSession();
    const sp = req.nextUrl.searchParams;
    const rawPage = Number(sp.get("page") ?? 1);
    const rawLimit = Number(sp.get("limit") ?? 25);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
    const limit =
      Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(100, Math.floor(rawLimit)) : 25;
    const rawStatus = (sp.get("status") || "ALL").toUpperCase();
    const status = ALLOWED_STATUSES.has(rawStatus) ? rawStatus : "ALL";

    const data = await PlatformService.listIbftInvoices({ page, limit, status });
    return NextResponse.json(data);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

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
