"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, FileDown, Merge, Printer, Search, Wallet } from "lucide-react";
import { Button, Card, EmptyState, M3Select, StatusChip } from "@/components/ui/m3";
import { hasTenantPermission } from "@/core/auth/permissions";
import { schoolInfoFromBootstrap, withPdfModule, type PdfSchoolInfo } from "@/lib/pdf/school-info";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import { isAbortError } from "@/components/exams/exam-api";
import { BankReceiptField, type BankReceiptAttachment } from "./BankReceiptField";
import {
  COUNTER_MODES,
  feeApi,
  fromRupeeInput,
  inputClass,
  monthLabel,
  newIdempotencyKey,
  pkr,
  type FamilyDetail,
  type FamilySummary,
} from "./fee-extras-api";

export default function FamiliesPanel({
  data,
  onReload,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const canCollect = hasTenantPermission(data.actor.role, "fees:payment:collect");
  const canMerge = hasTenantPermission(data.actor.role, "sis:students:write");
  const [list, setList] = useState<{ families: FamilySummary[]; possibleDuplicates: string[][] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [onlyDue, setOnlyDue] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      setList(await feeApi<{ families: FamilySummary[]; possibleDuplicates: string[][] }>("/api/tenant/fees/families"));
    } catch (e) {
      const msg = (e as Error).message || "Could not load families.";
      setLoadError(msg);
      onNotify(msg);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (list?.families ?? []).filter(
      (f) =>
        (!onlyDue || f.dueMinor > 0) &&
        (!q ||
          f.familyCode.toLowerCase().includes(q) ||
          f.guardianName.toLowerCase().includes(q) ||
          f.phone.includes(q) ||
          f.children.some((c) => c.name.toLowerCase().includes(q) || c.admissionNo.toLowerCase().includes(q)))
    );
  }, [list, search, onlyDue]);

  if (openId) {
    return (
      <FamilyDetailCard
        guardianId={openId}
        school={schoolInfoFromBootstrap(data)}
        canCollect={canCollect}
        onBack={() => setOpenId(null)}
        onChanged={async () => {
          await Promise.all([load(), onReload()]);
        }}
        onNotify={onNotify}
      />
    );
  }

  const byId = new Map((list?.families ?? []).map((f) => [f.guardianId, f]));
  const multiChild = (list?.families ?? []).filter((f) => f.children.length > 1).length;

  return (
    <div className="space-y-4">
      {canMerge && (list?.possibleDuplicates.length ?? 0) > 0 && (
        <Card variant="tonal" className="space-y-3">
          <div>
            <h3 className="text-base font-semibold">Possible duplicate families</h3>
            <p className="text-xs text-md-on-surface-variant">
              These families have the same phone number. If they are siblings entered separately, merge them so fees and the family voucher show them together.
            </p>
          </div>
          {list!.possibleDuplicates.map((ids) => (
            <DuplicateRow key={ids.join()} families={ids.map((id) => byId.get(id)!).filter(Boolean)} onMerged={load} onNotify={onNotify} />
          ))}
        </Card>
      )}

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-md-on-surface-variant" />
            <input
              aria-label="Search families"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Family code, parent, phone or child"
              className={`${inputClass} w-full pl-9`}
            />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={onlyDue} onChange={(e) => setOnlyDue(e.target.checked)} />
            Only families with dues
          </label>
          {list && <StatusChip label={`${list.families.length} families · ${multiChild} with siblings`} variant="primary" />}
        </div>

        {loading && list === null ? (
          <p className="text-sm text-md-on-surface-variant">Loading…</p>
        ) : loadError && list === null ? (
          <div className="space-y-2.5">
            <p className="text-sm font-medium text-md-error" role="alert">
              {loadError}
            </p>
            <Button variant="tonal" size="sm" onClick={() => void load()}>
              Retry
            </Button>
          </div>
        ) : shown.length === 0 ? (
          <EmptyState title="No families found" subtitle="Each student's parent is a family. Siblings admitted under the same parent appear together." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm md-table">
              <thead>
                <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Family</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Parent</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Children</th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Due</th>
                  <th className="py-2.5 px-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-md-divider/60">
                {shown.slice(0, 300).map((f) => (
                  <tr key={f.guardianId}>
                    <td className="py-2.5 px-3 font-mono text-xs whitespace-nowrap">{f.familyCode || "—"}</td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium">{f.guardianName}</div>
                      <div className="text-xs text-md-on-surface-variant">{f.phone}</div>
                    </td>
                    <td className="py-2.5 px-3 text-xs">{f.children.map((c) => c.name).join(", ")}</td>
                    <td className={`py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap ${f.dueMinor > 0 ? "font-semibold" : "text-md-on-surface-variant"}`}>
                      {f.dueMinor > 0 ? pkr(f.dueMinor) : "Clear"}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <Button variant="outlined" size="sm" onClick={() => setOpenId(f.guardianId)}>
                        Open
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {shown.length > 300 && <p className="text-xs text-md-on-surface-variant pt-2">Showing the first 300. Search to narrow down.</p>}
          </div>
        )}
      </Card>
    </div>
  );
}

function DuplicateRow({ families, onMerged, onNotify }: { families: FamilySummary[]; onMerged: () => Promise<void>; onNotify: (m: string) => void }) {
  const [keep, setKeep] = useState(families[0]?.guardianId ?? "");
  const [busy, setBusy] = useState(false);
  async function merge() {
    setBusy(true);
    try {
      const res = await feeApi<{ familyCode: string; moved: number }>("/api/tenant/fees/families/merge", {
        method: "POST",
        json: { keepGuardianId: keep, mergeGuardianIds: families.map((f) => f.guardianId).filter((id) => id !== keep) },
      });
      onNotify(`Merged into ${res.familyCode}.`);
      await onMerged();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl bg-md-surface-container-lowest p-3">
      <div className="flex-1 min-w-[220px] text-xs space-y-1">
        {families.map((f) => (
          <label key={f.guardianId} className="flex items-center gap-2">
            <input type="radio" checked={keep === f.guardianId} onChange={() => setKeep(f.guardianId)} />
            <span>
              <strong>{f.familyCode}</strong> · {f.guardianName} · {f.phone} · {f.children.map((c) => c.name).join(", ")}
            </span>
          </label>
        ))}
        <p className="text-md-on-surface-variant">Keep the selected record; the others' children move into it.</p>
      </div>
      <Button variant="tonal" size="sm" disabled={busy} icon={<Merge className="w-4 h-4" />} onClick={merge}>
        {busy ? "Merging…" : "Merge"}
      </Button>
    </div>
  );
}

function FamilyDetailCard({
  guardianId,
  school,
  canCollect,
  onBack,
  onChanged,
  onNotify,
}: {
  guardianId: string;
  school: PdfSchoolInfo;
  canCollect: boolean;
  onBack: () => void;
  onChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [d, setD] = useState<FamilyDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState({ amount: "", mode: "CASH", ref: "" });
  const [bankReceipt, setBankReceipt] = useState<BankReceiptAttachment | null>(null);
  const [key, setKey] = useState(newIdempotencyKey);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = React.useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setLoadError("");
    try {
      const res = await feeApi<FamilyDetail>(`/api/tenant/fees/families/${guardianId}`, {
        signal: ctrl.signal,
      });
      setD(res);
      setForm((f) => ({ ...f, amount: res.totalDueMinor ? String(res.totalDueMinor / 100) : "" }));
    } catch (e) {
      if (isAbortError(e)) return;
      const msg = (e as Error).message || "Could not load family details.";
      setLoadError(msg);
      onNotify(msg);
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, [guardianId, onNotify]);

  useEffect(() => {
    setD(null);
    void load();
    return () => abortRef.current?.abort();
  }, [load]);

  async function collect() {
    const amount = fromRupeeInput(form.amount);
    if (!amount || Number.isNaN(amount)) {
      setError("Enter the amount received.");
      return;
    }
    if (d && amount > d.totalDueMinor) {
      setError(`The family owes ${pkr(d.totalDueMinor)}. Record anything extra as an advance under Student account.`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await feeApi<{ receipts: Array<{ challanNo: string; receiptNo: string; amountMinor: number }> }>(
        `/api/tenant/fees/families/${guardianId}/collect`,
        {
          method: "POST",
          json: {
            amountPkr: amount / 100,
            paymentMode: form.mode,
            referenceNo: form.ref || undefined,
            ...(bankReceipt
              ? {
                  bankReceiptUrl: bankReceipt.dataUrl,
                  bankReceiptName: bankReceipt.fileName,
                }
              : {}),
            idempotencyKey: key,
          },
        }
      );
      onNotify(`Collected ${pkr(amount)}: ${res.receipts.map((r) => r.receiptNo).join(", ")}.`);
      setBankReceipt(null);
      setKey(newIdempotencyKey());
      await Promise.all([load(), onChanged()]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (loading && !d) {
    return (
      <Card className="space-y-3">
        <div className="flex items-center gap-2">
          <Button variant="icon" aria-label="Back to families" onClick={onBack}>
            <ChevronLeft className="w-5 h-5" />
          </Button>
          <p className="text-sm text-md-on-surface-variant">Loading family account…</p>
        </div>
      </Card>
    );
  }
  if (!d) {
    return (
      <Card className="space-y-3">
        <div className="flex items-center gap-2">
          <Button variant="icon" aria-label="Back to families" onClick={onBack}>
            <ChevronLeft className="w-5 h-5" />
          </Button>
          <h3 className="text-base font-semibold">Family Account</h3>
        </div>
        <p className="text-sm font-medium text-md-error" role="alert">
          {loadError || "Could not load family account."}
        </p>
        <div className="flex items-center gap-2">
          <Button variant="tonal" size="sm" onClick={() => void load()}>
            Retry
          </Button>
          <Button variant="text" size="sm" onClick={onBack}>
            Back to families
          </Button>
        </div>
      </Card>
    );
  }
  const childName = new Map(d.children.map((c) => [c.studentId, c.name]));

  return (
    <div className="space-y-4">
      <Card className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <Button variant="icon" aria-label="Back to families" onClick={onBack}>
              <ChevronLeft className="w-5 h-5" />
            </Button>
            <div>
              <h3 className="text-base font-semibold">
                {d.guardian.fullName} <span className="font-mono text-xs text-md-on-surface-variant">{d.guardian.familyCode}</span>
              </h3>
              <p className="text-xs text-md-on-surface-variant">
                {d.guardian.phone}
                {d.guardian.address ? ` · ${d.guardian.address}` : ""}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="tonal"
              size="sm"
              icon={<FileDown className="w-4 h-4" />}
              disabled={d.challans.length === 0}
              onClick={async () => {
                const ok = await withPdfModule((pdf) => pdf.downloadFamilyVoucherPdf(school, d), onNotify);
                if (ok) onNotify(`Downloaded family voucher PDF (${d.guardian.familyCode}).`);
              }}
            >
              Download PDF
            </Button>
            <Button
              variant="outlined"
              size="sm"
              icon={<Printer className="w-4 h-4" />}
              disabled={d.challans.length === 0}
              onClick={() => window.open(`/print/family-voucher?guardianId=${guardianId}`, "_blank", "noopener,noreferrer")}
            >
              Print family voucher
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {d.children.map((c) => (
            <div key={c.studentId} className="rounded-xl border border-md-outline-variant/60 p-3 text-sm">
              <div className="font-medium">{c.name}</div>
              <div className="text-xs text-md-on-surface-variant">
                {c.admissionNo} · {c.className ? `${c.className}-${c.sectionName}` : "Not enrolled"}
                {c.status !== "ACTIVE" ? ` · ${c.status.toLowerCase()}` : ""}
              </div>
              {c.advanceMinor > 0 && <div className="text-xs text-md-primary mt-1">Advance held {pkr(c.advanceMinor)}</div>}
            </div>
          ))}
        </div>
      </Card>

      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h3 className="text-base font-semibold">Unpaid challans</h3>
          <StatusChip label={`Total due ${pkr(d.totalDueMinor)}`} variant={d.totalDueMinor > 0 ? "warning" : "success"} />
        </div>
        {d.challans.length === 0 ? (
          <EmptyState title="Nothing due" subtitle="All of this family's challans are paid." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm md-table">
              <thead>
                <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Challan</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Child</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Month</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Due date</th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-md-divider/60">
                {d.challans.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 px-3 font-mono text-xs">{c.challanNo}</td>
                    <td className="py-2.5 px-3">{childName.get(c.studentId)}</td>
                    <td className="py-2.5 px-3 text-xs">{monthLabel(c.billingMonth)}</td>
                    <td className="py-2.5 px-3 text-xs">{c.dueDate}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap">
                      {pkr(c.balanceMinor)}
                      {c.lateFeeMinor > 0 && <div className="text-[10px] text-md-error">incl. fine {pkr(c.lateFeeMinor)}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {canCollect && d.totalDueMinor > 0 && (
        <Card className="space-y-3">
          <div>
            <h3 className="text-base font-semibold">Collect for the whole family</h3>
            <p className="text-xs text-md-on-surface-variant">One payment, split over the challans above from the oldest due date. Each challan gets its own receipt.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Amount (PKR)</span>
              <input inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className={`${inputClass} w-full font-mono`} />
            </label>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Paid by</span>
              <M3Select ariaLabel="Payment mode" value={form.mode} onChange={(v) => setForm({ ...form, mode: v })} options={COUNTER_MODES} />
            </label>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Reference (optional)</span>
              <input value={form.ref} maxLength={80} onChange={(e) => setForm({ ...form, ref: e.target.value })} className={`${inputClass} w-full`} />
            </label>
          </div>
          <BankReceiptField
            value={bankReceipt}
            onChange={setBankReceipt}
            recommended={form.mode !== "CASH"}
            compact
          />
          {error && <p className="text-sm text-md-error font-medium" role="alert">{error}</p>}
          <div className="flex justify-end">
            <Button variant="filled" size="sm" disabled={busy} icon={<Wallet className="w-4 h-4" />} onClick={collect}>
              {busy ? "Collecting…" : "Collect payment"}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
