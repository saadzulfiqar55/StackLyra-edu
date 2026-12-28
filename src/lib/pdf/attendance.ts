import type { AttendanceStatus } from "@/db/schema/attendance";
import type { AttendanceReportPayload } from "@/modules/attendance/attendance.service";
import {
  PDF_COLORS,
  addBrandedTable,
  createBrandedPdf,
  drawKpiStrip,
  drawSectionHeading,
  drawSignatureBlock,
  saveBrandedPdf,
  type PdfSchoolInfo,
} from "./core";

const STATUS_SHORT: Record<AttendanceStatus, string> = {
  PRESENT: "P",
  ABSENT: "A",
  LATE: "L",
  EXCUSED: "E",
};

function dayHeaderLabel(iso: string, mode: "WEEKLY" | "MONTHLY"): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (mode === "MONTHLY") return String(d).padStart(2, "0");
  const wd = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    weekday: "short",
    timeZone: "UTC",
  });
  return `${wd}\n${String(d).padStart(2, "0")}`;
}

/**
 * Generates an official hard-copy PDF for Daily, Weekly, or Monthly Student Attendance:
 * - DAILY: A4 Portrait roll call with status badges, remarks, and section summary
 * - WEEKLY: A4 Landscape Mon–Sun day-by-day grid with P/A/L/E totals & %
 * - MONTHLY: A4 Landscape 1..31 official school attendance register with <75% flags
 */
export function buildAttendanceReportPdfDoc(report: AttendanceReportPayload) {
  const isMatrix = report.period === "WEEKLY" || report.period === "MONTHLY";
  const orientation = isMatrix ? "landscape" : "portrait";

  const { doc, cursorY, margin } = createBrandedPdf({
    orientation,
    margin: report.period === "MONTHLY" ? 6 : undefined,
    school: report.school,
    title: report.periodLabel,
    subtitle: `Scope: ${report.scopeLabel}  |  Range: ${report.fromDate} to ${report.toDate}  |  Sessions Marked: ${report.summary.sessionsHeld}`,
  });

  let y = drawKpiStrip(doc, cursorY, margin, [
    { label: "Total Students", value: String(report.summary.totalStudents), accent: "navy" },
    {
      label: "Attendance Rate",
      value:
        report.summary.attendanceRatePercent !== null
          ? `${report.summary.attendanceRatePercent}%`
          : "—",
      accent:
        report.summary.attendanceRatePercent !== null && report.summary.attendanceRatePercent < 75
          ? "red"
          : "mint",
    },
    { label: "Present / Late", value: `${report.summary.present} / ${report.summary.late}`, accent: "mint" },
    { label: "Absent", value: String(report.summary.absent), accent: "red" },
    { label: "Excused", value: String(report.summary.excused), accent: "amber" },
    ...(report.period !== "DAILY"
      ? [
          {
            label: "Below 75%",
            value: String(report.summary.lowAttendanceCount),
            accent: (report.summary.lowAttendanceCount > 0 ? "red" : "mint") as "red" | "mint",
          },
        ]
      : []),
  ]);

  // Multi-section summary table (when viewing All Sections or >1 section)
  if (report.sectionBreakdown.length > 1) {
    y = drawSectionHeading(doc, y, margin, "Section-Wise Attendance Summary");
    y = addBrandedTable(doc, y, margin, {
      head: [["Class · Section", "Students", "Sessions", "Present", "Late", "Absent", "Excused", "Rate %"]],
      body: report.sectionBreakdown.map((sec) => [
        `${sec.className} · ${sec.sectionName}`,
        String(sec.totalStudents),
        String(sec.sessionsHeld),
        String(sec.present),
        String(sec.late),
        String(sec.absent),
        String(sec.excused),
        sec.ratePercent !== null ? `${sec.ratePercent}%` : "—",
      ]),
      styles: { fontSize: 7.5 },
      columnStyles: {
        1: { halign: "right" },
        2: { halign: "right" },
        3: { halign: "right" },
        4: { halign: "right" },
        5: { halign: "right" },
        6: { halign: "right" },
        7: { halign: "right", fontStyle: "bold" },
      },
    });
  }

  // Main Student Attendance Register Table
  if (report.period === "DAILY") {
    y = drawSectionHeading(doc, y, margin, "Daily Student Roll Call");
    y = addBrandedTable(doc, y, margin, {
      head: [["Roll #", "Parent Contact", "Student Name", "Class · Sec", "Status", "Remarks"]],
      body:
        report.students.length > 0
          ? report.students.map((st) => [
              st.rollNumber || "—",
              st.guardianPhone || "—",
              st.name,
              `${st.className}-${st.sectionName}`,
              st.dailyStatus ?? "NOT MARKED",
              st.dailyRemarks || "",
            ])
          : [["—", "—", "No enrolled students in selected scope", "—", "—", "—"]],
      styles: { fontSize: 8 },
      columnStyles: {
        0: { halign: "center", cellWidth: 12 },
        1: { cellWidth: 27 },
        2: { cellWidth: 35 },
        3: { cellWidth: 22 },
        4: { halign: "center", fontStyle: "bold", cellWidth: 22 },
        5: { cellWidth: "auto", minCellWidth: 58 },
      },
      didParseCell: (data) => {
        if (data.section === "body" && data.column.index === 4) {
          const val = String(data.cell.raw || "");
          if (val === "PRESENT") {
            data.cell.styles.textColor = PDF_COLORS.mint;
            data.cell.styles.fillColor = PDF_COLORS.mintBg;
          } else if (val === "ABSENT") {
            data.cell.styles.textColor = PDF_COLORS.red;
            data.cell.styles.fillColor = PDF_COLORS.redBg;
          } else if (val === "LATE" || val === "EXCUSED") {
            data.cell.styles.textColor = PDF_COLORS.amber;
            data.cell.styles.fillColor = PDF_COLORS.amberBg;
          }
        }
      },
    });
  } else {
    const isMonthly = report.period === "MONTHLY";
    const dates = report.calendarDates;
    const showClassCol = report.sectionBreakdown.length > 1;
    const fixedCols = showClassCol ? 3 : 2;

    y = drawSectionHeading(
      doc,
      y,
      margin,
      isMonthly
        ? "Monthly Attendance Register (P = Present, A = Absent, L = Late, E = Excused, · = No Session)"
        : "Weekly Attendance Sheet (P = Present, A = Absent, L = Late, E = Excused)"
    );

    const headRow = [
      "Roll",
      "Student",
      ...(showClassCol ? ["Class"] : []),
      ...dates.map((d) => dayHeaderLabel(d, isMonthly ? "MONTHLY" : "WEEKLY")),
      "P",
      "A",
      "L",
      "E",
      "%",
    ];

    const bodyRows =
      report.students.length > 0
        ? report.students.map((st) => [
            st.rollNumber || "—",
            st.name,
            ...(showClassCol ? [`${st.className}-${st.sectionName}`] : []),
            ...dates.map((d) => {
              const s = st.dailyMap[d];
              return s ? STATUS_SHORT[s] : "·";
            }),
            String(st.present),
            String(st.absent),
            String(st.late),
            String(st.excused),
            st.percent !== null ? `${st.percent}%` : "—",
          ])
        : [[...headRow.map((_, idx) => (idx === 1 ? "No students found" : "—"))]];

    const colStyles: Record<
      number,
      { cellWidth?: number | "auto"; minCellWidth?: number; halign?: "left" | "center" | "right"; fontStyle?: "normal" | "bold" }
    > = {
      0: { halign: "center", cellWidth: isMonthly ? 8 : 14, minCellWidth: 5 },
      1: { cellWidth: "auto", minCellWidth: 22 },
    };
    if (showClassCol) {
      colStyles[2] = { cellWidth: isMonthly ? 16 : 24, minCellWidth: 12 };
    }
    // Monthly uses 285mm usable width (297 - 12); 31 * 5.7 = 176.7 + 8 + 38 + 23.2 + 9.5 = 255.4mm
    const dayColW = isMonthly ? 5.7 : 19;
    for (let i = 0; i < dates.length; i++) {
      colStyles[fixedCols + i] = { halign: "center", cellWidth: dayColW, minCellWidth: 3.5 };
    }
    const statsStart = fixedCols + dates.length;
    colStyles[statsStart] = { halign: "center", cellWidth: 5.8, minCellWidth: 4, fontStyle: "bold" };
    colStyles[statsStart + 1] = { halign: "center", cellWidth: 5.8, minCellWidth: 4, fontStyle: "bold" };
    colStyles[statsStart + 2] = { halign: "center", cellWidth: 5.8, minCellWidth: 4 };
    colStyles[statsStart + 3] = { halign: "center", cellWidth: 5.8, minCellWidth: 4 };
    colStyles[statsStart + 4] = { halign: "right", cellWidth: 9.5, minCellWidth: 7.5, fontStyle: "bold" };

    y = addBrandedTable(doc, y, margin, {
      head: [headRow],
      body: bodyRows,
      styles: {
        fontSize: isMonthly ? 5.5 : 7.5,
        minCellWidth: isMonthly ? 3.5 : 8,
        cellPadding: isMonthly
          ? { top: 1.1, right: 0.25, bottom: 1.1, left: 0.25 }
          : { top: 1.8, right: 1.5, bottom: 1.8, left: 1.5 },
      },
      headStyles: {
        fontSize: isMonthly ? 5.3 : 7.2,
        halign: "center",
        cellPadding: isMonthly
          ? { top: 1.1, right: 0.2, bottom: 1.1, left: 0.2 }
          : { top: 1.8, right: 1.2, bottom: 1.8, left: 1.2 },
      },
      columnStyles: colStyles,
      didParseCell: (data) => {
        if (data.section !== "body") return;
        const c = data.column.index;
        const val = String(data.cell.raw || "");
        if (c >= fixedCols && c < statsStart) {
          if (val === "A") {
            data.cell.styles.textColor = PDF_COLORS.red;
            data.cell.styles.fillColor = PDF_COLORS.redBg;
            data.cell.styles.fontStyle = "bold";
          } else if (val === "P") {
            data.cell.styles.textColor = PDF_COLORS.mint;
          } else if (val === "L" || val === "E") {
            data.cell.styles.textColor = PDF_COLORS.amber;
            data.cell.styles.fillColor = PDF_COLORS.amberBg;
          } else {
            data.cell.styles.textColor = [165, 170, 180];
          }
        }
        if (c === statsStart + 4 && val.endsWith("%")) {
          const pct = Number(val.replace("%", ""));
          if (Number.isFinite(pct) && pct < 75) {
            data.cell.styles.textColor = PDF_COLORS.red;
            data.cell.styles.fillColor = PDF_COLORS.redBg;
          }
        }
      },
    });
  }

  drawSignatureBlock(doc, y, margin, ["Class Teacher", "Attendance Coordinator", "Principal"]);
  return doc;
}

export function downloadAttendanceReportPdf(report: AttendanceReportPayload): void {
  const doc = buildAttendanceReportPdfDoc(report);
  const tag =
    report.period === "MONTHLY"
      ? report.fromDate.slice(0, 7)
      : report.period === "WEEKLY"
      ? `${report.fromDate}_to_${report.toDate}`
      : report.fromDate;
  saveBrandedPdf(
    doc,
    `Attendance-${report.period}-${tag}.pdf`,
    report.school.name,
    `${report.period} Attendance Record`
  );
}

/** Subject-Wise Lecture Attendance Report PDF (A4 Landscape). */
export function downloadSubjectAttendancePdf(
  school: PdfSchoolInfo,
  report: {
    section: { className: string; name: string };
    subjects: Array<{ id: string; name: string; lectures: number }>;
    students: Array<{
      studentId: string;
      name: string;
      rollNumber: string;
      subjects: Record<string, { present: number; late: number; absent: number; excused: number; held: number; percent: number | null }>;
    }>;
  },
  month: string
): void {
  const { doc, cursorY, margin } = createBrandedPdf({
    orientation: "landscape",
    school,
    title: `Subject-Wise Attendance Report · ${report.section.className}-${report.section.name}`,
    subtitle: `Month: ${month}  |  Subjects: ${report.subjects.length}  |  Students: ${report.students.length}  (Below 75% highlighted)`,
  });

  const head = [
    "Roll",
    "Student Name",
    ...report.subjects.map((s) => `${s.name}\n(${s.lectures} lec)`),
  ];

  const body = report.students.map((st) => [
    st.rollNumber || "—",
    st.name,
    ...report.subjects.map((s) => {
      const c = st.subjects[s.id];
      return c && c.held ? `${c.percent}% (${c.present + c.late}/${c.held})` : "—";
    }),
  ]);

  const y = addBrandedTable(doc, cursorY, margin, {
    head: [head],
    body,
    styles: { fontSize: 7.5 },
    columnStyles: {
      0: { halign: "center", cellWidth: 14 },
      1: { cellWidth: 42 },
    },
    didParseCell: (data) => {
      if (data.section === "body" && data.column.index >= 2) {
        data.cell.styles.halign = "center";
        const val = String(data.cell.raw || "");
        const m = /^(\d+)%/.exec(val);
        if (m && Number(m[1]) < 75) {
          data.cell.styles.textColor = PDF_COLORS.red;
          data.cell.styles.fillColor = PDF_COLORS.redBg;
          data.cell.styles.fontStyle = "bold";
        }
      }
    },
  });

  drawSignatureBlock(doc, y, margin, ["Class Teacher", "Academic Coordinator", "Principal"]);
  saveBrandedPdf(
    doc,
    `Subject-Attendance-${report.section.className}-${report.section.name}-${month}.pdf`,
    school.name,
    "Subject-Wise Attendance Record"
  );
}

/** Daily Staff Attendance Register PDF (A4 Portrait). */
export function downloadStaffAttendancePdf(
  school: PdfSchoolInfo,
  date: string,
  rows: Array<{
    employeeCode: string;
    fullName: string;
    designation: string;
    department: string;
    status: string | null;
    remarks: string;
  }>
): void {
  const present = rows.filter((r) => r.status === "PRESENT" || r.status === "LATE").length;
  const absent = rows.filter((r) => r.status === "ABSENT").length;
  const leave = rows.filter((r) => r.status === "LEAVE" || r.status === "HALF_DAY").length;
  const unmarked = rows.filter((r) => !r.status).length;

  const { doc, cursorY, margin } = createBrandedPdf({
    orientation: "portrait",
    school,
    title: `Staff Daily Attendance Register · ${date}`,
    subtitle: `${rows.length} active staff member(s)`,
  });

  let y = drawKpiStrip(doc, cursorY, margin, [
    { label: "Total Staff", value: String(rows.length), accent: "navy" },
    { label: "Present / Late", value: String(present), accent: "mint" },
    { label: "Leave / Half Day", value: String(leave), accent: "amber" },
    { label: "Absent", value: String(absent), accent: "red" },
    { label: "Not Marked", value: String(unmarked), accent: "navy" },
  ]);

  y = addBrandedTable(doc, y, margin, {
    head: [["Emp Code", "Staff Name", "Designation", "Department", "Status", "Remarks"]],
    body: rows.map((r) => [
      r.employeeCode,
      r.fullName,
      r.designation || "—",
      r.department || "—",
      r.status ? r.status.replace("_", " ") : "NOT MARKED",
      r.remarks || "—",
    ]),
    styles: { fontSize: 8 },
    columnStyles: {
      0: { cellWidth: 22 },
      4: { halign: "center", fontStyle: "bold", cellWidth: 24 },
    },
    didParseCell: (data) => {
      if (data.section === "body" && data.column.index === 4) {
        const v = String(data.cell.raw || "");
        if (v === "PRESENT") {
          data.cell.styles.textColor = PDF_COLORS.mint;
          data.cell.styles.fillColor = PDF_COLORS.mintBg;
        } else if (v === "ABSENT") {
          data.cell.styles.textColor = PDF_COLORS.red;
          data.cell.styles.fillColor = PDF_COLORS.redBg;
        } else if (v === "LATE" || v === "HALF DAY" || v === "LEAVE") {
          data.cell.styles.textColor = PDF_COLORS.amber;
          data.cell.styles.fillColor = PDF_COLORS.amberBg;
        }
      }
    },
  });

  drawSignatureBlock(doc, y, margin, ["HR / Admin Officer", "Principal"]);
  saveBrandedPdf(doc, `Staff-Attendance-${date}.pdf`, school.name, "Staff Attendance Record");
}
