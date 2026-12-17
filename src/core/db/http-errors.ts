import crypto from "node:crypto";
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
    message: string,
    public readonly retryAfterSec?: number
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
    const headers: Record<string, string> = {};
    if (err.httpStatus === 429 && err.retryAfterSec && err.retryAfterSec > 0) {
      headers["Retry-After"] = String(Math.ceil(err.retryAfterSec));
    }
    return NextResponse.json(
      {
        error: err.message,
        code: err.code,
      },
      { status: err.httpStatus, headers }
    );
  }

  if (err instanceof ZodError) {
    // `fieldErrors` maps a top-level field name to its first message so forms
    // can highlight the exact input; `error` names the field for toast-only UIs.
    const fieldErrors: Record<string, string> = {};
    for (const issue of err.issues) {
      const key = issue.path.length > 0 ? String(issue.path[0]) : "_form";
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    const first = err.issues[0];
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
        issues: err.issues,
      },
      { status: 400 }
    );
  }

  const pg = postgresErrorInfo(err);
  if (pg) {
    const mapped = mapPostgresError(pg);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message, code: mapped.code },
        { status: mapped.status }
      );
    }
  }

  // Unexpected failure: log everything server-side, return nothing internal.
  const requestId = crypto.randomUUID();
  console.error(`[API Error] requestId=${requestId}`, err);
  return NextResponse.json(
    {
      error: `Something went wrong on our side. Please try again; if it keeps happening, contact support with reference ${requestId.slice(0, 8)}.`,
      code: "INTERNAL_ERROR",
      requestId,
    },
    { status: 500 }
  );
}

interface PgErrorInfo {
  code: string;
  constraint?: string;
}

/** node-postgres errors may arrive directly or wrapped in `cause` by the ORM. */
function postgresErrorInfo(err: unknown): PgErrorInfo | null {
  const candidates = [err, (err as { cause?: unknown })?.cause];
  for (const c of candidates) {
    if (c && typeof c === "object" && "code" in c && typeof (c as { code: unknown }).code === "string") {
      const code = (c as { code: string }).code;
      if (/^[0-9A-Z]{5}$/.test(code)) {
        return { code, constraint: (c as { constraint?: string }).constraint };
      }
    }
  }
  return null;
}

const CONSTRAINT_MESSAGES: Record<string, string> = {
  fee_challans_active_month_uidx:
    "A challan already exists for this student and month (another generation may have just run). Refresh and try again.",
  enrollments_tenant_year_sec_roll_uidx: "That roll number is already used in this section.",
  users_tenant_username_uidx: "That username already exists in this school.",
  tenants_slug_uidx: "That workspace slug is already taken.",
  classes_tenant_campus_name_uidx: "A class with that name already exists.",
  sections_tenant_class_name_uidx: "A section with that name already exists in this class.",
};

function mapPostgresError(
  pg: PgErrorInfo
): { status: number; code: string; message: string } | null {
  switch (pg.code) {
    case "23505": // unique_violation
      return {
        status: 409,
        code: "DUPLICATE",
        message:
          (pg.constraint && CONSTRAINT_MESSAGES[pg.constraint]) ||
          "This conflicts with an existing record.",
      };
    case "23503": // foreign_key_violation
      return {
        status: 409,
        code: "REFERENCE_CONFLICT",
        message:
          "This record is linked to other records (or references one that doesn't exist), so the change was not applied.",
      };
    case "23001": // restrict_violation (append-only ledger guards)
      return {
        status: 409,
        code: "LEDGER_IMMUTABLE",
        message: "Posted ledger entries can't be changed. Post a reversal instead.",
      };
    case "22P02": // invalid_text_representation (e.g. malformed UUID)
      return {
        status: 400,
        code: "INVALID_IDENTIFIER",
        message: "The supplied identifier or value is invalid.",
      };
    case "22007": // invalid_datetime_format
    case "22008": // datetime_field_overflow (e.g. 2026-02-31)
      return {
        status: 400,
        code: "INVALID_DATE",
        message: "Please provide a valid calendar date.",
      };
    case "23514": // check_violation
      return {
        status: 400,
        code: "CONSTRAINT_VIOLATION",
        message: "One or more values failed a data integrity constraint.",
      };
    case "22003": // numeric_value_out_of_range
      return {
        status: 400,
        code: "VALUE_OUT_OF_RANGE",
        message: "One or more numeric values are outside the allowed range.",
      };
    case "40001": // serialization_failure
    case "40P01": // deadlock_detected
      return {
        status: 409,
        code: "CONCURRENT_UPDATE",
        message: "Someone else changed this at the same time. Please retry.",
      };
    default:
      return null;
  }
}
