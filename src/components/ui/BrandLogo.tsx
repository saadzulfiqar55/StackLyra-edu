"use client";

import React, { useEffect, useState } from "react";
import { isValidBrandLogoDataUri } from "@/core/branding";
import { StackLyraLogo } from "./StackLyraLogo";

export interface BrandLogoProps {
  /** Optional tenant custom logo (validated raster data URI). Falls back to StackLyraLogo when empty. */
  logoUrl?: string | null;
  /** Accessible alt text for the custom logo. */
  alt?: string;
  /** Square pixel size. Defaults to 40. */
  size?: number;
  className?: string;
}

/**
 * Renders the tenant's uploaded school logo inside a Material 3 squircle when provided,
 * or seamlessly falls back to the default StackLyraLogo mark.
 */
export function BrandLogo({
  logoUrl,
  alt = "School logo",
  size = 40,
  className = "",
}: BrandLogoProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [logoUrl]);

  const clean = logoUrl?.trim() || "";
  const showCustom = Boolean(clean) && !failed && isValidBrandLogoDataUri(clean);

  if (!showCustom) {
    return <StackLyraLogo size={size} className={className} />;
  }

  const radius = Math.max(8, Math.round(size * 0.25));
  const pad = Math.max(2, Math.round(size * 0.08));

  return (
    <div
      style={{ width: size, height: size, borderRadius: radius, padding: pad }}
      className={`shrink-0 overflow-hidden bg-md-surface-container-lowest border border-md-outline-variant/70 flex items-center justify-center ${className}`.trim()}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={clean}
        alt={alt}
        width={size}
        height={size}
        onError={() => setFailed(true)}
        className="w-full h-full object-contain"
      />
    </div>
  );
}

export default BrandLogo;
