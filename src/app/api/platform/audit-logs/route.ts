import { NextRequest, NextResponse } from "next/server";
import { requirePlatformSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { PlatformService } from "@/modules/platform/platform.service";

export async function GET(req: NextRequest) {
  try {
    await requirePlatformSession();
    const sp = req.nextUrl.searchParams;
    const rawPage = Number(sp.get("page") ?? 1);
    const rawLimit = Number(sp.get("limit") ?? 25);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
    const limit =
      Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(100, Math.floor(rawLimit)) : 25;
    const action = sp.get("action")?.slice(0, 60) || undefined;
    const search = sp.get("search")?.slice(0, 120) || undefined;

    const data = await PlatformService.listAuditLogs({ page, limit, action, search });
    return NextResponse.json(data);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
