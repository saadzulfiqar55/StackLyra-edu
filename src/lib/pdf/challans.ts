import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import {
  PDF_COLORS,
  addBrandedTable,
  amountInWordsPkr,
  createBrandedPdf,
  drawKpiStrip,
  drawSectionHeading,
  drawSignatureBlock,
  formatGeneratedStamp,
  formatMonthShort,
  formatNumPlain,
  formatPkrPlain,
  safePdfFilename,
  saveBrandedPdf,
  tryEmbedLogo,
  type PdfSchoolInfo,
} from "./core";
import type { ChallanPdfItem } from "./school-info";

export type { ChallanPdfItem };

const COPY_TITLES = ["BANK COPY", "SCHOOL / OFFICE COPY", "PARENT / STUDENT COPY"] as const;

/**
 * Generates an official 3-copy A4 Landscape Fee Challan PDF (Bank | School | Parent)
 * with perforated tear-off lines, itemized fee heads, scholarship/fine lines,
 * amount in words, and tenant custom logo & branding.
 * Works identically for a single challan (1 page) or a batch of 500+ challans.
 */
export function buildFeeChallansPdfDoc(
  school: PdfSchoolInfo,
  challans: ChallanPdfItem[],
  options?: { bankNote?: string }
): jsPDF {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
  const pageW = doc.internal.pageSize.getWidth(); // 297mm
  const pageH = doc.internal.pageSize.getHeight(); // 210mm
  const outerMargin = 6;
  const colGap = 5;
  const colW = (pageW - outerMargin * 2 - colGap * 2) / 3; // ~91.6mm per copy
  const topY = 7;
  const boxH = pageH - topY * 2; // 196mm

  challans.forEach((ch, pageIdx) => {
    if (pageIdx > 0) doc.addPage();

    // Draw dashed tear-off perforation guides between the 3 copies
    doc.setDrawColor(160, 165, 178);
    doc.setLineWidth(0.25);
    doc.setLineDashPattern([2, 2], 0);
    for (let cut = 1; cut <= 2; cut++) {
      const cutX = outerMargin + colW * cut + colGap * (cut - 0.5);
      doc.line(cutX, 3, cutX, pageH - 3);
    }
    doc.setLineDashPattern([], 0);

    COPY_TITLES.forEach((copyTitle, colIdx) => {
      const x = outerMargin + colIdx * (colW + colGap);
      const pad = 3.2;
      const innerW = colW - pad * 2;

      // Outer copy card frame
      doc.setDrawColor(...PDF_COLORS.navy);
      doc.setLineWidth(0.35);
      doc.setFillColor(...PDF_COLORS.white);
      doc.roundedRect(x, topY, colW, boxH, 1.5, 1.5, "FD");

      // Top dark navy banner with copy title + status
      doc.setFillColor(...PDF_COLORS.navy);
      doc.rect(x, topY, colW, 7.2, "F");
      doc.setFillColor(...PDF_COLORS.orange);
      doc.rect(x, topY + 7.2, colW, 0.9, "F");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(...PDF_COLORS.white);
      doc.text(copyTitle, x + pad, topY + 4.9);

      const statusText = ch.status.toUpperCase();
      doc.setFontSize(6.8);
      doc.setTextColor(
        ...(statusText === "PAID"
          ? ([115, 240, 205] as [number, number, number])
          : statusText === "PARTIAL"
          ? ([255, 214, 102] as [number, number, number])
          : ([255, 180, 152] as [number, number, number]))
      );
      doc.text(statusText, x + colW - pad, topY + 4.9, { align: "right" });

      // School branding block
      let y = topY + 10.5;
      const hasLogo = tryEmbedLogo(doc, school.logoUrl, x + pad, y, 9.5, 9.5);
      const nameX = hasLogo ? x + pad + 11.2 : x + pad;
      const nameMaxW = hasLogo ? innerW - 11.2 : innerW;

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.2);
      doc.setTextColor(...PDF_COLORS.navy);
      doc.text(school.name || "School Fee Challan", nameX, y + 3.6, { maxWidth: nameMaxW });

      const subContact = [school.address, school.phone].filter(Boolean).join(" · ");
      if (subContact) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.5);
        doc.setTextColor(...PDF_COLORS.slate);
        doc.text(subContact, nameX, y + 7.2, { maxWidth: nameMaxW });
      }

      y += 11.8;

      // Challan Meta strip (Challan #, Month, Issue, Due)
      doc.setFillColor(...PDF_COLORS.sand);
      doc.setDrawColor(...PDF_COLORS.border);
      doc.setLineWidth(0.2);
      doc.roundedRect(x + pad, y, innerW, 13, 1, 1, "FD");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(...PDF_COLORS.navy);
      doc.text(`Challan #: ${ch.challanNo}`, x + pad + 2, y + 4.4);
      doc.text(`Month: ${formatMonthShort(ch.billingMonth)}`, x + colW - pad - 2, y + 4.4, {
        align: "right",
      });

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...PDF_COLORS.slate);
      doc.text(`Issued: ${ch.issueDate || "—"}`, x + pad + 2, y + 9.8);

      doc.setFont("helvetica", "bold");
      doc.setTextColor(...PDF_COLORS.red);
      doc.text(`Due Date: ${ch.dueDate}`, x + colW - pad - 2, y + 9.8, { align: "right" });

      y += 15.5;

      // Student & Guardian details block
      const classLabel = [ch.student.className, ch.student.sectionName ? `Sec ${ch.student.sectionName}` : ""]
        .filter(Boolean)
        .join(" · ");
      const infoRows: Array<[string, string]> = [
        ["Student", ch.student.name],
        ["Father / Guardian", ch.guardian?.fullName || "—"],
        ["Admission / Roll", [ch.student.admissionNo, ch.student.rollNumber ? `Roll #${ch.student.rollNumber}` : ""].filter(Boolean).join("  |  ") || "—"],
        ["Class / Section", classLabel || "—"],
      ];
      if (ch.guardian?.familyCode || ch.guardian?.phone) {
        infoRows.push([
          "Family / Contact",
          [ch.guardian.familyCode, ch.guardian.phone].filter(Boolean).join(" · "),
        ]);
      }

      doc.setFontSize(7.2);
      for (const [k, v] of infoRows) {
        doc.setFont("helvetica", "normal");
        doc.setTextColor(...PDF_COLORS.slate);
        doc.text(`${k}:`, x + pad, y + 3);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(...PDF_COLORS.ink);
        doc.text(v, x + pad + 25, y + 3, { maxWidth: innerW - 25 });
        y += 4.6;
      }

      y += 2;

      // Itemized fee heads table (avoid duplicating "Late payment fine" when already persisted in ch.lines).
      const hasFineLine = ch.lines.some(
        (l) => l.description.trim().toLowerCase() === "late payment fine"
      );
      const feeRows: Array<[string, string]> =
        ch.lines.length > 0
          ? ch.lines.map((l) => [l.description, formatNumPlain(l.grossMinor)])
          : [["Monthly Fee Charges", formatNumPlain(ch.grossAmountMinor)]];

      if (ch.discountMinor > 0) {
        feeRows.push(["Scholarship / Discount", `(${formatNumPlain(ch.discountMinor)})`]);
      }
      if (ch.lateFeeMinor > 0 && !hasFineLine) {
        feeRows.push(["Late Payment Fine", formatNumPlain(ch.lateFeeMinor)]);
      }

      autoTable(doc, {
        startY: y,
        margin: { left: x + pad, right: pageW - (x + colW - pad) },
        tableWidth: innerW,
        theme: "grid",
        styles: {
          font: "helvetica",
          fontSize: 7.2,
          cellPadding: { top: 1.5, right: 2, bottom: 1.5, left: 2 },
          textColor: PDF_COLORS.ink,
          lineColor: PDF_COLORS.border,
          lineWidth: 0.2,
        },
        headStyles: {
          fillColor: PDF_COLORS.navy,
          textColor: PDF_COLORS.white,
          fontStyle: "bold",
          fontSize: 7.2,
        },
        columnStyles: {
          0: { cellWidth: innerW - 24 },
          1: { cellWidth: 24, halign: "right", fontStyle: "bold" },
        },
        head: [["Fee Particular", "Amount (PKR)"]],
        body: feeRows,
      });

      const afterTableY =
        ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y) +
        2.5;

      // Totals Summary Box
      const netPayableY = Math.min(afterTableY, topY + boxH - 52);
      const showPaidRow = ch.paidMinor > 0;
      const summaryH = showPaidRow ? 18 : 12.5;

      doc.setFillColor(...PDF_COLORS.sand);
      doc.setDrawColor(...PDF_COLORS.navy);
      doc.setLineWidth(0.25);
      doc.roundedRect(x + pad, netPayableY, innerW, summaryH, 1, 1, "FD");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(...PDF_COLORS.navy);
      doc.text("Net Payable:", x + pad + 2, netPayableY + 4.5);
      doc.text(formatPkrPlain(ch.netPayableMinor), x + colW - pad - 2, netPayableY + 4.5, {
        align: "right",
      });

      if (showPaidRow) {
        doc.setFont("helvetica", "normal");
        doc.setTextColor(...PDF_COLORS.mint);
        doc.text("Amount Paid:", x + pad + 2, netPayableY + 9.5);
        doc.text(formatPkrPlain(ch.paidMinor), x + colW - pad - 2, netPayableY + 9.5, {
          align: "right",
        });

        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(...(ch.balanceMinor > 0 ? PDF_COLORS.orange : PDF_COLORS.mint));
        doc.text("BALANCE DUE:", x + pad + 2, netPayableY + 15.2);
        doc.text(formatPkrPlain(ch.balanceMinor), x + colW - pad - 2, netPayableY + 15.2, {
          align: "right",
        });
      } else {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(...(ch.balanceMinor > 0 ? PDF_COLORS.orange : PDF_COLORS.mint));
        doc.text("PAYABLE BY DUE DATE:", x + pad + 2, netPayableY + 10.2);
        doc.text(formatPkrPlain(ch.balanceMinor), x + colW - pad - 2, netPayableY + 10.2, {
          align: "right",
        });
      }

      // Amount in words
      const wordsY = netPayableY + summaryH + 4;
      doc.setFont("helvetica", "italic");
      doc.setFontSize(6.8);
      doc.setTextColor(...PDF_COLORS.ink);
      const wordsText = amountInWordsPkr(ch.balanceMinor > 0 ? ch.balanceMinor : ch.netPayableMinor);
      doc.text(wordsText, x + pad, wordsY, { maxWidth: innerW });

      // Instructions & deposit note
      const noteY = topY + boxH - 29;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.3);
      doc.setTextColor(...PDF_COLORS.slate);
      const instructions = [
        "1. Please deposit fee on or before the due date to avoid late fine.",
        "2. Present this challan at the fee counter / designated bank branch.",
        options?.bankNote ? `3. ${options.bankNote}` : "3. Keep the Parent Copy safely as proof of payment.",
      ];
      instructions.forEach((line, i) => {
        doc.text(line, x + pad, noteY + i * 3.2, { maxWidth: innerW });
      });

      // Signature & Stamp area
      const sigY = topY + boxH - 8;
      doc.setDrawColor(...PDF_COLORS.slate);
      doc.setLineWidth(0.25);
      doc.line(x + pad, sigY, x + pad + 34, sigY);
      doc.line(x + colW - pad - 34, sigY, x + colW - pad, sigY);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.5);
      doc.setTextColor(...PDF_COLORS.slate);
      doc.text("Depositor Signature", x + pad + 17, sigY + 3.4, { align: "center" });
      doc.text("Cashier / Bank Stamp", x + colW - pad - 17, sigY + 3.4, { align: "center" });
    });
  });

  return doc;
}

export function downloadFeeChallansPdf(
  school: PdfSchoolInfo,
  challans: ChallanPdfItem[],
  filename?: string
): void {
  if (challans.length === 0) return;
  const doc = buildFeeChallansPdfDoc(school, challans);
  const name =
    filename ||
    (challans.length === 1
      ? `Challan-${challans[0].challanNo}.pdf`
      : `Fee-Challans-${challans[0].billingMonth || "Batch"}-${challans.length}.pdf`);
  doc.save(safePdfFilename(name));
}

export interface FeeReceiptPdfInput {
  receiptNo: string;
  challanNo: string;
  studentName: string;
  admissionNo?: string;
  className?: string;
  amountMinor: number;
  paymentMode: string;
  referenceNo?: string;
  collectedAt: string;
  collectedBy?: string;
}

/** Dual-copy A4 Portrait Official Fee Payment Receipt PDF (Parent Copy + School Accounts Copy). */
export function downloadFeeReceiptPdf(
  school: PdfSchoolInfo,
  receipt: FeeReceiptPdfInput
): void {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 14;
  const cardW = pageW - margin * 2;

  const drawCopy = (topY: number, copyLabel: string) => {
    doc.setDrawColor(...PDF_COLORS.navy);
    doc.setLineWidth(0.35);
    doc.roundedRect(margin, topY, cardW, 122, 2, 2, "D");

    doc.setFillColor(...PDF_COLORS.navy);
    doc.rect(margin, topY, cardW, 9, "F");
    doc.setFillColor(...PDF_COLORS.orange);
    doc.rect(margin, topY + 9, cardW, 1, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...PDF_COLORS.white);
    doc.text(`OFFICIAL FEE RECEIPT  ·  ${copyLabel}`, margin + 4, topY + 6);
    doc.text(receipt.receiptNo, margin + cardW - 4, topY + 6, { align: "right" });

    let y = topY + 14;
    const hasLogo = tryEmbedLogo(doc, school.logoUrl, margin + 4, y, 12, 12);
    const sx = hasLogo ? margin + 19 : margin + 4;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(...PDF_COLORS.navy);
    doc.text(school.name || "School Accounts", sx, y + 4.5);

    const contact = [school.address, school.phone].filter(Boolean).join(" · ");
    if (contact) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...PDF_COLORS.slate);
      doc.text(contact, sx, y + 9.2);
    }

    y += 16;

    const paidDate = (() => {
      const dt = new Date(receipt.collectedAt);
      return Number.isNaN(dt.getTime()) ? receipt.collectedAt : formatGeneratedStamp(dt);
    })();

    autoTable(doc, {
      startY: y,
      margin: { left: margin + 4, right: margin + 4 },
      theme: "grid",
      styles: { font: "helvetica", fontSize: 8.5, cellPadding: 2.5, lineColor: PDF_COLORS.border },
      columnStyles: {
        0: { fontStyle: "bold", fillColor: PDF_COLORS.sand, cellWidth: 40, textColor: PDF_COLORS.navy },
        1: { cellWidth: 50 },
        2: { fontStyle: "bold", fillColor: PDF_COLORS.sand, cellWidth: 34, textColor: PDF_COLORS.navy },
        3: {},
      },
      body: [
        ["Receipt No.", receipt.receiptNo, "Challan No.", receipt.challanNo],
        ["Student Name", receipt.studentName, "Class / Adm #", [receipt.className, receipt.admissionNo].filter(Boolean).join(" · ") || "—"],
        ["Payment Mode", receipt.paymentMode.replace("_", " "), "Collected On", paidDate],
        ["Reference No.", receipt.referenceNo || "—", "Received By", receipt.collectedBy || "Accounts Counter"],
      ],
    });

    const afterY =
      ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 38) + 4;

    doc.setFillColor(...PDF_COLORS.mintBg);
    doc.setDrawColor(...PDF_COLORS.mint);
    doc.roundedRect(margin + 4, afterY, cardW - 8, 16, 1.5, 1.5, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(...PDF_COLORS.mint);
    doc.text("AMOUNT RECEIVED:", margin + 8, afterY + 7);
    doc.text(formatPkrPlain(receipt.amountMinor), margin + cardW - 8, afterY + 7, { align: "right" });

    doc.setFont("helvetica", "italic");
    doc.setFontSize(8);
    doc.setTextColor(...PDF_COLORS.ink);
    doc.text(amountInWordsPkr(receipt.amountMinor), margin + 8, afterY + 12.8);

    const sigY = topY + 112;
    doc.setDrawColor(...PDF_COLORS.slate);
    doc.setLineWidth(0.3);
    doc.line(margin + 8, sigY, margin + 56, sigY);
    doc.line(margin + cardW - 56, sigY, margin + cardW - 8, sigY);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...PDF_COLORS.slate);
    doc.text("Depositor Signature", margin + 32, sigY + 4.5, { align: "center" });
    doc.text("Cashier / Authorised Stamp", margin + cardW - 32, sigY + 4.5, { align: "center" });
  };

  drawCopy(12, "PARENT / STUDENT COPY");

  // Cut line between copies
  doc.setDrawColor(150, 155, 170);
  doc.setLineDashPattern([3, 2], 0);
  doc.line(margin, 146, pageW - margin, 146);
  doc.setLineDashPattern([], 0);

  drawCopy(158, "SCHOOL ACCOUNTS COPY");
  doc.save(safePdfFilename(`Fee-Receipt-${receipt.receiptNo}.pdf`));
}

/** Consolidated Family Fee Voucher PDF (Parent Copy + School Copy). */
export function downloadFamilyVoucherPdf(
  school: PdfSchoolInfo,
  family: {
    guardian: { fullName: string; phone: string; familyCode: string };
    children: Array<{ studentId: string; name: string; className?: string | null; sectionName?: string | null }>;
    challans: Array<{
      id: string;
      studentId: string;
      challanNo: string;
      billingMonth: string;
      dueDate: string;
      balanceMinor: number;
      lateFeeMinor: number;
    }>;
    totalDueMinor: number;
  }
): void {
  const childMap = new Map(family.children.map((c) => [c.studentId, c]));
  const { doc, cursorY, margin } = createBrandedPdf({
    orientation: "portrait",
    school,
    title: `Family Consolidated Fee Voucher · ${family.guardian.familyCode}`,
    subtitle: `Parent: ${family.guardian.fullName} · Phone: ${family.guardian.phone}`,
  });

  let y = drawKpiStrip(doc, cursorY, margin, [
    { label: "Family Code", value: family.guardian.familyCode || "—", accent: "navy" },
    { label: "Children", value: String(family.children.length), accent: "navy" },
    { label: "Open Challans", value: String(family.challans.length), accent: "amber" },
    { label: "Total Payable", value: formatPkrPlain(family.totalDueMinor), accent: "orange" },
  ]);

  const rows = family.challans.map((c) => {
    const ch = childMap.get(c.studentId);
    const cls = ch?.className ? `${ch.className}${ch.sectionName ? `-${ch.sectionName}` : ""}` : "—";
    return [
      ch?.name || "Student",
      cls,
      c.challanNo,
      formatMonthShort(c.billingMonth),
      c.dueDate,
      c.lateFeeMinor > 0 ? formatNumPlain(c.lateFeeMinor) : "—",
      formatNumPlain(c.balanceMinor),
    ];
  });

  rows.push([
    "TOTAL PAYABLE",
    "",
    "",
    "",
    "",
    "",
    formatPkrPlain(family.totalDueMinor),
  ]);

  const drawSection = (startY: number, copyLabel: string) => {
    let curY = drawSectionHeading(doc, startY, margin, copyLabel);
    curY = addBrandedTable(doc, curY, margin, {
      head: [["Child", "Class", "Challan #", "Month", "Due Date", "Fine", "Amount (PKR)"]],
      body: rows,
      columnStyles: {
        5: { halign: "right" },
        6: { halign: "right", fontStyle: "bold" },
      },
      didParseCell: (data) => {
        if (data.section === "body" && data.row.index === rows.length - 1) {
          data.cell.styles.fillColor = PDF_COLORS.sand;
          data.cell.styles.fontStyle = "bold";
          data.cell.styles.textColor = PDF_COLORS.navy;
        }
      },
    });
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8);
    doc.setTextColor(...PDF_COLORS.ink);
    doc.text(amountInWordsPkr(family.totalDueMinor), margin, curY + 1);
    return drawSignatureBlock(doc, curY + 4, margin, ["Parent / Depositor", "Cashier / Accounts"]);
  };

  y = drawSection(y, "Parent Copy");
  y = drawSection(y + 4, "School / Office Copy");
  void y;

  saveBrandedPdf(
    doc,
    `Family-Voucher-${family.guardian.familyCode || family.guardian.fullName}.pdf`,
    school.name,
    "Family Consolidated Fee Voucher"
  );
}

/** Fee Challans Summary Register PDF. */
export function downloadChallanRegisterPdf(
  school: PdfSchoolInfo,
  rows: Array<{
    challanNo: string;
    studentName: string;
    admissionNo: string;
    className: string;
    billingMonth: string;
    dueDate: string;
    netPayableMinor: number;
    paidMinor: number;
    balanceMinor: number;
    status: string;
  }>,
  filterLabel: string
): void {
  const totalNet = rows.reduce((s, r) => s + r.netPayableMinor, 0);
  const totalPaid = rows.reduce((s, r) => s + r.paidMinor, 0);
  const totalBalance = rows.reduce((s, r) => s + r.balanceMinor, 0);

  const { doc, cursorY, margin } = createBrandedPdf({
    orientation: "landscape",
    school,
    title: "Fee Challans & Collection Register",
    subtitle: filterLabel,
  });

  let y = drawKpiStrip(doc, cursorY, margin, [
    { label: "Challans Listed", value: String(rows.length), accent: "navy" },
    { label: "Total Billed", value: formatPkrPlain(totalNet), accent: "navy" },
    { label: "Total Collected", value: formatPkrPlain(totalPaid), accent: "mint" },
    { label: "Pending Balance", value: formatPkrPlain(totalBalance), accent: "orange" },
  ]);

  const body = rows.map((r, i) => [
    String(i + 1),
    r.challanNo,
    r.studentName,
    r.admissionNo,
    r.className || "—",
    formatMonthShort(r.billingMonth),
    r.dueDate,
    formatNumPlain(r.netPayableMinor),
    formatNumPlain(r.paidMinor),
    formatNumPlain(r.balanceMinor),
    r.status,
  ]);
  body.push([
    "",
    "TOTAL",
    `${rows.length} challan(s)`,
    "",
    "",
    "",
    "",
    formatNumPlain(totalNet),
    formatNumPlain(totalPaid),
    formatNumPlain(totalBalance),
    "",
  ]);

  y = addBrandedTable(doc, y, margin, {
    head: [
      ["#", "Challan #", "Student", "Adm #", "Class", "Month", "Due", "Net (PKR)", "Paid", "Balance", "Status"],
    ],
    body,
    styles: { fontSize: 7.5 },
    columnStyles: {
      0: { halign: "center", cellWidth: 8 },
      7: { halign: "right" },
      8: { halign: "right" },
      9: { halign: "right", fontStyle: "bold" },
    },
    didParseCell: (data) => {
      if (data.section === "body" && data.row.index === body.length - 1) {
        data.cell.styles.fillColor = PDF_COLORS.sand;
        data.cell.styles.fontStyle = "bold";
      }
    },
  });

  drawSignatureBlock(doc, y, margin, ["Fee Clerk", "Accountant", "Principal"]);
  saveBrandedPdf(
    doc,
    `Challan-Register-${new Date().toISOString().slice(0, 10)}.pdf`,
    school.name,
    "Fee Challan Register"
  );
}

/** Per-Student Fee Account Statement PDF. */
export function downloadStudentAccountPdf(
  school: PdfSchoolInfo,
  studentLabel: string,
  account: {
    advanceBalanceMinor: number;
    depositHeldMinor: number;
    items: Array<{
      description: string;
      feeHeadName?: string;
      billingMonth: string;
      amountMinor: number;
      challanId: string | null;
      challanNo?: string | null;
      instalmentIndex?: number;
      instalmentTotal?: number;
    }>;
    wallet: Array<{
      kind: string;
      amountMinor: number;
      paymentMode: string;
      note: string;
      createdAt: string;
    }>;
  }
): void {
  const { doc, cursorY, margin } = createBrandedPdf({
    orientation: "portrait",
    school,
    title: "Student Fee Account Statement",
    subtitle: studentLabel,
  });

  let y = drawKpiStrip(doc, cursorY, margin, [
    { label: "Advance Credit", value: formatPkrPlain(account.advanceBalanceMinor), accent: "mint" },
    { label: "Security Deposit Held", value: formatPkrPlain(account.depositHeldMinor), accent: "navy" },
    { label: "Scheduled Items", value: String(account.items.length), accent: "amber" },
    { label: "Wallet Entries", value: String(account.wallet.length), accent: "navy" },
  ]);

  y = drawSectionHeading(doc, y, margin, "Scheduled Charges & Instalments");
  y = addBrandedTable(doc, y, margin, {
    head: [["Description", "Month", "Instalment", "Amount (PKR)", "Status"]],
    body:
      account.items.length > 0
        ? account.items.map((it) => [
            it.description || it.feeHeadName || "Scheduled charge",
            formatMonthShort(it.billingMonth),
            it.instalmentTotal ? `${it.instalmentIndex ?? 1}/${it.instalmentTotal}` : "—",
            formatNumPlain(it.amountMinor),
            it.challanNo ? `Billed (${it.challanNo})` : it.challanId ? "Billed" : "Scheduled",
          ])
        : [["No scheduled charges", "—", "—", "0", "—"]],
    columnStyles: { 3: { halign: "right", fontStyle: "bold" } },
  });

  y = drawSectionHeading(doc, y, margin, "Advance & Deposit Wallet Ledger");
  y = addBrandedTable(doc, y, margin, {
    head: [["Date", "Transaction Type", "Mode", "Note", "Amount (PKR)"]],
    body:
      account.wallet.length > 0
        ? account.wallet.map((w) => [
            w.createdAt.slice(0, 10),
            w.kind.replace(/_/g, " "),
            w.paymentMode.replace(/_/g, " "),
            w.note || "—",
            formatNumPlain(w.amountMinor),
          ])
        : [["—", "No wallet transactions", "—", "—", "0"]],
    columnStyles: { 4: { halign: "right", fontStyle: "bold" } },
  });

  drawSignatureBlock(doc, y, margin, ["Accounts Officer", "Principal"]);
  saveBrandedPdf(
    doc,
    `Student-Account-${studentLabel}.pdf`,
    school.name,
    "Student Fee Account Statement"
  );
}

export interface CategorizedDefaulterPdfChallanRow {
  challanNo: string;
  studentName: string;
  admissionNo: string;
  classSection: string;
  guardianName: string;
  guardianPhone: string;
  billingMonth: string;
  dueDate: string;
  daysOverdue: number;
  feeHeadsLabel: string;
  headDueMinor: number;
  netPayableMinor: number;
  paidMinor: number;
  balanceMinor: number;
  status: string;
}

export interface CategorizedDefaulterPdfStudentRow {
  studentName: string;
  admissionNo: string;
  classSection: string;
  guardianName: string;
  guardianPhone: string;
  challanCount: number;
  monthsLabel: string;
  oldestDueDate: string;
  maxDaysOverdue: number;
  headDueMinor: number;
  totalBalanceMinor: number;
}

/**
 * Tailored A4 Landscape Fee Defaulters PDF for ANY specific fee head
 * (Tuition, Admission, Registration, Annual Dues, AC Charges, Security, Late Fine, etc.)
 * or defaulter category (Overdue, Unpaid, Partial, Chronic 2+ Months, Aging 1-30/31-60/60+d),
 * in either Challan-by-Challan or Student-Summary layout.
 */
export function downloadCategorizedDefaultersPdf(
  school: PdfSchoolInfo,
  opts: {
    reportTitle: string;
    filterSubtitle: string;
    asOfDate: string;
    filenameSlug: string;
    selectedHeadName?: string | null;
    viewMode: "CHALLAN" | "STUDENT";
    challanRows?: CategorizedDefaulterPdfChallanRow[];
    studentRows?: CategorizedDefaulterPdfStudentRow[];
  }
): void {
  const {
    reportTitle,
    filterSubtitle,
    asOfDate,
    filenameSlug,
    selectedHeadName,
    viewMode,
    challanRows = [],
    studentRows = [],
  } = opts;

  const { doc, cursorY, margin } = createBrandedPdf({
    orientation: "landscape",
    school,
    title: reportTitle,
    subtitle: `${filterSubtitle}  |  As of ${asOfDate}`,
  });

  if (viewMode === "STUDENT") {
    const totalChallans = studentRows.reduce((s, r) => s + r.challanCount, 0);
    const totalHeadDue = studentRows.reduce((s, r) => s + r.headDueMinor, 0);
    const totalBalance = studentRows.reduce((s, r) => s + r.totalBalanceMinor, 0);

    let y = drawKpiStrip(doc, cursorY, margin, [
      { label: "Defaulter Students", value: String(studentRows.length), accent: "navy" },
      { label: "Open Challans", value: String(totalChallans), accent: "amber" },
      ...(selectedHeadName
        ? [
            {
              label: `${selectedHeadName} Due`,
              value: formatPkrPlain(totalHeadDue),
              accent: "orange" as const,
            },
          ]
        : []),
      {
        label: selectedHeadName ? "Total Student Arrears" : "Total Outstanding",
        value: formatPkrPlain(totalBalance),
        accent: "red",
      },
    ]);

    const headRow = selectedHeadName
      ? [
          "#",
          "Student",
          "Adm #",
          "Class · Sec",
          "Guardian",
          "Phone",
          "Challans",
          "Months Owed",
          "Oldest Due",
          "Overdue",
          `${selectedHeadName} (PKR)`,
          "Total Due (PKR)",
        ]
      : [
          "#",
          "Student",
          "Adm #",
          "Class · Sec",
          "Guardian",
          "Phone",
          "Challans",
          "Months Owed",
          "Oldest Due",
          "Overdue",
          "Total Due (PKR)",
        ];

    const body = studentRows.map((r, i) =>
      selectedHeadName
        ? [
            String(i + 1),
            r.studentName,
            r.admissionNo,
            r.classSection || "—",
            r.guardianName || "—",
            r.guardianPhone || "—",
            String(r.challanCount),
            r.monthsLabel,
            r.oldestDueDate,
            r.maxDaysOverdue > 0 ? `${r.maxDaysOverdue}d` : "Current",
            formatNumPlain(r.headDueMinor),
            formatNumPlain(r.totalBalanceMinor),
          ]
        : [
            String(i + 1),
            r.studentName,
            r.admissionNo,
            r.classSection || "—",
            r.guardianName || "—",
            r.guardianPhone || "—",
            String(r.challanCount),
            r.monthsLabel,
            r.oldestDueDate,
            r.maxDaysOverdue > 0 ? `${r.maxDaysOverdue}d` : "Current",
            formatNumPlain(r.totalBalanceMinor),
          ]
    );

    body.push(
      selectedHeadName
        ? [
            "",
            "TOTAL",
            `${studentRows.length} student(s)`,
            "",
            "",
            "",
            String(totalChallans),
            "",
            "",
            "",
            formatNumPlain(totalHeadDue),
            formatNumPlain(totalBalance),
          ]
        : [
            "",
            "TOTAL",
            `${studentRows.length} student(s)`,
            "",
            "",
            "",
            String(totalChallans),
            "",
            "",
            "",
            formatNumPlain(totalBalance),
          ]
    );

    const lastCol = headRow.length - 1;
    y = addBrandedTable(doc, y, margin, {
      head: [headRow],
      body,
      styles: { fontSize: 7.2 },
      columnStyles: {
        0: { halign: "center", cellWidth: 8 },
        6: { halign: "center", cellWidth: 14 },
        9: { halign: "center", cellWidth: 16 },
        ...(selectedHeadName
          ? {
              [lastCol - 1]: { halign: "right", fontStyle: "bold", textColor: PDF_COLORS.orange },
              [lastCol]: { halign: "right", fontStyle: "bold", textColor: PDF_COLORS.red },
            }
          : {
              [lastCol]: { halign: "right", fontStyle: "bold", textColor: PDF_COLORS.red },
            }),
      },
      didParseCell: (data) => {
        if (data.section === "body" && data.row.index === body.length - 1) {
          data.cell.styles.fillColor = PDF_COLORS.sand;
          data.cell.styles.fontStyle = "bold";
        }
      },
    });

    drawSignatureBlock(doc, y, margin, ["Fee Clerk", "Accountant", "Principal"]);
    saveBrandedPdf(
      doc,
      `${filenameSlug}-Students-${asOfDate}.pdf`,
      school.name,
      reportTitle
    );
    return;
  }

  // CHALLAN-LEVEL REPORT
  const uniqueStudents = new Set(challanRows.map((r) => r.admissionNo || r.studentName)).size;
  const totalHeadDue = challanRows.reduce((s, r) => s + r.headDueMinor, 0);
  const totalBalance = challanRows.reduce((s, r) => s + r.balanceMinor, 0);
  const totalPaid = challanRows.reduce((s, r) => s + r.paidMinor, 0);

  let y = drawKpiStrip(doc, cursorY, margin, [
    { label: "Students", value: String(uniqueStudents), accent: "navy" },
    { label: "Open Challans", value: String(challanRows.length), accent: "navy" },
    ...(selectedHeadName
      ? [
          {
            label: `${selectedHeadName} Due`,
            value: formatPkrPlain(totalHeadDue),
            accent: "orange" as const,
          },
        ]
      : [{ label: "Partial Paid", value: formatPkrPlain(totalPaid), accent: "mint" as const }]),
    {
      label: selectedHeadName ? "Challan Total Balance" : "Total Outstanding",
      value: formatPkrPlain(totalBalance),
      accent: "red",
    },
  ]);

  const headRow = selectedHeadName
    ? [
        "#",
        "Challan #",
        "Student",
        "Class · Sec",
        "Guardian & Phone",
        "Month",
        "Due Date",
        "Overdue",
        `${selectedHeadName} (PKR)`,
        "Paid",
        "Challan Bal.",
        "Status",
      ]
    : [
        "#",
        "Challan #",
        "Student",
        "Class · Sec",
        "Guardian & Phone",
        "Fee Heads",
        "Month",
        "Due Date",
        "Overdue",
        "Paid",
        "Balance (PKR)",
        "Status",
      ];

  const body = challanRows.map((r, i) => {
    const guardianDisplay = [r.guardianName, r.guardianPhone].filter(Boolean).join("\n") || "—";
    const overdueDisplay = r.daysOverdue > 0 ? `${r.daysOverdue}d` : "Current";
    return selectedHeadName
      ? [
          String(i + 1),
          r.challanNo,
          r.studentName,
          r.classSection || "—",
          guardianDisplay,
          formatMonthShort(r.billingMonth),
          r.dueDate,
          overdueDisplay,
          formatNumPlain(r.headDueMinor),
          formatNumPlain(r.paidMinor),
          formatNumPlain(r.balanceMinor),
          r.status,
        ]
      : [
          String(i + 1),
          r.challanNo,
          r.studentName,
          r.classSection || "—",
          guardianDisplay,
          r.feeHeadsLabel || "—",
          formatMonthShort(r.billingMonth),
          r.dueDate,
          overdueDisplay,
          formatNumPlain(r.paidMinor),
          formatNumPlain(r.balanceMinor),
          r.status,
        ];
  });

  body.push(
    selectedHeadName
      ? [
          "",
          "TOTAL",
          `${challanRows.length} challan(s)`,
          "",
          "",
          "",
          "",
          "",
          formatNumPlain(totalHeadDue),
          formatNumPlain(totalPaid),
          formatNumPlain(totalBalance),
          "",
        ]
      : [
          "",
          "TOTAL",
          `${challanRows.length} challan(s)`,
          "",
          "",
          "",
          "",
          "",
          "",
          formatNumPlain(totalPaid),
          formatNumPlain(totalBalance),
          "",
        ]
  );

  y = addBrandedTable(doc, y, margin, {
    head: [headRow],
    body,
    styles: { fontSize: 7 },
    columnStyles: selectedHeadName
      ? {
          0: { halign: "center", cellWidth: 8 },
          7: { halign: "center", cellWidth: 15 },
          8: { halign: "right", fontStyle: "bold", textColor: PDF_COLORS.orange },
          9: { halign: "right" },
          10: { halign: "right", fontStyle: "bold", textColor: PDF_COLORS.red },
          11: { halign: "center", cellWidth: 16 },
        }
      : {
          0: { halign: "center", cellWidth: 8 },
          8: { halign: "center", cellWidth: 15 },
          9: { halign: "right" },
          10: { halign: "right", fontStyle: "bold", textColor: PDF_COLORS.red },
          11: { halign: "center", cellWidth: 16 },
        },
    didParseCell: (data) => {
      if (data.section === "body" && data.row.index === body.length - 1) {
        data.cell.styles.fillColor = PDF_COLORS.sand;
        data.cell.styles.fontStyle = "bold";
      }
    },
  });

  drawSignatureBlock(doc, y, margin, ["Fee Clerk", "Accountant", "Principal"]);
  saveBrandedPdf(
    doc,
    `${filenameSlug}-${asOfDate}.pdf`,
    school.name,
    reportTitle
  );
}

/**
 * Executive Multi-Section Fee Defaulters Summary PDF:
 * 1) Breakdown by Fee Head (Tuition, Admission, Annual Dues, AC Charges, Security, Late Fine, etc.)
 * 2) Breakdown by Defaulter Category & Aging (Overdue, Unpaid, Partial, Chronic, 1-30 / 31-60 / 60+d)
 * 3) Breakdown by Class
 */
export function downloadDefaultersMasterSummaryPdf(
  school: PdfSchoolInfo,
  opts: {
    asOfDate: string;
    totalStudents: number;
    totalChallans: number;
    totalOutstandingMinor: number;
    overdueOutstandingMinor: number;
    byFeeHead: Array<{
      name: string;
      studentCount: number;
      challanCount: number;
      billedMinor: number;
      outstandingMinor: number;
    }>;
    byCategory: Array<{
      label: string;
      studentCount: number;
      challanCount: number;
      outstandingMinor: number;
    }>;
    byClass: Array<{
      className: string;
      studentCount: number;
      challanCount: number;
      overdueMinor: number;
      outstandingMinor: number;
    }>;
  }
): void {
  const { doc, cursorY, margin } = createBrandedPdf({
    orientation: "portrait",
    school,
    title: "Master Fee Defaulters Summary Report",
    subtitle: `Breakdown by Fee Kind, Default Category & Class  |  As of ${opts.asOfDate}`,
  });

  let y = drawKpiStrip(doc, cursorY, margin, [
    { label: "Total Defaulters", value: String(opts.totalStudents), accent: "navy" },
    { label: "Open Challans", value: String(opts.totalChallans), accent: "amber" },
    { label: "Overdue Balance", value: formatPkrPlain(opts.overdueOutstandingMinor), accent: "orange" },
    { label: "Total Receivables", value: formatPkrPlain(opts.totalOutstandingMinor), accent: "red" },
  ]);

  const pct = (part: number, whole: number) =>
    whole > 0 ? `${Math.round((part / whole) * 1000) / 10}%` : "0%";

  y = drawSectionHeading(doc, y, margin, "1. Defaulters by Fee Head / Charge Kind");
  y = addBrandedTable(doc, y, margin, {
    head: [["Fee Head / Kind", "Students", "Challans", "Billed (PKR)", "Outstanding (PKR)", "Share"]],
    body: [
      ...opts.byFeeHead.map((h) => [
        h.name,
        String(h.studentCount),
        String(h.challanCount),
        formatNumPlain(h.billedMinor),
        formatNumPlain(h.outstandingMinor),
        pct(h.outstandingMinor, opts.totalOutstandingMinor),
      ]),
      [
        "TOTAL OUTSTANDING",
        String(opts.totalStudents),
        String(opts.totalChallans),
        "—",
        formatNumPlain(opts.totalOutstandingMinor),
        "100%",
      ],
    ],
    styles: { fontSize: 8 },
    columnStyles: {
      1: { halign: "center", cellWidth: 20 },
      2: { halign: "center", cellWidth: 20 },
      3: { halign: "right", cellWidth: 28 },
      4: { halign: "right", fontStyle: "bold", textColor: PDF_COLORS.red, cellWidth: 32 },
      5: { halign: "right", cellWidth: 18 },
    },
    didParseCell: (data) => {
      if (data.section === "body" && data.row.index === opts.byFeeHead.length) {
        data.cell.styles.fillColor = PDF_COLORS.sand;
        data.cell.styles.fontStyle = "bold";
      }
    },
  });

  y = drawSectionHeading(doc, y, margin, "2. Defaulters by Status & Overdue Aging");
  y = addBrandedTable(doc, y, margin, {
    head: [["Defaulter Category", "Students", "Challans", "Outstanding (PKR)", "Share"]],
    body: opts.byCategory.map((c) => [
      c.label,
      String(c.studentCount),
      String(c.challanCount),
      formatNumPlain(c.outstandingMinor),
      pct(c.outstandingMinor, opts.totalOutstandingMinor),
    ]),
    styles: { fontSize: 8 },
    columnStyles: {
      1: { halign: "center", cellWidth: 22 },
      2: { halign: "center", cellWidth: 22 },
      3: { halign: "right", fontStyle: "bold", cellWidth: 34 },
      4: { halign: "right", cellWidth: 20 },
    },
  });

  if (opts.byClass.length > 0) {
    y = drawSectionHeading(doc, y, margin, "3. Defaulters by Class");
    y = addBrandedTable(doc, y, margin, {
      head: [["Class", "Students", "Challans", "Overdue (PKR)", "Total Outstanding (PKR)"]],
      body: opts.byClass.map((cl) => [
        cl.className || "Unassigned",
        String(cl.studentCount),
        String(cl.challanCount),
        formatNumPlain(cl.overdueMinor),
        formatNumPlain(cl.outstandingMinor),
      ]),
      styles: { fontSize: 8 },
      columnStyles: {
        1: { halign: "center", cellWidth: 22 },
        2: { halign: "center", cellWidth: 22 },
        3: { halign: "right", cellWidth: 32 },
        4: { halign: "right", fontStyle: "bold", textColor: PDF_COLORS.red, cellWidth: 36 },
      },
    });
  }

  drawSignatureBlock(doc, y, margin, ["Accountant", "Principal / School Owner"]);
  saveBrandedPdf(
    doc,
    `Master-Fee-Defaulters-Summary-${opts.asOfDate}.pdf`,
    school.name,
    "Master Fee Defaulters Summary"
  );
}
