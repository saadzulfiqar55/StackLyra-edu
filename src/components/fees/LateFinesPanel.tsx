"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Gavel, Save } from "lucide-react";
import { Button, Card, ConfirmDialog, EmptyState, M3Select, StatusChip } from "@/components/ui/m3";
import { hasTenantPermission } from "@/core/auth/permissions";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import { isAbortError } from "@/components/exams/exam-api";
import { feeApi, inputClass, monthLabel, pkr, todayIso } from "./fee-extras-api";

interface Overdue {
  rule: { mode: "NONE" | "FIXED" | "PER_DAY"; amountMinor: number; graceDays: number; maxMinor: number };
  asOf: string;
  challans: Array<{
    id: string;
    challanNo: string;
    billingMonth: string;
    dueDate: string;
    balanceMinor: number;
    lateFeeMinor: number;
    lateFeeWaivedMinor: number;
    studentName: string;
    admissionNo: string;
    daysLate: number;
    fineDueMinor: number;
  }>;
}

const describeRule = (r: Overdue["rule"]) =>
  r.mode === "NONE"
    ? "Late fines are off."
    : r.mode === "FIXED"
    ? `${pkr(r.amountMinor)} once a challan is more than ${r.graceDays} day(s) late.`
    : `${pkr(r.amountMinor)} per day after ${r.graceDays} grace day(s)${r.maxMinor ? `, at most ${pkr(r.maxMinor)}` : ""}.`;

export default function LateFinesPanel({
  data,
  onReload,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const role = data.actor.role;
  const canSetRule = hasTenantPermission(role, "settings:manage");
  const canApply = hasTenantPermission(role, "fees:challan:generate");
  const canWaive = hasTenantPermission(role, "fees:discount:manage");
  const [asOf, setAsOf] = useState(todayIso());
  const [d, setD] = useState<Overdue | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [rule, setRule] = useState({ mode: "NONE", amount: "", grace: "0", max: "" });
  const ruleLoadedRef = React.useRef(false);
  const abortRef = React.useRef<AbortController | null>(null);
  const [confirmApply, setConfirmApply] = useState(false);
  const [waiving, setWaiving] = useState<Overdue["challans"][number] | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (forceSyncRule = false) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);
      setLoadError("");
      try {
        const res = await feeApi<Overdue>(`/api/tenant/fees/fines?asOf=${asOf}`, {
          signal: ctrl.signal,
        });
        setD(res);
        if (!ruleLoadedRef.current || forceSyncRule) {
          ruleLoadedRef.current = true;
          setRule({
            mode: res.rule.mode,
            amount: res.rule.amountMinor ? String(res.rule.amountMinor / 100) : "",
            grace: String(res.rule.graceDays),
            max: res.rule.maxMinor ? String(res.rule.maxMinor / 100) : "",
          });
        }
      } catch (e) {
        if (isAbortError(e)) return;
        const msg = (e as Error).message || "Could not load late fine details.";
        setLoadError(msg);
        onNotify(msg);
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    },
    [asOf, onNotify]
  );

  useEffect(() => {
    void load();
    return () => abortRef.current?.abort();
  }, [load]);

  async function saveRule() {
    const amount = Number(rule.amount || 0);
    if (rule.mode !== "NONE" && !(amount > 0)) {
      setError("Enter the fine amount.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await feeApi("/api/tenant/fees/fines/settings", {
        method: "PUT",
        json: { lateFineMode: rule.mode, lateFineAmountPkr: amount, lateFineGraceDays: Number(rule.grace || 0), lateFineMaxPkr: Number(rule.max || 0) },
      });
      onNotify("Late fine rule saved.");
      await load(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    setBusy(true);
    try {
      const res = await feeApi<{ applied: number; totalMinor: number }>("/api/tenant/fees/fines", { method: "POST", json: { asOf } });
      onNotify(res.applied ? `Fines of ${pkr(res.totalMinor)} added to ${res.applied} challans.` : "No new fines were due.");
      setConfirmApply(false);
      await Promise.all([load(), onReload()]);
    } catch (e) {
      onNotify((e as Error).message);
      setConfirmApply(false);
    } finally {
      setBusy(false);
    }
  }

  async function waive() {
    if (!waiving) return;
    setBusy(true);
    try {
      const res = await feeApi<{ waivedMinor: number }>(`/api/tenant/fees/challans/${waiving.id}/waive-fine`, { method: "POST", json: { reason } });
      onNotify(`Waived ${pkr(res.waivedMinor)} on ${waiving.challanNo}.`);
      setWaiving(null);
      setReason("");
      await Promise.all([load(), onReload()]);
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const due = d?.challans.filter((c) => c.fineDueMinor > 0) ?? [];
  const totalDue = due.reduce((t, c) => t + c.fineDueMinor, 0);

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <div>
          <h3 className="text-base font-semibold">Late fine rule</h3>
          <p className="text-xs text-md-on-surface-variant">
            {d ? describeRule(d.rule) : loading ? "Loading…" : loadError || "Rule unavailable."}{" "}
            Fines go to the Late Fee Fines income account.
          </p>
        </div>
        {canSetRule && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Fine</span>
                <M3Select
                  ariaLabel="Fine type"
                  value={rule.mode}
                  onChange={(v) => setRule({ ...rule, mode: v })}
                  options={[
                    { value: "NONE", label: "No late fine" },
                    { value: "FIXED", label: "Fixed amount once" },
                    { value: "PER_DAY", label: "Amount per day late" },
                  ]}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">{rule.mode === "PER_DAY" ? "Per day (PKR)" : "Amount (PKR)"}</span>
                <input inputMode="decimal" disabled={rule.mode === "NONE"} value={rule.amount} onChange={(e) => setRule({ ...rule, amount: e.target.value })} className={`${inputClass} w-full font-mono`} />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Grace days after due date</span>
                <input inputMode="numeric" disabled={rule.mode === "NONE"} value={rule.grace} onChange={(e) => setRule({ ...rule, grace: e.target.value.replace(/\D/g, "").slice(0, 2) })} className={`${inputClass} w-full font-mono`} />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Maximum fine (PKR, optional)</span>
                <input inputMode="decimal" disabled={rule.mode !== "PER_DAY"} value={rule.max} onChange={(e) => setRule({ ...rule, max: e.target.value })} className={`${inputClass} w-full font-mono`} />
              </label>
            </div>
            {error && <p className="text-sm text-md-error font-medium" role="alert">{error}</p>}
            <div className="flex justify-end">
              <Button variant="tonal" size="sm" disabled={busy} icon={<Save className="w-4 h-4" />} onClick={saveRule}>
                Save rule
              </Button>
            </div>
          </>
        )}
      </Card>

      <Card className="space-y-3">
        <div className="flex flex-wrap items-center gap-3 justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs flex items-center gap-2">
              <span className="text-md-on-surface-variant">Overdue as of</span>
              <input type="date" value={asOf} max={todayIso()} onChange={(e) => setAsOf(e.target.value)} className={inputClass} />
            </label>
            {d && <StatusChip label={`${d.challans.length} overdue · new fines ${pkr(totalDue)}`} variant={due.length ? "warning" : "neutral"} />}
          </div>
          {canApply && (
            <Button variant="filled" size="sm" disabled={busy || due.length === 0 || d?.rule.mode === "NONE"} icon={<Gavel className="w-4 h-4" />} onClick={() => setConfirmApply(true)}>
              Apply fines ({due.length})
            </Button>
          )}
        </div>
        {loading && !d ? (
          <p className="text-sm text-md-on-surface-variant">Loading…</p>
        ) : loadError && !d ? (
          <div className="space-y-2.5">
            <p className="text-sm font-medium text-md-error" role="alert">
              {loadError}
            </p>
            <Button variant="tonal" size="sm" onClick={() => void load()}>
              Retry
            </Button>
          </div>
        ) : !d || d.challans.length === 0 ? (
          <EmptyState title="No overdue challans" subtitle="Unpaid challans past their due date appear here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm md-table">
              <thead>
                <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Student</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Challan</th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Days late</th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Balance</th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Fine charged</th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">New fine</th>
                  <th className="py-2.5 px-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-md-divider/60">
                {d.challans.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 px-3">
                      <div className="font-medium">{c.studentName}</div>
                      <div className="text-xs text-md-on-surface-variant">{c.admissionNo}</div>
                    </td>
                    <td className="py-2.5 px-3 text-xs">
                      <div className="font-mono">{c.challanNo}</div>
                      <div className="text-md-on-surface-variant">
                        {monthLabel(c.billingMonth)} · due {c.dueDate}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs">{c.daysLate}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap">{pkr(c.balanceMinor)}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap">
                      {c.lateFeeMinor ? pkr(c.lateFeeMinor) : "—"}
                      {c.lateFeeWaivedMinor > 0 && <div className="text-[10px] text-md-on-surface-variant">waived {pkr(c.lateFeeWaivedMinor)}</div>}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap">{c.fineDueMinor ? pkr(c.fineDueMinor) : "—"}</td>
                    <td className="py-2.5 px-3 text-right">
                      {canWaive && c.lateFeeMinor > 0 && (
                        <Button variant="text" size="sm" onClick={() => setWaiving(c)}>
                          Waive
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={confirmApply}
        busy={busy}
        title={`Add fines to ${due.length} challans?`}
        description={`A total of ${pkr(totalDue)} will be added to the balances and posted to the ledger. Running it again later only adds the extra days.`}
        confirmLabel="Apply fines"
        onConfirm={apply}
        onCancel={() => setConfirmApply(false)}
      />
      {waiving && (
        <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] md-anim-fade flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <Card className="w-full max-w-md max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog">
            <h3 className="text-base font-semibold">Waive fine on {waiving.challanNo}?</h3>
            <p className="text-xs text-md-on-surface-variant">
              {pkr(waiving.lateFeeMinor)} will be removed from {waiving.studentName}&apos;s balance. It won&apos;t be charged again for this challan.
            </p>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Reason (optional)</span>
              <input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} className={`${inputClass} w-full`} />
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="text" size="sm" disabled={busy} onClick={() => setWaiving(null)}>
                Cancel
              </Button>
              <Button variant="filled" size="sm" disabled={busy} onClick={waive}>
                Waive fine
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
