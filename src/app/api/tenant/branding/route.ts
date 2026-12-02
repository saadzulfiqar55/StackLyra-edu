import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { schoolPreferences } from "@/db/schema/admissions";
import { appendTenantAuditLog } from "@/core/db/audit";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import {
  isValidBrandLogoDataUri,
  MAX_BRAND_LOGO_LENGTH,
} from "@/core/branding";

const BrandingBodySchema = z.object({
  useCustomBranding: z.boolean(),
  brandName: z.string().trim().max(100, "Display name must be 100 characters or fewer.").default(""),
  brandLogoUrl: z
    .string()
    .trim()
    .max(MAX_BRAND_LOGO_LENGTH, "Logo image is too large (max ~200 KB after compression).")
    .refine(
      isValidBrandLogoDataUri,
      "Logo must be a valid PNG, JPEG, or WebP image (SVG is not allowed)."
    )
    .default(""),
});

export async function GET() {
  return tenantRoute("settings:manage", "read", async ({ tx, actor }) => {
    const [row] = await tx
      .select({
        useCustomBranding: schoolPreferences.useCustomBranding,
        brandName: schoolPreferences.brandName,
        brandLogoUrl: schoolPreferences.brandLogoUrl,
      })
      .from(schoolPreferences)
      .where(eq(schoolPreferences.tenantId, actor.tenantId))
      .limit(1);

    return {
      branding: {
        useCustomBranding: row?.useCustomBranding ?? false,
        brandName: row?.brandName ?? "",
        brandLogoUrl: row?.brandLogoUrl ?? "",
      },
    };
  });
}

export async function PUT(req: NextRequest) {
  return tenantRoute("settings:manage", "write", async ({ tx, actor }) => {
    const parsed = BrandingBodySchema.parse(await readJson(req));
    const now = new Date();

    const [saved] = await tx
      .insert(schoolPreferences)
      .values({
        tenantId: actor.tenantId,
        useCustomBranding: parsed.useCustomBranding,
        brandName: parsed.brandName,
        brandLogoUrl: parsed.brandLogoUrl,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: schoolPreferences.tenantId,
        set: {
          useCustomBranding: parsed.useCustomBranding,
          brandName: parsed.brandName,
          brandLogoUrl: parsed.brandLogoUrl,
          updatedAt: now,
        },
      })
      .returning({
        useCustomBranding: schoolPreferences.useCustomBranding,
        brandName: schoolPreferences.brandName,
        brandLogoUrl: schoolPreferences.brandLogoUrl,
      });

    await appendTenantAuditLog(tx, {
      tenantId: actor.tenantId,
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: "SETTINGS",
      action: "UPDATE_SCHOOL_BRANDING",
      entityType: "SchoolPreferences",
      entityId: actor.tenantId,
      summary: parsed.useCustomBranding
        ? `Enabled custom school branding${parsed.brandName ? ` ("${parsed.brandName}")` : ""}${parsed.brandLogoUrl ? " with custom logo" : ""}.`
        : "Switched workspace branding back to StackLyra Edu defaults.",
      metadata: {
        useCustomBranding: parsed.useCustomBranding,
        hasBrandName: Boolean(parsed.brandName),
        hasBrandLogo: Boolean(parsed.brandLogoUrl),
      },
    });

    return { branding: saved };
  });
}
