import type { jsPDF } from "jspdf";
import type { Student360Profile } from "@/modules/sis/student-portfolio.service";
import {
  PDF_COLORS,
  addBrandedTable,
  createBrandedPdf,
  drawKpiStrip,
  drawSectionHeading,
  drawSignatureBlock,
  formatGeneratedStamp,
  formatMonthShort,
  formatPkrPlain,
  safePdfFilename,
  stampFooters,
  tryEmbedLogo,
} from "./core";

export interface Student360PdfOptions {
  /** Include the student's fee standing section (only takes effect if profile.fees is present). */
  includeFees?: boolean;
}

const CATEGORY_LABELS: Record<string, string> = {
  SPORTS: "Sports",
  EXTRACURRICULAR: "Extracurricular",
  ACHIEVEMENT: "Achievement",
  CONDUCT: "Conduct & Character",
};

const LEVEL_LABELS: Record<string, string> = {
  CLASS: "Class",
  HOUSE: "House",
  SCHOOL: "School",
  DISTRICT: "District",
  PROVINCIAL: "Provincial",
  NATIONAL: "National",
};

function ensureSpace(doc: jsPDF, currentY: number, neededMm: number): number {
  const pageHeight = doc.internal.pageSize.getHeight();
  if (currentY + neededMm > pageHeight - 16) {
    doc.addPage();
    return 14;
  }
  return currentY;
}

function drawMutedNote(doc: jsPDF, y: number, margin: number, text: string): number {
  const nextY = ensureSpace(doc, y, 8);
  doc.setFont("helvetica", "italic");
  doc.setFontSize(8.2);
  doc.setTextColor(...PDF_COLORS.slate);
  doc.text(text, margin, nextY + 3.5);
  return nextY + 7.5;
}

/**
 * Builds the multi-section branded Student 360° Holistic Progress Report jsPDF document
 * without immediately triggering a browser download (enables both browser download & Node verification).
 */
export function buildStudent360PdfDoc(
  profile: Student360Profile,
  options: Student360PdfOptions = {}
): jsPDF {
  const { student, school, guardians, academics, attendance, ptmReports, activities, certificates, fees } =
    profile;
  const classSection = [student.className, student.sectionName].filter(Boolean).join(" - ") || "Unassigned";
  const subtitleParts = [
    `${student.fullName} (${student.admissionNo})`,
    classSection,
    student.academicYearName || null,
    `Status: ${student.status}`,
  ].filter(Boolean);

  const { doc, cursorY: initialY, pageWidth, margin } = createBrandedPdf({
    orientation: "portrait",
    margin: 12,
    school: {
      name: school.name,
      logoUrl: school.logoUrl,
      address: school.address,
      phone: school.phone,
    },
    title: "STUDENT 360° HOLISTIC PROGRESS REPORT",
    subtitle: subtitleParts.join("  |  "),
    metaRight: [
      `Admission #: ${student.admissionNo}`,
      student.rollNumber ? `Roll #: ${student.rollNumber}` : "Roll #: —",
      `Generated: ${formatGeneratedStamp()}`,
    ],
  });

  let y = initialY;
  const usableW = pageWidth - margin * 2;

  // --- Student Identity & Primary Guardian Summary Card ---
  const primaryGuardian = guardians.find((g) => g.isPrimary) ?? guardians[0] ?? null;
  const hasPhoto = Boolean(student.photoUrl && /^data:image\/(png|jpeg|jpg);base64,/i.test(student.photoUrl));
  const photoW = hasPhoto ? 22 : 0;
  const photoH = 26;
  const infoUsableW = hasPhoto ? usableW - photoW - 7 : usableW - 6;

  const leftRows: Array<[string, string]> = [
    ["Student Name", student.fullName],
    ["Class & Section", `${classSection}${student.studyGroupName ? ` (${student.studyGroupName})` : ""}`],
    ["Gender / DOB", [student.gender || "—", student.dateOfBirth || "—"].join("  |  ")],
    ["Blood Group / Admitted", [student.bloodGroup || "—", student.admissionDate || "—"].join("  |  ")],
  ];
  if (student.bFormNo) {
    leftRows.push(["B-Form / CNIC", student.bFormNo]);
  }

  const rightRows: Array<[string, string]> = primaryGuardian
    ? [
        [
          `Guardian (${primaryGuardian.relationship || "Primary"})`,
          primaryGuardian.fullName || "—",
        ],
        ["Contact Phone", primaryGuardian.phone || primaryGuardian.whatsappPhone || "—"],
        ["Family Code / Email", [primaryGuardian.familyCode || "—", primaryGuardian.email || "—"].join("  |  ")],
        ["Address", primaryGuardian.address || "—"],
      ]
    : [["Guardian", "No guardian linked"]];

  for (const cf of student.customFields.slice(0, 2)) {
    rightRows.push([cf.label, cf.value]);
  }

  const rowCount = Math.max(leftRows.length, rightRows.length);
  const cardH = Math.max(hasPhoto ? photoH + 6 : 24, 6 + rowCount * 5.2 + 2);

  doc.setFillColor(...PDF_COLORS.sand);
  doc.setDrawColor(...PDF_COLORS.border);
  doc.setLineWidth(0.25);
  doc.roundedRect(margin, y, usableW, cardH, 1.8, 1.8, "FD");

  const colW = infoUsableW / 2;
  const leftX = margin + 3.5;
  const rightX = margin + 3.5 + colW + 2;

  const renderInfoCol = (rows: Array<[string, string]>, startX: number, maxW: number) => {
    rows.forEach(([label, val], idx) => {
      const ry = y + 5.2 + idx * 5.2;
      const labelText = `${label.toUpperCase()}: `;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      doc.setTextColor(...PDF_COLORS.slate);
      const labelW = Math.min(38, doc.getTextWidth(labelText) + 1.5);
      doc.text(`${label.toUpperCase()}:`, startX, ry);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...PDF_COLORS.ink);
      const clipped = doc.splitTextToSize(val || "—", Math.max(20, maxW - labelW))[0] ?? "—";
      doc.text(String(clipped), startX + labelW, ry);
    });
  };

  renderInfoCol(leftRows, leftX, colW - 2);
  renderInfoCol(rightRows, rightX, colW - 2);

  if (hasPhoto) {
    const px = margin + usableW - photoW - 3;
    const py = y + (cardH - photoH) / 2;
    doc.setFillColor(...PDF_COLORS.white);
    doc.setDrawColor(...PDF_COLORS.border);
    doc.roundedRect(px - 0.5, py - 0.5, photoW + 1, photoH + 1, 1, 1, "FD");
    tryEmbedLogo(doc, student.photoUrl, px, py, photoW, photoH);
  }

  y += cardH + 4;

  // --- Executive KPI Strip ---
  const totalActivities =
    activities.sports.length +
    activities.extracurricular.length +
    activities.achievements.length +
    activities.conduct.length;

  y = drawKpiStrip(doc, y, margin, [
    {
      label: "Academic Avg",
      value: academics.overallAveragePercent !== null ? `${academics.overallAveragePercent}%` : "—",
      accent:
        academics.overallAveragePercent === null
          ? "navy"
          : academics.overallAveragePercent >= 70
          ? "mint"
          : academics.overallAveragePercent >= 50
          ? "amber"
          : "red",
    },
    {
      label: "Latest Grade",
      value: academics.latestGrade ?? "—",
      accent: "orange",
    },
    {
      label: "Attendance",
      value: attendance.daily.ratePercent !== null ? `${attendance.daily.ratePercent}%` : "—",
      accent:
        attendance.daily.ratePercent === null
          ? "navy"
          : attendance.daily.ratePercent >= 85
          ? "mint"
          : attendance.daily.ratePercent >= 70
          ? "amber"
          : "red",
    },
    {
      label: "Activities & Awards",
      value: String(totalActivities),
      accent: "navy",
    },
    {
      label: "PTM Meetings",
      value: String(ptmReports.length),
      accent: "navy",
    },
  ]);

  // --- Section 1: Academic Performance & Subject Grades ---
  y = drawSectionHeading(doc, y, margin, "1. Academic Performance & Grades");
  if (academics.terms.length === 0) {
    y = drawMutedNote(doc, y, margin, "No examination results recorded for this student yet.");
  } else {
    if (academics.terms.length > 1) {
      y = addBrandedTable(doc, y, margin, {
        head: [["Exam Term", "Period", "Obtained / Total", "%", "Grade", "Result"]],
        body: academics.terms.map((t) => [
          t.termName,
          t.startDate ? `${t.startDate}${t.endDate ? ` to ${t.endDate}` : ""}` : "—",
          `${t.obtainedMarks} / ${t.totalMarks}`,
          `${t.percent}%`,
          t.grade,
          t.resultStatus,
        ]),
        columnStyles: {
          0: { cellWidth: "auto" },
          1: { cellWidth: 42 },
          2: { cellWidth: 30, halign: "right" },
          3: { cellWidth: 16, halign: "right" },
          4: { cellWidth: 16, halign: "center", fontStyle: "bold" },
          5: { cellWidth: 24, halign: "center" },
        },
      });
    }

    for (const term of academics.terms) {
      y = ensureSpace(doc, y, 26);
      doc.setFillColor(...PDF_COLORS.sand);
      doc.setDrawColor(...PDF_COLORS.border);
      doc.setLineWidth(0.2);
      doc.roundedRect(margin, y, usableW, 6.8, 1, 1, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.2);
      doc.setTextColor(...PDF_COLORS.navy);
      doc.text(term.termName, margin + 2.5, y + 4.5);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      const statusRgb =
        term.resultStatus === "PASS"
          ? PDF_COLORS.mint
          : term.resultStatus === "FAIL"
          ? PDF_COLORS.red
          : PDF_COLORS.amber;
      doc.setTextColor(...statusRgb);
      doc.text(
        `${term.obtainedMarks}/${term.totalMarks} (${term.percent}%)  |  Grade ${term.grade}  |  ${term.resultStatus}`,
        pageWidth - margin - 2.5,
        y + 4.5,
        { align: "right" }
      );
      y += 8;

      if (term.subjects.length > 0) {
        y = addBrandedTable(doc, y, margin, {
          head: [["Subject", "Total", "Pass", "Obtained", "%", "Grade", "Status", "Remarks"]],
          body: term.subjects.map((sub) => [
            sub.subjectName,
            String(sub.totalMarks),
            String(sub.passMarks),
            sub.isAbsent ? "ABS" : sub.obtained !== null ? String(sub.obtained) : "—",
            sub.percent !== null ? `${sub.percent}%` : "—",
            sub.grade ?? "—",
            sub.isAbsent ? "ABSENT" : sub.passed === true ? "PASS" : sub.passed === false ? "FAIL" : "—",
            sub.remarks || "—",
          ]),
          styles: { fontSize: 7.5 },
          headStyles: { fontSize: 7.5 },
          columnStyles: {
            0: { cellWidth: "auto" },
            1: { cellWidth: 14, halign: "right" },
            2: { cellWidth: 14, halign: "right" },
            3: { cellWidth: 18, halign: "right", fontStyle: "bold" },
            4: { cellWidth: 15, halign: "right" },
            5: { cellWidth: 14, halign: "center" },
            6: { cellWidth: 18, halign: "center" },
            7: { cellWidth: 38 },
          },
        });
      }

      if (term.teacherRemarks || term.principalRemarks) {
        y = ensureSpace(doc, y, 12);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.6);
        doc.setTextColor(...PDF_COLORS.ink);
        if (term.teacherRemarks) {
          const lines = doc.splitTextToSize(`Teacher Remarks: ${term.teacherRemarks}`, usableW - 4);
          doc.text(lines, margin + 2, y + 2);
          y += lines.length * 3.6 + 1.5;
        }
        if (term.principalRemarks) {
          const lines = doc.splitTextToSize(`Principal Remarks: ${term.principalRemarks}`, usableW - 4);
          doc.text(lines, margin + 2, y + 2);
          y += lines.length * 3.6 + 1.5;
        }
        y += 1.5;
      }
    }
  }

  // --- Section 2: Attendance Record ---
  y = drawSectionHeading(doc, y, margin, "2. Attendance Record");
  if (attendance.daily.totalHeld === 0 && attendance.subjects.length === 0) {
    y = drawMutedNote(doc, y, margin, "No daily or subject attendance sessions recorded yet.");
  } else {
    if (attendance.daily.totalHeld > 0) {
      y = ensureSpace(doc, y, 10);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.2);
      doc.setTextColor(...PDF_COLORS.ink);
      doc.text(
        `Daily Attendance Summary — Days Held: ${attendance.daily.totalHeld}  |  Present: ${attendance.daily.present}  |  Late: ${attendance.daily.late}  |  Absent: ${attendance.daily.absent}  |  Excused: ${attendance.daily.excused}  |  Rate: ${attendance.daily.ratePercent ?? 0}%`,
        margin,
        y + 3
      );
      y += 6.5;

      if (attendance.daily.monthlyTrend.length > 0) {
        y = addBrandedTable(doc, y, margin, {
          head: [["Month", "Held", "Present", "Late", "Absent", "Excused", "Rate %"]],
          body: attendance.daily.monthlyTrend.map((m) => [
            formatMonthShort(m.month),
            String(m.held),
            String(m.present),
            String(m.late),
            String(m.absent),
            String(m.excused),
            m.percent !== null ? `${m.percent}%` : "—",
          ]),
          styles: { fontSize: 7.8 },
          headStyles: { fontSize: 7.8 },
          columnStyles: {
            0: { cellWidth: "auto" },
            1: { cellWidth: 18, halign: "right" },
            2: { cellWidth: 20, halign: "right" },
            3: { cellWidth: 18, halign: "right" },
            4: { cellWidth: 18, halign: "right" },
            5: { cellWidth: 20, halign: "right" },
            6: { cellWidth: 22, halign: "right", fontStyle: "bold" },
          },
        });
      }
    }

    if (attendance.subjects.length > 0) {
      y = addBrandedTable(doc, y, margin, {
        head: [["Subject (Lecture Attendance)", "Lectures", "Present", "Late", "Absent", "Excused", "Rate %"]],
        body: attendance.subjects.map((s) => [
          s.subjectName,
          String(s.held),
          String(s.present),
          String(s.late),
          String(s.absent),
          String(s.excused),
          s.percent !== null ? `${s.percent}%` : "—",
        ]),
        styles: { fontSize: 7.8 },
        headStyles: { fontSize: 7.8 },
        columnStyles: {
          0: { cellWidth: "auto" },
          1: { cellWidth: 20, halign: "right" },
          2: { cellWidth: 20, halign: "right" },
          3: { cellWidth: 18, halign: "right" },
          4: { cellWidth: 18, halign: "right" },
          5: { cellWidth: 20, halign: "right" },
          6: { cellWidth: 22, halign: "right", fontStyle: "bold" },
        },
      });
    }
  }

  // --- Section 3: Sports, Extracurricular Activities, Achievements & Conduct ---
  y = drawSectionHeading(doc, y, margin, "3. Sports, Extracurricular Activities, Achievements & Conduct");
  const allActivities = [
    ...activities.sports,
    ...activities.extracurricular,
    ...activities.achievements,
    ...activities.conduct,
  ];
  if (allActivities.length === 0) {
    y = drawMutedNote(
      doc,
      y,
      margin,
      "No sports, extracurricular, achievement, or conduct records logged yet."
    );
  } else {
    y = addBrandedTable(doc, y, margin, {
      head: [["Category", "Activity / Award", "Role & Level", "Rating", "Date / Term", "Remarks"]],
      body: allActivities.map((a) => [
        CATEGORY_LABELS[a.category] ?? a.category,
        a.title,
        [a.roleOrPosition || null, LEVEL_LABELS[a.level] ?? a.level].filter(Boolean).join(" · "),
        a.performanceRating || "—",
        [a.activityDate || null, a.seasonOrTerm || null].filter(Boolean).join(" · ") || "—",
        [a.coachOrMentor ? `Mentor: ${a.coachOrMentor}` : null, a.remarks || null]
          .filter(Boolean)
          .join(" — ") || "—",
      ]),
      styles: { fontSize: 7.5 },
      headStyles: { fontSize: 7.5 },
      columnStyles: {
        0: { cellWidth: 24, fontStyle: "bold" },
        1: { cellWidth: "auto" },
        2: { cellWidth: 28 },
        3: { cellWidth: 22 },
        4: { cellWidth: 24 },
        5: { cellWidth: 42 },
      },
    });
  }

  // --- Section 4: Parent–Teacher Meeting (PTM) Reports ---
  y = drawSectionHeading(doc, y, margin, "4. Parent–Teacher Meeting (PTM) Reports");
  if (ptmReports.length === 0) {
    y = drawMutedNote(doc, y, margin, "No parent–teacher meeting reports recorded yet.");
  } else {
    y = addBrandedTable(doc, y, margin, {
      head: [["Date & Term", "Participants", "Academic Summary & Strengths", "Improvements & Action Plan", "Parent Feedback"]],
      body: ptmReports.map((p) => [
        [p.meetingDate, p.termLabel || null, p.followUpDate ? `Follow-up: ${p.followUpDate}` : null]
          .filter(Boolean)
          .join("\n"),
        [`Parent: ${p.attendedBy}`, p.teacherName ? `Teacher: ${p.teacherName}` : null]
          .filter(Boolean)
          .join("\n"),
        [p.academicSummary || null, p.strengths ? `Strengths: ${p.strengths}` : null]
          .filter(Boolean)
          .join("\n") || "—",
        [
          p.areasOfImprovement ? `Improve: ${p.areasOfImprovement}` : null,
          p.actionItems ? `Action: ${p.actionItems}` : null,
        ]
          .filter(Boolean)
          .join("\n") || "—",
        p.parentFeedback || "—",
      ]),
      styles: { fontSize: 7.4, valign: "top" },
      headStyles: { fontSize: 7.5 },
      columnStyles: {
        0: { cellWidth: 24 },
        1: { cellWidth: 32 },
        2: { cellWidth: "auto" },
        3: { cellWidth: "auto" },
        4: { cellWidth: 34 },
      },
    });
  }

  // --- Section 5: Certificates Issued (only if present) ---
  let nextSecNo = 5;
  if (certificates.length > 0) {
    y = drawSectionHeading(doc, y, margin, `${nextSecNo}. Certificates Issued`);
    nextSecNo++;
    y = addBrandedTable(doc, y, margin, {
      head: [["Certificate #", "Certificate Title", "Issued On"]],
      body: certificates.map((c) => [
        c.certificateNo,
        c.title,
        c.issuedAt.slice(0, 10),
      ]),
      styles: { fontSize: 7.8 },
      headStyles: { fontSize: 7.8 },
      columnStyles: {
        0: { cellWidth: 36, fontStyle: "bold" },
        1: { cellWidth: "auto" },
        2: { cellWidth: 28, halign: "right" },
      },
    });
  }

  // --- Optional Section 6: Fee Standing ---
  if (options.includeFees && fees) {
    y = drawSectionHeading(doc, y, margin, `${nextSecNo}. Fee Account Standing`);
    y = ensureSpace(doc, y, 10);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(...PDF_COLORS.ink);
    doc.text(
      `Total Billed: ${formatPkrPlain(fees.totalBilledMinor)}  |  Paid: ${formatPkrPlain(fees.totalPaidMinor)}  |  Balance Due: ${formatPkrPlain(fees.totalBalanceMinor)}  |  Advance: ${formatPkrPlain(fees.advanceMinor)}  |  Deposit Held: ${formatPkrPlain(fees.depositHeldMinor)}`,
      margin,
      y + 3
    );
    y += 6.5;

    if (fees.recentChallans.length > 0) {
      y = addBrandedTable(doc, y, margin, {
        head: [["Challan #", "Month", "Due Date", "Net Payable", "Paid", "Balance", "Status"]],
        body: fees.recentChallans.map((c) => [
          c.challanNo,
          formatMonthShort(c.billingMonth),
          c.dueDate,
          formatPkrPlain(c.netPayableMinor),
          formatPkrPlain(c.paidMinor),
          formatPkrPlain(c.balanceMinor),
          c.status,
        ]),
        styles: { fontSize: 7.6 },
        headStyles: { fontSize: 7.6 },
        columnStyles: {
          0: { cellWidth: 34, fontStyle: "bold" },
          1: { cellWidth: 24 },
          2: { cellWidth: 24 },
          3: { cellWidth: 28, halign: "right" },
          4: { cellWidth: 26, halign: "right" },
          5: { cellWidth: 26, halign: "right" },
          6: { cellWidth: "auto", halign: "center" },
        },
      });
    }
  }

  // --- Signatures & Footer Stamp ---
  drawSignatureBlock(doc, y, margin, ["Class Teacher", "Parent / Guardian", "Principal / Head"]);
  stampFooters(doc, school.name, `Student 360° Progress Report · ${student.admissionNo}`);

  return doc;
}

export function downloadStudent360ReportPdf(
  profile: Student360Profile,
  options: Student360PdfOptions = {}
): void {
  const doc = buildStudent360PdfDoc(profile, options);
  const slug = `${profile.student.admissionNo}-${profile.student.fullName}`.replace(/\s+/g, "-");
  doc.save(safePdfFilename(`student-360-report-${slug}.pdf`));
}
