"use client";

import React from "react";
import { AlertTriangle, Clock, Lock } from "lucide-react";
import { Button } from "@/components/ui/m3";
import type { TenantStatus } from "@/db/schema/platform";

export function BillingBanner({
  status,
  trialEndsAt,
  isReadOnlyLocked,
  onOpenBilling,
}: {
  status: TenantStatus;
  trialEndsAt: string | null;
  isReadOnlyLocked: boolean;
  /** Omit when the signed-in role can't manage billing: the banner then shows no action button. */
  onOpenBilling?: () => void;
}) {
  if (status === "ACTIVE" && !isReadOnlyLocked) return null;

  if (isReadOnlyLocked || status === "SUSPENDED" || status === "CANCELLED") {
    return (
      <div className="mb-5 rounded-2xl bg-md-error-container text-md-on-error-container px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Lock className="w-5 h-5 shrink-0" />
          <div className="text-sm">
            <span className="font-semibold">Read-Only Lock Active:</span>{" "}
            Your school data is safely preserved, but edits are paused until
            your subscription is renewed.
          </div>
        </div>
        {onOpenBilling && (
<Button variant="filled" size="sm" onClick={onOpenBilling}>
          Renew Subscription
        </Button>
)}
      </div>
    );
  }

  if (status === "PAST_DUE") {
    return (
      <div className="mb-5 rounded-2xl bg-md-warning-container text-md-on-warning-container px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <div className="text-sm">
            <span className="font-semibold">Grace Period Active:</span>{" "}
            Subscription invoice is past due. Submit IBFT reference or settle
            payment to avoid read-only lock.
          </div>
        </div>
        {onOpenBilling && (
<Button variant="tonal" size="sm" onClick={onOpenBilling}>
          Resolve Billing
        </Button>
)}
      </div>
    );
  }

  const daysLeft = trialEndsAt
    ? Math.max(
        0,
        Math.ceil(
          (new Date(trialEndsAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
        )
      )
    : 14;

  return (
    <div className="mb-5 rounded-2xl bg-md-surface-container-low border border-md-outline-variant/60 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3 text-sm text-md-on-surface-variant">
        <Clock className="w-4 h-4 text-md-primary shrink-0" />
        <span>
          <strong className="text-md-on-surface">14-Day Free Trial:</strong>{" "}
          {daysLeft} day{daysLeft === 1 ? "" : "s"} remaining. All data persists
          seamlessly when you activate a plan.
        </span>
      </div>
      {onOpenBilling && (
<Button variant="text" size="sm" onClick={onOpenBilling}>
        Activate Plan
      </Button>
)}
    </div>
  );
}
