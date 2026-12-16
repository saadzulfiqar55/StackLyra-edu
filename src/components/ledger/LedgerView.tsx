"use client";

import React, { useState } from "react";
import { hasTenantPermission } from "@/core/auth/permissions";
import { FileDown, Lock, RotateCcw, ShieldAlert, Unlock } from "lucide-react";
import {
  Button,
  Card,
  EmptyState,
  PageHeader,
  StatusChip,
} from "@/components/ui/m3";
import { formatPkr } from "@/core/money";
import { schoolInfoFromBootstrap, withPdfModule } from "@/lib/pdf/school-info";
import type { WorkspaceBootstrapData, WorkspaceTab } from "@/lib/workspace-types";

export default function LedgerView({
  data,
  onReload,
  onNotify,
  onNavigate,
}: {
  data: WorkspaceBootstrapData;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
  onNavigate: (tab: WorkspaceTab) => void;
}) {
  const [busy, setBusy] = useState(false);

  const canClosePeriods = hasTenantPermission(data.actor.role, "accounting:period:close");
  const canReverse = hasTenantPermission(data.actor.role, "accounting:journal:reverse");

  if (!data.entitlements.features.ledger) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Double-Entry General Ledger"
          subtitle="Available on Growth & Enterprise plans"
        />
        <Card className="max-w-xl space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-md-warning-container text-md-on-warning-container flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5 shrink-0" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold">
                Growth Plan Required for Full General Ledger
              </h3>
              <p className="text-xs text-md-on-surface-variant">
                Your school&apos;s fee challans and receipts are already recording balanced paisa journals safely under the hood. Upgrade to Growth to inspect Chart of Accounts, reversals, and fiscal period locks.
              </p>
            </div>
          </div>
          <Button variant="filled" onClick={() => onNavigate("billing")}>
            Upgrade to Growth Plan
          </Button>
        </Card>
      </div>
    );
  }

  async function togglePeriodLock(periodKey: string, isLocked: boolean) {
    setBusy(true);
    try {
      const res = await fetch("/api/tenant/fiscal-periods", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ periodKey, isLocked }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Failed to update fiscal period (HTTP ${res.status}).`);
        return;
      }
      await onReload();
      onNotify(`Fiscal period ${periodKey} ${isLocked ? "locked" : "reopened"}.`);
    } catch {
      onNotify("Network error while updating fiscal period. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function reverseEntry(entryId: string, voucherNo: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/tenant/ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REVERSE",
          entryId,
          reason: `Append-only reversal of ${voucherNo}`,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Failed to reverse journal entry (HTTP ${res.status}).`);
        return;
      }
      await onReload();
      onNotify(`Posted append-only reversal for ${voucherNo}.`);
    } catch {
      onNotify("Network error while reversing journal entry. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Double-Entry Ledger & Fiscal Controls"
        subtitle="Integer-paisa accounting invariant enforced by PostgreSQL deferred constraint trigger"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="tonal"
              size="sm"
              icon={<FileDown className="w-4 h-4" />}
              onClick={async () => {
                const ok = await withPdfModule(
                  (pdf) => pdf.downloadLedgerReportPdf(schoolInfoFromBootstrap(data), data.ledger),
                  onNotify
                );
                if (ok) onNotify("Downloaded Trial Balance & General Ledger PDF.");
              }}
            >
              Ledger &amp; Trial Balance PDF
            </Button>
            <Button
              variant="outlined"
              size="sm"
              icon={<FileDown className="w-4 h-4" />}
              onClick={async () => {
                const ok = await withPdfModule(
                  (pdf) => pdf.downloadAuditTrailPdf(schoolInfoFromBootstrap(data), data.auditLogs ?? []),
                  onNotify
                );
                if (ok) onNotify("Downloaded Audit Trail PDF.");
              }}
            >
              Audit Trail PDF
            </Button>
          </div>
        }
      />

      {/* Chart of Accounts */}
      <Card className="space-y-4">
        <h3 className="text-base font-semibold">Chart of Accounts</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {data.ledger.accounts.map((acc) => (
            <div
              key={acc.id}
              className="p-3.5 rounded-xl bg-md-surface-container-low flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-xs font-mono text-md-primary font-semibold">
                  {acc.code} · {acc.type}
                </div>
                <div className="text-sm font-medium truncate">{acc.name}</div>
              </div>
              <div className="text-right font-mono text-xs font-semibold tabular-nums shrink-0 whitespace-nowrap">
                {formatPkr(acc.netBalanceMinor)}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Fiscal Periods */}
      <Card variant="tonal" className="space-y-3">
        <h3 className="text-base font-semibold">Fiscal Periods</h3>
        <div className="flex flex-wrap gap-3">
          {data.ledger.fiscalPeriods.map((fp) => (
            <div
              key={fp.id}
              className="p-3 rounded-xl bg-md-surface-container-lowest border border-md-outline-variant/60 flex flex-wrap items-center gap-3"
            >
              <div>
                <div className="text-sm font-medium">{fp.label}</div>
                <div className="text-xs font-mono text-md-on-surface-variant">
                  {fp.periodKey}
                </div>
              </div>
              <StatusChip
                label={fp.isLocked ? "LOCKED" : "OPEN"}
                variant={fp.isLocked ? "error" : "success"}
              />
              {canClosePeriods && (
              <Button
                variant="outlined"
                size="sm"
                disabled={busy}
                icon={
                  fp.isLocked ? (
                    <Unlock className="w-3.5 h-3.5" />
                  ) : (
                    <Lock className="w-3.5 h-3.5" />
                  )
                }
                onClick={() => togglePeriodLock(fp.periodKey, !fp.isLocked)}
              >
                {fp.isLocked ? "Reopen" : "Close Period"}
              </Button>
              )}
            </div>
          ))}
        </div>
      </Card>

      {/* Journal Entries */}
      <Card className="space-y-4">
        <h3 className="text-base font-semibold">
          Immutable Double-Entry Journal Vouchers
        </h3>
        {data.ledger.entries.length === 0 ? (
          <EmptyState
            title="No journal entries yet"
            subtitle="Challans and fee receipts will automatically post balanced double-entry vouchers here."
          />
        ) : (
          <div className="space-y-3">
            {data.ledger.entries.map((entry) => (
              <div
                key={entry.id}
                className="p-4 rounded-xl bg-md-surface-container-low space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-semibold text-md-primary">
                      {entry.voucherNo}
                    </span>
                    <StatusChip label={entry.sourceType} variant="neutral" />
                    {entry.isReversed && (
                      <StatusChip label="REVERSED" variant="warning" />
                    )}
                    <span className="text-xs font-mono text-md-on-surface-variant">
                      {entry.entryDate}
                    </span>
                  </div>
                  {/* Fee journals are reversed from the Fees module so challans stay in sync. */}
                  {canReverse && !entry.isReversed && entry.sourceType === "MANUAL_VOUCHER" && (
                    <Button
                      variant="outlined"
                      size="sm"
                      disabled={busy}
                      icon={<RotateCcw className="w-3.5 h-3.5" />}
                      onClick={() => reverseEntry(entry.id, entry.voucherNo)}
                    >
                      Post Reversal
                    </Button>
                  )}
                </div>
                <div className="text-sm font-medium">{entry.description}</div>
                <div className="grid grid-cols-1 gap-1 text-xs font-mono">
                  {entry.lines.map((l) => (
                    <div
                      key={l.id}
                      className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 bg-md-surface-container-lowest px-3 py-1.5 rounded-lg"
                    >
                      <span className="truncate min-w-0">{l.accountLabel}</span>
                      <div className="flex items-center gap-3 sm:gap-4 tabular-nums shrink-0 whitespace-nowrap">
                        <span className="text-md-primary">
                          DR {l.debitMinor > 0 ? formatPkr(l.debitMinor) : "—"}
                        </span>
                        <span className="text-md-tertiary">
                          CR {l.creditMinor > 0 ? formatPkr(l.creditMinor) : "—"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
