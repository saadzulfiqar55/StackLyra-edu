"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Download,
  FileText,
  Image as ImageIcon,
  Paperclip,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button, Card, StatusChip } from "@/components/ui/m3";
import { formatPkr } from "@/core/money";
import {
  dataUrlToBlob,
  isPdfReceiptDataUrl,
  prepareBankReceiptFile,
} from "@/lib/bank-receipt";

export interface BankReceiptAttachment {
  dataUrl: string;
  fileName: string;
  sizeBytes?: number;
  isPdf?: boolean;
}

/**
 * Reusable Bank Receipt / Deposit Slip attachment picker.
 * Supports JPG/PNG/WebP images (auto-compressed from large phone photos) and PDFs up to 2 MB.
 */
export function BankReceiptField({
  value,
  onChange,
  recommended = false,
  compact = false,
}: {
  value: BankReceiptAttachment | null;
  onChange: (next: BankReceiptAttachment | null) => void;
  recommended?: boolean;
  compact?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function handleFile(file: File | null | undefined) {
    if (!file) return;
    setBusy(true);
    setErr("");
    try {
      const prepared = await prepareBankReceiptFile(file);
      onChange(prepared);
    } catch (e) {
      setErr((e as Error).message || "Could not process receipt file.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-medium text-md-on-surface-variant flex items-center gap-1.5">
          <Paperclip className="w-3.5 h-3.5 text-md-primary shrink-0" />
          <span>
            Bank Receipt / Deposit Slip{" "}
            <span className="opacity-75">
              ({recommended ? "recommended" : "optional"})
            </span>
          </span>
        </label>
        {value && (
          <button
            type="button"
            onClick={() => {
              onChange(null);
              setErr("");
            }}
            className="text-[11px] font-semibold text-md-error hover:underline cursor-pointer"
          >
            Remove
          </button>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="hidden"
        onChange={(e) => void handleFile(e.target.files?.[0])}
      />

      {!value ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className={`w-full rounded-xl border border-dashed border-md-outline-variant bg-md-surface-container-low/70 hover:bg-md-surface-container-high hover:border-md-primary/60 transition flex items-center justify-center gap-2.5 text-left cursor-pointer disabled:opacity-50 ${
            compact ? "px-3 py-2.5" : "px-4 py-3.5"
          }`}
        >
          <Upload className="w-4 h-4 text-md-primary shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-md-on-surface">
              {busy ? "Preparing receipt…" : "Attach bank slip, IBFT screenshot, or PDF"}
            </div>
            <div className="text-[11px] text-md-on-surface-variant">
              JPG, PNG, WebP or PDF · up to 2 MB (phone photos auto-compressed)
            </div>
          </div>
        </button>
      ) : (
        <div className="rounded-xl border border-md-outline-variant bg-md-surface-container-low p-2.5 flex items-center gap-3">
          {value.isPdf || isPdfReceiptDataUrl(value.dataUrl) ? (
            <div className="w-12 h-12 rounded-lg bg-md-primary-container text-md-on-primary-container flex items-center justify-center shrink-0">
              <FileText className="w-6 h-6" />
            </div>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={value.dataUrl}
              alt="Bank receipt preview"
              className="w-12 h-12 rounded-lg object-cover border border-md-outline-variant shrink-0 bg-md-surface-container-lowest"
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-md-on-surface truncate">
              {value.fileName}
            </div>
            <div className="text-[11px] text-md-on-surface-variant font-mono">
              {value.isPdf || isPdfReceiptDataUrl(value.dataUrl) ? "PDF Document" : "Image Slip"}
              {value.sizeBytes ? ` · ${Math.max(1, Math.round(value.sizeBytes / 1024))} KB` : ""}
            </div>
          </div>
          <Button
            type="button"
            variant="outlined"
            size="sm"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
          >
            Change
          </Button>
        </div>
      )}

      {err && (
        <p className="text-xs text-md-error font-medium" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}

interface PaymentReceiptDetail {
  id: string;
  challanId: string;
  challanNo: string;
  studentId: string;
  studentName: string;
  receiptNo: string;
  amountMinor: number;
  paymentMode: string;
  referenceNo: string;
  collectedAt: string;
  isReversed?: boolean;
  bankReceiptUrl: string;
  bankReceiptName: string;
  hasBankReceipt: boolean;
}

/**
 * Full-resolution Bank Receipt Viewer & Attachment Manager modal for any fee payment.
 */
export function BankReceiptViewerModal({
  paymentId,
  canAttach,
  onClose,
  onUpdated,
  onNotify,
}: {
  paymentId: string;
  canAttach: boolean;
  onClose: () => void;
  onUpdated: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [detail, setDetail] = useState<PaymentReceiptDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (!detail?.bankReceiptUrl || !isPdfReceiptDataUrl(detail.bankReceiptUrl)) {
      setPdfBlobUrl(null);
      return;
    }
    const blob = dataUrlToBlob(detail.bankReceiptUrl);
    if (!blob) {
      setPdfBlobUrl(null);
      return;
    }
    const url = URL.createObjectURL(blob);
    setPdfBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [detail?.bankReceiptUrl]);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    setError("");
    fetch(`/api/tenant/fees/payments/${paymentId}/receipt`, {
      cache: "no-store",
      signal: ctrl.signal,
    })
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as PaymentReceiptDetail & {
          error?: string;
        };
        if (!res.ok) throw new Error(json.error || `Failed to load receipt (HTTP ${res.status}).`);
        setDetail(json);
      })
      .catch((e) => {
        if ((e as { name?: string })?.name === "AbortError") return;
        setError((e as Error).message || "Could not load bank receipt.");
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [paymentId]);

  async function saveAttachment(url: string, name: string) {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/tenant/fees/payments/${paymentId}/receipt`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bankReceiptUrl: url, bankReceiptName: name }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(json.error || `Could not save bank receipt (HTTP ${res.status}).`);
        return;
      }
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              bankReceiptUrl: url,
              bankReceiptName: name,
              hasBankReceipt: Boolean(url),
            }
          : prev
      );
      await onUpdated();
      onNotify(url ? "Bank receipt attached to payment." : "Bank receipt removed.");
    } catch {
      setError("Network error while saving bank receipt.");
    } finally {
      setSaving(false);
    }
  }

  async function handlePickFile(file: File | null | undefined) {
    if (!file) return;
    setSaving(true);
    setError("");
    try {
      const prepared = await prepareBankReceiptFile(file);
      await saveAttachment(prepared.dataUrl, prepared.fileName);
    } catch (e) {
      setError((e as Error).message || "Could not prepare receipt file.");
      setSaving(false);
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function handleDownload() {
    if (!detail?.bankReceiptUrl) return;
    const a = document.createElement("a");
    a.href = detail.bankReceiptUrl;
    a.download = detail.bankReceiptName || `${detail.receiptNo}-bank-receipt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Bank receipt attachment"
      className="fixed inset-0 z-[65] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 md-anim-fade"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <Card
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog"
      >
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-base font-semibold flex items-center gap-2">
                <Paperclip className="w-4 h-4 text-md-primary shrink-0" />
                <span>
                  Bank Receipt{detail ? ` · ${detail.receiptNo}` : ""}
                </span>
              </h3>
              {detail && (
                <p className="text-xs text-md-on-surface-variant mt-0.5">
                  {detail.studentName} · {detail.challanNo} ·{" "}
                  <strong className="font-mono text-md-on-surface">
                    {formatPkr(detail.amountMinor)}
                  </strong>{" "}
                  ({detail.paymentMode.replace(/_/g, " ")})
                  {detail.referenceNo ? ` · Ref: ${detail.referenceNo}` : ""}
                </p>
              )}
            </div>
            <Button variant="icon" aria-label="Close" onClick={onClose}>
              <X className="w-4 h-4" />
            </Button>
          </div>

          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            className="hidden"
            onChange={(e) => void handlePickFile(e.target.files?.[0])}
          />

          {loading ? (
            <div className="py-12 text-center text-sm text-md-on-surface-variant">
              Loading bank receipt…
            </div>
          ) : error && !detail ? (
            <p className="text-sm text-md-error font-medium" role="alert">
              {error}
            </p>
          ) : detail ? (
            <>
              {error && (
                <p className="text-xs text-md-error font-medium" role="alert">
                  {error}
                </p>
              )}

              {detail.hasBankReceipt ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-md-surface-container-low text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      {isPdfReceiptDataUrl(detail.bankReceiptUrl) ? (
                        <FileText className="w-4 h-4 text-md-primary shrink-0" />
                      ) : (
                        <ImageIcon className="w-4 h-4 text-md-primary shrink-0" />
                      )}
                      <span className="font-medium truncate">
                        {detail.bankReceiptName || "bank-receipt"}
                      </span>
                      <StatusChip label="Attached" variant="success" />
                    </div>
                    <Button
                      variant="tonal"
                      size="sm"
                      icon={<Download className="w-3.5 h-3.5" />}
                      onClick={handleDownload}
                    >
                      Download
                    </Button>
                  </div>

                  {isPdfReceiptDataUrl(detail.bankReceiptUrl) ? (
                    pdfBlobUrl ? (
                      <iframe
                        title={`Bank receipt ${detail.receiptNo}`}
                        src={pdfBlobUrl}
                        referrerPolicy="no-referrer"
                        className="w-full h-[55vh] rounded-xl border border-md-outline-variant bg-white"
                      />
                    ) : (
                      <div className="rounded-xl border border-md-outline-variant bg-md-surface-container-low p-6 text-center text-xs text-md-on-surface-variant">
                        PDF preview unavailable in this browser — use the Download button above to view the file.
                      </div>
                    )
                  ) : (
                    <div className="rounded-2xl border border-md-outline-variant bg-md-surface-container-low p-2 flex items-center justify-center overflow-hidden">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={detail.bankReceiptUrl}
                        alt={`Bank receipt for ${detail.receiptNo}`}
                        className="max-h-[58vh] w-auto max-w-full rounded-xl object-contain"
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-md-outline-variant bg-md-surface-container-low/60 p-8 text-center space-y-3">
                  <Paperclip className="w-7 h-7 text-md-on-surface-variant mx-auto opacity-70" />
                  <div>
                    <div className="text-sm font-semibold text-md-on-surface">
                      No bank receipt attached yet
                    </div>
                    <div className="text-xs text-md-on-surface-variant mt-0.5">
                      Attach a photo of the stamped bank deposit slip, IBFT screenshot, or PDF receipt for audit records.
                    </div>
                  </div>
                  {canAttach && !detail.isReversed && (
                    <Button
                      variant="filled"
                      size="sm"
                      disabled={saving}
                      icon={<Upload className="w-4 h-4" />}
                      onClick={() => fileRef.current?.click()}
                    >
                      {saving ? "Uploading…" : "Attach Bank Receipt"}
                    </Button>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-md-divider/60">
                <div className="flex flex-wrap items-center gap-2">
                  {detail.isReversed && (
                    <StatusChip label="Reversed Payment · Attachment Locked" variant="error" />
                  )}
                  {canAttach && !detail.isReversed && detail.hasBankReceipt && (
                    <>
                      <Button
                        variant="outlined"
                        size="sm"
                        disabled={saving}
                        icon={<Upload className="w-3.5 h-3.5" />}
                        onClick={() => fileRef.current?.click()}
                      >
                        {saving ? "Saving…" : "Replace Slip"}
                      </Button>
                      <Button
                        variant="text"
                        size="sm"
                        disabled={saving}
                        icon={<Trash2 className="w-3.5 h-3.5 text-md-error" />}
                        onClick={() => void saveAttachment("", "")}
                      >
                        Remove
                      </Button>
                    </>
                  )}
                </div>
                <Button variant="text" onClick={onClose}>
                  Close
                </Button>
              </div>
            </>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
