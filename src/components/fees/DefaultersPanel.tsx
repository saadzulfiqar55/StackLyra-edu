"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  FileDown,
  FileSpreadsheet,
  Layers,
  Phone,
  RefreshCw,
  Search,
  Users,
} from "lucide-react";
import {
  Button,
  Card,
  CompactSelect,
  EmptyState,
  FilterChip,
  PaginationBar,
  SegmentedButton,
  StatusChip,
  mapStatusToChipVariant,
} from "@/components/ui/m3";
import { formatPkr, fromMinorUnits } from "@/core/money";
import { downloadExcelWorkbook, type ExcelWorksheet } from "@/lib/excel-export";
import { schoolInfoFromBootstrap, withPdfModule } from "@/lib/pdf/school-info";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import type {
  DefaulterCategoryKey,
  DefaulterChallanRow,
  DefaultersReportPayload,
} from "@/modules/fees/defaulters.service";

type ViewMode = "CHALLAN" | "STUDENT";

interface StudentAggregateRow {
  studentId: string;
  studentName: string;
  admissionNo: string;
  classId: string;
  classSection: string;
  guardianName: string;
  guardianPhone: string;
  challanCount: number;
  months: string[];
  oldestDueDate: string;
  maxDaysOverdue: number;
  headDueMinor: number;
  totalBalanceMinor: number;
  latestChallanId: string;
}

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function fmtMonth(ym: string): string {
  const m = ym.match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym;
  const idx = Number(m[2]) - 1;
  return `${MONTH_SHORT[idx] ?? m[2]} ${m[1]}`;
}

function matchesCategory(
  row: DefaulterChallanRow,
  category: DefaulterCategoryKey
): boolean {
  switch (category) {
    case "OVERDUE":
      return row.isOverdue;
    case "UNPAID":
      return row.status === "UNPAID" && row.paidMinor === 0;
    case "PARTIAL":
      return row.status === "PARTIAL" || (row.paidMinor > 0 && row.balanceMinor > 0);
    case "CHRONIC":
      return row.studentOpenChallansCount >= 2;
    case "AGING_1_30":
      return row.daysOverdue >= 1 && row.daysOverdue <= 30;
    case "AGING_31_60":
      return row.daysOverdue >= 31 && row.daysOverdue <= 60;
    case "AGING_60_PLUS":
      return row.daysOverdue > 60;
    default:
      return true;
  }
}

function headDueForChallan(row: DefaulterChallanRow, headKey: string): number {
  if (headKey === "ALL") return row.balanceMinor;
  return row.lines
    .filter((l) => l.headKey === headKey)
    .reduce((sum, l) => sum + l.outstandingMinor, 0);
}

function aggregateByStudent(
  rows: DefaulterChallanRow[],
  headKey: string
): StudentAggregateRow[] {
  const byStudent = new Map<string, StudentAggregateRow>();
  for (const r of rows) {
    const headDue = headDueForChallan(r, headKey);
    const existing = byStudent.get(r.studentId);
    const classSection = [r.className, r.sectionName].filter(Boolean).join(" · ");
    if (!existing) {
      byStudent.set(r.studentId, {
        studentId: r.studentId,
        studentName: r.studentName,
        admissionNo: r.admissionNo,
        classId: r.classId,
        classSection,
        guardianName: r.guardianName,
        guardianPhone: r.guardianPhone,
        challanCount: 1,
        months: [r.billingMonth],
        oldestDueDate: r.dueDate,
        maxDaysOverdue: r.daysOverdue,
        headDueMinor: headDue,
        totalBalanceMinor: r.balanceMinor,
        latestChallanId: r.id,
      });
    } else {
      existing.challanCount += 1;
      if (!existing.months.includes(r.billingMonth)) {
        existing.months.push(r.billingMonth);
      }
      if (r.dueDate < existing.oldestDueDate) {
        existing.oldestDueDate = r.dueDate;
      }
      if (r.daysOverdue > existing.maxDaysOverdue) {
        existing.maxDaysOverdue = r.daysOverdue;
      }
      existing.headDueMinor += headDue;
      existing.totalBalanceMinor += r.balanceMinor;
    }
  }
  return Array.from(byStudent.values())
    .map((s) => ({ ...s, months: [...s.months].sort() }))
    .sort(
      (a, b) =>
        b.headDueMinor - a.headDueMinor ||
        b.maxDaysOverdue - a.maxDaysOverdue ||
        a.studentName.localeCompare(b.studentName)
    );
}

export default function DefaultersPanel({
  data,
  canCollectPayments,
  reloadNonce,
  onCollectChallan,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  canCollectPayments: boolean;
  reloadNonce: number;
  onCollectChallan: (challan: DefaulterChallanRow) => void;
  onNotify: (msg: string) => void;
}) {
  const [report, setReport] = useState<DefaultersReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Active report selectors
  const [selectedHeadKey, setSelectedHeadKey] = useState<string>("ALL");
  const [category, setCategory] = useState<DefaulterCategoryKey>("ALL");
  const [viewMode, setViewMode] = useState<ViewMode>("CHALLAN");
  const [classFilter, setClassFilter] = useState<string>("ALL");
  const [monthFilter, setMonthFilter] = useState<string>("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const schoolPdfInfo = useMemo(() => schoolInfoFromBootstrap(data), [data]);

  const loadReport = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/tenant/fees/defaulters", {
        cache: "no-store",
        signal,
      });
      const json = (await res.json().catch(() => ({}))) as DefaultersReportPayload & {
        error?: string;
      };
      if (!res.ok) {
        setError(json.error || `Failed to load defaulter reports (HTTP ${res.status}).`);
        return;
      }
      setReport(json);
    } catch (e) {
      if ((e as { name?: string })?.name === "AbortError") return;
      setError("Network error while loading defaulter reports.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    void loadReport(ctrl.signal);
    return () => ctrl.abort();
  }, [loadReport, reloadNonce]);

  useEffect(() => {
    setPage(1);
  }, [selectedHeadKey, category, viewMode, classFilter, monthFilter, search]);

  const selectedHead = useMemo(
    () =>
      selectedHeadKey === "ALL"
        ? null
        : report?.feeHeads.find((h) => h.key === selectedHeadKey) ?? null,
    [report, selectedHeadKey]
  );

  const selectedCategoryMeta = useMemo(
    () => report?.categories.find((c) => c.key === category) ?? null,
    [report, category]
  );

  // Filter rows by active fee head, category, class, month, and search.
  const filteredChallans = useMemo(() => {
    if (!report) return [];
    const q = search.trim().toLowerCase();
    return report.challans.filter((r) => {
      if (selectedHeadKey !== "ALL" && headDueForChallan(r, selectedHeadKey) <= 0) {
        return false;
      }
      if (!matchesCategory(r, category)) return false;
      if (classFilter !== "ALL" && r.classId !== classFilter) return false;
      if (monthFilter !== "ALL" && r.billingMonth !== monthFilter) return false;
      if (q) {
        const hay = `${r.studentName} ${r.admissionNo} ${r.challanNo} ${r.guardianName} ${r.guardianPhone} ${r.className} ${r.sectionName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [report, selectedHeadKey, category, classFilter, monthFilter, search]);

  const filteredStudents = useMemo(
    () => aggregateByStudent(filteredChallans, selectedHeadKey),
    [filteredChallans, selectedHeadKey]
  );

  const activeTotals = useMemo(() => {
    const headDueMinor = filteredChallans.reduce(
      (s, r) => s + headDueForChallan(r, selectedHeadKey),
      0
    );
    const totalBalanceMinor = filteredChallans.reduce((s, r) => s + r.balanceMinor, 0);
    return {
      studentCount: filteredStudents.length,
      challanCount: filteredChallans.length,
      headDueMinor,
      totalBalanceMinor,
    };
  }, [filteredChallans, filteredStudents, selectedHeadKey]);

  // Pagination slice
  const totalItems =
    viewMode === "STUDENT" ? filteredStudents.length : filteredChallans.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedChallans = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredChallans.slice(start, start + pageSize);
  }, [filteredChallans, safePage, pageSize]);
  const pagedStudents = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredStudents.slice(start, start + pageSize);
  }, [filteredStudents, safePage, pageSize]);

  // Build descriptive title & subtitle for any active report combination.
  const buildReportMeta = (headKeyOverride?: string) => {
    const hKey = headKeyOverride ?? selectedHeadKey;
    const hObj =
      hKey === "ALL" ? null : report?.feeHeads.find((h) => h.key === hKey) ?? null;
    const catLabel =
      category === "ALL" ? "" : selectedCategoryMeta?.label ?? category;

    let reportTitle = "Fee Defaulters Report";
    if (hObj && catLabel) {
      reportTitle = `${hObj.name} Defaulters · ${catLabel}`;
    } else if (hObj) {
      reportTitle = `${hObj.name} Defaulters Report`;
    } else if (catLabel) {
      reportTitle = `${catLabel} Report`;
    }

    const parts: string[] = [];
    if (classFilter !== "ALL") {
      const cls = data.classes.find((c) => c.id === classFilter);
      if (cls) parts.push(`Class: ${cls.name}`);
    } else {
      parts.push("All Classes");
    }
    if (monthFilter !== "ALL") parts.push(`Month: ${fmtMonth(monthFilter)}`);
    if (headKeyOverride === undefined && search.trim()) {
      parts.push(`Search: "${search.trim()}"`);
    }

    const slugBase = hObj
      ? `${hObj.name.replace(/[^a-z0-9]+/gi, "-")}-Defaulters`
      : catLabel
      ? `${catLabel.replace(/[^a-z0-9]+/gi, "-")}-Defaulters`
      : "Fee-Defaulters";

    return {
      reportTitle,
      filterSubtitle: parts.join("  |  "),
      selectedHeadName: hObj?.name ?? null,
      filenameSlug: slugBase,
    };
  };

  async function handleDownloadReportPdf(headKeyOverride?: string) {
    if (!report) return;
    const hKey = headKeyOverride ?? selectedHeadKey;
    const rows =
      headKeyOverride !== undefined
        ? report.challans.filter(
            (r) =>
              (hKey === "ALL" || headDueForChallan(r, hKey) > 0) &&
              matchesCategory(r, category) &&
              (classFilter === "ALL" || r.classId === classFilter) &&
              (monthFilter === "ALL" || r.billingMonth === monthFilter)
          )
        : filteredChallans;

    if (rows.length === 0) {
      onNotify("No defaulter records match this report.");
      return;
    }

    const meta = buildReportMeta(hKey);
    const effectiveView: ViewMode =
      headKeyOverride !== undefined
        ? category === "CHRONIC"
          ? "STUDENT"
          : "CHALLAN"
        : viewMode;

    const studentRows =
      effectiveView === "STUDENT" ? aggregateByStudent(rows, hKey) : [];

    const ok = await withPdfModule(
      (pdf) =>
        pdf.downloadCategorizedDefaultersPdf(schoolPdfInfo, {
          reportTitle: meta.reportTitle,
          filterSubtitle: meta.filterSubtitle,
          asOfDate: report.asOfDate,
          filenameSlug: meta.filenameSlug,
          selectedHeadName: meta.selectedHeadName,
          viewMode: effectiveView,
          challanRows: rows.map((r) => ({
            challanNo: r.challanNo,
            studentName: r.studentName,
            admissionNo: r.admissionNo,
            classSection: [r.className, r.sectionName].filter(Boolean).join(" · "),
            guardianName: r.guardianName,
            guardianPhone: r.guardianPhone,
            billingMonth: r.billingMonth,
            dueDate: r.dueDate,
            daysOverdue: r.daysOverdue,
            feeHeadsLabel: r.lines.map((l) => l.headName).join(", "),
            headDueMinor: headDueForChallan(r, hKey),
            netPayableMinor: r.netPayableMinor,
            paidMinor: r.paidMinor,
            balanceMinor: r.balanceMinor,
            status: r.status,
          })),
          studentRows: studentRows.map((s) => ({
            studentName: s.studentName,
            admissionNo: s.admissionNo,
            classSection: s.classSection,
            guardianName: s.guardianName,
            guardianPhone: s.guardianPhone,
            challanCount: s.challanCount,
            monthsLabel: s.months.map(fmtMonth).join(", "),
            oldestDueDate: s.oldestDueDate,
            maxDaysOverdue: s.maxDaysOverdue,
            headDueMinor: s.headDueMinor,
            totalBalanceMinor: s.totalBalanceMinor,
          })),
        }),
      onNotify
    );
    if (ok) {
      onNotify(`Downloaded ${meta.reportTitle} PDF.`);
    }
  }

  async function handleDownloadMasterSummaryPdf() {
    if (!report || report.challans.length === 0) {
      onNotify("No pending fee defaulters to summarize.");
      return;
    }

    const byClassMap = new Map<
      string,
      {
        className: string;
        students: Set<string>;
        challanCount: number;
        overdueMinor: number;
        outstandingMinor: number;
      }
    >();
    for (const r of report.challans) {
      const key = r.className || "Unassigned";
      const cur = byClassMap.get(key) ?? {
        className: key,
        students: new Set(),
        challanCount: 0,
        overdueMinor: 0,
        outstandingMinor: 0,
      };
      cur.students.add(r.studentId);
      cur.challanCount += 1;
      if (r.isOverdue) cur.overdueMinor += r.balanceMinor;
      cur.outstandingMinor += r.balanceMinor;
      byClassMap.set(key, cur);
    }

    const ok = await withPdfModule(
      (pdf) =>
        pdf.downloadDefaultersMasterSummaryPdf(schoolPdfInfo, {
          asOfDate: report.asOfDate,
          totalStudents: report.totals.studentCount,
          totalChallans: report.totals.challanCount,
          totalOutstandingMinor: report.totals.outstandingMinor,
          overdueOutstandingMinor: report.totals.overdueOutstandingMinor,
          byFeeHead: report.feeHeads.filter((h) => h.challanCount > 0),
          byCategory: report.categories,
          byClass: Array.from(byClassMap.values())
            .map((c) => ({
              className: c.className,
              studentCount: c.students.size,
              challanCount: c.challanCount,
              overdueMinor: c.overdueMinor,
              outstandingMinor: c.outstandingMinor,
            }))
            .sort((a, b) => b.outstandingMinor - a.outstandingMinor),
        }),
      onNotify
    );
    if (ok) onNotify("Downloaded Master Fee Defaulters Summary PDF.");
  }

  function handleExportAllKindsExcel() {
    if (!report || report.challans.length === 0) {
      onNotify("No pending fee defaulters to export.");
      return;
    }

    const sheets: ExcelWorksheet[] = [
      {
        name: "Summary by Kind",
        title: `${data.tenant.name} — Fee Defaulters Summary by Kind`,
        subtitle: `As of ${report.asOfDate} · Total Outstanding: ${formatPkr(report.totals.outstandingMinor)}`,
        headers: [
          "Fee Kind / Category",
          "Students",
          "Open Challans",
          "Billed (PKR)",
          "Outstanding (PKR)",
        ],
        rows: [
          ...report.feeHeads
            .filter((h) => h.challanCount > 0)
            .map((h) => [
              h.name,
              h.studentCount,
              h.challanCount,
              fromMinorUnits(h.billedMinor),
              fromMinorUnits(h.outstandingMinor),
            ]),
          ["", "", "", "", ""],
          ...report.categories.map((c) => [
            `[Category] ${c.label}`,
            c.studentCount,
            c.challanCount,
            "",
            fromMinorUnits(c.outstandingMinor),
          ]),
        ],
      },
    ];

    // Add a dedicated worksheet for each fee head that has pending defaulters.
    for (const h of report.feeHeads) {
      if (h.challanCount === 0) continue;
      const matched = report.challans.filter(
        (r) => headDueForChallan(r, h.key) > 0
      );
      sheets.push({
        name: h.name.slice(0, 31),
        title: `${h.name} Defaulters Report`,
        subtitle: `As of ${report.asOfDate} · ${h.studentCount} student(s) · ${formatPkr(h.outstandingMinor)}`,
        headers: [
          "Challan #",
          "Student",
          "Admission #",
          "Class",
          "Section",
          "Guardian",
          "Phone",
          "Month",
          "Due Date",
          "Days Overdue",
          `${h.name} Due (PKR)`,
          "Total Challan Balance (PKR)",
          "Status",
        ],
        rows: matched.map((r) => [
          r.challanNo,
          r.studentName,
          r.admissionNo,
          r.className,
          r.sectionName,
          r.guardianName,
          r.guardianPhone,
          r.billingMonth,
          r.dueDate,
          r.daysOverdue,
          fromMinorUnits(headDueForChallan(r, h.key)),
          fromMinorUnits(r.balanceMinor),
          r.status,
        ]),
      });
    }

    // Add a dedicated Multi-Month Chronic Defaulters worksheet if any exist.
    const chronicChallans = report.challans.filter(
      (r) => r.studentOpenChallansCount >= 2
    );
    if (chronicChallans.length > 0) {
      const chronicStudents = aggregateByStudent(chronicChallans, "ALL");
      sheets.push({
        name: "Chronic 2+ Months",
        title: "Multi-Month Chronic Fee Defaulters (2+ Open Challans)",
        subtitle: `As of ${report.asOfDate} · ${chronicStudents.length} student(s)`,
        headers: [
          "Student",
          "Admission #",
          "Class · Section",
          "Guardian",
          "Phone",
          "Open Challans",
          "Months Owed",
          "Oldest Due Date",
          "Max Days Overdue",
          "Total Arrears (PKR)",
        ],
        rows: chronicStudents.map((s) => [
          s.studentName,
          s.admissionNo,
          s.classSection,
          s.guardianName,
          s.guardianPhone,
          s.challanCount,
          s.months.map(fmtMonth).join(", "),
          s.oldestDueDate,
          s.maxDaysOverdue,
          fromMinorUnits(s.totalBalanceMinor),
        ]),
      });
    }

    downloadExcelWorkbook(
      `Fee-Defaulters-By-Kind-${report.asOfDate}`,
      sheets
    );
    onNotify(`Exported multi-sheet Excel workbook (${sheets.length} sheets).`);
  }

  if (loading && !report) {
    return (
      <Card className="p-8 text-center text-sm text-md-on-surface-variant">
        Loading categorized fee defaulter reports…
      </Card>
    );
  }

  if (error && !report) {
    return (
      <Card className="p-6 space-y-3">
        <p className="text-sm text-md-error font-medium" role="alert">
          {error}
        </p>
        <Button variant="tonal" size="sm" onClick={() => void loadReport()}>
          Retry
        </Button>
      </Card>
    );
  }

  if (!report || report.challans.length === 0) {
    return (
      <Card>
        <EmptyState
          title="Zero pending fee defaulters"
          subtitle="All issued fee challans across every fee head have been settled."
        />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Section 1: Fee-Kind Defaulter Report Selector Cards */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-semibold">
              Defaulter Reports by Fee Kind
            </h3>
            <p className="text-xs text-md-on-surface-variant mt-0.5">
              Select any fee head below for a dedicated defaulter list and PDF, or export all kinds at once · As of{" "}
              <span className="font-mono">{report.asOfDate}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="outlined"
              size="sm"
              icon={<Layers className="w-4 h-4" />}
              onClick={handleDownloadMasterSummaryPdf}
            >
              Master Summary PDF
            </Button>
            <Button
              variant="outlined"
              size="sm"
              icon={<FileSpreadsheet className="w-4 h-4" />}
              onClick={handleExportAllKindsExcel}
            >
              Export Excel (All Kinds)
            </Button>
            <Button
              variant="icon"
              size="sm"
              aria-label="Refresh defaulter reports"
              onClick={() => void loadReport()}
              disabled={loading}
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>

        {/* Clickable Fee-Kind Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {/* Consolidated All-Kinds Card */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => setSelectedHeadKey("ALL")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setSelectedHeadKey("ALL");
              }
            }}
            className={`rounded-2xl p-3.5 text-left transition-all cursor-pointer border ${
              selectedHeadKey === "ALL"
                ? "bg-md-primary-container/60 border-md-primary shadow-xs"
                : "bg-md-surface-container-low border-md-outline-variant/60 hover:bg-md-surface-container-high"
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-md-on-surface truncate">
                  All Fee Kinds (Consolidated)
                </div>
                <div className="font-mono text-base font-bold text-md-error mt-1 tabular-nums">
                  {formatPkr(report.totals.outstandingMinor)}
                </div>
              </div>
              <button
                type="button"
                title="Download Consolidated Defaulters PDF"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleDownloadReportPdf("ALL");
                }}
                className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-md-on-surface-variant hover:bg-md-surface-container-lowest hover:text-md-primary"
              >
                <FileDown className="w-4 h-4" />
              </button>
            </div>
            <div className="mt-2 flex items-center gap-2 text-[11px] text-md-on-surface-variant">
              <span className="font-mono">{report.totals.studentCount} students</span>
              <span>·</span>
              <span className="font-mono">{report.totals.challanCount} challans</span>
            </div>
          </div>

          {/* Individual Fee-Head Cards (Tuition, Admission, Registration, Annual Dues, AC Charges, Security, Late Fine, etc.) */}
          {report.feeHeads.map((h) => {
            const active = selectedHeadKey === h.key;
            const hasDefaulters = h.challanCount > 0;
            return (
              <div
                key={h.key}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedHeadKey(h.key)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedHeadKey(h.key);
                  }
                }}
                className={`rounded-2xl p-3.5 text-left transition-all cursor-pointer border ${
                  active
                    ? "bg-md-primary-container/60 border-md-primary shadow-xs"
                    : "bg-md-surface-container-low border-md-outline-variant/60 hover:bg-md-surface-container-high"
                } ${!hasDefaulters && !active ? "opacity-65" : ""}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-md-on-surface truncate">
                      {h.name}
                    </div>
                    <div
                      className={`font-mono text-base font-bold mt-1 tabular-nums ${
                        hasDefaulters ? "text-md-primary" : "text-md-on-surface-variant"
                      }`}
                    >
                      {formatPkr(h.outstandingMinor)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!hasDefaulters}
                    title={
                      hasDefaulters
                        ? `Download ${h.name} Defaulters PDF`
                        : `No ${h.name} defaulters`
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDownloadReportPdf(h.key);
                    }}
                    className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-md-on-surface-variant hover:bg-md-surface-container-lowest hover:text-md-primary disabled:opacity-30 disabled:pointer-events-none"
                  >
                    <FileDown className="w-4 h-4" />
                  </button>
                </div>
                <div className="mt-2 flex items-center gap-2 text-[11px] text-md-on-surface-variant">
                  <span className="font-mono">{h.studentCount} students</span>
                  <span>·</span>
                  <span className="font-mono">{h.challanCount} challans</span>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Section 2: Active Defaulter Report Table + Category / Class / Month Filters */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-semibold truncate">
              {buildReportMeta().reportTitle}
            </h3>
            <p className="text-xs text-md-on-surface-variant mt-0.5">
              {activeTotals.studentCount} student(s) · {activeTotals.challanCount} challan(s) ·{" "}
              {selectedHead ? (
                <>
                  {selectedHead.name} Due:{" "}
                  <strong className="font-mono text-md-primary">
                    {formatPkr(activeTotals.headDueMinor)}
                  </strong>{" "}
                  · Challan Total:{" "}
                  <strong className="font-mono text-md-error">
                    {formatPkr(activeTotals.totalBalanceMinor)}
                  </strong>
                </>
              ) : (
                <>
                  Total Outstanding:{" "}
                  <strong className="font-mono text-md-error">
                    {formatPkr(activeTotals.totalBalanceMinor)}
                  </strong>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <SegmentedButton<ViewMode>
              value={viewMode}
              onChange={setViewMode}
              options={[
                { value: "CHALLAN", label: "By Challan" },
                { value: "STUDENT", label: "By Student", icon: <Users className="w-3.5 h-3.5" /> },
              ]}
            />
            <Button
              variant="filled"
              size="sm"
              icon={<FileDown className="w-4 h-4" />}
              disabled={filteredChallans.length === 0}
              onClick={() => void handleDownloadReportPdf()}
            >
              Download Report PDF
            </Button>
          </div>
        </div>

        {/* Status & Aging Category Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto py-1.5 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {report.categories.map((cat) => (
            <FilterChip
              key={cat.key}
              label={cat.label}
              count={cat.challanCount}
              selected={category === cat.key}
              onClick={() => {
                setCategory(cat.key);
                if (cat.key === "CHRONIC") setViewMode("STUDENT");
              }}
            />
          ))}
        </div>

        {/* Class, Month & Search Toolbar */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-md-on-surface-variant" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student, admission #, guardian, phone, challan #…"
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-md-outline-variant bg-md-surface-container-lowest text-sm text-md-on-surface placeholder:text-md-on-surface-variant focus:outline-none focus:border-md-primary"
            />
          </div>
          <div className="w-44 shrink-0">
            <CompactSelect
              ariaLabel="Filter by class"
              value={classFilter}
              onChange={setClassFilter}
              options={[
                { value: "ALL", label: "All Classes" },
                ...data.classes.map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
          </div>
          <div className="w-40 shrink-0">
            <CompactSelect
              ariaLabel="Filter by billing month"
              value={monthFilter}
              onChange={setMonthFilter}
              options={[
                { value: "ALL", label: "All Months" },
                ...report.billingMonths.map((m) => ({ value: m, label: fmtMonth(m) })),
              ]}
            />
          </div>
        </div>

        {report.truncated && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-md-warning-container text-md-on-warning-container text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Showing the oldest 5,000 open challans. Narrow by class or billing month for focused printouts.
            </span>
          </div>
        )}

        {/* Table Body */}
        {totalItems === 0 ? (
          <EmptyState
            title="No defaulters in this report"
            subtitle="Try selecting another fee kind, default category, class, or month."
          />
        ) : viewMode === "STUDENT" ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm md-table">
              <thead>
                <tr className="border-b border-md-divider text-xs text-md-on-surface-variant">
                  <th className="py-2.5 px-3 whitespace-nowrap">Student</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Class</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Guardian &amp; Contact</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Challans &amp; Months</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Oldest Due</th>
                  {selectedHead && (
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      {selectedHead.name} Due
                    </th>
                  )}
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">
                    Total Arrears
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-md-divider/60">
                {pagedStudents.map((s) => (
                  <tr key={s.studentId}>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="font-semibold text-md-on-surface">
                        {s.studentName}
                      </div>
                      <div className="font-mono text-[11px] text-md-on-surface-variant">
                        {s.admissionNo}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-xs whitespace-nowrap">
                      {s.classSection || "—"}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="text-xs font-medium text-md-on-surface">
                        {s.guardianName || "—"}
                      </div>
                      {s.guardianPhone ? (
                        <a
                          href={`tel:${s.guardianPhone}`}
                          className="inline-flex items-center gap-1 font-mono text-[11px] text-md-primary hover:underline"
                        >
                          <Phone className="w-3 h-3 shrink-0" />
                          <span>{s.guardianPhone}</span>
                        </a>
                      ) : (
                        <span className="text-[11px] text-md-on-surface-variant">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-xs whitespace-nowrap">
                      <div className="font-semibold">
                        {s.challanCount} open challan{s.challanCount > 1 ? "s" : ""}
                      </div>
                      <div className="text-[11px] text-md-on-surface-variant">
                        {s.months.map(fmtMonth).join(", ")}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="font-mono text-xs">{s.oldestDueDate}</div>
                      {s.maxDaysOverdue > 0 ? (
                        <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-md-error-container text-md-on-error-container">
                          {s.maxDaysOverdue}d overdue
                        </span>
                      ) : (
                        <span className="text-[11px] text-md-on-surface-variant">
                          Not yet due
                        </span>
                      )}
                    </td>
                    {selectedHead && (
                      <td className="py-2.5 px-3 font-mono text-xs font-bold text-right text-md-primary whitespace-nowrap">
                        {formatPkr(s.headDueMinor)}
                      </td>
                    )}
                    <td className="py-2.5 px-3 font-mono text-xs font-bold text-right text-md-error whitespace-nowrap">
                      {formatPkr(s.totalBalanceMinor)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm md-table">
              <thead>
                <tr className="border-b border-md-divider text-xs text-md-on-surface-variant">
                  <th className="py-2.5 px-3 whitespace-nowrap">Challan #</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Student</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Guardian &amp; Contact</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Fee Breakdown</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Due Date</th>
                  {selectedHead && (
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      {selectedHead.name} Due
                    </th>
                  )}
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Balance</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                  {canCollectPayments && (
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Action</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-md-divider/60">
                {pagedChallans.map((c) => {
                  const headDue = headDueForChallan(c, selectedHeadKey);
                  return (
                    <tr key={c.id}>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-md-primary">
                          {c.challanNo}
                        </div>
                        <div className="font-mono text-[11px] text-md-on-surface-variant">
                          {fmtMonth(c.billingMonth)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-semibold text-md-on-surface">
                          {c.studentName}
                        </div>
                        <div className="text-[11px] text-md-on-surface-variant">
                          {[c.className, c.sectionName].filter(Boolean).join(" · ")} ·{" "}
                          <span className="font-mono">{c.admissionNo}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="text-xs font-medium text-md-on-surface">
                          {c.guardianName || "—"}
                        </div>
                        {c.guardianPhone ? (
                          <a
                            href={`tel:${c.guardianPhone}`}
                            className="inline-flex items-center gap-1 font-mono text-[11px] text-md-primary hover:underline"
                          >
                            <Phone className="w-3 h-3 shrink-0" />
                            <span>{c.guardianPhone}</span>
                          </a>
                        ) : (
                          <span className="text-[11px] text-md-on-surface-variant">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex flex-wrap gap-1 max-w-[260px]">
                          {c.lines.map((l, idx) => (
                            <span
                              key={`${c.id}-${l.headKey}-${idx}`}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] whitespace-nowrap ${
                                selectedHeadKey !== "ALL" && l.headKey === selectedHeadKey
                                  ? "bg-md-primary-container text-md-on-primary-container font-semibold"
                                  : "bg-md-surface-container-low text-md-on-surface-variant"
                              }`}
                            >
                              <span>{l.headName}:</span>
                              <span className="font-mono">
                                {formatPkr(l.outstandingMinor)}
                              </span>
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-mono text-xs">{c.dueDate}</div>
                        {c.daysOverdue > 0 ? (
                          <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-md-error-container text-md-on-error-container">
                            {c.daysOverdue}d overdue
                          </span>
                        ) : (
                          <span className="text-[11px] text-md-on-surface-variant">
                            Current
                          </span>
                        )}
                      </td>
                      {selectedHead && (
                        <td className="py-2.5 px-3 font-mono text-xs font-bold text-right text-md-primary whitespace-nowrap">
                          {formatPkr(headDue)}
                        </td>
                      )}
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="font-mono text-xs font-bold text-md-error">
                          {formatPkr(c.balanceMinor)}
                        </div>
                        {c.paidMinor > 0 && (
                          <div className="font-mono text-[10px] text-md-on-surface-variant">
                            Paid {formatPkr(c.paidMinor)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <StatusChip
                          label={c.status}
                          variant={mapStatusToChipVariant(c.status)}
                        />
                      </td>
                      {canCollectPayments && (
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <Button
                            variant="tonal"
                            size="sm"
                            icon={<Banknote className="w-3.5 h-3.5" />}
                            onClick={() => onCollectChallan(c)}
                          >
                            Collect
                          </Button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {totalItems > 0 && (
          <PaginationBar
            page={safePage}
            pageSize={pageSize}
            total={totalItems}
            onPageChange={setPage}
            onPageSizeChange={(next) => {
              setPageSize(next);
              setPage(1);
            }}
            itemLabel={viewMode === "STUDENT" ? "students" : "challans"}
          />
        )}
      </Card>
    </div>
  );
}
