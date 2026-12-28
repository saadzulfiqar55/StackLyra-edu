"use client";

import { formatPkr } from "@/core/money";

export interface Thermal80mmReceiptInput {
  schoolName: string;
  schoolAddress?: string;
  schoolPhone?: string;
  receiptNo: string;
  challanNo: string;
  studentName: string;
  admissionNo?: string;
  classSection?: string;
  paymentMode: string;
  referenceNo?: string;
  amountMinor: number;
  collectedAt: string;
  collectedBy?: string;
}

function escapeHtml(raw: string | null | undefined): string {
  return (raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDateTime(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace("T", " ");
  return d.toLocaleString("en-PK", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Prints an 80mm thermal fee receipt inside a clean, self-contained hidden iframe.
 *
 * Why 72mm inside an 80mm `@page`?
 * Standard 80mm thermal receipt printers (Epson TM-T82, Xprinter XP-80, BlackCopper, etc.)
 * have ~4mm non-printable physical margins on each side (72mm effective printhead width).
 * Using a 72mm container with `box-sizing: border-box`, table rows with wrapping value cells,
 * and zero workspace DOM guarantees:
 * - Zero horizontal text clipping on long school/student names or PKR amounts
 * - Zero trailing blank paper feed
 * - Crisp pure-black monochrome thermal output regardless of Light/Dark app theme
 */
export function printThermal80mmReceipt(receipt: Thermal80mmReceiptInput): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }

  const rows: Array<[string, string, boolean?]> = [
    ["Receipt #", receipt.receiptNo, true],
    ["Date", formatDateTime(receipt.collectedAt)],
    ["Challan #", receipt.challanNo],
    ["Student", receipt.studentName, true],
  ];
  if (receipt.admissionNo) rows.push(["Adm #", receipt.admissionNo]);
  if (receipt.classSection) rows.push(["Class", receipt.classSection]);
  rows.push(["Mode", receipt.paymentMode.replace(/_/g, " ")]);
  if (receipt.referenceNo) rows.push(["Ref / Slip", receipt.referenceNo]);
  if (receipt.collectedBy) rows.push(["Cashier", receipt.collectedBy]);

  const rowsHtml = rows
    .map(
      ([label, value, bold]) => `
        <tr>
          <td class="lbl">${escapeHtml(label)}:</td>
          <td class="val${bold ? " bold" : ""}">${escapeHtml(value)}</td>
        </tr>`
    )
    .join("");

  const contactLine = [receipt.schoolAddress, receipt.schoolPhone]
    .map((s) => (s ?? "").trim())
    .filter(Boolean)
    .join(" · ");

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Receipt ${escapeHtml(receipt.receiptNo)}</title>
  <style>
    @page {
      size: 80mm auto;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: 72mm;
      max-width: 72mm;
      background: #ffffff;
      color: #000000;
      font-family: "Courier New", Consolas, "Liberation Mono", monospace;
      font-size: 10.5px;
      line-height: 1.35;
    }
    .ticket {
      width: 72mm;
      max-width: 72mm;
      padding: 2.5mm 2mm 4mm 2mm;
    }
    .center {
      text-align: center;
    }
    .school {
      font-size: 13px;
      font-weight: 700;
      line-height: 1.25;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .contact {
      font-size: 9px;
      margin-top: 1mm;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .badge {
      margin-top: 2mm;
      padding: 1mm 0;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.06em;
      border-top: 1px dashed #000;
      border-bottom: 1px dashed #000;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      margin-top: 2mm;
    }
    td {
      padding: 0.7mm 0;
      vertical-align: top;
      font-size: 10px;
    }
    td.lbl {
      width: 34%;
      white-space: nowrap;
      padding-right: 1.5mm;
    }
    td.val {
      width: 66%;
      text-align: right;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .bold {
      font-weight: 700;
    }
    .total-box {
      margin-top: 2.5mm;
      padding: 1.8mm 0;
      border-top: 1.5px dashed #000;
      border-bottom: 1.5px dashed #000;
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 2mm;
      font-size: 13px;
      font-weight: 700;
    }
    .total-box span:last-child {
      text-align: right;
      word-break: break-word;
    }
    .footer {
      margin-top: 3mm;
      text-align: center;
      font-size: 9px;
      line-height: 1.3;
    }
  </style>
</head>
<body>
  <div class="ticket">
    <div class="center">
      <div class="school">${escapeHtml(receipt.schoolName || "School Accounts")}</div>
      ${contactLine ? `<div class="contact">${escapeHtml(contactLine)}</div>` : ""}
      <div class="badge">OFFICIAL FEE RECEIPT</div>
    </div>
    <table>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div class="total-box">
      <span>PAID</span>
      <span>${escapeHtml(formatPkr(receipt.amountMinor))}</span>
    </div>
    <div class="footer">
      Thank you for your payment.<br/>
      Computer-generated receipt · Keep for your records.
    </div>
  </div>
</body>
</html>`;

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.visibility = "hidden";
  document.body.appendChild(iframe);

  let cleaned = false;
  let fallbackTimer: number | null = null;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    try {
      iframe.remove();
    } catch {
      // ignore cleanup error
    }
  };

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    cleanup();
    return false;
  }

  doc.open();
  doc.write(html);
  doc.close();

  let printed = false;
  const triggerPrint = () => {
    if (printed) return;
    printed = true;
    try {
      win.focus();
      // Remove the iframe only after print dialog closes (with a 60s safety net).
      win.onafterprint = cleanup;
      fallbackTimer = window.setTimeout(cleanup, 60_000);
      win.print();
    } catch {
      cleanup();
    }
  };

  iframe.onload = triggerPrint;
  // Fallback if onload already fired synchronously after doc.close()
  window.setTimeout(triggerPrint, 120);
  return true;
}
