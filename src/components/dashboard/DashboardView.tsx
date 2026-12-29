"use client";

import React, { useMemo, useState } from "react";
import { hasTenantPermission, type EduPermission } from "@/core/auth/permissions";
import { formatStudentName } from "@/lib/student-name";
import {
  AlertCircle,
  CalendarClock,
  ClipboardCheck,
  FileCheck2,
  GraduationCap,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import {
  Button,
  Card,
  EmptyState,
  PageHeader,
  ProgressBar,
  SegmentedButton,
  StatCard,
  StatusChip,
  mapStatusToChipVariant,
} from "@/components/ui/m3";
import { formatPkr } from "@/core/money";
import type { WorkspaceBootstrapData, WorkspaceTab } from "@/lib/workspace-types";

export default function DashboardView({
  data,
  onNavigate,
}: {
  data: WorkspaceBootstrapData;
  onNavigate: (tab: WorkspaceTab) => void;
}) {
  const [range, setRange] = useState<"today" | "week" | "month" | "quarter">(
    "month"
  );
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);

  const activeStudents = useMemo(
    () => data.students.filter((s) => s.status === "ACTIVE"),
    [data.students]
  );
  const maxStudents = data.entitlements.maxStudents;

  const activeChallans = useMemo(
    () => data.fees.challans.filter((c) => c.status !== "VOID"),
    [data.fees.challans]
  );
  const openChallans = useMemo(
    () =>
      activeChallans.filter(
        (c) => c.status === "UNPAID" || c.status === "PARTIAL"
      ),
    [activeChallans]
  );

  const activePayments = useMemo(
    () => data.fees.payments.filter((p) => !p.isReversed),
    [data.fees.payments]
  );

  const { displayedCollectedMinor, rangeReceiptCount, rangeCaption } = useMemo(() => {
    const nowDate = new Date();
    const start = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
    let caption = "Collected this month";
    if (range === "today") {
      caption = "Collected today";
    } else if (range === "week") {
      start.setDate(start.getDate() - 6);
      caption = "Collected in last 7 days";
    } else if (range === "month") {
      start.setDate(1);
      caption = "Collected this month";
    } else if (range === "quarter") {
      const qStartMonth = Math.floor(nowDate.getMonth() / 3) * 3;
      start.setMonth(qStartMonth, 1);
      caption = "Collected this quarter";
    }
    const startMs = start.getTime();
    let total = 0;
    let count = 0;
    for (const pay of activePayments) {
      const t = new Date(pay.collectedAt).getTime();
      if (!Number.isNaN(t) && t >= startMs) {
        total += pay.amountMinor;
        count += 1;
      }
    }
    return {
      displayedCollectedMinor: total,
      rangeReceiptCount: count,
      rangeCaption: caption,
    };
  }, [activePayments, range]);

  const totalReceivableMinor = useMemo(
    () => activeChallans.reduce((acc, c) => acc + c.balanceMinor, 0),
    [activeChallans]
  );

  const todayPresent = data.attendanceToday.records.filter(
    (r) => r.status === "PRESENT" || r.status === "LATE"
  ).length;
  const todayMarked = data.attendanceToday.records.length;

  const now = new Date();
  const activeYear = now.getFullYear();
  const currentMonthIdx = now.getMonth();
  const currentMonthShort = now.toLocaleDateString("en-US", { month: "short" });
  const currentPeriodLabel = now.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  // 12-Month Fee Collection Bar Chart (Matches StackLyra ERP DashboardView)
  const monthlyRevenue = useMemo(() => {
    const monthNames = [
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
    const buckets = new Array<number>(12).fill(0);

    for (const pay of activePayments) {
      const d = new Date(pay.collectedAt);
      if (!Number.isNaN(d.getTime()) && d.getFullYear() === activeYear) {
        buckets[d.getMonth()] += pay.amountMinor;
      }
    }
    // Also reflect billed challan amounts if no payments collected yet so chart responds immediately to challan billing
    if (activePayments.length === 0) {
      for (const ch of activeChallans) {
        const [y, m] = ch.billingMonth.split("-").map(Number);
        if (y === activeYear && m >= 1 && m <= 12) {
          buckets[m - 1] += ch.netPayableMinor;
        }
      }
    }

    return monthNames.map((month, idx) => ({
      month,
      revenueMinor: buckets[idx],
      isCurrent: idx === currentMonthIdx,
    }));
  }, [activePayments, activeChallans, activeYear, currentMonthIdx]);

  const maxBarMinor = Math.max(
    1,
    ...monthlyRevenue.map((m) => m.revenueMinor)
  );
  const maxBarPkr = maxBarMinor / 100;
  const formatAxisTick = (pkr: number) => {
    if (pkr <= 0) return "0";
    if (pkr >= 1_000_000) return `${(pkr / 1_000_000).toFixed(1)}M`;
    if (pkr >= 1_000) return `${Math.round(pkr / 1_000)}k`;
    return `${Math.round(pkr)}`;
  };

  // Actionable "Waiting for you" items (Matches StackLyra ERP right column)
  const waitingTasks = useMemo(() => {
    const items: Array<{
      id: string;
      icon: "CLIPBOARD" | "ALERT" | "CALENDAR" | "FILE";
      title: string;
      subtitle: string;
      amountLabel?: string;
      primaryLabel: string;
      primaryTab: WorkspaceTab;
      secondaryLabel?: string;
      secondaryTab?: WorkspaceTab;
    }> = [];

    if (data.classes.length === 0) {
      items.push({
        id: "setup-classes",
        icon: "CLIPBOARD",
        title: "Import or create your academic classes",
        subtitle: "Use 1-click Playgroup → Grade 10 CSV preset or add manually",
        primaryLabel: "Bulk Import",
        primaryTab: "students",
      });
    }
    if (data.students.length === 0) {
      items.push({
        id: "setup-students",
        icon: "FILE",
        title: "Bulk import or admit your students",
        subtitle: "Paste directly from Excel/Google Sheets or upload CSV",
        primaryLabel: "Import Students",
        primaryTab: "students",
      });
    }
    if (data.users.length <= 1) {
      items.push({
        id: "setup-faculty",
        icon: "CLIPBOARD",
        title: "Onboard HR manager & teaching faculty",
        subtitle: "Add an HR manager login or onboard teachers and staff in Staff & HR",
        primaryLabel: "Open Staff & HR",
        primaryTab: "staff",
      });
    }
    if (openChallans.length > 0) {
      items.push({
        id: "open-challans",
        icon: "ALERT",
        title: `${openChallans.length} open fee challan${
          openChallans.length === 1 ? "" : "s"
        } awaiting collection`,
        subtitle: "Collect partial or full fee receipts at the Counter POS",
        amountLabel: `${formatPkr(totalReceivableMinor)} receivable`,
        primaryLabel: "Collect Fees",
        primaryTab: "fees",
      });
    }
    if (
      data.sections.length > 0 &&
      data.attendanceToday.sessions.length < data.sections.length
    ) {
      const remaining =
        data.sections.length - data.attendanceToday.sessions.length;
      items.push({
        id: "daily-attendance",
        icon: "CALENDAR",
        title: `Today's roll call pending for ${remaining} section${
          remaining === 1 ? "" : "s"
        }`,
        subtitle: `Date: ${data.attendanceToday.date} · crash-safe offline outbox`,
        primaryLabel: "Mark Roll Call",
        primaryTab: "attendance",
      });
    }

    // Only suggest work the signed-in role is allowed to do.
    const TASK_PERMISSION: Record<string, EduPermission> = {
      "setup-classes": "sis:academics:manage",
      "setup-students": "sis:students:write",
      "setup-faculty": "users:manage",
      "open-challans": "fees:payment:collect",
      "daily-attendance": "attendance:mark",
    };
    return items.filter((item) => {
      const needed = TASK_PERMISSION[item.id];
      return !needed || hasTenantPermission(data.actor.role, needed);
    });
  }, [
    data.actor.role,
    data.classes.length,
    data.students.length,
    data.users.length,
    data.sections.length,
    data.attendanceToday,
    openChallans.length,
    totalReceivableMinor,
  ]);

  const studentById = useMemo(
    () => new Map(data.students.map((s) => [s.id, s])),
    [data.students]
  );

  // Class enrollment vs capacity monitor (Matches StackLyra ERP "Stock levels" card)
  const classCapacityMonitors = useMemo(() => {
    return data.classes.map((cls) => {
      const clsSections = data.sections.filter((s) => s.classId === cls.id);
      const capacity =
        clsSections.reduce((sum, s) => sum + (s.capacity || 40), 0) || 40;
      const enrolled = activeStudents.filter((s) => s.classId === cls.id).length;
      return {
        id: cls.id,
        name: cls.name,
        enrolled,
        capacity,
      };
    });
  }, [data.classes, data.sections, activeStudents]);

  // Fee figures are only meaningful (and only loaded) for roles with fee access.
  const canViewFees = hasTenantPermission(data.actor.role, "fees:challan:view");

  return (
    <div className="space-y-5">
      {/* 1. PageHeader with Right-Aligned SegmentedButton (Exact StackLyra ERP parity) */}
      <PageHeader
        title="Dashboard"
        subtitle={`${data.tenant.name} overview · ${currentPeriodLabel}`}
        actions={
          <SegmentedButton
            value={range}
            onChange={(next) => setRange(next)}
            options={[
              { value: "today", label: "Today" },
              { value: "week", label: "Week" },
              { value: "month", label: "Month" },
              { value: "quarter", label: "Quarter" },
            ]}
          />
        }
      />

      {/* 2. KPI Row — 4 Material 3 StatCards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        {canViewFees && (
        <StatCard
          label="Fee revenue (live ledger)"
          value={formatPkr(displayedCollectedMinor)}
          icon={<TrendingUp className="w-5 h-5" strokeWidth={1.8} />}
          chipLabel={`${rangeReceiptCount} receipt${rangeReceiptCount === 1 ? "" : "s"}`}
          chipVariant="primary"
          caption={rangeCaption}
        />
        )}
        <StatCard
          label="Active students & classes"
          value={`${activeStudents.length}`}
          icon={<GraduationCap className="w-5 h-5" strokeWidth={1.8} />}
          chipLabel={
            maxStudents
              ? `${activeStudents.length} / ${maxStudents} quota`
              : `${data.entitlements.planName} · Unlimited`
          }
          chipVariant="primary"
          caption={`${data.classes.length} classes · ${data.sections.length} sections`}
        />
        {canViewFees && (
        <StatCard
          label="Receivables outstanding"
          value={formatPkr(totalReceivableMinor)}
          icon={<Wallet className="w-5 h-5" strokeWidth={1.8} />}
          chipLabel={`${openChallans.length} open`}
          chipVariant={openChallans.length > 0 ? "error" : "success"}
          caption="across unpaid & partial challans"
        />
        )}
        <StatCard
          label="Faculty & today's roll call"
          value={`${data.users.length}`}
          icon={<Users className="w-5 h-5" strokeWidth={1.8} />}
          chipLabel={
            todayMarked > 0
              ? `${todayPresent}/${todayMarked} present`
              : "Roll call pending"
          }
          chipVariant={todayMarked > 0 ? "success" : "warning"}
          caption="teachers, staff & attendance"
        />
      </div>

      {/* 3. Row 1 (2:1 split): 12-Month Fee Revenue Bar Chart + "Waiting for you" Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left 8 Cols (2/3): 12-Month Revenue Bar Chart */}
        {canViewFees && (
        <Card className="lg:col-span-8 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div>
              <h2 className="font-display text-[22px] leading-[28px] font-bold text-md-on-surface">
                Fee Revenue &amp; Billing
              </h2>
              <p className="text-xs text-md-on-surface-variant mt-0.5">
                12-month fiscal performance (PKR, integer minor-unit ledger)
              </p>
            </div>

            <div className="flex items-center gap-4 text-xs text-md-on-surface-variant">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-md-primary-container inline-block shrink-0" />
                <span>Previous months</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-md-primary-strong inline-block shrink-0" />
                <span>Current month ({currentMonthShort})</span>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto -mx-1 px-1">
            <div className="min-w-[440px]">
              <div className="flex gap-4 items-end h-72 pt-11 pb-2">
                {/* Y-Axis Labels */}
                <div className="flex flex-col justify-between h-full text-xs font-mono text-md-on-surface-variant tabular-nums pr-2 select-none shrink-0">
                  <span>{maxBarMinor > 1 ? formatAxisTick(maxBarPkr) : "—"}</span>
                  <span>
                    {maxBarMinor > 1 ? formatAxisTick(maxBarPkr * 0.75) : "—"}
                  </span>
                  <span>
                    {maxBarMinor > 1 ? formatAxisTick(maxBarPkr * 0.5) : "—"}
                  </span>
                  <span>
                    {maxBarMinor > 1 ? formatAxisTick(maxBarPkr * 0.25) : "—"}
                  </span>
                  <span>0</span>
                </div>

                {/* 12 Bars */}
                <div className="flex-1 grid grid-cols-12 gap-2 sm:gap-3 items-end h-full border-b border-l border-md-divider pl-2 pb-1">
                  {monthlyRevenue.map((point, idx) => {
                    const heightPct =
                      point.revenueMinor > 0
                        ? Math.max(
                            4,
                            Math.round((point.revenueMinor / maxBarMinor) * 100)
                          )
                        : 0;
                    const isHovered = hoveredMonth === point.month;
                    const tooltipAlign =
                      idx === 0
                        ? "left-0"
                        : idx === monthlyRevenue.length - 1
                        ? "right-0"
                        : "left-1/2 -translate-x-1/2";

                    return (
                      <div
                        key={point.month}
                        onMouseEnter={() => setHoveredMonth(point.month)}
                        onMouseLeave={() => setHoveredMonth(null)}
                        className="relative flex flex-col items-center justify-end h-full group"
                      >
                        {isHovered && (
                          <div
                            className={`absolute -top-9 ${tooltipAlign} z-20 pointer-events-none px-2.5 py-1 rounded-lg bg-md-on-surface text-md-surface text-[11px] font-mono whitespace-nowrap shadow-sm`}
                          >
                            {point.month}: {formatPkr(point.revenueMinor)}
                          </div>
                        )}

                        <div
                          style={{ height: `${heightPct}%` }}
                          className={`w-full max-w-[36px] rounded-t-xl transition-all duration-300 ${
                            point.isCurrent
                              ? "bg-md-primary shadow-[0_2px_6px_rgba(255,91,31,0.26)]"
                              : "bg-md-primary-container group-hover:bg-md-primary"
                          }`}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Month X-Axis Labels */}
              <div className="flex gap-4 pl-10 pt-2">
                <div className="flex-1 grid grid-cols-12 gap-2 sm:gap-3 text-center text-xs text-md-on-surface-variant font-medium">
                  {monthlyRevenue.map((point) => (
                    <span
                      key={point.month}
                      className={
                        point.isCurrent
                          ? "font-semibold text-md-primary-strong"
                          : ""
                      }
                    >
                      {point.month}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </Card>
        )}

        {/* Right 4 Cols (1/3): "Waiting for you" Actionable Card */}
        <Card className={`${canViewFees ? "lg:col-span-4" : "lg:col-span-12"} flex flex-col justify-between`}>
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-[22px] leading-[28px] font-bold text-md-on-surface">
                Waiting for you
              </h2>
              <StatusChip
                label={`${waitingTasks.length} pending`}
                variant={waitingTasks.length > 0 ? "primary" : "success"}
              />
            </div>

            {waitingTasks.length === 0 ? (
              <EmptyState
                title="All caught up!"
                subtitle="No pending approvals, fee defaulters, or unmarked attendance waiting for you."
              />
            ) : (
              <div className="divide-y divide-md-divider">
                {waitingTasks.map((task) => {
                  const TaskIcon =
                    task.icon === "CLIPBOARD"
                      ? ClipboardCheck
                      : task.icon === "ALERT"
                      ? AlertCircle
                      : task.icon === "CALENDAR"
                      ? CalendarClock
                      : FileCheck2;

                  return (
                    <div
                      key={task.id}
                      className="py-3.5 first:pt-0 last:pb-0 space-y-2.5"
                    >
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-full bg-md-secondary-container text-md-on-secondary-container flex items-center justify-center shrink-0">
                          <TaskIcon className="w-5 h-5" strokeWidth={1.8} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-md-on-surface leading-snug">
                            {task.title}
                          </div>
                          <div className="text-xs text-md-on-surface-variant mt-0.5">
                            {task.subtitle}
                          </div>
                          {task.amountLabel && (
                            <div className="text-xs font-mono font-medium text-md-primary mt-1">
                              {task.amountLabel}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center flex-wrap gap-2 pl-0 sm:pl-13">
                        <Button
                          variant="filled"
                          size="sm"
                          onClick={() => onNavigate(task.primaryTab)}
                        >
                          {task.primaryLabel}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* 4. Row 2 (2:1 split): Recent Fee Challans & Receipts Table + Class Enrollment Capacity Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left 8 Cols (2/3): Recent Fee Challans Table */}
        {canViewFees && (
        <Card className="lg:col-span-8">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-[22px] leading-[28px] font-bold text-md-on-surface">
                Recent fee challans
              </h2>
              <p className="text-xs text-md-on-surface-variant mt-0.5">
                Latest student fee challans synchronized with double-entry ledger
              </p>
            </div>
            <Button variant="text" onClick={() => onNavigate("fees")}>
              View all
            </Button>
          </div>

          {data.fees.challans.length === 0 ? (
            <EmptyState
              title="No fee challans yet"
              subtitle="Issued monthly fee challans and Counter POS receipts will appear here automatically."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm md-table">
                <thead>
                  <tr className="border-b border-md-divider text-xs font-medium text-md-on-surface-variant">
                    <th className="py-2.5 px-3 whitespace-nowrap">Challan</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Student</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Month</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Net Payable</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-md-divider/60">
                  {data.fees.challans.slice(0, 6).map((ch) => {
                    const stu = studentById.get(ch.studentId);
                    return (
                      <tr
                        key={ch.id}
                        onClick={() => onNavigate("fees")}
                        className="cursor-pointer"
                      >
                        <td className="py-3 px-3 font-mono text-xs font-medium text-md-primary whitespace-nowrap">
                          {ch.challanNo}
                        </td>
                        <td className="py-3 px-3 font-medium text-md-on-surface whitespace-nowrap">
                          {stu
                            ? formatStudentName(stu.firstName, stu.lastName)
                            : "Student"}
                        </td>
                        <td className="py-3 px-3 text-md-on-surface-variant text-xs font-mono whitespace-nowrap">
                          {ch.billingMonth}
                        </td>
                        <td className="py-3 px-3 font-mono text-xs font-medium tabular-nums text-md-on-surface whitespace-nowrap">
                          {formatPkr(ch.netPayableMinor)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <StatusChip
                            label={ch.status}
                            variant={mapStatusToChipVariant(ch.status)}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        )}

        {/* Right 4 Cols (1/3): Class Enrollment & Plan Capacity Card */}
        <Card className={`${canViewFees ? "lg:col-span-4" : "lg:col-span-12"} space-y-4`}>
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-[22px] leading-[28px] font-bold text-md-on-surface">
                Class capacity
              </h2>
              <p className="text-xs text-md-on-surface-variant mt-0.5">
                Enrolled students vs section seats &amp; plan quota
              </p>
            </div>
            <Button
              variant="text"
              size="sm"
              onClick={() => onNavigate("students")}
            >
              Classes
            </Button>
          </div>

          {maxStudents && (
            <div className="p-3 rounded-xl bg-md-surface-container-low space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-md-on-surface">
                  {data.entitlements.planName} Plan Quota
                </span>
                <span className="font-mono tabular-nums text-md-on-surface-variant">
                  {activeStudents.length} / {maxStudents} seats
                </span>
              </div>
              <ProgressBar
                value={activeStudents.length}
                max={maxStudents}
                tone="quota"
              />
            </div>
          )}

          {classCapacityMonitors.length === 0 ? (
            <EmptyState
              title="No classes configured"
              subtitle="Bulk import or add classes to track enrollment capacity here."
            />
          ) : (
            <div className="space-y-4">
              {classCapacityMonitors.slice(0, 6).map((item) => {
                const pct =
                  item.capacity > 0
                    ? Math.round((item.enrolled / item.capacity) * 100)
                    : 0;
                return (
                  <div key={item.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="font-medium text-md-on-surface truncate">
                        {item.name}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-md-on-surface-variant">
                        {item.enrolled} / {item.capacity} seats ({pct}%)
                      </span>
                    </div>
                    <ProgressBar
                      value={item.enrolled}
                      max={item.capacity}
                      tone="quota"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
