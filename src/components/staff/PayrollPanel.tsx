"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Banknote, CheckCircle2, FileDown, Printer, RefreshCw, RotateCcw, Save, Send, Trash2, Wallet, XCircle } from "lucide-react";
import { Button, Card, ConfirmDialog, EmptyState, M3Select, StatCard, StatusChip } from "@/components/ui/m3";
import { withPdfModule, type PdfSchoolInfo } from "@/lib/pdf/school-info";
import {
  fromRupeeInput,
  inputClass,
  MODE_LABEL,
  newIdempotencyKey,
  pkr,
  staffApi,
  toRupeeInput,
  todayIso,
  type PaymentMode,
  type Payslip,
  type PayrollRunDetail,
  type PayrollRunSummary,
} from "./staff-api";

type Adjust = { bonus: string; other: string; advance: string; absence: string; remarks: string };

function previousMonthKey() {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

const statusChip = (s: Payslip["status"]) =>
  s === "PAID" ? <StatusChip label="Paid" variant="success" /> : s === "PARTIAL" ? <StatusChip label="Part paid" variant="warning" /> : <StatusChip label="Unpaid" variant="neutral" />;

export default function PayrollPanel({
  school,
  canManage,
  canApproveHr,
  canPay,
  onStatusChanged,
  onNotify,
}: {
  school: PdfSchoolInfo;
  canManage: boolean;
  canApproveHr: boolean;
  canPay: boolean;
  onStatusChanged?: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [runs, setRuns] = useState<PayrollRunSummary[] | null>(null);
  const [runsLoading, setRunsLoading] = useState(true);
  const [runsError, setRunsError] = useState("");
  const [runId, setRunId] = useState("");
  const [detail, setDetail] = useState<PayrollRunDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [month, setMonth] = useState(previousMonthKey());
  const [deductAbsences, setDeductAbsences] = useState(true);
  const [adjust, setAdjust] = useState<Record<string, Adjust>>({});
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<null | "SUBMIT" | "FINALIZE" | "DELETE" | "REOPEN">(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [pay, setPay] = useState<null | { slips: Payslip[]; amount: string; mode: PaymentMode; date: string; ref: string; idempotencyKey: string }>(null);
  const detailAbortRef = React.useRef<AbortController | null>(null);

  const loadRuns = useCallback(async () => {
    setRunsLoading(true);
    setRunsError("");
    try {
      const res = await staffApi<{ runs: PayrollRunSummary[] }>("/api/tenant/payroll/runs");
      setRuns(res.runs);
      setRunId((cur) => (cur && res.runs.some((r) => r.id === cur) ? cur : res.runs[0]?.id ?? ""));
    } catch (e) {
      const msg = (e as Error).message || "Could not load payroll runs.";
      setRunsError(msg);
      onNotify(msg);
    } finally {
      setRunsLoading(false);
    }
  }, [onNotify]);

  const loadDetail = useCallback(async () => {
    detailAbortRef.current?.abort();
    if (!runId) {
      setDetail(null);
      setDetailError("");
      setDetailLoading(false);
      return;
    }
    const ctrl = new AbortController();
    detailAbortRef.current = ctrl;
    setDetailLoading(true);
    setDetailError("");
    setDetail(null);
    try {
      const res = await staffApi<PayrollRunDetail>(`/api/tenant/payroll/runs/${runId}`, {
        signal: ctrl.signal,
      });
      setDetail(res);
      setAdjust(
        Object.fromEntries(
          res.payslips.map((p) => [
            p.id,
            {
              bonus: toRupeeInput(p.bonusMinor),
              other: toRupeeInput(p.otherDeductionMinor),
              advance: toRupeeInput(p.advanceRecoveryMinor),
              absence: toRupeeInput(p.absenceDeductionMinor),
              remarks: p.remarks,
            },
          ])
        )
      );
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      const msg = (e as Error).message || "Could not load payroll details.";
      setDetailError(msg);
      onNotify(msg);
    } finally {
      if (!ctrl.signal.aborted) setDetailLoading(false);
    }
  }, [runId, onNotify]);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);
  useEffect(() => {
    void loadDetail();
    return () => detailAbortRef.current?.abort();
  }, [loadDetail]);

  const refresh = async () => {
    await Promise.all([loadRuns(), loadDetail(), ...(onStatusChanged ? [onStatusChanged()] : [])]);
  };

  useEffect(() => {
    if (!pay && !rejectOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        setPay(null);
        setRejectOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pay, rejectOpen, busy]);

  async function act<T>(fn: () => Promise<T>, ok: (r: T) => string) {
    setBusy(true);
    try {
      const r = await fn();
      onNotify(ok(r));
      await refresh();
      return true;
    } catch (e) {
      onNotify((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function createRun() {
    setBusy(true);
    try {
      const res = await staffApi<{ run: { id: string }; payslipCount: number }>("/api/tenant/payroll/runs", {
        method: "POST",
        json: { periodKey: month, deductAbsences },
      });
      onNotify(`Generated ${res.payslipCount} payslip(s). Review them, then finalise.`);
      setRunId(res.run.id);
      await loadRuns();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const isDraft = detail?.run.status === "DRAFT" || detail?.run.status === "REJECTED";
  const isPendingApproval = detail?.run.status === "PENDING_APPROVAL";
  const isFinalized = detail?.run.status === "FINALIZED";
  const changed = (p: Payslip) => {
    const a = adjust[p.id];
    if (!a) return false;
    return (
      fromRupeeInput(a.bonus) !== p.bonusMinor ||
      fromRupeeInput(a.other) !== p.otherDeductionMinor ||
      fromRupeeInput(a.advance) !== p.advanceRecoveryMinor ||
      fromRupeeInput(a.absence) !== p.absenceDeductionMinor ||
      a.remarks !== p.remarks
    );
  };
  const anyChanged = detail?.payslips.some(changed) ?? false;

  async function saveSlip(p: Payslip) {
    const a = adjust[p.id];
    const vals = [a.bonus, a.other, a.advance, a.absence].map(fromRupeeInput);
    if (vals.some(Number.isNaN)) return onNotify("Enter amounts as numbers, e.g. 2500.");
    await act(
      () =>
        staffApi(`/api/tenant/payroll/payslips/${p.id}`, {
          method: "PATCH",
          json: {
            bonusMinor: vals[0],
            otherDeductionMinor: vals[1],
            advanceRecoveryMinor: vals[2],
            absenceDeductionMinor: vals[3],
            remarks: a.remarks,
          },
        }),
      () => `Updated ${p.staffName}'s payslip.`
    );
  }

  const unpaid = useMemo(() => detail?.payslips.filter((p) => p.netMinor - p.paidMinor > 0) ?? [], [detail]);

  async function submitPay() {
    if (!pay) return;
    const single = pay.slips.length === 1;
    const amount = single ? fromRupeeInput(pay.amount) : undefined;
    if (single && (!amount || Number.isNaN(amount))) return onNotify("Enter the amount to pay.");
    const ok = await act(
      () =>
        staffApi<{ paidCount: number; totalMinor: number; voucherNo: string }>("/api/tenant/payroll/pay", {
          method: "POST",
          json: {
            payments: pay.slips.map((s) => ({ payslipId: s.id, ...(single ? { amountMinor: amount } : {}) })),
            paymentMode: pay.mode,
            paidOn: pay.date,
            referenceNo: pay.ref,
            idempotencyKey: pay.idempotencyKey,
          },
        }),
      (r) => `Paid ${pkr(r.totalMinor)} to ${r.paidCount} staff member(s) · voucher ${r.voucherNo}.`
    );
    if (ok) setPay(null);
  }

  const runOptions = (runs ?? []).map((r) => ({
    value: r.id,
    label: `${r.label} · ${
      r.status === "DRAFT"
        ? "Draft"
        : r.status === "PENDING_APPROVAL"
        ? "Awaiting Owner"
        : r.status === "REJECTED"
        ? "Rejected"
        : r.paidMinor >= r.netMinor
        ? "Paid"
        : "Finalised"
    }`,
  }));

  return (
    <div className="space-y-6">
      <Card className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <label className="block text-xs space-y-1 min-w-[240px]">
            <span className="text-md-on-surface-variant">Payroll month</span>
            <M3Select
              ariaLabel="Payroll run"
              value={runId}
              triggerClassName={`${inputClass} w-full`}
              onChange={setRunId}
              options={runOptions.length ? runOptions : [{ value: "", label: runs ? "No payroll runs yet" : "Loading…" }]}
            />
          </label>
          {canManage && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">New run for</span>
                <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={`${inputClass} w-44`} />
              </label>
              <label className="flex items-center gap-2 text-xs h-9">
                <input type="checkbox" checked={deductAbsences} onChange={(e) => setDeductAbsences(e.target.checked)} className="w-4 h-4 shrink-0" />
                Deduct absences
              </label>
              <Button variant="filled" size="sm" disabled={busy || !month} onClick={createRun} icon={<Wallet className="w-4 h-4" />}>
                Generate payroll
              </Button>
            </div>
          )}
        </div>
      </Card>

      {runsLoading && runs === null ? (
        <Card>
          <p className="text-sm text-md-on-surface-variant">Loading payroll runs…</p>
        </Card>
      ) : runsError && runs === null ? (
        <Card className="space-y-2.5">
          <p className="text-sm font-medium text-md-error" role="alert">
            {runsError}
          </p>
          <Button variant="tonal" size="sm" onClick={() => void loadRuns()}>
            Retry
          </Button>
        </Card>
      ) : detailLoading && !detail ? (
        <Card>
          <p className="text-sm text-md-on-surface-variant">Loading payroll sheet…</p>
        </Card>
      ) : detailError && !detail ? (
        <Card className="space-y-2.5">
          <p className="text-sm font-medium text-md-error" role="alert">
            {detailError}
          </p>
          <Button variant="tonal" size="sm" onClick={() => void loadDetail()}>
            Retry
          </Button>
        </Card>
      ) : !detail ? (
        <Card>
          <EmptyState
            title={runs?.length ? "Choose a payroll month" : "No payroll yet"}
            subtitle={
              canManage
                ? "Set each staff member's salary under the Staff tab, mark attendance, then generate payroll for a month."
                : "Payroll runs appear here once the accountant generates them."
            }
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Gross pay" value={pkr(detail.totals.grossMinor)} icon={<Wallet className="w-5 h-5" />} chipLabel={`${detail.payslips.length} staff`} chipVariant="primary" />
            <StatCard label="Deductions" value={pkr(detail.totals.deductionsMinor)} icon={<RotateCcw className="w-5 h-5" />} chipLabel="Absence, tax, advances" chipVariant="neutral" />
            <StatCard
              label="Net payable"
              value={pkr(detail.totals.netMinor)}
              icon={<Banknote className="w-5 h-5" />}
              chipLabel={
                isFinalized
                  ? "Approved & Finalised"
                  : isPendingApproval
                  ? "Awaiting Owner"
                  : detail.run.status === "REJECTED"
                  ? "Rejected"
                  : "Draft"
              }
              chipVariant={
                isFinalized ? "success" : detail.run.status === "REJECTED" ? "error" : "warning"
              }
            />
            <StatCard
              label="Paid so far"
              value={pkr(detail.totals.paidMinor)}
              icon={<CheckCircle2 className="w-5 h-5" />}
              chipLabel={detail.totals.paidMinor >= detail.totals.netMinor && isFinalized ? "All paid" : `${pkr(detail.totals.netMinor - detail.totals.paidMinor)} due`}
              chipVariant={detail.totals.paidMinor >= detail.totals.netMinor && isFinalized ? "success" : "warning"}
            />
          </div>

          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold">Payroll · {detail.run.label}</h3>
                <p className="text-xs text-md-on-surface-variant">
                  {detail.run.daysInPeriod} days · absences {detail.run.deductAbsences ? "deducted" : "not deducted"} · posts to the ledger on {detail.run.postingDate}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="tonal"
                  size="sm"
                  icon={<FileDown className="w-4 h-4" />}
                  onClick={async () => {
                    const ok = await withPdfModule(
                      (pdf) => pdf.downloadSalarySheetPdf(school, detail),
                      onNotify
                    );
                    if (ok) onNotify(`Downloaded Salary Sheet PDF (${detail.run.label}).`);
                  }}
                >
                  Salary Sheet PDF
                </Button>
                <Button variant="outlined" size="sm" icon={<Printer className="w-4 h-4" />} onClick={() => window.open(`/print/payroll/salary-sheet?runId=${detail.run.id}`, "_blank", "noopener,noreferrer")}>
                  Print sheet
                </Button>
                <Button variant="outlined" size="sm" icon={<Printer className="w-4 h-4" />} onClick={() => window.open(`/print/payroll/payslips?runId=${detail.run.id}`, "_blank", "noopener,noreferrer")}>
                  Payslips (Print / PDF)
                </Button>
                {canManage && isDraft && (
                  <>
                    <Button variant="text" size="sm" disabled={busy} icon={<Trash2 className="w-4 h-4" />} onClick={() => setConfirm("DELETE")}>
                      Delete
                    </Button>
                    <Button
                      variant="outlined"
                      size="sm"
                      disabled={busy}
                      icon={<RefreshCw className="w-4 h-4" />}
                      onClick={() =>
                        act(
                          () => staffApi<{ payslipCount: number }>(`/api/tenant/payroll/runs/${detail.run.id}/recalculate`, { method: "POST" }),
                          (r) => `Recalculated ${r.payslipCount} payslip(s) from current salaries and attendance.`
                        )
                      }
                    >
                      Recalculate
                    </Button>
                    {canApproveHr ? (
                      <Button variant="filled" size="sm" disabled={busy || anyChanged} title={anyChanged ? "Save your payslip changes first" : undefined} icon={<CheckCircle2 className="w-4 h-4" />} onClick={() => setConfirm("FINALIZE")}>
                        Approve &amp; Finalise
                      </Button>
                    ) : (
                      <Button variant="filled" size="sm" disabled={busy || anyChanged} title={anyChanged ? "Save your payslip changes first" : undefined} icon={<Send className="w-4 h-4" />} onClick={() => setConfirm("SUBMIT")}>
                        Submit to Owner
                      </Button>
                    )}
                  </>
                )}
                {canApproveHr && isPendingApproval && (
                  <>
                    <Button
                      variant="outlined"
                      size="sm"
                      disabled={busy}
                      icon={<XCircle className="w-4 h-4" />}
                      onClick={() => {
                        setRejectReason("");
                        setRejectOpen(true);
                      }}
                    >
                      Reject
                    </Button>
                    <Button
                      variant="filled"
                      size="sm"
                      disabled={busy}
                      icon={<CheckCircle2 className="w-4 h-4" />}
                      onClick={() => setConfirm("FINALIZE")}
                    >
                      Approve &amp; Finalise
                    </Button>
                  </>
                )}
                {isFinalized && (
                  <>
                    {canApproveHr && detail.payments.length === 0 && (
                      <Button variant="text" size="sm" disabled={busy} icon={<RotateCcw className="w-4 h-4" />} onClick={() => setConfirm("REOPEN")}>
                        Reopen
                      </Button>
                    )}
                    {canPay && unpaid.length > 0 && (
                      <Button
                        variant="filled"
                        size="sm"
                        disabled={busy}
                        icon={<Banknote className="w-4 h-4" />}
                        onClick={() => setPay({ slips: unpaid, amount: "", mode: "BANK_TRANSFER", date: todayIso(), ref: "", idempotencyKey: newIdempotencyKey() })}
                      >
                        Pay all due ({unpaid.length})
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>

            {detail.run.status === "REJECTED" && (
              <div className="p-3 rounded-xl bg-md-error-container/40 border border-md-error/30 text-xs text-md-on-surface">
                <strong>Rejected by School Owner:</strong> {detail.run.rejectionReason || "Please review and resubmit."} Adjust payslips below and submit again for approval.
              </div>
            )}

            {isPendingApproval && (
              <div className="p-3 rounded-xl bg-md-warning-container/40 border border-md-warning/30 text-xs">
                {canApproveHr
                  ? "HR has submitted this payroll run for your review. Approve & Finalise to post salaries to the ledger, or Reject with feedback."
                  : "Submitted and locked while awaiting School Owner approval. Once approved, salaries will post to the ledger and unlock for disbursement."}
              </div>
            )}

            {isDraft && canManage && (
              <div className="p-3 rounded-xl bg-md-surface-container text-xs">
                {canApproveHr
                  ? "Draft: adjust bonuses, other deductions, advance recovery or absence deductions, then save each row. Approving & finalising posts the salary expense to the ledger."
                  : "Draft: adjust bonuses, other deductions, advance recovery or absence deductions, save each row, then click Submit to Owner for approval."}
              </div>
            )}

            {detail.payslips.length === 0 ? (
              <p className="text-sm text-md-on-surface-variant">No payslips in this run.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm md-table">
                  <thead>
                    <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Staff</th>
                      <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Basic + allow.</th>
                      <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Absence</th>
                      <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Bonus</th>
                      <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Tax etc.</th>
                      <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Other ded.</th>
                      <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Advance</th>
                      <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Net</th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">{isDraft ? "" : "Paid"}</th>
                      <th className="py-2.5 px-3" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-md-divider/60">
                    {detail.payslips.map((p) => {
                      const a = adjust[p.id];
                      const edit = isDraft && canManage && a;
                      const moneyInput = (k: keyof Adjust, label: string) => (
                        <input
                          inputMode="decimal"
                          value={a[k]}
                          placeholder="0"
                          aria-label={`${label} for ${p.staffName}`}
                          onChange={(e) => setAdjust({ ...adjust, [p.id]: { ...a, [k]: e.target.value } })}
                          className={`${inputClass} w-24 text-right font-mono ${Number.isNaN(fromRupeeInput(a[k])) ? "border-md-error" : ""}`}
                        />
                      );
                      return (
                        <tr key={p.id} className="align-top">
                          <td className="py-2.5 px-3">
                            <div className="font-medium">{p.staffName}</div>
                            <div className="text-xs text-md-on-surface-variant">
                              {p.employeeCode}
                              {p.designation ? ` · ${p.designation}` : ""}
                              {p.unpaidDays ? ` · ${p.unpaidDays} unpaid day(s)` : ""}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap">{pkr(p.basicMinor + p.allowancesMinor)}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap">{edit ? moneyInput("absence", "Absence deduction") : p.absenceDeductionMinor ? pkr(p.absenceDeductionMinor) : "—"}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap">{edit ? moneyInput("bonus", "Bonus") : p.bonusMinor ? pkr(p.bonusMinor) : "—"}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap">{p.withholdingsMinor ? pkr(p.withholdingsMinor) : "—"}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap">{edit ? moneyInput("other", "Other deduction") : p.otherDeductionMinor ? pkr(p.otherDeductionMinor) : "—"}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap">{edit ? moneyInput("advance", "Advance recovery") : p.advanceRecoveryMinor ? pkr(p.advanceRecoveryMinor) : "—"}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold whitespace-nowrap">{pkr(p.netMinor)}</td>
                          <td className="py-2.5 px-3">
                            {isFinalized && (
                              <div className="space-y-1">
                                {statusChip(p.status)}
                                {p.status === "PARTIAL" && <div className="text-[11px] font-mono">{pkr(p.paidMinor)}</div>}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex justify-end gap-1">
                              {edit && (
                                <Button variant="text" size="sm" disabled={busy || !changed(p)} onClick={() => saveSlip(p)} icon={<Save className="w-4 h-4" />}>
                                  Save
                                </Button>
                              )}
                              <Button variant="icon" size="sm" aria-label={`Print payslip for ${p.staffName}`} title="Print payslip" icon={<Printer className="w-4 h-4" />} onClick={() => window.open(`/print/payroll/payslips?runId=${p.runId}&payslipId=${p.id}`, "_blank", "noopener,noreferrer")} />
                              {canPay && isFinalized && p.netMinor > p.paidMinor && (
                                <Button
                                  variant="text"
                                  size="sm"
                                  disabled={busy}
                                  onClick={() =>
                                    setPay({ slips: [p], amount: toRupeeInput(p.netMinor - p.paidMinor), mode: p.paymentMode, date: todayIso(), ref: "", idempotencyKey: newIdempotencyKey() })
                                  }
                                >
                                  Pay
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {detail.payments.length > 0 && (
            <Card className="space-y-3">
              <h3 className="text-base font-semibold">Salary payments</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm md-table">
                  <thead>
                    <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Date</th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Staff</th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Mode</th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Reference</th>
                      <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-md-divider/60">
                    {detail.payments.map((x) => (
                      <tr key={x.id}>
                        <td className="py-2.5 px-3 text-xs whitespace-nowrap">{x.paidOn}</td>
                        <td className="py-2.5 px-3">{x.staffName}</td>
                        <td className="py-2.5 px-3 text-xs whitespace-nowrap">{MODE_LABEL[x.paymentMode]}</td>
                        <td className="py-2.5 px-3 text-xs">{x.referenceNo || "—"}</td>
                        <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">{pkr(x.amountMinor)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}

      {pay && (
        <div
          className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] md-anim-fade flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !busy) setPay(null);
          }}
        >
          <Card className="w-full max-w-md space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog">
            <h3 className="text-base font-semibold">
              {pay.slips.length === 1 ? `Pay ${pay.slips[0].staffName}` : `Pay ${pay.slips.length} staff members`}
            </h3>
            {pay.slips.length === 1 ? (
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">
                  Amount (PKR) · due {pkr(pay.slips[0].netMinor - pay.slips[0].paidMinor)}
                </span>
                <input
                  inputMode="decimal"
                  value={pay.amount}
                  autoFocus
                  onChange={(e) => setPay({ ...pay, amount: e.target.value })}
                  className={`${inputClass} w-full font-mono`}
                />
              </label>
            ) : (
              <p className="text-sm">
                Total <strong className="font-mono">{pkr(pay.slips.reduce((t, s) => t + s.netMinor - s.paidMinor, 0))}</strong>, the full balance of every unpaid payslip.
              </p>
            )}
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Paid by</span>
                <M3Select
                  ariaLabel="Paid by"
                  value={pay.mode}
                  triggerClassName={`${inputClass} w-full`}
                  onChange={(v) => setPay({ ...pay, mode: v as PaymentMode })}
                  options={(["BANK_TRANSFER", "CASH"] as const).map((m) => ({ value: m, label: MODE_LABEL[m] }))}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Date</span>
                <input type="date" value={pay.date} max={todayIso()} onChange={(e) => setPay({ ...pay, date: e.target.value })} className={`${inputClass} w-full`} />
              </label>
            </div>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Reference (cheque / transfer no.)</span>
              <input value={pay.ref} maxLength={60} onChange={(e) => setPay({ ...pay, ref: e.target.value })} className={`${inputClass} w-full`} />
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="text" onClick={() => setPay(null)} disabled={busy}>
                Cancel
              </Button>
              <Button variant="filled" onClick={submitPay} disabled={busy}>
                {busy ? "Paying…" : "Record payment"}
              </Button>
            </div>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={confirm !== null}
        title={
          confirm === "SUBMIT"
            ? `Submit ${detail?.run.label} payroll to School Owner?`
            : confirm === "FINALIZE"
            ? `Approve & finalise payroll for ${detail?.run.label}?`
            : confirm === "DELETE"
            ? `Delete the draft payroll for ${detail?.run.label}?`
            : `Reopen payroll for ${detail?.run.label}?`
        }
        description={
          confirm === "SUBMIT"
            ? `This locks ${pkr(detail?.totals.netMinor ?? 0)} of net salaries for School Owner approval. Nothing is posted to the ledger until the Owner approves.`
            : confirm === "FINALIZE"
            ? `This approves and posts ${pkr(detail?.totals.netMinor ?? 0)} of net salaries to the ledger, recovers advances, and locks staff attendance for the month.`
            : confirm === "DELETE"
            ? "The draft payslips are removed. Nothing has been posted to the ledger yet."
            : "The salary journal is reversed, recovered advances are restored, and the payslips become editable again."
        }
        confirmLabel={confirm === "SUBMIT" ? "Submit to Owner" : confirm === "FINALIZE" ? "Approve & Finalise" : confirm === "DELETE" ? "Delete" : "Reopen"}
        danger={confirm === "DELETE" || confirm === "REOPEN"}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          if (!detail) return;
          const id = detail.run.id;
          const kind = confirm;
          setConfirm(null);
          if (kind === "SUBMIT") {
            await act(
              () => staffApi(`/api/tenant/payroll/runs/${id}/submit`, { method: "POST" }),
              () => "Payroll submitted to the School Owner for approval."
            );
          } else if (kind === "FINALIZE") {
            await act(
              () => staffApi<{ voucherNo: string | null }>(`/api/tenant/payroll/runs/${id}/finalize`, { method: "POST" }),
              (r) => `Payroll approved & finalised${r.voucherNo ? ` · voucher ${r.voucherNo}` : ""}. Salaries can now be paid.`
            );
          } else if (kind === "DELETE") {
            setBusy(true);
            try {
              await staffApi(`/api/tenant/payroll/runs/${id}`, { method: "DELETE" });
              onNotify("Draft payroll deleted.");
              setRunId("");
              setDetail(null);
              await loadRuns();
            } catch (e) {
              onNotify((e as Error).message);
            } finally {
              setBusy(false);
            }
          } else if (kind === "REOPEN") {
            await act(
              () => staffApi(`/api/tenant/payroll/runs/${id}/reopen`, { method: "POST", json: { reason: "Reopened for corrections" } }),
              () => "Payroll reopened. The ledger entry was reversed."
            );
          }
        }}
      />

      {rejectOpen && detail && (
        <div
          className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] md-anim-fade flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !busy) setRejectOpen(false);
          }}
        >
          <Card className="w-full max-w-md space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog">
            <h3 className="text-base font-semibold">Reject Payroll · {detail.run.label}</h3>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Reason / instructions for HR *</span>
              <textarea
                rows={3}
                maxLength={400}
                value={rejectReason}
                autoFocus
                placeholder="e.g. Recheck overtime bonus for Science department…"
                onChange={(e) => setRejectReason(e.target.value)}
                className={`${inputClass} w-full`}
              />
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="text" onClick={() => setRejectOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button
                variant="filled"
                disabled={busy || !rejectReason.trim()}
                onClick={async () => {
                  const ok = await act(
                    () =>
                      staffApi(`/api/tenant/payroll/runs/${detail.run.id}/reject`, {
                        method: "POST",
                        json: { reason: rejectReason.trim() },
                      }),
                    () => "Payroll rejected and returned to HR for edits."
                  );
                  if (ok) setRejectOpen(false);
                }}
              >
                {busy ? "Rejecting…" : "Reject to HR"}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
