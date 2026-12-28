/**
 * Shared client- and server-safe Tenant Branding helpers & validation rules.
 *
 * Logos are stored as raster data URIs (PNG, JPEG, WebP) so they work safely
 * under strict CSP (`img-src 'self' data: blob:`), offline cache, and print views
 * without allowing SVG script injection or external tracking URLs.
 */

export interface TenantBranding {
  useCustomBranding: boolean;
  brandName: string;
  brandLogoUrl: string;
}

export const EMPTY_BRANDING: TenantBranding = {
  useCustomBranding: false,
  brandName: "",
  brandLogoUrl: "",
};

import { isValidTypedDataUrl } from "@/lib/bank-receipt";

/** Max serialized data URI length (~215 KB raw image after base64 overhead). */
export const MAX_BRAND_LOGO_LENGTH = 300_000;

const LOGO_MIMES = ["image/png", "image/jpeg", "image/webp"] as const;

export function isValidBrandLogoDataUri(value: string): boolean {
  if (value === "") return true;
  return isValidTypedDataUrl(value, LOGO_MIMES, 225_000, MAX_BRAND_LOGO_LENGTH);
}

/**
 * Resolves the effective display name, subtitle, and optional logo data URI
 * for a workspace or school sign-in page.
 */
export function resolveBrandDisplay(opts: {
  branding?: TenantBranding | null;
  schoolName?: string | null;
  defaultProductName?: string;
  versionTag?: string;
}) {
  const defaultName = opts.defaultProductName ?? "StackLyra Edu";
  const enabled = Boolean(opts.branding?.useCustomBranding);
  const customName = opts.branding?.brandName?.trim() || "";
  const customLogo = opts.branding?.brandLogoUrl?.trim() || "";
  const schoolName = opts.schoolName?.trim() || "";

  if (!enabled) {
    return {
      isCustom: false,
      displayName: defaultName,
      subtitle: schoolName
        ? opts.versionTag
          ? `${schoolName} · ${opts.versionTag}`
          : schoolName
        : opts.versionTag ?? "",
      logoUrl: "",
    };
  }

  const displayName = customName || schoolName || defaultName;
  const secondary =
    schoolName && schoolName.toLowerCase() !== displayName.toLowerCase()
      ? schoolName
      : "School Workspace";

  return {
    isCustom: true,
    displayName,
    subtitle: opts.versionTag ? `${secondary} · ${opts.versionTag}` : secondary,
    logoUrl: isValidBrandLogoDataUri(customLogo) ? customLogo : "",
  };
}
