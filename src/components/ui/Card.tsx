"use client";

import React from "react";
import { StatusChip, StatusChipVariant } from "./Chip";

/**
 * Material 3 Expressive Card
 * Uniform responsive padding (`p-4 sm:p-5`), `min-w-0` to prevent grid blowout, and subtle unclipped hover lift.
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
  const hasCustomPadding = /(?:^|\s)(?:[a-z0-9-]+:)?p(?:[xytrbl])?-/.test(className);
  const hasCustomRadius = /(?:^|\s)(?:[a-z0-9-]+:)?rounded(?:-|\s|$)/.test(className);
  const hasCustomBorder = /(?:^|\s)(?:[a-z0-9-]+:)?border(?:-[0248])?(?:\s|$)/.test(className);
  const hasCustomShadow = /(?:^|\s)(?:[a-z0-9-]+:)?shadow(?:-|\s|$)/.test(className);

  const bgClass =
    variant === "tonal"
      ? "bg-md-surface-container-low"
      : "bg-md-surface-container-lowest";
  const borderClass = hasCustomBorder ? "" : "border-0";
  const shadowClass = hasCustomShadow
    ? ""
    : variant === "tonal"
    ? "shadow-(--md-tonal-shadow)"
    : "shadow-(--md-card-shadow)";
  const radiusClass = hasCustomRadius ? "" : "rounded-[22px] sm:rounded-[26px]";
  const paddingClass = hasCustomPadding ? "" : "p-4 sm:p-5";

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
