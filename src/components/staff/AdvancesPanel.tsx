"use client";

import React, { useCallback, useEffect, useState } from "react";
import { HandCoins } from "lucide-react";
import { Button, Card, EmptyState, M3Select, StatusChip } from "@/components/ui/m3";
import {
  fromRupeeInput,
  inputClass,
  MODE_LABEL,
  newIdempotencyKey,
  pkr,
  staffApi,
  todayIso,
  type PaymentMode,
  type StaffAdvance,
  type StaffDirectory,
} from "./staff-api";

export default function AdvancesPanel({
  directory,
  canManage,
  onReload,
  onNotify,
}: {
  directory: StaffDirectory | null;
  canManage: boolean;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [advances, setAdvances] = useState<StaffAdvance[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState({ staffId: "", amount: "", installment: "", issuedOn: todayIso(), mode: "CASH" as PaymentMode, notes: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [advanceIdempotencyKey, setAdvanceIdempotencyKey] = useState(() => newIdempotencyKey());
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      setAdvances((await staffApi<{ advances: StaffAdvance[] }>("/api/tenant/payroll/advances")).advances);
    } catch (e) {
      const msg = (e as Error).message || "Could not load advances.";
      setLoadError(msg);
      onNotify(msg);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  async function issue() {
    const amount = fromRupeeInput(form.amount);
    const installment = fromRupeeInput(form.installment);
    const errs: Record<string, string> = {};
    if (!form.staffId) errs.staffId = "Choose a staff member.";
    if (!amount || Number.isNaN(amount)) errs.amount = "Enter the advance amount.";
    if (!installment || Number.isNaN(installment)) errs.installment = "Enter the monthly instalment.";
    else if (amount && installment > amount) errs.installment = "Instalment can't be more than the advance.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const res = await staffApi<{ advance: { voucherNo: string } }>("/api/tenant/payroll/advances", {
        method: "POST",
        json: {
          staffId: form.staffId,
          amountMinor: amount,
          monthlyInstallmentMinor: installment,
          issuedOn: form.issuedOn,
          paymentMode: form.mode,
          notes: form.notes,
          idempotencyKey: advanceIdempotencyKey,
        },
      });
      onNotify(`Advance recorded · voucher ${res.advance.voucherNo}. It will be recovered from payroll.`);
      setAdvanceIdempotencyKey(newIdempotencyKey());
      setForm({ ...form, staffId: "", amount: "", installment: "", notes: "" });
      await Promise.all([load(), onReload()]);
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const active = (directory?.staff ?? []).filter((s) => s.status === "ACTIVE");
  const err = (k: string) => (errors[k] ? <span className="text-md-error">{errors[k]}</span> : null);
  const bad = (k: string) => (errors[k] ? "border-md-error ring-2 ring-md-error/15" : "");

  return (
    <div className="space-y-6">
      {canManage && (
        <Card className="space-y-4">
          <div>
            <h3 className="text-base font-semibold">Give an advance or loan</h3>
            <p className="text-xs text-md-on-surface-variant">
              Paid out now from cash or bank, then recovered from salary in monthly instalments when payroll is finalised.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Staff member</span>
              <M3Select
                ariaLabel="Staff member"
                value={form.staffId}
                onChange={(v) => setForm({ ...form, staffId: v })}
                options={[{ value: "", label: "Choose…" }, ...active.map((s) => ({ value: s.id, label: `${s.fullName} (${s.employeeCode})` }))]}
              />
              {err("staffId")}
            </label>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Amount (PKR)</span>
              <input inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className={`${inputClass} w-full font-mono ${bad("amount")}`} />
              {err("amount")}
            </label>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Recover per month (PKR)</span>
              <input inputMode="decimal" value={form.installment} onChange={(e) => setForm({ ...form, installment: e.target.value })} className={`${inputClass} w-full font-mono ${bad("installment")}`} />
              {err("installment")}
            </label>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Date given</span>
              <input type="date" value={form.issuedOn} max={todayIso()} onChange={(e) => setForm({ ...form, issuedOn: e.target.value })} className={`${inputClass} w-full`} />
            </label>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Paid from</span>
              <M3Select
                ariaLabel="Paid from"
                value={form.mode}
                onChange={(v) => setForm({ ...form, mode: v as PaymentMode })}
                options={(["CASH", "BANK_TRANSFER"] as const).map((m) => ({ value: m, label: MODE_LABEL[m] }))}
              />
            </label>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Notes</span>
              <input value={form.notes} maxLength={300} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={`${inputClass} w-full`} />
            </label>
          </div>
          <div className="flex justify-end">
            <Button variant="filled" size="sm" disabled={busy} onClick={issue} icon={<HandCoins className="w-4 h-4" />}>
              {busy ? "Saving…" : "Record advance"}
            </Button>
          </div>
        </Card>
      )}

      <Card className="space-y-3">
        <h3 className="text-base font-semibold">Advances & loans</h3>
        {loading && advances === null ? (
          <p className="text-sm text-md-on-surface-variant">Loading…</p>
        ) : loadError && advances === null ? (
          <div className="space-y-2.5">
            <p className="text-sm font-medium text-md-error" role="alert">
              {loadError}
            </p>
            <Button variant="tonal" size="sm" onClick={() => void load()}>
              Retry
            </Button>
          </div>
        ) : !advances || advances.length === 0 ? (
          <EmptyState title="No advances" subtitle="Salary advances and staff loans will be listed here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm md-table">
              <thead>
                <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Date</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Staff</th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Amount</th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Per month</th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Recovered</th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Outstanding</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-md-divider/60">
                {advances.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2.5 px-3 text-xs whitespace-nowrap">{a.issuedOn}</td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium">{a.staffName}</div>
                      <div className="text-xs text-md-on-surface-variant">
                        {a.employeeCode} · {MODE_LABEL[a.paymentMode]}
                        {a.notes ? ` · ${a.notes}` : ""}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap">{pkr(a.amountMinor)}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap">{pkr(a.monthlyInstallmentMinor)}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap">{pkr(a.recoveredMinor)}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs font-semibold whitespace-nowrap">{pkr(a.outstandingMinor)}</td>
                    <td className="py-2.5 px-3">
                      <StatusChip label={a.outstandingMinor > 0 ? "Recovering" : "Recovered"} variant={a.outstandingMinor > 0 ? "warning" : "success"} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
