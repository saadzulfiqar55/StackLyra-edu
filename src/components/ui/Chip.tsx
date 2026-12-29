"use client";

import React from "react";
import { Check } from "lucide-react";

export type StatusChipVariant =
  | "success"
  | "primary"
  | "warning"
  | "neutral"
  | "error";

/**
 * Material 3 Expressive StatusChip (Soft expressive pill badge, never shrinks/wraps)
 */
export function StatusChip({
  label,
  variant = "neutral",
}: {
  label: string;
  variant?: StatusChipVariant;
}) {
  const styles = {
    success: "bg-md-success-container text-md-on-success-container",
    primary: "bg-md-primary-container text-md-on-primary-container",
    warning: "bg-md-warning-container text-md-on-warning-container",
    neutral: "bg-md-secondary-container text-md-on-secondary-container",
    error: "bg-md-error-container text-md-on-error-container",
  }[variant];

  return (
    <span
      className={`border-0 inline-flex items-center shrink-0 whitespace-nowrap px-2.5 sm:px-3 py-1 rounded-full text-xs font-semibold leading-none tracking-[0.01em] select-none ${styles}`}
    >
      {label}
    </span>
  );
}

export function mapStatusToChipVariant(status: string): StatusChipVariant {
  switch (status.toUpperCase()) {
    case "PAID":
    case "ACTIVE":
    case "PRESENT":
    case "APPROVED":
      return "success";
    case "PARTIAL":
    case "TRIALING":
    case "LATE":
    case "SUBMITTED_FOR_REVIEW":
      return "primary";
    case "UNPAID":
    case "PAST_DUE":
    case "PROFORMA_PENDING":
    case "EXCUSED":
      return "warning";
    case "SUSPENDED":
    case "CANCELLED":
    case "ABSENT":
    case "VOID":
    case "FAILED":
    case "WITHDRAWN":
      return "error";
    default:
      return "neutral";
  }
}

/**
 * Material 3 Expressive FilterChip
 * Consistent pill geometry and border box-model across selected & default states
 * in both light and Graphite dark themes.
 */
export function FilterChip({
  label,
  count,
  selected,
  onClick,
}: {
  label: string;
  count?: number;
  selected?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`border h-9 px-3.5 sm:px-4 rounded-full inline-flex items-center shrink-0 whitespace-nowrap gap-1.5 text-xs font-semibold tracking-[0.01em] select-none active:scale-[0.97] ${
        selected
          ? "border-transparent bg-md-primary text-md-on-primary shadow-[0_1px_3px_rgba(255,91,31,0.28)] hover:bg-md-primary-strong"
          : "border-md-outline-variant bg-md-surface-container text-md-on-surface-variant hover:bg-md-surface-container-high hover:text-md-on-surface hover:border-md-outline/60"
      }`}
    >
      {selected && (
        <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2.5} />
      )}
      <span>{label}</span>
      {count !== undefined && (
        <span className="tabular-nums opacity-80">({count})</span>
      )}
    </button>
  );
}

/**
 * Material 3 Expressive Connected Button Group / SegmentedButton
 * Horizontally scrollable on small screens (`max-w-full overflow-x-auto`) with `shrink-0` items
 * so segments never crush or wrap on mobile viewports.
 */
export function SegmentedButton<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ value: T; label: string; icon?: React.ReactNode }>;
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div
      role="group"
      className="border border-md-outline-variant/60 inline-flex max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-full p-1 bg-md-surface-container-low gap-1"
    >
      {options.map((opt) => {
        const isSelected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            aria-pressed={isSelected}
            className={`border border-transparent h-9 px-3 sm:px-4 rounded-full text-xs font-semibold inline-flex items-center shrink-0 whitespace-nowrap gap-1.5 select-none active:scale-[0.97] ${
              isSelected
                ? "bg-md-on-surface text-md-surface shadow-xs"
                : "text-md-on-surface-variant hover:text-md-on-surface hover:bg-md-surface-container-high/70"
            }`}
          >
            {isSelected ? (
              <Check className="w-3.5 h-3.5 shrink-0 text-md-primary" strokeWidth={2.6} />
            ) : opt.icon ? (
              <span className="shrink-0 flex items-center">{opt.icon}</span>
            ) : null}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
