import { jsPDF } from "jspdf";
import autoTable, { type UserOptions } from "jspdf-autotable";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";

export interface PdfSchoolInfo {
  name: string;
  logoUrl?: string;
  address?: string;
  phone?: string;
  email?: string;
}

export interface PdfKpiItem {
  label: string;
  value: string;
  accent?: "navy" | "orange" | "mint" | "red" | "amber";
}

export const PDF_COLORS = {
  navy: [14, 27, 61] as [number, number, number],
  orange: [255, 91, 31] as [number, number, number],
  slate: [91, 100, 121] as [number, number, number],
  ink: [24, 30, 44] as [number, number, number],
  border: [215, 210, 198] as [number, number, number],
  sand: [246, 243, 236] as [number, number, number],
  white: [255, 255, 255] as [number, number, number],
  mint: [18, 138, 108] as [number, number, number],
  mintBg: [227, 248, 242] as [number, number, number],
  red: [185, 36, 46] as [number, number, number],
  redBg: [254, 234, 236] as [number, number, number],
  amber: [168, 108, 0] as [number, number, number],
  amberBg: [255, 244, 214] as [number, number, number],
};

export function schoolInfoFromBootstrap(data: WorkspaceBootstrapData): PdfSchoolInfo {
  const branding = data.branding;
  const useCustom = Boolean(branding?.useCustomBranding);
  return {
    name:
      useCustom && branding?.brandName?.trim()
        ? branding.brandName.trim()
        : data.tenant.name,
    logoUrl:
      useCustom && branding?.brandLogoUrl?.trim()
        ? branding.brandLogoUrl.trim()
        : "",
    address: data.tenant.settings?.address || "",
    phone: data.tenant.settings?.phone || "",
    email: data.tenant.settings?.email || "",
  };
}

export function safePdfFilename(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  const base = cleaned || "stacklyra-report";
  return base.toLowerCase().endsWith(".pdf") ? base : `${base}.pdf`;
}

export function formatPkrPlain(minorUnits: number): string {
  const v = Math.round(minorUnits) / 100;
  return `PKR ${v.toLocaleString("en-PK", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function formatNumPlain(minorUnits: number): string {
  const v = Math.round(minorUnits) / 100;
  return v.toLocaleString("en-PK", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function formatMonthShort(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatGeneratedStamp(now = new Date()): string {
  return now.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
];

function underThousand(n: number): string {
  if (n === 0) return "";
  if (n < 20) return ONES[n];
  if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? " " + ONES[n % 10] : ""}`;
  const rem = n % 100;
  return `${ONES[Math.floor(n / 100)]} Hundred${rem ? " " + underThousand(rem) : ""}`;
}

/** Converts minor units (paisa) to clear Pakistani rupee words for challans & receipts. */
export function amountInWordsPkr(minorUnits: number): string {
  const rupees = Math.max(0, Math.round(minorUnits / 100));
  if (rupees === 0) return "Rupees Zero Only";
  const parts: string[] = [];
  let n = rupees;
  const crores = Math.floor(n / 10_000_000);
  if (crores > 0) {
    parts.push(`${underThousand(crores)} Crore`);
    n %= 10_000_000;
  }
  const lakhs = Math.floor(n / 100_000);
  if (lakhs > 0) {
    parts.push(`${underThousand(lakhs)} Lakh`);
    n %= 100_000;
  }
  const thousands = Math.floor(n / 1000);
  if (thousands > 0) {
    parts.push(`${underThousand(thousands)} Thousand`);
    n %= 1000;
  }
  if (n > 0) parts.push(underThousand(n));
  return `Rupees ${parts.join(" ")} Only`;
}

/** Safely embeds a base64 PNG/JPEG logo into a jsPDF document (ignores unsupported/invalid formats). */
export function tryEmbedLogo(
  doc: jsPDF,
  logoUrl: string | undefined,
  x: number,
  y: number,
  w: number,
  h: number
): boolean {
  if (!logoUrl) return false;
  const trimmed = logoUrl.trim();
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,/i.exec(trimmed);
  if (!match) return false;
  const fmt = match[1].toUpperCase() === "PNG" ? "PNG" : "JPEG";
  if (match[1].toLowerCase() === "webp") return false;
  try {
    doc.addImage(trimmed, fmt, x, y, w, h, undefined, "FAST");
    return true;
  } catch {
    return false;
  }
}

export function createBrandedPdf(options: {
  orientation?: "portrait" | "landscape";
  school: PdfSchoolInfo;
  title: string;
  subtitle?: string;
  metaRight?: string[];
}): { doc: jsPDF; cursorY: number; pageWidth: number; margin: number } {
  const orientation = options.orientation ?? "portrait";
  const doc = new jsPDF({ orientation, unit: "mm", format: "a4", compress: true });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = orientation === "landscape" ? 10 : 12;

  // Top Flame Orange accent stripe
  doc.setFillColor(...PDF_COLORS.orange);
  doc.rect(0, 0, pageWidth, 2.2, "F");

  // Header band
  let textLeft = margin;
  const headerTop = 7;
  const logoPlaced = tryEmbedLogo(doc, options.school.logoUrl, margin, headerTop, 13, 13);
  if (logoPlaced) {
    textLeft = margin + 16;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13.5);
  doc.setTextColor(...PDF_COLORS.navy);
  doc.text(options.school.name || "School Workspace", textLeft, headerTop + 5);

  const contactLine = [options.school.address, options.school.phone]
    .filter((s) => Boolean(s && s.trim()))
    .join("  |  ");
  if (contactLine) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...PDF_COLORS.slate);
    doc.text(contactLine, textLeft, headerTop + 9.5, { maxWidth: pageWidth - textLeft - 55 });
  }

  // Right-aligned metadata
  const rightLines = options.metaRight ?? [`Generated: ${formatGeneratedStamp()}`];
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...PDF_COLORS.slate);
  rightLines.forEach((line, idx) => {
    doc.text(line, pageWidth - margin, headerTop + 4 + idx * 3.8, { align: "right" });
  });

  // Document title banner
  const titleBarY = headerTop + 14.5;
  doc.setFillColor(...PDF_COLORS.navy);
  doc.roundedRect(margin, titleBarY, pageWidth - margin * 2, options.subtitle ? 12.5 : 9, 1.8, 1.8, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...PDF_COLORS.white);
  doc.text(options.title, margin + 3.5, titleBarY + 5.7);

  if (options.subtitle) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(218, 224, 240);
    doc.text(options.subtitle, margin + 3.5, titleBarY + 10.2, {
      maxWidth: pageWidth - margin * 2 - 7,
    });
  }

  const cursorY = titleBarY + (options.subtitle ? 15.5 : 12);
  return { doc, cursorY, pageWidth, margin };
}

export function drawKpiStrip(
  doc: jsPDF,
  startY: number,
  margin: number,
  items: PdfKpiItem[]
): number {
  if (items.length === 0) return startY;
  const pageWidth = doc.internal.pageSize.getWidth();
  const gap = 2.5;
  const usable = pageWidth - margin * 2;
  const boxW = (usable - gap * (items.length - 1)) / items.length;
  const boxH = 13.5;

  items.forEach((item, idx) => {
    const x = margin + idx * (boxW + gap);
    doc.setFillColor(...PDF_COLORS.sand);
    doc.setDrawColor(...PDF_COLORS.border);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, startY, boxW, boxH, 1.5, 1.5, "FD");

    const accentRgb =
      item.accent === "orange"
        ? PDF_COLORS.orange
        : item.accent === "mint"
        ? PDF_COLORS.mint
        : item.accent === "red"
        ? PDF_COLORS.red
        : item.accent === "amber"
        ? PDF_COLORS.amber
        : PDF_COLORS.navy;

    doc.setFillColor(...accentRgb);
    doc.rect(x, startY + 1.5, 1.2, boxH - 3, "F");

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...PDF_COLORS.slate);
    doc.text(item.label.toUpperCase(), x + 3.5, startY + 4.8, { maxWidth: boxW - 5 });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(...accentRgb);
    doc.text(item.value, x + 3.5, startY + 10.6, { maxWidth: boxW - 5 });
  });

  return startY + boxH + 4;
}

export function addBrandedTable(
  doc: jsPDF,
  startY: number,
  margin: number,
  options: UserOptions
): number {
  const { styles, headStyles, alternateRowStyles, ...rest } = options;
  const pageWidth = doc.internal.pageSize.getWidth();
  autoTable(doc, {
    startY,
    tableWidth: pageWidth - margin * 2,
    margin: { left: margin, right: margin, bottom: 16 },
    theme: "grid",
    ...rest,
    styles: {
      font: "helvetica",
      fontSize: 8,
      cellPadding: { top: 2, right: 2.2, bottom: 2, left: 2.2 },
      textColor: PDF_COLORS.ink,
      lineColor: PDF_COLORS.border,
      lineWidth: 0.2,
      valign: "middle",
      overflow: "linebreak",
      ...styles,
    },
    headStyles: {
      fillColor: PDF_COLORS.navy,
      textColor: PDF_COLORS.white,
      fontStyle: "bold",
      fontSize: 8,
      ...headStyles,
    },
    alternateRowStyles: {
      fillColor: [251, 249, 245],
      ...alternateRowStyles,
    },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY;
  return (finalY ?? startY) + 4;
}

export function drawSectionHeading(doc: jsPDF, y: number, margin: number, title: string): number {
  const pageHeight = doc.internal.pageSize.getHeight();
  let curY = y;
  if (curY > pageHeight - 30) {
    doc.addPage();
    curY = 14;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...PDF_COLORS.navy);
  doc.text(title, margin, curY + 3.5);
  doc.setDrawColor(...PDF_COLORS.orange);
  doc.setLineWidth(0.5);
  doc.line(margin, curY + 5, margin + 22, curY + 5);
  return curY + 7.5;
}

export function drawSignatureBlock(
  doc: jsPDF,
  startY: number,
  margin: number,
  labels: string[] = ["Prepared By", "Checked By", "Principal / Head"]
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  let y = startY + 8;
  if (y > pageHeight - 24) {
    doc.addPage();
    y = 28;
  }
  const usable = pageWidth - margin * 2;
  const colW = usable / labels.length;
  const lineW = Math.min(48, colW - 14);

  doc.setDrawColor(...PDF_COLORS.slate);
  doc.setLineWidth(0.3);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...PDF_COLORS.slate);

  labels.forEach((label, idx) => {
    const cx = margin + colW * idx + colW / 2;
    doc.line(cx - lineW / 2, y, cx + lineW / 2, y);
    doc.text(label, cx, y + 4.2, { align: "center" });
  });

  return y + 10;
}

export function stampFooters(doc: jsPDF, schoolName: string, note?: string): void {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 10;
  const stamp = formatGeneratedStamp();

  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...PDF_COLORS.border);
    doc.setLineWidth(0.2);
    doc.line(margin, pageHeight - 10, pageWidth - margin, pageHeight - 10);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...PDF_COLORS.slate);
    const leftText = note ? `${schoolName} · ${note}` : `${schoolName} · Official Hard-Copy Record`;
    doc.text(leftText, margin, pageHeight - 6);
    doc.text(`Generated ${stamp}  |  Page ${i} of ${totalPages}`, pageWidth - margin, pageHeight - 6, {
      align: "right",
    });
  }
}

export function saveBrandedPdf(
  doc: jsPDF,
  filename: string,
  schoolName: string,
  footerNote?: string
): void {
  stampFooters(doc, schoolName, footerNote);
  doc.save(safePdfFilename(filename));
}

/**
 * Generic clean vector-PDF exporter for any printable page (`PrintShell`)
 * that converts headings, paragraphs, and HTML tables into crisp searchable PDF output.
 */
export function exportPrintableContainerToPdf(
  container: HTMLElement,
  options: {
    title: string;
    filename: string;
    landscape?: boolean;
    schoolName?: string;
  }
): void {
  const orientation = options.landscape ? "landscape" : "portrait";
  const doc = new jsPDF({ orientation, unit: "mm", format: "a4", compress: true });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = orientation === "landscape" ? 10 : 12;

  doc.setFillColor(...PDF_COLORS.orange);
  doc.rect(0, 0, pageWidth, 2, "F");

  let y = 10;
  const schoolName = options.schoolName || "School Record";

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 16) {
      doc.addPage();
      y = 14;
    }
  };

  // Walk direct printable blocks & tables cleanly
  const blocks = container.querySelectorAll(
    "h1, h2, h3, table, .pdf-block, .page-break"
  );

  if (blocks.length === 0) {
    // Fallback: export clean wrapped text lines
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(...PDF_COLORS.navy);
    doc.text(options.title, margin, y);
    y += 7;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...PDF_COLORS.ink);
    const lines = doc.splitTextToSize(
      (container.innerText || "").replace(/\s+\n/g, "\n").trim(),
      pageWidth - margin * 2
    );
    for (const line of lines) {
      ensureSpace(5);
      doc.text(String(line), margin, y);
      y += 4.5;
    }
    saveBrandedPdf(doc, options.filename, schoolName);
    return;
  }

  // Extract top header text if present before the first table
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...PDF_COLORS.navy);
  doc.text(options.title, margin, y);
  y += 6;

  const processedTables = new Set<HTMLTableElement>();

  blocks.forEach((el) => {
    if (el.classList.contains("page-break") && y > 24) {
      doc.addPage();
      y = 14;
      return;
    }
    const tag = el.tagName.toLowerCase();
    if (tag === "table") {
      const tbl = el as HTMLTableElement;
      if (processedTables.has(tbl)) return;
      processedTables.add(tbl);
      const headRows: string[][] = [];
      const bodyRows: string[][] = [];
      tbl.querySelectorAll("thead tr").forEach((tr) => {
        const row: string[] = [];
        tr.querySelectorAll("th, td").forEach((cell) => {
          row.push((cell.textContent || "").replace(/\s+/g, " ").trim());
        });
        if (row.length) headRows.push(row);
      });
      tbl.querySelectorAll("tbody tr").forEach((tr) => {
        const row: string[] = [];
        tr.querySelectorAll("th, td").forEach((cell) => {
          row.push((cell.textContent || "").replace(/\s+/g, " ").trim());
        });
        if (row.length) bodyRows.push(row);
      });
      if (headRows.length === 0 && bodyRows.length === 0) {
        tbl.querySelectorAll("tr").forEach((tr, idx) => {
          const row: string[] = [];
          tr.querySelectorAll("th, td").forEach((cell) => {
            row.push((cell.textContent || "").replace(/\s+/g, " ").trim());
          });
          if (!row.length) return;
          if (idx === 0 && tr.querySelector("th")) headRows.push(row);
          else bodyRows.push(row);
        });
      }
      if (headRows.length || bodyRows.length) {
        y = addBrandedTable(doc, y, margin, {
          head: headRows.length ? headRows : undefined,
          body: bodyRows,
          styles: { fontSize: orientation === "landscape" ? 7.5 : 8 },
        });
      }
      return;
    }

    if (tag === "h1" || tag === "h2" || tag === "h3") {
      const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (!txt) return;
      ensureSpace(8);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(tag === "h1" ? 12 : tag === "h2" ? 10 : 9);
      doc.setTextColor(...PDF_COLORS.navy);
      doc.text(txt, margin, y + 3, { maxWidth: pageWidth - margin * 2 });
      y += 6.5;
    }
  });

  saveBrandedPdf(doc, options.filename, schoolName);
}
