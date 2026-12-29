"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, HandCoins, ShieldAlert, XCircle } from "lucide-react";
import { Button, Card, ConfirmDialog, EmptyState, M3Select, StatusChip } from "@/components/ui/m3";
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
import { HrModal } from "./HrFormFields";

export default function AdvancesPanel({
  directory,
  canManage,
  canApproveHr,
  onReload,
  onNotify,
}: {
  directory: StaffDirectory | null;
  canManage: boolean;
  canApproveHr: boolean;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [advances, setAdvances] = useState<StaffAdvance[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState({
    staffId: "",
    amount: "",
    installment: "",
    issuedOn: todayIso(),
    mode: "CASH" as PaymentMode,
    notes: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [advanceIdempotencyKey, setAdvanceIdempotencyKey] = useState(() => newIdempotencyKey());
  const [busy, setBusy] = useState(false);

  const [approveTarget, setApproveTarget] = useState<StaffAdvance | null>(null);
  const [rejectTarget, setRejectTarget] = useState<StaffAdvance | null>(null);
  const [rejectReason, setRejectReason] = useState("");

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
      const res = await staffApi<{ advance: { voucherNo: string | null; approvalStatus: string } }>(
        "/api/tenant/payroll/advances",
        {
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
        }
      );
      onNotify(
        res.advance.approvalStatus === "PENDING_APPROVAL"
          ? "Advance request submitted for School Owner approval."
          : `Advance recorded · voucher ${res.advance.voucherNo}. It will be recovered from payroll.`
      );
      setAdvanceIdempotencyKey(newIdempotencyKey());
      setForm({ ...form, staffId: "", amount: "", installment: "", notes: "" });
      await Promise.all([load(), onReload()]);
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmApprove() {
    if (!approveTarget) return;
    setBusy(true);
    try {
      const res = await staffApi<{ voucherNo: string | null }>(
        `/api/tenant/payroll/advances/${approveTarget.id}/decision`,
        { method: "POST", json: { decision: "APPROVE" } }
      );
      onNotify(`Advance approved & posted${res.voucherNo ? ` · voucher ${res.voucherNo}` : ""}.`);
      setApproveTarget(null);
      await Promise.all([load(), onReload()]);
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmReject(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectTarget) return;
    setBusy(true);
    try {
      await staffApi(`/api/tenant/payroll/advances/${rejectTarget.id}/decision`, {
        method: "POST",
        json: { decision: "REJECT", reason: rejectReason.trim() },
      });
      onNotify(`Rejected advance request for ${rejectTarget.staffName}.`);
      setRejectTarget(null);
      setRejectReason("");
      await Promise.all([load(), onReload()]);
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const active = (directory?.staff ?? []).filter(
    (s) => s.status === "ACTIVE" && s.approvalStatus === "APPROVED"
  );
  const pendingCount = (advances ?? []).filter((a) => a.approvalStatus === "PENDING_APPROVAL").length;
  const err = (k: string) => (errors[k] ? <span className="text-md-error">{errors[k]}</span> : null);
  const bad = (k: string) => (errors[k] ? "border-md-error ring-2 ring-md-error/15" : "");

  return (
    <div className="space-y-5">
      {pendingCount > 0 && (canApproveHr || canManage) && (
        <Card className="bg-md-warning-container/30 border border-md-warning/40 flex items-center gap-2.5 py-3 text-xs">
          <ShieldAlert className="w-4 h-4 text-md-warning shrink-0" />
          <span>
            <strong>{pendingCount}</strong> staff advance request{pendingCount === 1 ? "" : "s"} awaiting{" "}
            <strong>School Owner approval</strong> before any cash or bank ledger entry is posted.
          </span>
        </Card>
      )}

      {canManage && (
        <Card className="space-y-4">
          <div>
            <h3 className="text-base font-semibold">
              {canApproveHr ? "Give an advance or loan" : "Request a staff advance or loan"}
            </h3>
            <p className="text-xs text-md-on-surface-variant">
              {canApproveHr
                ? "Paid out now from cash or bank, then recovered from salary in monthly instalments when payroll is finalised."
                : "Submitted to the School Owner for approval. No cash/bank ledger entry is posted until approved."}
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Staff member</span>
              <M3Select
                ariaLabel="Staff member"
                value={form.staffId}
                triggerClassName={`${inputClass} w-full ${bad("staffId")}`}
                onChange={(v) => setForm({ ...form, staffId: v })}
                options={[
                  { value: "", label: "Choose…" },
                  ...active.map((s) => ({ value: s.id, label: `${s.fullName} (${s.employeeCode})` })),
                ]}
              />
              {err("staffId")}
            </label>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Amount (PKR)</span>
              <input
                inputMode="decimal"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                className={`${inputClass} w-full font-mono ${bad("amount")}`}
              />
              {err("amount")}
            </label>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Recover per month (PKR)</span>
              <input
                inputMode="decimal"
                value={form.installment}
                onChange={(e) => setForm({ ...form, installment: e.target.value })}
                className={`${inputClass} w-full font-mono ${bad("installment")}`}
              />
              {err("installment")}
            </label>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Date given</span>
              <input
                type="date"
                value={form.issuedOn}
                max={todayIso()}
                onChange={(e) => setForm({ ...form, issuedOn: e.target.value })}
                className={`${inputClass} w-full`}
              />
            </label>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Paid from</span>
              <M3Select
                ariaLabel="Paid from"
                value={form.mode}
                triggerClassName={`${inputClass} w-full`}
                onChange={(v) => setForm({ ...form, mode: v as PaymentMode })}
                options={(["CASH", "BANK_TRANSFER"] as const).map((m) => ({ value: m, label: MODE_LABEL[m] }))}
              />
            </label>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Notes</span>
              <input
                value={form.notes}
                maxLength={300}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className={`${inputClass} w-full`}
              />
            </label>
          </div>
          <div className="flex justify-end">
            <Button variant="filled" size="sm" disabled={busy} onClick={issue} icon={<HandCoins className="w-4 h-4" />}>
              {busy ? "Saving…" : canApproveHr ? "Record advance" : "Request Owner approval"}
            </Button>
          </div>
        </Card>
      )}

      <Card className="space-y-3">
        <h3 className="text-base font-semibold">Advances &amp; loans</h3>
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
                  {canApproveHr && <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Approval</th>}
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
                      {a.approvalStatus === "PENDING_APPROVAL" ? (
                        <StatusChip label="Pending Owner" variant="warning" />
                      ) : a.approvalStatus === "REJECTED" ? (
                        <div className="space-y-0.5">
                          <StatusChip label="Rejected" variant="error" />
                          {a.rejectionReason && (
                            <div className="text-[11px] text-md-error max-w-[140px] truncate" title={a.rejectionReason}>
                              {a.rejectionReason}
                            </div>
                          )}
                        </div>
                      ) : (
                        <StatusChip
                          label={a.outstandingMinor > 0 ? "Recovering" : "Recovered"}
                          variant={a.outstandingMinor > 0 ? "warning" : "success"}
                        />
                      )}
                    </td>
                    {canApproveHr && (
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        {a.approvalStatus === "PENDING_APPROVAL" ? (
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="filled"
                              size="sm"
                              disabled={busy}
                              icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                              onClick={() => setApproveTarget(a)}
                            >
                              Approve
                            </Button>
                            <Button
                              variant="outlined"
                              size="sm"
                              disabled={busy}
                              icon={<XCircle className="w-3.5 h-3.5" />}
                              onClick={() => {
                                setRejectTarget(a);
                                setRejectReason("");
                              }}
                            >
                              Reject
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-md-on-surface-variant">—</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={Boolean(approveTarget)}
        busy={busy}
        title={approveTarget ? `Approve advance for ${approveTarget.staffName}?` : ""}
        description={
          approveTarget
            ? `This approves ${pkr(approveTarget.amountMinor)} paid via ${MODE_LABEL[approveTarget.paymentMode]} (recovered at ${pkr(approveTarget.monthlyInstallmentMinor)}/month) and immediately posts the accounting voucher to the ledger.`
            : ""
        }
        confirmLabel="Approve & Post"
        onCancel={() => setApproveTarget(null)}
        onConfirm={confirmApprove}
      />

      <HrModal
        open={Boolean(rejectTarget)}
        onClose={() => !busy && setRejectTarget(null)}
        title={rejectTarget ? `Reject Advance · ${rejectTarget.staffName}` : ""}
        maxWidth="max-w-md"
      >
        <form onSubmit={confirmReject} className="space-y-4">
          <label className="block text-xs space-y-1">
            <span className="text-md-on-surface-variant">Reason for rejection *</span>
            <textarea
              required
              rows={3}
              maxLength={400}
              value={rejectReason}
              placeholder="Explain why this advance request is rejected…"
              onChange={(e) => setRejectReason(e.target.value)}
              className={`${inputClass} w-full`}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="text" onClick={() => setRejectTarget(null)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="filled" disabled={busy || !rejectReason.trim()}>
              {busy ? "Rejecting…" : "Reject Request"}
            </Button>
          </div>
        </form>
      </HrModal>
    </div>
  );
}
