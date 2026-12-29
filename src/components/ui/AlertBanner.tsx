"use client";

import React from "react";
import { AlertCircle, CheckCircle2, Info, ShieldAlert } from "lucide-react";

export type AlertBannerTone = "warning" | "error" | "success" | "info" | "neutral";

const TONE_STYLES: Record<AlertBannerTone, string> = {
  warning:
    "bg-md-warning-container/75 border-md-warning/40 text-md-on-warning-container",
  error:
    "bg-md-error-container border-md-error/30 text-md-on-error-container",
  success:
    "bg-md-success-container/75 border-md-success/35 text-md-on-success-container",
  info:
    "bg-md-primary-container/55 border-md-primary/25 text-md-on-primary-container",
  neutral:
    "bg-md-surface-container-low border-md-outline-variant/70 text-md-on-surface-variant",
};

const DEFAULT_ICON: Record<AlertBannerTone, React.ReactNode> = {
  warning: <ShieldAlert className="w-4 h-4 shrink-0" />,
  error: <AlertCircle className="w-4 h-4 shrink-0" />,
  success: <CheckCircle2 className="w-4 h-4 shrink-0" />,
  info: <Info className="w-4 h-4 shrink-0" />,
  neutral: <Info className="w-4 h-4 shrink-0" />,
};

/**
 * Unified Material 3 Expressive notice/alert banner.
 * Always pairs balanced horizontal + vertical padding (`px-4 sm:px-5 py-3`)
 * with AA-contrast `-on-*-container` tokens in both Light and Graphite Dark Mode.
 */
export function AlertBanner({
  tone = "info",
  icon,
  actions,
  children,
  className = "",
  role,
}: {
  tone?: AlertBannerTone;
  icon?: React.ReactNode | false;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  role?: "alert" | "status";
}) {
  const renderedIcon = icon === false ? null : (icon ?? DEFAULT_ICON[tone]);
  const ariaRole = role ?? (tone === "error" ? "alert" : "status");

  return (
    <div
      role={ariaRole}
      className={`rounded-2xl border px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-[13px] leading-relaxed ${TONE_STYLES[tone]} ${className}`}
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        {renderedIcon && <span className="mt-0.5 shrink-0">{renderedIcon}</span>}
        <div className="min-w-0 flex-1">{children}</div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-1.5 shrink-0">{actions}</div>}
    </div>
  );
}
