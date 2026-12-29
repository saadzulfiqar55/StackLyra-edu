import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import { formatStudentName } from "@/lib/student-name";
import {
  PDF_COLORS,
  addBrandedTable,
  createBrandedPdf,
  drawKpiStrip,
  drawSectionHeading,
  drawSignatureBlock,
  formatNumPlain,
  formatPkrPlain,
  saveBrandedPdf,
  type PdfSchoolInfo,
} from "./core";

/** Trial Balance, Chart of Accounts, Fiscal Periods & General Ledger Journal Report PDF. */
export function downloadLedgerReportPdf(
  school: PdfSchoolInfo,
  ledger: WorkspaceBootstrapData["ledger"]
): void {
  const totalDebit = ledger.accounts.reduce((s, a) => s + a.totalDebitMinor, 0);
  const totalCredit = ledger.accounts.reduce((s, a) => s + a.totalCreditMinor, 0);
  const balanced = totalDebit === totalCredit;

  const { doc, cursorY, margin } = createBrandedPdf({
    orientation: "landscape",
    school,
    title: "Chart of Accounts, Trial Balance & General Ledger Report",
    subtitle: `${ledger.accounts.length} accounts  |  ${ledger.entries.length} journal voucher(s) listed`,
  });

  let y = drawKpiStrip(doc, cursorY, margin, [
    { label: "Total Debits", value: formatPkrPlain(totalDebit), accent: "navy" },
    { label: "Total Credits", value: formatPkrPlain(totalCredit), accent: "navy" },
    {
      label: "Trial Balance",
      value: balanced ? "BALANCED" : "DIFF",
      accent: balanced ? "mint" : "red",
    },
    { label: "Journal Vouchers", value: String(ledger.entries.length), accent: "orange" },
  ]);

  y = drawSectionHeading(doc, y, margin, "1. Chart of Accounts & Trial Balance");
  const coaBody = ledger.accounts.map((a) => [
    a.code,
    a.name,
    a.type,
    formatNumPlain(a.totalDebitMinor),
    formatNumPlain(a.totalCreditMinor),
    formatNumPlain(a.netBalanceMinor),
  ]);
  coaBody.push([
    "",
    "TOTAL TRIAL BALANCE",
    "",
    formatNumPlain(totalDebit),
    formatNumPlain(totalCredit),
    balanced ? "0 (Balanced)" : formatNumPlain(totalDebit - totalCredit),
  ]);

  y = addBrandedTable(doc, y, margin, {
    head: [["Code", "Account Name", "Type", "Total Debit (PKR)", "Total Credit (PKR)", "Net Balance (PKR)"]],
    body: coaBody,
    styles: { fontSize: 8 },
    columnStyles: {
      0: { cellWidth: 22, fontStyle: "bold" },
      2: { cellWidth: 28 },
      3: { halign: "right" },
      4: { halign: "right" },
      5: { halign: "right", fontStyle: "bold" },
    },
    didParseCell: (data) => {
      if (data.section === "body" && data.row.index === coaBody.length - 1) {
        data.cell.styles.fillColor = PDF_COLORS.sand;
        data.cell.styles.fontStyle = "bold";
      }
    },
  });

  if (ledger.entries.length > 0) {
    y = drawSectionHeading(doc, y, margin, "2. General Ledger Journal Vouchers");
    const journalRows: string[][] = [];
    for (const e of ledger.entries) {
      const eDebit = e.lines.reduce((s, l) => s + l.debitMinor, 0);
      const eCredit = e.lines.reduce((s, l) => s + l.creditMinor, 0);
      const lineSummary = e.lines
        .map(
          (l) =>
            `${l.accountLabel}: ${
              l.debitMinor > 0 ? `Dr ${formatNumPlain(l.debitMinor)}` : `Cr ${formatNumPlain(l.creditMinor)}`
            }`
        )
        .join("  |  ");
      journalRows.push([
        e.voucherNo,
        e.entryDate,
        e.fiscalPeriodKey,
        e.sourceType.replace(/_/g, " "),
        `${e.description}${e.isReversed ? " [REVERSED]" : ""}`,
        lineSummary,
        formatNumPlain(eDebit),
        formatNumPlain(eCredit),
      ]);
    }

    y = addBrandedTable(doc, y, margin, {
      head: [["Voucher #", "Date", "Period", "Source", "Description", "Ledger Lines", "Debit", "Credit"]],
      body: journalRows,
      styles: { fontSize: 7 },
      columnStyles: {
        0: { cellWidth: 26, fontStyle: "bold" },
        1: { cellWidth: 20 },
        2: { cellWidth: 16 },
        3: { cellWidth: 26 },
        6: { halign: "right", cellWidth: 20 },
        7: { halign: "right", cellWidth: 20 },
      },
    });
  }

  drawSignatureBlock(doc, y, margin, ["Accountant", "Internal Auditor", "School Owner / Principal"]);
  saveBrandedPdf(
    doc,
    `General-Ledger-Report-${new Date().toISOString().slice(0, 10)}.pdf`,
    school.name,
    "Double-Entry General Ledger"
  );
}

/** Tenant Audit Trail Hard-Copy Report PDF. */
export function downloadAuditTrailPdf(
  school: PdfSchoolInfo,
  logs: NonNullable<WorkspaceBootstrapData["auditLogs"]>
): void {
  const { doc, cursorY, margin } = createBrandedPdf({
    orientation: "landscape",
    school,
    title: "System Audit Trail & Activity Log",
    subtitle: `${logs.length} immutable audit event(s)`,
  });

  const y = addBrandedTable(doc, cursorY, margin, {
    head: [["Timestamp", "Actor", "Role", "Module", "Action", "Summary"]],
    body:
      logs.length > 0
        ? logs.map((l) => [
            l.createdAt.replace("T", " ").slice(0, 19),
            l.actorName,
            l.actorRole,
            l.module,
            l.action,
            l.summary,
          ])
        : [["—", "—", "—", "—", "—", "No audit events recorded"]],
    styles: { fontSize: 7.5 },
    columnStyles: {
      0: { cellWidth: 34 },
      1: { cellWidth: 36 },
      2: { cellWidth: 26 },
      3: { cellWidth: 24 },
      4: { cellWidth: 28 },
    },
  });

  drawSignatureBlock(doc, y, margin, ["Administrator", "Principal / Owner"]);
  saveBrandedPdf(
    doc,
    `Audit-Trail-${new Date().toISOString().slice(0, 10)}.pdf`,
    school.name,
    "Immutable Audit Trail"
  );
}

/** Student Directory / Class Roster PDF. */
export function downloadStudentDirectoryPdf(
  school: PdfSchoolInfo,
  students: WorkspaceBootstrapData["students"],
  filterLabel: string
): void {
  const activeCount = students.filter((s) => s.status === "ACTIVE").length;
  const { doc, cursorY, margin } = createBrandedPdf({
    orientation: "landscape",
    school,
    title: "Student Directory & Class Roster",
    subtitle: `${filterLabel}  |  ${students.length} student(s)`,
  });

  let y = drawKpiStrip(doc, cursorY, margin, [
    { label: "Listed Students", value: String(students.length), accent: "navy" },
    { label: "Active", value: String(activeCount), accent: "mint" },
    {
      label: "Classes Represented",
      value: String(new Set(students.map((s) => s.className).filter(Boolean)).size),
      accent: "orange",
    },
  ]);

  y = addBrandedTable(doc, y, margin, {
    head: [["#", "Adm #", "Roll", "Student Name", "Class · Sec", "Gender", "Guardian", "Phone", "Status"]],
    body: students.map((s, idx) => [
      String(idx + 1),
      s.admissionNo,
      s.rollNumber || "—",
      formatStudentName(s.firstName, s.lastName),
      [s.className, s.sectionName].filter(Boolean).join("-") || "—",
      s.gender || "—",
      s.guardianName || "—",
      s.guardianPhone || "—",
      s.status,
    ]),
    styles: { fontSize: 7.5 },
    columnStyles: {
      0: { halign: "center", cellWidth: 9 },
      1: { cellWidth: 26 },
      2: { halign: "center", cellWidth: 14 },
      5: { halign: "center", cellWidth: 18 },
      8: { halign: "center", cellWidth: 22 },
    },
  });

  drawSignatureBlock(doc, y, margin, ["SIS Clerk", "Principal"]);
  saveBrandedPdf(
    doc,
    `Student-Directory-${new Date().toISOString().slice(0, 10)}.pdf`,
    school.name,
    "Student Directory Record"
  );
}

/** Admission Inquiries Pipeline Report PDF. */
export function downloadInquiriesReportPdf(
  school: PdfSchoolInfo,
  inquiries: Array<{
    inquiryNo: string;
    studentName: string;
    guardianName: string;
    guardianPhone: string;
    className: string | null;
    source: string;
    status: string;
    nextFollowUp: string | null;
  }>,
  summary: { open: number; dueToday: number; thisMonth: number; admittedThisMonth: number },
  filterLabel: string
): void {
  const { doc, cursorY, margin } = createBrandedPdf({
    orientation: "landscape",
    school,
    title: "Admissions Inquiries & Pipeline Report",
    subtitle: `${filterLabel}  |  ${inquiries.length} inquiry record(s)`,
  });

  let y = drawKpiStrip(doc, cursorY, margin, [
    { label: "Open Inquiries", value: String(summary.open), accent: "navy" },
    { label: "Follow-ups Due", value: String(summary.dueToday), accent: "amber" },
    { label: "New This Month", value: String(summary.thisMonth), accent: "orange" },
    { label: "Admitted This Month", value: String(summary.admittedThisMonth), accent: "mint" },
  ]);

  y = addBrandedTable(doc, y, margin, {
    head: [["#", "Inquiry #", "Applicant Name", "Parent / Guardian", "Phone", "Class", "Source", "Status", "Next Follow-Up"]],
    body: inquiries.map((i, idx) => [
      String(idx + 1),
      i.inquiryNo,
      i.studentName,
      i.guardianName,
      i.guardianPhone,
      i.className || "—",
      i.source.replace(/_/g, " "),
      i.status.replace(/_/g, " "),
      i.nextFollowUp || "—",
    ]),
    styles: { fontSize: 7.5 },
    columnStyles: {
      0: { halign: "center", cellWidth: 9 },
      1: { cellWidth: 26 },
    },
  });

  drawSignatureBlock(doc, y, margin, ["Admissions Officer", "Principal"]);
  saveBrandedPdf(
    doc,
    `Admissions-Inquiries-${new Date().toISOString().slice(0, 10)}.pdf`,
    school.name,
    "Admissions Pipeline Report"
  );
}

/** Exam Results / Gazette Sheet PDF. */
export function downloadExamResultsPdf(
  school: PdfSchoolInfo,
  res: {
    term: { name: string };
    className: string;
    classSize: number;
    summary: {
      students: number;
      complete: number;
      passed: number;
      failed: number;
      averagePercent: number | null;
    };
    papers: Array<{ id: string; subjectName: string; totalMarks: number }>;
    results: Array<{
      rollNumber: string;
      name: string;
      sectionName: string;
      obtainedMarks: number;
      totalMarks: number;
      percent: number;
      grade: string;
      status: string;
      classPosition: number | null;
      sectionPosition: number | null;
      subjects: Array<{ paperId: string; obtained: number | null; isAbsent: boolean; totalMarks: number }>;
    }>;
  }
): void {
  const { doc, cursorY, margin } = createBrandedPdf({
    orientation: "landscape",
    school,
    title: `Examination Result Gazette · ${res.className} · ${res.term.name}`,
    subtitle: `Class Strength: ${res.classSize}  |  Papers: ${res.papers.length}`,
  });

  let y = drawKpiStrip(doc, cursorY, margin, [
    { label: "Students", value: String(res.summary.students), accent: "navy" },
    { label: "Passed", value: String(res.summary.passed), accent: "mint" },
    { label: "Failed", value: String(res.summary.failed), accent: res.summary.failed ? "red" : "mint" },
    {
      label: "Class Average",
      value: res.summary.averagePercent !== null ? `${res.summary.averagePercent}%` : "—",
      accent: "orange",
    },
  ]);

  const head = [
    "Roll",
    "Student",
    "Sec",
    ...res.papers.map((p) => `${p.subjectName}\n(${p.totalMarks})`),
    "Total",
    "%",
    "Grade",
    "Pos",
    "Result",
  ];

  const body = res.results.map((r) => {
    const paperMap = new Map(r.subjects.map((p) => [p.paperId, p]));
    return [
      r.rollNumber || "—",
      r.name,
      r.sectionName || "—",
      ...res.papers.map((p) => {
        const entry = paperMap.get(p.id);
        if (!entry) return "—";
        if (entry.isAbsent) return "ABS";
        return entry.obtained !== null ? String(entry.obtained) : "—";
      }),
      `${r.obtainedMarks}/${r.totalMarks}`,
      `${r.percent}%`,
      r.grade,
      r.classPosition ? `#${r.classPosition}` : "—",
      r.status,
    ];
  });

  y = addBrandedTable(doc, y, margin, {
    head: [head],
    body,
    styles: { fontSize: res.papers.length > 7 ? 6.5 : 7.5 },
    didParseCell: (data) => {
      if (data.section === "body" && data.column.index === head.length - 1) {
        const v = String(data.cell.raw || "");
        data.cell.styles.halign = "center";
        data.cell.styles.fontStyle = "bold";
        if (v === "PASS") {
          data.cell.styles.textColor = PDF_COLORS.mint;
          data.cell.styles.fillColor = PDF_COLORS.mintBg;
        } else if (v === "FAIL") {
          data.cell.styles.textColor = PDF_COLORS.red;
          data.cell.styles.fillColor = PDF_COLORS.redBg;
        }
      }
    },
  });

  drawSignatureBlock(doc, y, margin, ["Exam Controller", "Class Teacher", "Principal"]);
  saveBrandedPdf(
    doc,
    `Exam-Results-${res.className}-${res.term.name}.pdf`,
    school.name,
    "Examination Result Gazette"
  );
}

/** Multi-Term Combined / Consolidated Result Gazette PDF. */
export function downloadCombinedResultsPdf(
  school: PdfSchoolInfo,
  res: {
    combinedTitle: string;
    className: string;
    classSize: number;
    summary: {
      students: number;
      complete: number;
      passed: number;
      failed: number;
      averagePercent: number | null;
    };
    subjects: Array<{ key: string; subjectName: string; totalMarks: number }>;
    results: Array<{
      rollNumber: string;
      name: string;
      sectionName: string;
      obtainedMarks: number;
      totalMarks: number;
      percent: number;
      grade: string;
      status: string;
      classPosition: number | null;
      subjects: Array<{
        key: string;
        obtained: number | null;
        isAbsent: boolean;
        pending: boolean;
      }>;
    }>;
  }
): void {
  const { doc, cursorY, margin } = createBrandedPdf({
    orientation: "landscape",
    school,
    title: `Combined Result Gazette · ${res.className} · ${res.combinedTitle}`,
    subtitle: `Class Strength: ${res.classSize}  |  Subjects: ${res.subjects.length}`,
  });

  let y = drawKpiStrip(doc, cursorY, margin, [
    { label: "Students", value: String(res.summary.students), accent: "navy" },
    { label: "Passed", value: String(res.summary.passed), accent: "mint" },
    { label: "Failed", value: String(res.summary.failed), accent: res.summary.failed ? "red" : "mint" },
    {
      label: "Class Average",
      value: res.summary.averagePercent !== null ? `${res.summary.averagePercent}%` : "—",
      accent: "orange",
    },
  ]);

  const head = [
    "Roll",
    "Student",
    "Sec",
    ...res.subjects.map((s) => `${s.subjectName}\n(${s.totalMarks})`),
    "Total",
    "%",
    "Grade",
    "Pos",
    "Result",
  ];

  const body = res.results.map((r) => {
    const subMap = new Map(r.subjects.map((s) => [s.key, s]));
    return [
      r.rollNumber || "—",
      r.name,
      r.sectionName || "—",
      ...res.subjects.map((col) => {
        const entry = subMap.get(col.key);
        if (!entry) return "—";
        if (entry.isAbsent) return "ABS";
        if (entry.pending) return "…";
        return entry.obtained !== null ? String(entry.obtained) : "—";
      }),
      `${r.obtainedMarks}/${r.totalMarks}`,
      `${r.percent}%`,
      r.grade,
      r.classPosition ? `#${r.classPosition}` : "—",
      r.status,
    ];
  });

  y = addBrandedTable(doc, y, margin, {
    head: [head],
    body,
    styles: { fontSize: res.subjects.length > 7 ? 6.5 : 7.5 },
    didParseCell: (data) => {
      if (data.section === "body" && data.column.index === head.length - 1) {
        const v = String(data.cell.raw || "");
        data.cell.styles.halign = "center";
        data.cell.styles.fontStyle = "bold";
        if (v === "PASS") {
          data.cell.styles.textColor = PDF_COLORS.mint;
          data.cell.styles.fillColor = PDF_COLORS.mintBg;
        } else if (v === "FAIL") {
          data.cell.styles.textColor = PDF_COLORS.red;
          data.cell.styles.fillColor = PDF_COLORS.redBg;
        }
      }
    },
  });

  drawSignatureBlock(doc, y, margin, ["Exam Controller", "Class Teacher", "Principal"]);
  saveBrandedPdf(
    doc,
    `Combined-Results-${res.className}-${res.combinedTitle.replace(/\s+/g, "-")}.pdf`,
    school.name,
    "Consolidated Examination Result Gazette"
  );
}

/** Monthly Salary Sheet PDF (A4 Landscape). */
export function downloadSalarySheetPdf(
  school: PdfSchoolInfo,
  detail: {
    run: { periodKey: string; label: string; status: string };
    totals: {
      grossMinor: number;
      deductionsMinor: number;
      netMinor: number;
      paidMinor: number;
    };
    payslips: Array<{
      employeeCode: string;
      staffName: string;
      designation: string;
      grossMinor: number;
      bonusMinor: number;
      absenceDeductionMinor: number;
      advanceRecoveryMinor: number;
      withholdingsMinor: number;
      otherDeductionMinor: number;
      netMinor: number;
      paidMinor: number;
      status: string;
    }>;
  }
): void {
  const totalBalance = Math.max(0, detail.totals.netMinor - detail.totals.paidMinor);
  const { doc, cursorY, margin } = createBrandedPdf({
    orientation: "landscape",
    school,
    title: `Monthly Payroll Salary Sheet · ${detail.run.label}`,
    subtitle: `Period: ${detail.run.periodKey}  |  Status: ${detail.run.status}  |  Staff Count: ${detail.payslips.length}`,
  });

  let y = drawKpiStrip(doc, cursorY, margin, [
    { label: "Total Gross", value: formatPkrPlain(detail.totals.grossMinor), accent: "navy" },
    { label: "Total Deductions", value: formatPkrPlain(detail.totals.deductionsMinor), accent: "amber" },
    { label: "Net Payable", value: formatPkrPlain(detail.totals.netMinor), accent: "orange" },
    { label: "Paid", value: formatPkrPlain(detail.totals.paidMinor), accent: "mint" },
    { label: "Balance", value: formatPkrPlain(totalBalance), accent: totalBalance > 0 ? "red" : "mint" },
  ]);

  const body = detail.payslips.map((p, idx) => {
    const totalDed =
      p.absenceDeductionMinor + p.advanceRecoveryMinor + p.withholdingsMinor + p.otherDeductionMinor;
    const bal = Math.max(0, p.netMinor - p.paidMinor);
    return [
      String(idx + 1),
      p.employeeCode,
      p.staffName,
      p.designation || "—",
      formatNumPlain(p.grossMinor),
      formatNumPlain(p.bonusMinor),
      formatNumPlain(p.absenceDeductionMinor),
      formatNumPlain(p.advanceRecoveryMinor),
      formatNumPlain(totalDed),
      formatNumPlain(p.netMinor),
      formatNumPlain(p.paidMinor),
      formatNumPlain(bal),
      p.status,
    ];
  });
  body.push([
    "",
    "TOTAL",
    `${detail.payslips.length} staff`,
    "",
    formatNumPlain(detail.totals.grossMinor),
    "",
    "",
    "",
    formatNumPlain(detail.totals.deductionsMinor),
    formatNumPlain(detail.totals.netMinor),
    formatNumPlain(detail.totals.paidMinor),
    formatNumPlain(totalBalance),
    "",
  ]);

  y = addBrandedTable(doc, y, margin, {
    head: [
      [
        "#",
        "Code",
        "Staff Name",
        "Designation",
        "Gross",
        "Bonus",
        "Absence",
        "Advance",
        "Total Ded.",
        "Net Pay",
        "Paid",
        "Balance",
        "Status",
      ],
    ],
    body,
    styles: { fontSize: 7.2 },
    columnStyles: {
      0: { halign: "center", cellWidth: 8 },
      4: { halign: "right" },
      5: { halign: "right" },
      6: { halign: "right" },
      7: { halign: "right" },
      8: { halign: "right" },
      9: { halign: "right", fontStyle: "bold" },
      10: { halign: "right" },
      11: { halign: "right", fontStyle: "bold" },
    },
    didParseCell: (data) => {
      if (data.section === "body" && data.row.index === body.length - 1) {
        data.cell.styles.fillColor = PDF_COLORS.sand;
        data.cell.styles.fontStyle = "bold";
      }
    },
  });

  drawSignatureBlock(doc, y, margin, ["Payroll Clerk", "Accountant", "School Owner / Principal"]);
  saveBrandedPdf(
    doc,
    `Salary-Sheet-${detail.run.periodKey}.pdf`,
    school.name,
    "Monthly Payroll Salary Sheet"
  );
}

/** Staff Directory PDF (A4 Landscape). */
export function downloadStaffDirectoryPdf(
  school: PdfSchoolInfo,
  staff: Array<{
    employeeCode: string;
    fullName: string;
    staffCategory?: string;
    employmentType?: string;
    designation: string;
    department: string;
    highestQualification?: string;
    experienceYears?: number;
    phone: string;
    joiningDate: string | null;
    status: string;
  }>
): void {
  const { doc, cursorY, margin } = createBrandedPdf({
    orientation: "landscape",
    school,
    title: "Staff & Faculty HR Directory",
    subtitle: `${staff.length} staff member(s)`,
  });

  const teaching = staff.filter((s) => s.staffCategory === "TEACHING").length;
  const nonTeaching = staff.length - teaching;
  const active = staff.filter((s) => s.status === "ACTIVE").length;

  let y = drawKpiStrip(doc, cursorY, margin, [
    { label: "Total Listed", value: String(staff.length), accent: "navy" },
    { label: "Active", value: String(active), accent: "mint" },
    { label: "Teaching Faculty", value: String(teaching), accent: "orange" },
    { label: "Admin & Support", value: String(nonTeaching), accent: "amber" },
  ]);

  y = addBrandedTable(doc, y, margin, {
    head: [
      [
        "#",
        "Code",
        "Full Name",
        "Category",
        "Designation",
        "Department",
        "Qualification",
        "Exp (Yrs)",
        "Phone",
        "Joined",
        "Status",
      ],
    ],
    body: staff.map((s, idx) => [
      String(idx + 1),
      s.employeeCode,
      s.fullName,
      s.staffCategory || "TEACHING",
      s.designation || "—",
      s.department || "—",
      s.highestQualification || "—",
      s.experienceYears !== undefined ? `${s.experienceYears} yr` : "—",
      s.phone || "—",
      s.joiningDate || "—",
      s.status,
    ]),
    styles: { fontSize: 7.5 },
    columnStyles: {
      0: { halign: "center", cellWidth: 8 },
      7: { halign: "right", cellWidth: 16 },
    },
  });

  drawSignatureBlock(doc, y, margin, ["HR / Admin", "Principal"]);
  saveBrandedPdf(
    doc,
    `Staff-HR-Directory-${new Date().toISOString().slice(0, 10)}.pdf`,
    school.name,
    "Staff & Faculty HR Directory"
  );
}

/** Monthly Staff Attendance Summary PDF (A4 Landscape). */
export function downloadStaffMonthlyAttendancePdf(
  school: PdfSchoolInfo,
  report: {
    month: string;
    fromDate: string;
    toDate: string;
    workingDaysMarked: number;
    rows: Array<{
      employeeCode: string;
      fullName: string;
      staffCategory: string;
      designation: string;
      department: string;
      present: number;
      late: number;
      halfDay: number;
      leave: number;
      absent: number;
      unpaidDays: number;
      ratePercent: number | null;
    }>;
  }
): void {
  const { doc, cursorY, margin } = createBrandedPdf({
    orientation: "landscape",
    school,
    title: `Monthly Staff Attendance Register · ${report.month}`,
    subtitle: `Period: ${report.fromDate} to ${report.toDate}  |  Days Recorded: ${report.workingDaysMarked}  |  Staff: ${report.rows.length}`,
  });

  const totalPresent = report.rows.reduce((s, r) => s + r.present, 0);
  const totalAbsent = report.rows.reduce((s, r) => s + r.absent, 0);
  const totalLeave = report.rows.reduce((s, r) => s + r.leave, 0);
  const totalHalf = report.rows.reduce((s, r) => s + r.halfDay, 0);

  let y = drawKpiStrip(doc, cursorY, margin, [
    { label: "Total Staff", value: String(report.rows.length), accent: "navy" },
    { label: "Days Recorded", value: String(report.workingDaysMarked), accent: "orange" },
    { label: "Total Present", value: String(totalPresent), accent: "mint" },
    { label: "Leave / Half", value: `${totalLeave} / ${totalHalf}`, accent: "amber" },
    { label: "Total Absent", value: String(totalAbsent), accent: totalAbsent > 0 ? "red" : "mint" },
  ]);

  y = addBrandedTable(doc, y, margin, {
    head: [
      [
        "#",
        "Code",
        "Staff Name",
        "Category",
        "Designation",
        "Present",
        "Late",
        "Half Day",
        "Leave",
        "Absent",
        "Unpaid Days",
        "Rate %",
      ],
    ],
    body: report.rows.map((r, idx) => [
      String(idx + 1),
      r.employeeCode,
      r.fullName,
      r.staffCategory,
      r.designation || "—",
      String(r.present),
      String(r.late),
      String(r.halfDay),
      String(r.leave),
      String(r.absent),
      String(r.unpaidDays),
      r.ratePercent !== null ? `${r.ratePercent}%` : "—",
    ]),
    styles: { fontSize: 7.8 },
    columnStyles: {
      0: { halign: "center", cellWidth: 8 },
      5: { halign: "right" },
      6: { halign: "right" },
      7: { halign: "right" },
      8: { halign: "right" },
      9: { halign: "right" },
      10: { halign: "right", fontStyle: "bold" },
      11: { halign: "right", fontStyle: "bold" },
    },
  });

  drawSignatureBlock(doc, y, margin, ["HR / Admin", "Accountant", "Principal"]);
  saveBrandedPdf(
    doc,
    `Staff-Attendance-${report.month}.pdf`,
    school.name,
    "Monthly Staff Attendance Register"
  );
}

/** Official A4 Portrait Staff Hiring / Appointment & HR Profile Form PDF. */
export function downloadStaffHrProfilePdf(
  school: PdfSchoolInfo,
  profile: {
    documentTitle: string;
    referenceNo: string;
    fullName: string;
    fatherName?: string;
    gender?: string | null;
    dateOfBirth?: string | null;
    cnic?: string;
    phone?: string;
    email?: string;
    address?: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    staffCategory: string;
    employmentType: string;
    shift?: string;
    designation?: string;
    department?: string;
    subjectsSpecialty?: string;
    joinDate?: string | null;
    probationEndDate?: string | null;
    contractEndDate?: string | null;
    highestQualification?: string;
    experienceYears?: number;
    educationHistory: Array<{
      degree: string;
      institution: string;
      fieldOfStudy: string;
      year: string;
      grade: string;
    }>;
    experienceHistory: Array<{
      organization: string;
      role: string;
      fromYear: string;
      toYear: string;
      highlights: string;
    }>;
    salaryPackage?: {
      basicMinor: number;
      paymentMode: string;
      bankName?: string;
      bankAccount?: string;
      lines: Array<{ name: string; kind: "EARNING" | "DEDUCTION"; amountMinor: number }>;
    } | null;
    expectedSalaryMinor?: number;
    notes?: string;
  }
): void {
  const { doc, cursorY, margin } = createBrandedPdf({
    orientation: "portrait",
    school,
    title: profile.documentTitle,
    subtitle: `Ref: ${profile.referenceNo}  |  Category: ${profile.staffCategory}  |  Type: ${profile.employmentType.replace(/_/g, " ")}`,
  });

  let y = drawSectionHeading(doc, cursorY, margin, "1. Personal & Contact Information");
  y = addBrandedTable(doc, y, margin, {
    head: [["Field", "Details", "Field", "Details"]],
    body: [
      ["Full Name", profile.fullName, "Father / Husband", profile.fatherName || "—"],
      ["CNIC / ID", profile.cnic || "—", "Gender / DOB", `${profile.gender || "—"} / ${profile.dateOfBirth || "—"}`],
      ["Phone", profile.phone || "—", "Email", profile.email || "—"],
      ["Address", profile.address || "—", "Emergency Contact", profile.emergencyContactName ? `${profile.emergencyContactName} (${profile.emergencyContactPhone || "—"})` : "—"],
    ],
    styles: { fontSize: 8 },
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 32 },
      2: { fontStyle: "bold", cellWidth: 34 },
    },
  });

  y = drawSectionHeading(doc, y, margin, "2. HR Placement & Role Structure");
  y = addBrandedTable(doc, y, margin, {
    head: [["Field", "Details", "Field", "Details"]],
    body: [
      ["Category", profile.staffCategory, "Employment Type", profile.employmentType.replace(/_/g, " ")],
      ["Designation", profile.designation || "—", "Department", profile.department || "—"],
      ["Shift", profile.shift || "MORNING", "Joining / Available", profile.joinDate || "—"],
      ["Subjects / Specialty", profile.subjectsSpecialty || "—", "Total Experience", `${profile.experienceYears ?? 0} year(s)`],
      ...(profile.probationEndDate || profile.contractEndDate
        ? [["Probation End", profile.probationEndDate || "—", "Contract End", profile.contractEndDate || "—"]]
        : []),
    ],
    styles: { fontSize: 8 },
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 34 },
      2: { fontStyle: "bold", cellWidth: 34 },
    },
  });

  y = drawSectionHeading(
    doc,
    y,
    margin,
    `3. Education & Qualifications${profile.highestQualification ? ` (Highest: ${profile.highestQualification})` : ""}`
  );
  y = addBrandedTable(doc, y, margin, {
    head: [["Degree / Certification", "Institution / University", "Major / Field", "Year", "Grade / CGPA"]],
    body:
      profile.educationHistory.length > 0
        ? profile.educationHistory.map((e) => [
            e.degree || "—",
            e.institution || "—",
            e.fieldOfStudy || "—",
            e.year || "—",
            e.grade || "—",
          ])
        : [[profile.highestQualification || "Not specified", "—", "—", "—", "—"]],
    styles: { fontSize: 8 },
  });

  y = drawSectionHeading(doc, y, margin, "4. Work & Teaching Experience");
  y = addBrandedTable(doc, y, margin, {
    head: [["Institution / Organization", "Role / Designation", "Duration", "Key Responsibilities / Subjects"]],
    body:
      profile.experienceHistory.length > 0
        ? profile.experienceHistory.map((x) => [
            x.organization || "—",
            x.role || "—",
            [x.fromYear, x.toYear].filter(Boolean).join(" – ") || "—",
            x.highlights || "—",
          ])
        : [["Fresh / No prior employment history recorded", "—", "—", "—"]],
    styles: { fontSize: 8 },
  });

  if (profile.salaryPackage || (profile.expectedSalaryMinor && profile.expectedSalaryMinor > 0)) {
    y = drawSectionHeading(doc, y, margin, "5. Compensation & Salary Package");
    if (profile.salaryPackage) {
      const earnings = profile.salaryPackage.lines
        .filter((l) => l.kind === "EARNING")
        .reduce((s, l) => s + l.amountMinor, 0);
      const deductions = profile.salaryPackage.lines
        .filter((l) => l.kind === "DEDUCTION")
        .reduce((s, l) => s + l.amountMinor, 0);
      const gross = profile.salaryPackage.basicMinor + earnings;
      const net = Math.max(0, gross - deductions);

      const rows: string[][] = [
        ["Basic Monthly Salary", "EARNING", formatPkrPlain(profile.salaryPackage.basicMinor)],
        ...profile.salaryPackage.lines.map((l) => [
          l.name,
          l.kind === "EARNING" ? "ALLOWANCE" : "DEDUCTION",
          `${l.kind === "DEDUCTION" ? "- " : ""}${formatPkrPlain(l.amountMinor)}`,
        ]),
        ["Gross Monthly Package", "TOTAL", formatPkrPlain(gross)],
        ["Estimated Net Monthly Pay", "NET", formatPkrPlain(net)],
        [
          "Payment Mode",
          profile.salaryPackage.paymentMode === "BANK_TRANSFER" ? "Bank Transfer" : "Cash",
          profile.salaryPackage.bankName
            ? `${profile.salaryPackage.bankName} ${profile.salaryPackage.bankAccount || ""}`.trim()
            : "—",
        ],
      ];

      y = addBrandedTable(doc, y, margin, {
        head: [["Component", "Type", "Monthly Amount"]],
        body: rows,
        styles: { fontSize: 8 },
        columnStyles: { 2: { halign: "right", fontStyle: "bold" } },
      });
    } else if (profile.expectedSalaryMinor) {
      y = addBrandedTable(doc, y, margin, {
        head: [["Field", "Details"]],
        body: [["Expected Monthly Salary", formatPkrPlain(profile.expectedSalaryMinor)]],
        styles: { fontSize: 8 },
      });
    }
  }

  drawSignatureBlock(doc, y, margin, ["Employee / Applicant", "HR Manager", "Principal / Director"]);
  const safeRef = profile.referenceNo.replace(/[^A-Za-z0-9_-]/g, "-");
  saveBrandedPdf(doc, `HR-Profile-${safeRef}.pdf`, school.name, profile.documentTitle);
}
