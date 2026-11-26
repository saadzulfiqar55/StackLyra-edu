import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { tenants } from "@/db/schema/platform";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { assertValidSlug, normalizeSlug } from "@/core/saas/provision.service";

export async function GET(req: NextRequest) {
  try {
    const raw = req.nextUrl.searchParams.get("slug") || "";
    const slug = normalizeSlug(raw);
    assertValidSlug(slug);

    const db = getDb();
    const [existing] = await db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.slug, slug))
      .limit(1);

    return NextResponse.json({
      slug,
      available: !existing,
    });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
