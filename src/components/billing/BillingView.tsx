"use client";

import React, { useEffect, useState } from "react";
import { ArrowUpRight, Building2, CheckCircle2, CreditCard } from "lucide-react";
import {
  Button,
  Card,
  OutlinedTextField,
  PageHeader,
  ProgressBar,
  StatusChip,
  mapStatusToChipVariant,
} from "@/components/ui/m3";
import { formatPkr } from "@/core/money";
import type { PlanCode } from "@/db/schema/platform";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";

export default function BillingView({
  data,
  onReload,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [selectedPlan, setSelectedPlan] = useState<PlanCode>(
    data.entitlements.planCode
  );
  const [billingCycle, setBillingCycle] = useState<"MONTHLY" | "ANNUAL">(
    data.subscription?.billingCycle || "MONTHLY"
  );
  const [ibftInputs, setIbftInputs] = useState<Record<string, { ref: string; bank: string }>>({});
  const [ibftAccount, setIbftAccount] = useState<{
    bankName: string;
    accountTitle: string;
    iban: string;
  } | null>(null);
  const [ibftLoading, setIbftLoading] = useState(true);
  const [ibftError, setIbftError] = useState("");
  const [ibftRetryTick, setIbftRetryTick] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    setIbftLoading(true);
    setIbftError("");
    fetch("/api/tenant/billing", { cache: "no-store" })
      .then(async (r) => {
        const json = (await r.json().catch(() => null)) as {
          error?: string;
          ibftAccount?: { bankName: string; accountTitle: string; iban: string };
        } | null;
        if (!active) return;
        if (!r.ok) {
          setIbftError(json?.error || `Could not load IBFT bank instructions (HTTP ${r.status}).`);
          return;
        }
        if (json?.ibftAccount) setIbftAccount(json.ibftAccount);
      })
      .catch(() => {
        if (active) setIbftError("Could not load IBFT bank instructions. Check your connection.");
      })
      .finally(() => {
        if (active) setIbftLoading(false);
      });
    return () => {
      active = false;
    };
  }, [ibftRetryTick]);

  const activeStudents = data.students.filter((s) => s.status === "ACTIVE").length;

  async function handleGenerateProforma() {
    setSubmitting(true);
    try {
      const res = await fetch("/api/tenant/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CREATE_PROFORMA",
          planCode: selectedPlan,
          billingCycle,
          provider: "MANUAL_IBFT",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify(json.error || "Failed to generate proforma invoice.");
        return;
      }
      await onReload();
      onNotify(
        `Generated IBFT proforma ${json.invoice?.invoiceNo}. Transfer & submit your IBFT reference below.`
      );
    } catch {
      onNotify("Network error while generating proforma invoice.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitIbft(invoiceId: string) {
    const inv = data.billingInvoices.find((i) => i.id === invoiceId);
    const entry = ibftInputs[invoiceId] ?? {
      ref: inv?.ibftReferenceNo ?? "",
      bank: inv?.ibftBankName ?? "Meezan Bank",
    };
    if (!entry.ref.trim()) {
      onNotify("Enter your IBFT transaction reference number.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/tenant/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SUBMIT_IBFT",
          invoiceId,
          ibftReferenceNo: entry.ref.trim(),
          ibftBankName: entry.bank.trim() || "Bank Transfer",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify(json.error || "Failed to submit IBFT slip.");
        return;
      }
      setIbftInputs((prev) => {
        const next = { ...prev };
        delete next[invoiceId];
        return next;
      });
      await onReload();
      onNotify("IBFT reference submitted for Platform Admin review.");
    } catch {
      onNotify("Network error while submitting IBFT reference.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Subscription Plan & Pakistan IBFT Billing"
        subtitle="Manage student quotas, feature entitlements, and subscription renewals"
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <a
              href={
                process.env.NEXT_PUBLIC_MARKETING_SITE_URL ||
                "https://stacklyra.com"
              }
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 px-4 rounded-full bg-md-secondary-container text-md-on-secondary-container text-xs font-semibold inline-flex items-center shrink-0 whitespace-nowrap gap-1.5 hover:bg-md-primary-container transition"
            >
              <span>Compare &amp; Purchase on stacklyra.com</span>
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            </a>
            <StatusChip
              label={`${data.entitlements.planName} · ${data.tenant.status}`}
              variant={mapStatusToChipVariant(data.tenant.status)}
            />
          </div>
        }
      />

      {/* Current Entitlements */}
      <Card variant="tonal" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-base font-semibold">
              Active Plan: {data.entitlements.planName}
            </div>
            <div className="text-xs text-md-on-surface-variant">
              Student Seat Usage: {activeStudents} /{" "}
              {data.entitlements.maxStudents ?? "Unlimited"}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(data.entitlements.features).map(([k, enabled]) => (
              <StatusChip
                key={k}
                label={k}
                variant={enabled ? "success" : "neutral"}
              />
            ))}
          </div>
        </div>
        {data.entitlements.maxStudents && (
          <ProgressBar
            value={activeStudents}
            max={data.entitlements.maxStudents}
            tone="quota"
          />
        )}
      </Card>

      {/* Plan Upgrade & IBFT Proforma */}
      <Card className="space-y-4">
        <div className="flex items-center gap-2.5">
          <CreditCard className="w-5 h-5 text-md-primary shrink-0" />
          <h3 className="text-base font-semibold">
            Upgrade or Renew via IBFT Bank Transfer
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {data.plans.map((p) => {
            const priceMinor =
              billingCycle === "ANNUAL"
                ? p.annualPriceMinor
                : p.monthlyPriceMinor;
            return (
              <button
                key={p.code}
                type="button"
                onClick={() => setSelectedPlan(p.code)}
                className={`p-4 rounded-xl text-left transition ${
                  selectedPlan === p.code
                    ? "bg-md-primary-container text-md-on-primary-container ring-2 ring-md-primary"
                    : "bg-md-surface-container-low hover:bg-md-surface-container-high"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm">{p.name}</span>
                  {selectedPlan === p.code && (
                    <CheckCircle2 className="w-4 h-4 text-md-primary shrink-0" />
                  )}
                </div>
                <div className="font-mono text-lg font-semibold mt-1">
                  {formatPkr(priceMinor)}
                </div>
                <div className="text-xs opacity-80 mt-0.5">
                  {p.maxStudents
                    ? `Up to ${p.maxStudents} students`
                    : "Unlimited students"}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="w-full sm:w-56">
            <OutlinedTextField
              label="Billing Cycle"
              value={billingCycle}
              onChange={(v) => setBillingCycle(v as "MONTHLY" | "ANNUAL")}
              options={[
                { value: "MONTHLY", label: "Monthly" },
                { value: "ANNUAL", label: "Annual (Save 2 Months)" },
              ]}
            />
          </div>
          <Button
            variant="filled"
            disabled={submitting}
            onClick={handleGenerateProforma}
          >
            {submitting ? "Generating…" : "Generate IBFT Proforma Invoice"}
          </Button>
        </div>

        <div className="p-4 rounded-xl bg-md-surface-container-low text-xs space-y-1.5">
          <div className="font-semibold flex items-center gap-1.5 text-md-on-surface">
            <Building2 className="w-4 h-4 text-md-primary shrink-0" />
            StackLyra IBFT / Raast Bank Instructions
          </div>
          {ibftLoading && !ibftAccount ? (
            <div className="text-md-on-surface-variant">Loading bank transfer details…</div>
          ) : ibftError && !ibftAccount ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-md-error">
              <span>{ibftError}</span>
              <Button
                variant="text"
                size="sm"
                onClick={() => setIbftRetryTick((t) => t + 1)}
              >
                Retry
              </Button>
            </div>
          ) : ibftAccount ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-md-on-surface">
              <div>
                <span className="text-md-on-surface-variant block">Bank</span>
                <span className="font-medium">{ibftAccount.bankName}</span>
              </div>
              <div>
                <span className="text-md-on-surface-variant block">Account Title</span>
                <span className="font-medium">{ibftAccount.accountTitle}</span>
              </div>
              <div>
                <span className="text-md-on-surface-variant block">IBAN</span>
                <span className="font-mono font-semibold break-all">{ibftAccount.iban}</span>
              </div>
            </div>
          ) : (
            <div className="text-md-on-surface-variant">
              Transfer to StackLyra Technologies and submit your IBFT reference on
              any pending proforma invoice below. Platform Admin approves activation
              within minutes.
            </div>
          )}
        </div>
      </Card>

      {/* Invoices List */}
      <Card className="space-y-4">
        <h3 className="text-base font-semibold">Billing Invoices</h3>
        {data.billingInvoices.length === 0 ? (
          <div className="text-xs text-md-on-surface-variant">
            No billing invoices generated yet.
          </div>
        ) : (
          <div className="space-y-3">
            {data.billingInvoices.map((inv) => {
              const entry = ibftInputs[inv.id] ?? {
                ref: inv.ibftReferenceNo ?? "",
                bank: inv.ibftBankName ?? "Meezan Bank",
              };
              const canSubmitIbft =
                inv.status === "PROFORMA_PENDING" || inv.status === "FAILED";
              return (
              <div
                key={inv.id}
                className="p-4 rounded-xl bg-md-surface-container-low space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold">
                      {inv.invoiceNo}
                    </span>
                    <StatusChip
                      label={inv.status}
                      variant={mapStatusToChipVariant(inv.status)}
                    />
                  </div>
                  <span className="font-mono text-sm font-semibold">
                    {formatPkr(inv.amountMinor)} ({inv.billingCycle})
                  </span>
                </div>

                {inv.reviewNotes && (
                  <div className="text-xs text-md-on-surface-variant">
                    Review note: <span className="text-md-on-surface">{inv.reviewNotes}</span>
                  </div>
                )}

                {canSubmitIbft && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                    <OutlinedTextField
                      label="IBFT Reference #"
                      mono
                      value={entry.ref}
                      onChange={(val) =>
                        setIbftInputs((prev) => ({
                          ...prev,
                          [inv.id]: { ...entry, ref: val },
                        }))
                      }
                      placeholder="e.g. TXN-8849201"
                    />
                    <OutlinedTextField
                      label="Sender Bank"
                      value={entry.bank}
                      onChange={(val) =>
                        setIbftInputs((prev) => ({
                          ...prev,
                          [inv.id]: { ...entry, bank: val },
                        }))
                      }
                    />
                    <div className="flex items-center">
                      <Button
                        variant="filled"
                        disabled={submitting}
                        onClick={() => handleSubmitIbft(inv.id)}
                      >
                        {inv.status === "FAILED" ? "Resubmit IBFT Proof" : "Submit IBFT Proof"}
                      </Button>
                    </div>
                  </div>
                )}

                {inv.ibftReferenceNo && (
                  <div className="text-xs font-mono text-md-on-surface-variant">
                    Submitted IBFT Ref: {inv.ibftReferenceNo} ({inv.ibftBankName})
                  </div>
                )}
              </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
