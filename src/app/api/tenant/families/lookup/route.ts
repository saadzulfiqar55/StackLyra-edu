import { NextRequest } from "next/server";
import { tenantRoute } from "@/core/http/tenant-route";
import { FeeExtrasService } from "@/modules/fees/fee-extras.service";

/** Existing families with this phone number: the sibling check on the admission form. */
export async function GET(req: NextRequest) {
  const phone = (req.nextUrl.searchParams.get("phone") ?? "").slice(0, 40);
  return tenantRoute("sis:students:write", "read", async ({ tx, actor }) => ({
    families: await FeeExtrasService.findFamiliesByPhone(tx, actor.tenantId, phone),
  }));
}
