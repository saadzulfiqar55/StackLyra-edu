"use client";

import React from "react";
import { StatusChip, StatusChipVariant } from "./Chip";

/**
 * Material 3 Expressive Card
 * Uniform responsive padding (`px-4 sm:px-5 py-4 sm:py-5`) with axis-aware overrides
 * so passing `py-3` keeps horizontal padding intact, and custom `bg-*` never collides
 * with the default surface token.
 */
export function Card({
  children,
  className = "",
  variant = "outlined",
  interactive = false,
}: {
  children: React.ReactNode;
  className?: string;
  variant?: "outlined" | "tonal";
  interactive?: boolean;
}) {
  const hasAllPadding = /(?:^|\s)p-/.test(className);
  const hasPx = hasAllPadding || /(?:^|\s)(?:px|pl|pr)-/.test(className);
  const hasPy = hasAllPadding || /(?:^|\s)(?:py|pt|pb)-/.test(className);
  const hasCustomRadius = /(?:^|\s)rounded(?:-|\s|$)/.test(className);
  const hasCustomBorder = /(?:^|\s)(?:[a-z0-9-]+:)?border(?:-[0248trblxy])?(?:\s|$)/.test(className);
  const hasCustomBg = /(?:^|\s)(?:[a-z0-9-]+:)?bg-/.test(className);
  const hasCustomShadow = /(?:^|\s)(?:[a-z0-9-]+:)?shadow(?:-|\s|$)/.test(className);

  const bgClass = hasCustomBg
    ? ""
    : variant === "tonal"
    ? "bg-md-surface-container-low"
    : "bg-md-surface-container-lowest";
  const borderClass = hasCustomBorder ? "" : "border-0";
  const shadowClass =
    hasCustomShadow || (hasCustomBorder && hasCustomBg)
      ? ""
      : variant === "tonal"
      ? "shadow-(--md-tonal-shadow)"
      : "shadow-(--md-card-shadow)";
  const radiusClass = hasCustomRadius ? "" : "rounded-[22px] sm:rounded-[26px]";
  const paddingClass = `${hasPx ? "" : "px-4 sm:px-5"} ${hasPy ? "" : "py-4 sm:py-5"}`.trim();

  const interactiveClass = interactive
    ? "hover:-translate-y-0.5 hover:shadow-(--md-card-shadow-hover) active:scale-[0.99]"
    : "";

  return (
    <div
      className={`min-w-0 ${radiusClass} ${paddingClass} transition-all duration-200 ${bgClass} ${borderClass} ${shadowClass} ${interactiveClass} ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * Material 3 Expressive StatCard (Editorial KPI Tile)
 * Scales KPI display numerals gracefully across phones, tablets, and desktop grids.
 */
export function StatCard({
  label,
  value,
  icon,
  chipLabel,
  chipVariant,
  caption,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  chipLabel: string;
  chipVariant: StatusChipVariant;
  caption?: string;
}) {
  const iconContainerClass = {
    success: "bg-md-success-container text-md-on-success-container",
    primary: "bg-md-primary-container text-md-on-primary-container",
    warning: "bg-md-warning-container text-md-on-warning-container",
    error: "bg-md-error-container text-md-on-error-container",
    neutral: "bg-md-tertiary-container text-md-on-tertiary-container",
  }[chipVariant];

  return (
    <Card interactive className="flex flex-col justify-between gap-3.5 sm:gap-4">
      <div className="flex items-center justify-between gap-3 min-w-0">
        <span className="text-sm font-semibold text-md-on-surface-variant truncate">
          {label}
        </span>
        <div
          className={`w-10 h-10 sm:w-11 sm:h-11 rounded-[14px] sm:rounded-[16px] flex items-center justify-center shrink-0 ${iconContainerClass}`}
        >
          {icon}
        </div>
      </div>

      <div className="font-display text-2xl sm:text-[28px] 2xl:text-[32px] leading-tight font-bold text-md-on-surface tabular-nums tracking-[-0.03em] break-words">
        {value}
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <StatusChip label={chipLabel} variant={chipVariant} />
        {caption && (
          <span className="text-xs font-medium text-md-on-surface-variant">
            {caption}
          </span>
        )}
      </div>
    </Card>
  );
}
