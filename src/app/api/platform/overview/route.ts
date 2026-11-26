import { NextResponse } from "next/server";
import { requirePlatformSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { PlatformService } from "@/modules/platform/platform.service";

export async function GET() {
  try {
    const admin = await requirePlatformSession();
    const overview = await PlatformService.getOverview();
    return NextResponse.json({ admin, ...overview });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
