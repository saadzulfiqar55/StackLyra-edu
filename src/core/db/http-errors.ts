import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { PlanLimitError, TenantBoundaryError } from "./tenant-db";

export class AuthError extends Error {
  constructor(
    public readonly code:
      | "UNAUTHENTICATED"
      | "FORBIDDEN"
      | "TENANT_HOST_MISMATCH",
    public readonly httpStatus: number,
    message: string
  ) {
    super(message);
    this.name = "AuthError";
  }
}

export class DomainError extends Error {
  constructor(
    public readonly code: string,
    public readonly httpStatus: number,
    message: string
  ) {
    super(message);
    this.name = "DomainError";
  }
}

/** "ownerFullName" -> "Owner full name" */
function humanizeFieldName(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function toApiErrorResponse(err: unknown): NextResponse {
  if (err instanceof PlanLimitError) {
    return NextResponse.json(
      {
        error: err.message,
        code: err.code,
        ...err.details,
      },
      { status: 402 }
    );
  }

  if (err instanceof TenantBoundaryError) {
    return NextResponse.json(
      {
        error: err.message,
        code: err.code,
      },
      { status: err.httpStatus }
    );
  }

  if (err instanceof AuthError) {
    return NextResponse.json(
      {
        error: err.message,
        code: err.code,
      },
      { status: err.httpStatus }
    );
  }

  if (err instanceof DomainError) {
    return NextResponse.json(
      {
        error: err.message,
        code: err.code,
      },
      { status: err.httpStatus }
    );
  }

  if (err instanceof ZodError) {
    // `fieldErrors` maps a top-level field name to its first message so forms
    // can highlight the exact input; `error` names the field for toast-only UIs.
    const fieldErrors: Record<string, string> = {};
    for (const issue of err.errors) {
      const key = issue.path.length > 0 ? String(issue.path[0]) : "_form";
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    const first = err.errors[0];
    const fieldLabel = first?.path.length
      ? humanizeFieldName(String(first.path[first.path.length - 1]))
      : "";
    return NextResponse.json(
      {
        error: first
          ? fieldLabel
            ? `${fieldLabel}: ${first.message}`
            : first.message
          : "Invalid request payload.",
        code: "VALIDATION_ERROR",
        fieldErrors,
        issues: err.errors,
      },
      { status: 400 }
    );
  }

  const message =
    err instanceof Error ? err.message : "Unexpected server error.";

  if (message.startsWith("Fiscal Period Locked:")) {
    return NextResponse.json(
      { error: message, code: "FISCAL_PERIOD_LOCKED" },
      { status: 409 }
    );
  }

  console.error("[API Error]", err);
  return NextResponse.json(
    { error: message, code: "INTERNAL_ERROR" },
    { status: 500 }
  );
}
