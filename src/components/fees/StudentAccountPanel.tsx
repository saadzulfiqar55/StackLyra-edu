"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CalendarPlus, FileDown, HandCoins, Receipt, Trash2, Undo2 } from "lucide-react";
import { Button, Card, ConfirmDialog, EmptyState, M3Select, StatusChip } from "@/components/ui/m3";
import { hasTenantPermission } from "@/core/auth/permissions";
import { schoolTodayIso } from "@/core/time";
import { schoolInfoFromBootstrap, withPdfModule } from "@/lib/pdf/school-info";
import { formatStudentName } from "@/lib/student-name";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import { isAbortError } from "@/components/exams/exam-api";
import AdmissionFeePackageFields, {
  buildAdmissionPackagePayload,
  computeAdmissionPackageTotalPkr,
  defaultAdmissionPackageForClass,
  defaultAdmissionPackageState,
  type AdmissionFeePackageFormState,
} from "./AdmissionFeePackageFields";
import StudentPicker from "./StudentPicker";
import {
  COUNTER_MODES,
  feeApi,
  fromRupeeInput,
  inputClass,
  monthLabel,
  newIdempotencyKey,
  pkr,
  WALLET_KIND_LABEL,
  type StudentAccount,
} from "./fee-extras-api";

const thisMonth = () => schoolTodayIso().slice(0, 7);

/** Per-student money: scheduled charges (instalments, deposits), advance payments and refunds. */
export default function StudentAccountPanel({
  data,
  onReload,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const role = data.actor.role;
  const canSchedule = hasTenantPermission(role, "fees:challan:generate");
  const canCollect = hasTenantPermission(role, "fees:payment:collect");
  const canRefund = hasTenantPermission(role, "fees:payment:reverse");
  const [studentId, setStudentId] = useState("");
  const [acct, setAcct] = useState<StudentAccount | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [charge, setCharge] = useState({ headId: "", amount: "", start: thisMonth(), instalments: "1", description: "" });
  const [admPkg, setAdmPkg] = useState<AdmissionFeePackageFormState>(() =>
    defaultAdmissionPackageState()
  );
  const [admPkgKey, setAdmPkgKey] = useState(newIdempotencyKey);
  const [adv, setAdv] = useState({ amount: "", mode: "CASH", note: "" });
  const [refund, setRefund] = useState({ kind: "ADVANCE", amount: "", mode: "CASH", note: "" });
  const [deleting, setDeleting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const abortRef = React.useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    abortRef.current?.abort();
    if (!studentId) {
      setAcct(null);
      setLoadError("");
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setLoadError("");
    setAcct(null);
    try {
      const next = await feeApi<StudentAccount>(`/api/tenant/fees/students/${studentId}`, {
        signal: ctrl.signal,
      });
      setAcct(next);
    } catch (e) {
      if (isAbortError(e)) return;
      const msg = (e as Error).message || "Could not load student fee account.";
      setLoadError(msg);
      onNotify(msg);
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, [studentId, onNotify]);

  useEffect(() => {
    void load();
    return () => abortRef.current?.abort();
  }, [load]);

  const dataRef = React.useRef(data);
  dataRef.current = data;

  useEffect(() => {
    setAdmPkgKey(newIdempotencyKey());
    if (!studentId) {
      setAdmPkg(defaultAdmissionPackageState());
      return;
    }
    const latest = dataRef.current;
    const stu = latest.students.find((s) => s.id === studentId);
    setAdmPkg(defaultAdmissionPackageForClass(latest, stu?.classId));
  }, [studentId]);

  async function run(key: string, fn: () => Promise<string>) {
    setBusy(true);
    setErrors({});
    try {
      onNotify(await fn());
      await Promise.all([load(), onReload()]);
      return true;
    } catch (e) {
      setErrors({ [key]: (e as Error).message });
      return false;
    } finally {
      setBusy(false);
    }
  }

  function submitAdmissionPackage() {
    const totalPkr = computeAdmissionPackageTotalPkr(admPkg);
    if (totalPkr <= 0) {
      return setErrors({ admPkg: "Enter at least one admission fee amount." });
    }
    if (admPkg.issueFirstVoucherNow && !admPkg.dueDate) {
      return setErrors({ admPkg: "Select a due date for the fee voucher." });
    }
    const annualDuesSelected = Number(admPkg.annualDuesPkr || 0) > 0;
    void run("admPkg", async () => {
      const res = await feeApi<{
        totalMinor: number;
        installments: number;
        challan: { challanNo: string; dueDate: string } | null;
        skippedExisting: boolean;
      }>(`/api/tenant/fees/students/${studentId}/admission-package`, {
        method: "POST",
        json: {
          ...buildAdmissionPackagePayload(admPkg),
          idempotencyKey: admPkgKey,
        },
      });
      setAdmPkg(defaultAdmissionPackageState());
      setAdmPkgKey(newIdempotencyKey());
      const instNote =
        annualDuesSelected && res.installments > 1
          ? ` · Annual Dues in ${res.installments} inst.`
          : "";
      if (res.challan) {
        return `Admission package (${pkr(res.totalMinor)}${instNote}) created · issued ${res.challan.challanNo} (due ${res.challan.dueDate}).`;
      }
      if (res.skippedExisting) {
        return `Admission package scheduled (${pkr(res.totalMinor)}${instNote}). A challan already existed for that month — void it or generate next month's challan.`;
      }
      return `Admission package scheduled (${pkr(res.totalMinor)}${instNote}).`;
    });
  }

  function addCharge() {
    const amount = fromRupeeInput(charge.amount);
    if (!charge.headId) return setErrors({ charge: "Choose what the charge is for." });
    if (!amount || Number.isNaN(amount)) return setErrors({ charge: "Enter the total amount." });
    const n = Number(charge.instalments);
    void run("charge", async () => {
      await feeApi(`/api/tenant/fees/students/${studentId}/items`, {
        method: "POST",
        json: { feeHeadId: charge.headId, amountPkr: amount / 100, startMonth: charge.start, instalments: n, description: charge.description || undefined },
      });
      setCharge({ ...charge, amount: "", description: "" });
      return n > 1 ? `Scheduled ${pkr(amount)} in ${n} monthly instalments from ${monthLabel(charge.start)}.` : `Scheduled ${pkr(amount)} for ${monthLabel(charge.start)}.`;
    });
  }

  const [advKey, setAdvKey] = useState(() => newIdempotencyKey());
  const [refundKey, setRefundKey] = useState(() => newIdempotencyKey());

  function receiveAdvance() {
    const amount = fromRupeeInput(adv.amount);
    if (!amount || Number.isNaN(amount)) return setErrors({ adv: "Enter the amount received." });
    void run("adv", async () => {
      const res = await feeApi<{ receiptNo: string; appliedMinor: number }>(`/api/tenant/fees/students/${studentId}/advance`, {
        method: "POST",
        json: { amountPkr: amount / 100, paymentMode: adv.mode, note: adv.note || undefined, idempotencyKey: advKey },
      });
      setAdvKey(newIdempotencyKey());
      setAdv({ ...adv, amount: "", note: "" });
      return `Advance ${res.receiptNo} recorded${res.appliedMinor ? `; ${pkr(res.appliedMinor)} paid open challans` : ""}.`;
    });
  }

  function doRefund() {
    const amount = fromRupeeInput(refund.amount);
    if (!amount || Number.isNaN(amount)) return setErrors({ refund: "Enter the amount to refund." });
    void run("refund", async () => {
      const res = await feeApi<{ voucherNo: string }>(`/api/tenant/fees/students/${studentId}/refund`, {
        method: "POST",
        json: { kind: refund.kind, amountPkr: amount / 100, paymentMode: refund.mode, note: refund.note || undefined, idempotencyKey: refundKey },
      });
      setRefundKey(newIdempotencyKey());
      setRefund({ ...refund, amount: "", note: "" });
      return `Refund recorded (${res.voucherNo}).`;
    });
  }

  const err = (k: string) => (errors[k] ? <p className="text-sm text-md-error font-medium" role="alert">{errors[k]}</p> : null);
  const pending = acct?.items.filter((i) => !i.challanId) ?? [];
  const billed = acct?.items.filter((i) => i.challanId) ?? [];

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <StudentPicker students={data.students} value={studentId} onChange={setStudentId} includeLeft />
        {!studentId && (
          <p className="text-xs text-md-on-surface-variant">
            Schedule one-off or instalment charges (admission fee, annual charges, security deposit), take fees in advance, and refund advances or deposits.
          </p>
        )}
        {studentId && loading && !acct && (
          <p className="text-sm text-md-on-surface-variant">Loading student fee account…</p>
        )}
        {studentId && !loading && loadError && !acct && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-md-error" role="alert">
              {loadError}
            </p>
            <Button variant="tonal" size="sm" onClick={() => void load()}>
              Retry
            </Button>
          </div>
        )}
        {acct && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <StatusChip label={`Advance held ${pkr(acct.wallet.advanceMinor)}`} variant={acct.wallet.advanceMinor > 0 ? "primary" : "neutral"} />
              <StatusChip label={`Security deposit held ${pkr(acct.wallet.depositHeldMinor)}`} variant={acct.wallet.depositHeldMinor > 0 ? "primary" : "neutral"} />
              <StatusChip label={`${pending.length} charges waiting to be billed`} variant={pending.length ? "warning" : "neutral"} />
            </div>
            <Button
              variant="tonal"
              size="sm"
              icon={<FileDown className="w-4 h-4" />}
              onClick={async () => {
                const stu = data.students.find((s) => s.id === studentId);
                const label = stu
                  ? `${formatStudentName(stu.firstName, stu.lastName)} (${stu.admissionNo})`
                  : "Student";
                const ok = await withPdfModule(
                  (pdf) =>
                    pdf.downloadStudentAccountPdf(schoolInfoFromBootstrap(data), label, {
                      advanceBalanceMinor: acct.wallet.advanceMinor,
                      depositHeldMinor: acct.wallet.depositHeldMinor,
                      items: acct.items,
                      wallet: acct.wallet.entries,
                    }),
                  onNotify
                );
                if (ok) onNotify("Downloaded student fee account PDF.");
              }}
            >
              Statement PDF
            </Button>
          </div>
        )}
      </Card>

      {acct && (
        <>
          {canSchedule && (
            <Card className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold">Admission Fee Package &amp; Voucher</h3>
                  <p className="text-xs text-md-on-surface-variant">
                    Configure Monthly Tuition, Admission Fee, Registration Fee, Annual Dues, AC Charges, and Refundable Security Fee — with optional 2 or 3 instalments for Annual Dues and a custom voucher due date.
                  </p>
                </div>
              </div>
              <AdmissionFeePackageFields value={admPkg} onChange={setAdmPkg} />
              {err("admPkg")}
              <div className="flex justify-end">
                <Button
                  variant="filled"
                  size="sm"
                  disabled={busy || computeAdmissionPackageTotalPkr(admPkg) <= 0}
                  onClick={submitAdmissionPackage}
                  icon={<Receipt className="w-4 h-4" />}
                >
                  {busy
                    ? "Saving…"
                    : admPkg.issueFirstVoucherNow
                    ? "Schedule Package & Issue Voucher #1"
                    : "Schedule Admission Package"}
                </Button>
              </div>
            </Card>
          )}

          <Card className="space-y-3">
            <h3 className="text-base font-semibold">Scheduled charges</h3>
            <p className="text-xs text-md-on-surface-variant">
              Added to this student&apos;s challan for their month when challans are generated. Charges not yet on a challan can be removed.
            </p>
            {acct.items.length === 0 ? (
              <p className="text-sm text-md-on-surface-variant">None.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm md-table">
                  <thead>
                    <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Month</th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Charge</th>
                      <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Amount</th>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Status</th>
                      <th className="py-2.5 px-3" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-md-divider/60">
                    {[...pending, ...billed].map((i) => (
                      <tr key={i.id}>
                        <td className="py-2.5 px-3 text-xs whitespace-nowrap">{monthLabel(i.billingMonth)}</td>
                        <td className="py-2.5 px-3">{i.description || i.feeHeadName}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap">{pkr(i.amountMinor)}</td>
                        <td className="py-2.5 px-3">
                          {i.challanNo ? <StatusChip label={`On ${i.challanNo}`} variant="success" /> : <StatusChip label="Not billed yet" variant="warning" />}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {canSchedule && !i.challanId && (
                            <Button variant="icon" aria-label="Remove charge" onClick={() => setDeleting(i.id)}>
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {canSchedule && (
              <div className="border-t border-md-divider pt-3 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <label className="block text-xs space-y-1">
                    <span className="text-md-on-surface-variant">Charge for</span>
                    <M3Select
                      ariaLabel="Fee head"
                      value={charge.headId}
                      onChange={(v) => setCharge({ ...charge, headId: v })}
                      options={[{ value: "", label: "Choose…" }, ...data.fees.feeHeads.map((h) => ({ value: h.id, label: h.name }))]}
                    />
                  </label>
                  <label className="block text-xs space-y-1">
                    <span className="text-md-on-surface-variant">Total (PKR)</span>
                    <input inputMode="decimal" value={charge.amount} onChange={(e) => setCharge({ ...charge, amount: e.target.value })} className={`${inputClass} w-full font-mono`} />
                  </label>
                  <label className="block text-xs space-y-1">
                    <span className="text-md-on-surface-variant">First month</span>
                    <input type="month" value={charge.start} onChange={(e) => setCharge({ ...charge, start: e.target.value })} className={`${inputClass} w-full`} />
                  </label>
                  <label className="block text-xs space-y-1">
                    <span className="text-md-on-surface-variant">Instalments</span>
                    <M3Select
                      ariaLabel="Instalments"
                      value={charge.instalments}
                      onChange={(v) => setCharge({ ...charge, instalments: v })}
                      options={Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: i === 0 ? "Pay at once" : `${i + 1} months` }))}
                    />
                  </label>
                  <label className="block text-xs space-y-1">
                    <span className="text-md-on-surface-variant">Description (optional)</span>
                    <input value={charge.description} maxLength={120} onChange={(e) => setCharge({ ...charge, description: e.target.value })} className={`${inputClass} w-full`} />
                  </label>
                </div>
                {err("charge")}
                <div className="flex justify-end">
                  <Button variant="tonal" size="sm" disabled={busy} icon={<CalendarPlus className="w-4 h-4" />} onClick={addCharge}>
                    Schedule charge
                  </Button>
                </div>
              </div>
            )}
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            {canCollect && (
              <Card className="space-y-3">
                <div>
                  <h3 className="text-base font-semibold">Take fee in advance</h3>
                  <p className="text-xs text-md-on-surface-variant">Pays open challans now; anything left pays future challans automatically when they are generated.</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs space-y-1">
                    <span className="text-md-on-surface-variant">Amount (PKR)</span>
                    <input inputMode="decimal" value={adv.amount} onChange={(e) => setAdv({ ...adv, amount: e.target.value })} className={`${inputClass} w-full font-mono`} />
                  </label>
                  <label className="block text-xs space-y-1">
                    <span className="text-md-on-surface-variant">Paid by</span>
                    <M3Select ariaLabel="Advance payment mode" value={adv.mode} onChange={(v) => setAdv({ ...adv, mode: v })} options={COUNTER_MODES} />
                  </label>
                </div>
                <label className="block text-xs space-y-1">
                  <span className="text-md-on-surface-variant">Note (optional)</span>
                  <input value={adv.note} maxLength={200} onChange={(e) => setAdv({ ...adv, note: e.target.value })} className={`${inputClass} w-full`} />
                </label>
                {err("adv")}
                <div className="flex justify-end">
                  <Button variant="filled" size="sm" disabled={busy} icon={<HandCoins className="w-4 h-4" />} onClick={receiveAdvance}>
                    Receive advance
                  </Button>
                </div>
              </Card>
            )}
            {canRefund && (acct.wallet.advanceMinor > 0 || acct.wallet.depositHeldMinor > 0) && (
              <Card className="space-y-3">
                <div>
                  <h3 className="text-base font-semibold">Refund</h3>
                  <p className="text-xs text-md-on-surface-variant">Pay back unused advance, or the security deposit when the student leaves.</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block text-xs space-y-1">
                    <span className="text-md-on-surface-variant">Refund</span>
                    <M3Select
                      ariaLabel="What to refund"
                      value={refund.kind}
                      onChange={(v) => setRefund({ ...refund, kind: v })}
                      options={[
                        { value: "ADVANCE", label: `Advance (${pkr(acct.wallet.advanceMinor)})` },
                        { value: "DEPOSIT", label: `Deposit (${pkr(acct.wallet.depositHeldMinor)})` },
                      ]}
                    />
                  </label>
                  <label className="block text-xs space-y-1">
                    <span className="text-md-on-surface-variant">Amount (PKR)</span>
                    <input inputMode="decimal" value={refund.amount} onChange={(e) => setRefund({ ...refund, amount: e.target.value })} className={`${inputClass} w-full font-mono`} />
                  </label>
                  <label className="block text-xs space-y-1">
                    <span className="text-md-on-surface-variant">Paid by</span>
                    <M3Select ariaLabel="Refund mode" value={refund.mode} onChange={(v) => setRefund({ ...refund, mode: v })} options={COUNTER_MODES} />
                  </label>
                </div>
                {err("refund")}
                <div className="flex justify-end">
                  <Button variant="outlined" size="sm" disabled={busy} icon={<Undo2 className="w-4 h-4" />} onClick={doRefund}>
                    Record refund
                  </Button>
                </div>
              </Card>
            )}
          </div>

          <Card className="space-y-3">
            <h3 className="text-base font-semibold">Advance & deposit history</h3>
            {acct.wallet.entries.length === 0 ? (
              <EmptyState title="No advance or refunds yet" subtitle="Advance payments, their use on challans and refunds are listed here." />
            ) : (
              <ul className="divide-y divide-md-divider/60 text-sm">
                {acct.wallet.entries.map((e) => (
                  <li key={e.id} className="py-2 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-medium">{WALLET_KIND_LABEL[e.kind] ?? e.kind}</div>
                      <div className="text-xs text-md-on-surface-variant">
                        {new Date(e.createdAt).toLocaleDateString("en-GB")}
                        {e.challanNo ? ` · ${e.challanNo}` : ""}
                        {e.note ? ` · ${e.note}` : ""}
                      </div>
                    </div>
                    <span className="font-mono text-xs whitespace-nowrap">{pkr(e.amountMinor)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}

      <ConfirmDialog
        open={deleting !== null}
        busy={busy}
        title="Remove this charge?"
        description="It hasn't been billed yet, so nothing changes in the accounts."
        confirmLabel="Remove"
        danger
        onConfirm={async () => {
          const id = deleting!;
          const ok = await run("charge", async () => {
            await feeApi(`/api/tenant/fees/items/${id}`, { method: "DELETE" });
            return "Charge removed.";
          });
          setDeleting(null);
          if (!ok) onNotify("Could not remove charge. Check the error message above.");
        }}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
