"use client";

import React, { useRef, useState } from "react";
import { withPdfModule } from "@/lib/pdf/school-info";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isPrintUuid(value: string | null | undefined): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

function handlePrintClose() {
  window.close();
  // If this page was navigated to directly rather than opened via window.open(),
  // browsers ignore window.close() — fall back to navigating back.
  setTimeout(() => {
    if (!window.closed && window.history.length > 1) {
      window.history.back();
    }
  }, 100);
}

/**
 * Paper-style wrapper for printable pages: always black-on-white (ignores the app's
 * dark theme), A4 margins, a one-click vector Download PDF button, and a toolbar
 * that is hidden when printing.
 */
export function PrintShell({
  title,
  loading,
  error,
  children,
  landscape = false,
  onDownloadPdf,
  pdfFilename,
  schoolName,
}: {
  title: string;
  loading: boolean;
  error: string;
  children: React.ReactNode;
  /** A4 landscape page, for wide tables such as the salary sheet. */
  landscape?: boolean;
  /** Optional specialized PDF generator; falls back to crisp vector container export. */
  onDownloadPdf?: () => void;
  pdfFilename?: string;
  schoolName?: string;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);

  async function handleDownload() {
    if (downloading) return;
    if (onDownloadPdf) {
      onDownloadPdf();
      return;
    }
    if (!contentRef.current) return;
    const el = contentRef.current;
    setDownloading(true);
    try {
      await withPdfModule(
        (pdf) =>
          pdf.exportPrintableContainerToPdf(el, {
            title,
            filename: pdfFilename || `${title}.pdf`,
            landscape,
            schoolName,
          }),
        (msg) => window.alert(msg)
      );
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="print-root min-h-screen bg-white text-black">
      <style>{`
        @page { size: A4${landscape ? " landscape" : ""}; margin: ${landscape ? "10mm" : "12mm"}; }
        @media print {
          .print-root, .print-root * { visibility: visible !important; }
          .no-print, .no-print * { display: none !important; visibility: hidden !important; }
          .print-root { padding: 0 !important; }
          .page-break { break-after: page; page-break-after: always; }
          body { background: #fff !important; }
        }
        .print-root, .print-root * { color-scheme: light; }
        .print-root table { border-collapse: collapse; width: 100%; }
        .print-root th, .print-root td { border: 1px solid #333; padding: 4px 6px; font-size: 12px; }
        .print-root th { background: #f1f1f1; text-align: left; }
      `}</style>
      <div className="no-print sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 px-6 py-3 bg-md-surface-container-low text-md-on-surface border-b border-md-outline-variant">
        <span className="text-sm font-semibold">{title}</span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleDownload}
            disabled={loading || Boolean(error) || downloading}
            className="px-4 py-1.5 rounded-full bg-md-primary text-md-on-primary text-sm font-medium disabled:opacity-40 cursor-pointer"
          >
            {downloading ? "Building PDF…" : "Download PDF"}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={loading || Boolean(error)}
            className="px-4 py-1.5 rounded-full bg-md-inverse-surface text-md-inverse-on-surface text-sm font-medium disabled:opacity-40 cursor-pointer"
          >
            Print
          </button>
          <button
            type="button"
            onClick={handlePrintClose}
            className="px-4 py-1.5 rounded-full border border-md-outline text-md-on-surface text-sm cursor-pointer hover:bg-md-surface-container-high"
          >
            Close
          </button>
        </div>
      </div>
      <div ref={contentRef} className={`px-6 py-6 mx-auto ${landscape ? "max-w-[297mm]" : "max-w-[210mm]"}`}>
        {loading ? (
          <p className="text-sm text-md-on-surface-variant">Loading…</p>
        ) : error ? (
          <div className="space-y-3">
            <p className="text-sm text-md-error font-medium" role="alert">
              {error}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="no-print px-4 py-1.5 rounded-full border border-md-outline text-md-on-surface text-xs font-medium cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

export function SchoolHeader({
  school,
  subtitle,
  accentColor,
}: {
  school: { name: string; address: string; phone: string; logoUrl?: string } | null;
  subtitle: string;
  accentColor?: string;
}) {
  return (
    <div
      className="text-center border-b-2 pb-2.5 mb-4"
      style={{ borderColor: accentColor || "#000000" }}
    >
      <div className="flex items-center justify-center gap-3">
        {school?.logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={school.logoUrl}
            alt=""
            className="w-12 h-12 object-contain shrink-0"
          />
        )}
        <div>
          <div
            className="text-xl font-bold uppercase tracking-wide"
            style={accentColor ? { color: accentColor } : undefined}
          >
            {school?.name ?? ""}
          </div>
          {(school?.address || school?.phone) && (
            <div className="text-xs text-gray-700">
              {[school?.address, school?.phone].filter(Boolean).join(" · ")}
            </div>
          )}
        </div>
      </div>
      <div className="text-sm font-semibold mt-1">{subtitle}</div>
    </div>
  );
}

export function formatDate(iso: string | null) {
  if (!iso) return "—";
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
}
