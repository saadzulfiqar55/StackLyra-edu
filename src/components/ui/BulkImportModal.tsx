"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import {
  downloadCsvTemplate,
  parseTabularText,
} from "@/lib/csv-import";
import { Button, StatusChip } from "./m3";

export interface BulkImportPreset {
  label: string;
  csvText: string;
}

export interface BulkImportSubmitSummary {
  summaryText: string;
  errors?: string[];
}

export function BulkImportModal<T>({
  open,
  title,
  subtitle,
  templateFilename,
  templateHeaders,
  sampleRows,
  presets = [],
  mapRow,
  previewColumns,
  extraControls,
  onSubmit,
  onClose,
}: {
  open: boolean;
  title: string;
  subtitle: string;
  templateFilename: string;
  templateHeaders: string[];
  sampleRows: string[][];
  presets?: BulkImportPreset[];
  mapRow: (
    raw: Record<string, string>,
    rowIndex: number
  ) => { value?: T; error?: string };
  previewColumns: Array<{ label: string; render: (item: T) => string }>;
  extraControls?: React.ReactNode;
  onSubmit: (validRows: T[]) => Promise<BulkImportSubmitSummary>;
  onClose: () => void;
}) {
  const [rawText, setRawText] = useState("");
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState("");
  const [result, setResult] = useState<BulkImportSubmitSummary | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const parsed = useMemo(() => {
    if (!rawText.trim()) {
      return { valid: [] as T[], errors: [] as string[], totalRaw: 0 };
    }
    const table = parseTabularText(rawText);
    const valid: T[] = [];
    const errors: string[] = [];

    table.rows.forEach((r, idx) => {
      const mapped = mapRow(r, idx + 2);
      if (mapped.error) {
        errors.push(`Row ${idx + 2}: ${mapped.error}`);
      } else if (mapped.value !== undefined) {
        valid.push(mapped.value);
      }
    });

    return { valid, errors, totalRaw: table.rows.length };
  }, [rawText, mapRow]);

  if (!open) return null;

  const MAX_IMPORT_BYTES = 2 * 1024 * 1024; // 2 MB

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setServerError("File is too large (maximum 2 MB). Split into smaller batches and try again.");
      e.target.value = "";
      return;
    }
    try {
      const text = await file.text();
      setRawText(text);
      setResult(null);
      setServerError("");
    } catch {
      setServerError("Could not read the selected file. Please check file permissions and try again.");
    } finally {
      e.target.value = "";
    }
  }

  async function handleImportClick() {
    if (parsed.valid.length === 0) return;
    setBusy(true);
    setServerError("");
    setResult(null);
    try {
      const summary = await onSubmit(parsed.valid);
      setResult(summary);
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : "Bulk import failed."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto md-anim-fade"
      onClick={() => !busy && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-[28px] bg-md-surface-container-lowest shadow-(--md-elevation-3) p-5 space-y-5 md-anim-dialog"
      >
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-[16px] bg-md-primary-container text-md-on-primary-container flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display text-xl font-bold text-md-on-surface">
                  {title}
                </h3>
                <p className="text-xs text-md-on-surface-variant">{subtitle}</p>
              </div>
            </div>
            <Button variant="icon" aria-label="Close bulk import" disabled={busy} onClick={onClose}>
              <X className="w-4 h-4" />
            </Button>
          </div>

          {/* Template, File Upload & Presets Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.tsv,.txt"
              onChange={(e) => void handleFileSelect(e)}
              className="hidden"
            />
            <Button
              variant="filled"
              size="sm"
              icon={<Upload className="w-3.5 h-3.5" />}
              onClick={() => fileInputRef.current?.click()}
            >
              Upload CSV / TSV File
            </Button>
            <Button
              variant="tonal"
              size="sm"
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={() =>
                downloadCsvTemplate(templateFilename, templateHeaders, sampleRows)
              }
            >
              Download Template (.csv)
            </Button>
            {presets.map((preset) => (
              <Button
                key={preset.label}
                variant="outlined"
                size="sm"
                icon={<Sparkles className="w-3.5 h-3.5" />}
                onClick={() => {
                  setRawText(preset.csvText);
                  setResult(null);
                  setServerError("");
                }}
              >
                {preset.label}
              </Button>
            ))}
          </div>

          {extraControls}

          {/* Direct Paste Area */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-md-on-surface-variant">
              <span>
                Paste directly from Excel, Google Sheets, or CSV (first row = headers)
              </span>
              {rawText && (
                <button
                  type="button"
                  onClick={() => {
                    setRawText("");
                    setResult(null);
                    setServerError("");
                  }}
                  className="text-md-primary hover:underline"
                >
                  Clear
                </button>
              )}
            </div>
            <textarea
              rows={6}
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                setResult(null);
                setServerError("");
              }}
              placeholder={`${templateHeaders.join(",")}\n${sampleRows
                .map((r) => r.join(","))
                .join("\n")}`}
              className="w-full rounded-xl bg-md-surface-container-low border border-md-outline-variant p-3 font-mono text-xs text-md-on-surface placeholder:text-md-on-surface-variant/55 outline-none focus:border-md-primary"
            />
          </div>

          {/* Live Validation & Preview */}
          {rawText.trim() && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <StatusChip
                  label={`${parsed.valid.length} ready to import`}
                  variant={parsed.valid.length > 0 ? "success" : "neutral"}
                />
                {parsed.errors.length > 0 && (
                  <StatusChip
                    label={`${parsed.errors.length} row errors`}
                    variant="error"
                  />
                )}
              </div>

              {parsed.errors.length > 0 && (
                <div className="p-3 rounded-xl bg-md-error-container text-md-on-error-container text-xs space-y-1 max-h-28 overflow-y-auto">
                  {parsed.errors.slice(0, 8).map((err) => (
                    <div key={err}>{err}</div>
                  ))}
                </div>
              )}

              {parsed.valid.length > 0 && (
                <div className="overflow-x-auto rounded-xl border border-md-outline-variant/60">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-md-surface-container-low text-md-on-surface-variant">
                      <tr>
                        {previewColumns.map((col) => (
                          <th key={col.label} className="py-2 px-3 font-medium">
                            {col.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-md-divider/60">
                      {parsed.valid.slice(0, 6).map((item, idx) => (
                        <tr key={idx}>
                          {previewColumns.map((col) => (
                            <td key={col.label} className="py-2 px-3 truncate max-w-[180px]">
                              {col.render(item)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {parsed.valid.length > 6 && (
                    <div className="px-3 py-1.5 text-[11px] text-md-on-surface-variant bg-md-surface-container-low/50">
                      Showing first 6 of {parsed.valid.length} valid rows…
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {serverError && (
            <div className="p-3 rounded-xl bg-md-error-container text-md-on-error-container text-xs font-medium">
              {serverError}
            </div>
          )}

          {result && (
            <div className="p-3.5 rounded-xl bg-md-success-container text-md-on-success-container text-xs space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{result.summaryText}</span>
              </div>
              {result.errors && result.errors.length > 0 && (
                <ul className="list-disc pl-5 pt-1 space-y-0.5">
                  {result.errors.slice(0, 8).map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="text" disabled={busy} onClick={onClose}>
              Close
            </Button>
            <Button
              variant="filled"
              disabled={busy || parsed.valid.length === 0}
              onClick={() => void handleImportClick()}
            >
              {busy
                ? "Importing…"
                : `Import ${parsed.valid.length} Row${
                    parsed.valid.length === 1 ? "" : "s"
                  }`}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
