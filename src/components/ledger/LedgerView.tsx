"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { hasTenantPermission } from "@/core/auth/permissions";
import { ClipboardList, FileDown, Lock, RotateCcw, Search, ShieldAlert, Unlock } from "lucide-react";
import {
  Button,
  Card,
  CompactSelect,
  EmptyState,
  PageHeader,
  PaginationBar,
  StatusChip,
} from "@/components/ui/m3";
import { formatPkr } from "@/core/money";
import { schoolInfoFromBootstrap, withPdfModule } from "@/lib/pdf/school-info";
import type { WorkspaceBootstrapData, WorkspaceTab } from "@/lib/workspace-types";

type LedgerPayload = WorkspaceBootstrapData["ledger"];
type AuditLogRow = NonNullable<WorkspaceBootstrapData["auditLogs"]>[number];

const AUDIT_MODULES = [
  "ALL",
  "SIS",
  "FEES",
  "ACCOUNTING",
  "ATTENDANCE",
  "EXAMS",
  "ADMISSIONS",
  "TIMETABLE",
  "PAYROLL",
  "USERS",
  "SETTINGS",
] as const;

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

  // Server-paginated Journal Vouchers (defaults to page 1 from bootstrap)
  const [ledgerData, setLedgerData] = useState<LedgerPayload>(data.ledger);
  const [journalPage, setJournalPage] = useState(data.ledger.pagination?.page ?? 1);
  const [journalLimit, setJournalLimit] = useState(data.ledger.pagination?.limit ?? 25);
  const [journalLoading, setJournalLoading] = useState(false);

  // Server-paginated Immutable Audit Trail (lazy loaded)
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [auditPage, setAuditPage] = useState(1);
  const [auditLimit, setAuditLimit] = useState(25);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditModule, setAuditModule] = useState<string>("ALL");
  const [auditSearch, setAuditSearch] = useState("");
  const [auditQuery, setAuditQuery] = useState("");
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState("");

  const canClosePeriods = hasTenantPermission(data.actor.role, "accounting:period:close");
  const canReverse = hasTenantPermission(data.actor.role, "accounting:journal:reverse");
  const canViewPayroll = hasTenantPermission(data.actor.role, "payroll:view");
  const hasLedger = data.entitlements.features.ledger;

  // Keep page 1 synced whenever workspace bootstrap refreshes.
  useEffect(() => {
    if (journalPage === 1 && journalLimit === (data.ledger.pagination?.limit ?? 25)) {
      setLedgerData(data.ledger);
    }
  }, [data.ledger, journalPage, journalLimit]);

  const journalAbortRef = useRef<AbortController | null>(null);
  const auditAbortRef = useRef<AbortController | null>(null);

  const fetchJournalPage = useCallback(
    async (page: number, limit: number) => {
      journalAbortRef.current?.abort();
      const ctrl = new AbortController();
      journalAbortRef.current = ctrl;
      setJournalLoading(true);
      try {
        const res = await fetch(
          `/api/tenant/ledger?page=${encodeURIComponent(String(page))}&limit=${encodeURIComponent(String(limit))}`,
          { cache: "no-store", signal: ctrl.signal }
        );
        const json = (await res.json().catch(() => ({}))) as LedgerPayload & { error?: string };
        if (ctrl.signal.aborted) return;
        if (!res.ok) {
          onNotify(json.error || `Failed to load journal vouchers (HTTP ${res.status}).`);
          return;
        }
        setLedgerData(json);
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        onNotify("Network error while loading journal vouchers.");
      } finally {
        if (!ctrl.signal.aborted) setJournalLoading(false);
      }
    },
    [onNotify]
  );

  const fetchAuditPage = useCallback(
    async (page = auditPage, limit = auditLimit, mod = auditModule, q = auditQuery) => {
      if (!hasLedger) return;
      auditAbortRef.current?.abort();
      const ctrl = new AbortController();
      auditAbortRef.current = ctrl;
      setAuditLoading(true);
      setAuditError("");
      try {
        const qs = new URLSearchParams({
          page: String(page),
          limit: String(limit),
        });
        if (mod && mod !== "ALL") qs.set("module", mod);
        if (q.trim()) qs.set("search", q.trim());
        const res = await fetch(`/api/tenant/audit-logs?${qs.toString()}`, {
          cache: "no-store",
          signal: ctrl.signal,
        });
        const json = (await res.json().catch(() => ({}))) as {
          logs?: AuditLogRow[];
          pagination?: { total: number };
          error?: string;
        };
        if (ctrl.signal.aborted) return;
        if (!res.ok) {
          setAuditError(json.error || `Failed to load audit trail (HTTP ${res.status}).`);
          return;
        }
        setAuditLogs(json.logs ?? []);
        setAuditTotal(json.pagination?.total ?? 0);
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setAuditError("Network error while loading audit trail.");
      } finally {
        if (!ctrl.signal.aborted) setAuditLoading(false);
      }
    },
    [hasLedger, auditPage, auditLimit, auditModule, auditQuery]
  );

  useEffect(() => {
    return () => {
      journalAbortRef.current?.abort();
      auditAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      setAuditQuery(auditSearch);
      setAuditPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [auditSearch]);

  useEffect(() => {
    if (!hasLedger) return;
    void fetchAuditPage(auditPage, auditLimit, auditModule, auditQuery);
  }, [hasLedger, auditPage, auditLimit, auditModule, auditQuery, fetchAuditPage]);

  if (!hasLedger) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Double-Entry General Ledger"
          subtitle="Available on Growth & Enterprise plans"
        />
        <Card className="space-y-4">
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
      await fetchJournalPage(journalPage, journalLimit);
      await fetchAuditPage(1, auditLimit, auditModule, auditQuery);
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
      await fetchJournalPage(journalPage, journalLimit);
      await fetchAuditPage(1, auditLimit, auditModule, auditQuery);
      onNotify(`Posted append-only reversal for ${voucherNo}.`);
    } catch {
      onNotify("Network error while reversing journal entry. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const journalTotal = ledgerData.pagination?.total ?? ledgerData.entries.length;
  const visibleAuditModules = canViewPayroll
    ? AUDIT_MODULES
    : AUDIT_MODULES.filter((m) => m !== "PAYROLL");

  return (
    <div className="space-y-5">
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
                  (pdf) => pdf.downloadLedgerReportPdf(schoolInfoFromBootstrap(data), ledgerData),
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
                  (pdf) => pdf.downloadAuditTrailPdf(schoolInfoFromBootstrap(data), auditLogs),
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
          {ledgerData.accounts.map((acc) => (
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
          {ledgerData.fiscalPeriods.map((fp) => (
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

      {/* Journal Entries (Server-Paginated) */}
      <Card className="space-y-4">
        <h3 className="text-base font-semibold">
          Immutable Double-Entry Journal Vouchers
        </h3>
        {ledgerData.entries.length === 0 ? (
          <EmptyState
            title="No journal entries yet"
            subtitle="Challans and fee receipts will automatically post balanced double-entry vouchers here."
          />
        ) : (
          <div className="space-y-3">
            {ledgerData.entries.map((entry) => (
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
        <PaginationBar
          page={journalPage}
          pageSize={journalLimit}
          total={journalTotal}
          loading={journalLoading}
          onPageChange={(next) => {
            setJournalPage(next);
            void fetchJournalPage(next, journalLimit);
          }}
          onPageSizeChange={(nextLimit) => {
            setJournalLimit(nextLimit);
            setJournalPage(1);
            void fetchJournalPage(1, nextLimit);
          }}
          itemLabel="vouchers"
        />
      </Card>

      {/* School Audit Trail (Server-Paginated) */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-md-primary shrink-0" />
            <h3 className="text-base font-semibold">School Audit Trail</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <CompactSelect
              value={auditModule}
              onChange={(next) => {
                setAuditModule(next);
                setAuditPage(1);
              }}
              prefixLabel="Module"
              variant="chip"
              options={visibleAuditModules.map((m) => ({
                value: m,
                label: m === "ALL" ? "All" : m,
              }))}
            />
            <div className="h-9 px-3.5 rounded-full bg-md-surface-container-low border border-md-outline-variant/60 flex items-center gap-2 w-full sm:w-64 min-w-0">
              <Search className="w-4 h-4 text-md-on-surface-variant shrink-0" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Search actor, action, summary…"
                className="w-full min-w-0 bg-transparent text-xs outline-none text-md-on-surface"
              />
            </div>
          </div>
        </div>

        {auditError && (
          <div className="p-3 rounded-xl bg-md-error-container text-md-on-error-container text-xs flex items-center justify-between gap-2">
            <span>{auditError}</span>
            <Button variant="tonal" size="sm" onClick={() => void fetchAuditPage()}>
              Retry
            </Button>
          </div>
        )}

        {auditLoading && auditLogs.length === 0 ? (
          <p className="text-sm text-md-on-surface-variant">Loading audit trail…</p>
        ) : auditLogs.length === 0 ? (
          <p className="text-sm text-md-on-surface-variant">No audit events match your filter.</p>
        ) : (
          <div className="space-y-2">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="p-3 rounded-xl bg-md-surface-container-low flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <StatusChip label={log.module} variant="neutral" />
                    <StatusChip label={log.action} variant="primary" />
                    <span className="font-medium text-md-on-surface">
                      {log.actorName} ({log.actorRole})
                    </span>
                  </div>
                  <div className="text-md-on-surface-variant">{log.summary}</div>
                </div>
                <span className="font-mono text-md-on-surface-variant shrink-0 whitespace-nowrap">
                  {new Date(log.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}

        <PaginationBar
          page={auditPage}
          pageSize={auditLimit}
          total={auditTotal}
          loading={auditLoading}
          onPageChange={setAuditPage}
          onPageSizeChange={(next) => {
            setAuditLimit(next);
            setAuditPage(1);
          }}
          itemLabel="audit events"
        />
      </Card>
    </div>
  );
}
