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
    return NextResponse.json(
      {
        error: err.errors[0]?.message || "Invalid request payload.",
        code: "VALIDATION_ERROR",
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
