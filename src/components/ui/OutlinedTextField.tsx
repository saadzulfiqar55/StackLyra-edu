"use client";

import React, { useId } from "react";
import { M3Select } from "./Select";

export interface OutlinedTextFieldProps {
  label: string;
  value: string | number;
  onChange?: (val: string) => void;
  type?: "text" | "number" | "email" | "date" | "month" | "password";
  placeholder?: string;
  helperText?: string;
  errorText?: string;
  readOnly?: boolean;
  mono?: boolean;
  multiline?: boolean;
  rows?: number;
  options?: Array<{ value: string; label: string }>;
  required?: boolean;
  className?: string;
  /** Form field name; also used by the browser to decide what to autofill. */
  name?: string;
  /** e.g. "off", "new-password", "email", "username", "organization". */
  autoComplete?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  maxLength?: number;
  autoFocus?: boolean;
  onBlur?: () => void;
  inputRef?: React.Ref<HTMLInputElement>;
}

/**
 * Material 3 Expressive OutlinedTextField
 * Generous 14px rounded outline, notched top label, warm hairline border,
 * and Flame Orange focus ring.
 */
export function OutlinedTextField({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  helperText,
  errorText,
  readOnly = false,
  mono = false,
  multiline = false,
  rows = 3,
  options,
  required = false,
  className = "",
  name,
  autoComplete,
  inputMode,
  maxLength,
  autoFocus,
  onBlur,
  inputRef,
}: OutlinedTextFieldProps) {
  const hasError = Boolean(errorText);
  const fieldId = useId();
  const messageId = `${fieldId}-message`;
  const describedBy = errorText || helperText ? messageId : undefined;

  const containerStateStyles = hasError
    ? "bg-md-surface-container-lowest border-md-error ring-2 ring-md-error/15"
    : readOnly
    ? "bg-md-surface-container-low/50 border-md-outline-variant/60"
    : "bg-md-surface-container-lowest border-md-outline-variant hover:border-md-outline/80 focus-within:border-md-primary focus-within:ring-3 focus-within:ring-md-primary/15";

  const labelColorStyles = hasError
    ? "text-md-error"
    : "text-md-on-surface-variant group-focus-within:text-md-primary font-semibold";

  return (
    <div className={`group flex flex-col ${className}`}>
      <div
        className={`relative rounded-[14px] border transition-all duration-200 ${containerStateStyles}`}
      >
        <label
          htmlFor={options ? undefined : fieldId}
          className={`absolute -top-2.5 left-3 px-1.5 rounded bg-md-surface-container-lowest text-[11px] leading-tight tracking-[0.01em] transition-colors duration-200 select-none pointer-events-none ${labelColorStyles}`}
        >
          {label}
          {required ? " *" : ""}
        </label>

        {options ? (
          <M3Select
            value={value}
            options={options}
            onChange={onChange}
            disabled={readOnly}
            mono={mono}
            placeholder={placeholder}
            ariaLabel={label}
          />
        ) : multiline ? (
          <textarea
            id={fieldId}
            name={name}
            rows={rows}
            required={required}
            aria-invalid={hasError || undefined}
            aria-describedby={describedBy}
            onBlur={onBlur}
            value={value}
            readOnly={readOnly}
            placeholder={placeholder}
            onChange={(e) => onChange?.(e.target.value)}
            className="w-full px-3.5 py-3 rounded-[14px] bg-transparent text-sm text-md-on-surface placeholder:text-md-on-surface-variant/60 outline-none resize-y"
          />
        ) : (
          <input
            ref={inputRef}
            id={fieldId}
            name={name}
            type={type}
            value={value}
            readOnly={readOnly}
            required={required}
            autoComplete={autoComplete}
            inputMode={inputMode}
            maxLength={maxLength}
            autoFocus={autoFocus}
            aria-invalid={hasError || undefined}
            aria-describedby={describedBy}
            onBlur={onBlur}
            placeholder={placeholder}
            onChange={(e) => onChange?.(e.target.value)}
            className={`w-full h-12 px-3.5 pt-0.5 rounded-[14px] bg-transparent text-sm placeholder:text-md-on-surface-variant/60 outline-none ${
              mono ? "font-mono" : ""
            } ${readOnly ? "text-md-on-surface-variant" : "text-md-on-surface"}`}
          />
        )}
      </div>

      {(errorText || helperText) && (
        <span
          id={messageId}
          role={hasError ? "alert" : undefined}
          className={`mt-1.5 px-3 text-xs leading-snug ${
            hasError ? "text-md-error font-medium" : "text-md-on-surface-variant"
          }`}
        >
          {errorText || helperText}
        </span>
      )}
    </div>
  );
}

/**
 * Compact Table / Toolbar Input (14px rounded, Flame Orange focus glow)
 */
export function CompactField({
  value,
  onChange,
  type = "text",
  placeholder,
  mono = false,
  min,
  max,
  className = "",
}: {
  value: string | number;
  onChange: (val: string) => void;
  type?: "text" | "number";
  placeholder?: string;
  mono?: boolean;
  min?: number;
  max?: number;
  className?: string;
}) {
  return (
    <input
      type={type}
      min={min}
      max={max}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className={`h-10 px-3.5 rounded-[14px] bg-md-surface-container-lowest border border-md-outline-variant hover:border-md-outline/80 focus:border-md-primary focus:ring-3 focus:ring-md-primary/15 text-sm text-md-on-surface placeholder:text-md-on-surface-variant/65 outline-none transition-all duration-200 ${
        mono ? "font-mono tabular-nums" : ""
      } ${className}`}
    />
  );
}
