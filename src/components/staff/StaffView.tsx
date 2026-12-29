"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertBanner, Button, Card, PageHeader, SegmentedButton } from "@/components/ui/m3";
import { hasTenantPermission } from "@/core/auth/permissions";
import { schoolInfoFromBootstrap } from "@/lib/pdf/school-info";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import { staffApi, type StaffDirectory } from "./staff-api";
import StaffDirectoryPanel from "./StaffDirectoryPanel";
import StaffHiringPanel from "./StaffHiringPanel";
import StaffAttendancePanel from "./StaffAttendancePanel";
import PayrollPanel from "./PayrollPanel";
import AdvancesPanel from "./AdvancesPanel";
import SalaryHeadsPanel from "./SalaryHeadsPanel";
import StaffUsersView from "@/components/users/StaffUsersView";

export type StaffSubTab = "STAFF" | "HIRING" | "ATTENDANCE" | "PAYROLL" | "ADVANCES" | "HEADS" | "LOGINS";

export default function StaffView({
  data,
  onReload,
  onNotify,
  subTabRequest,
  onConsumeSubTabRequest,
}: {
  data: WorkspaceBootstrapData;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
  subTabRequest?: { tab: StaffSubTab; nonce: number } | null;
  onConsumeSubTabRequest?: () => void;
}) {
  const role = data.actor.role;
  const payrollFeatureEnabled = Boolean(data.entitlements.features.payroll);
  const canManageStaff = hasTenantPermission(role, "staff:manage");
  const canApproveHr = hasTenantPermission(role, "hr:approve");
  const canManageUsers = hasTenantPermission(role, "users:manage");
  const canMarkAttendance = hasTenantPermission(role, "staff:attendance:mark");
  const canViewPayroll = payrollFeatureEnabled && hasTenantPermission(role, "payroll:view");
  const canManagePayroll = payrollFeatureEnabled && hasTenantPermission(role, "payroll:manage");
  const canPayPayroll = payrollFeatureEnabled && hasTenantPermission(role, "payroll:pay");

  const [tab, setTab] = useState<StaffSubTab>(() =>
    subTabRequest?.tab === "LOGINS" && canManageUsers ? "LOGINS" : "STAFF"
  );
  const [directory, setDirectory] = useState<StaffDirectory | null>(null);
  const [dirLoading, setDirLoading] = useState(true);
  const [dirError, setDirError] = useState("");
  const school = schoolInfoFromBootstrap(data);

  useEffect(() => {
    if (!subTabRequest) return;
    if (subTabRequest.tab === "LOGINS" && !canManageUsers) return;
    setTab(subTabRequest.tab);
    onConsumeSubTabRequest?.();
  }, [subTabRequest, canManageUsers, onConsumeSubTabRequest]);

  const loadDirectory = useCallback(async () => {
    setDirLoading(true);
    setDirError("");
    try {
      setDirectory(await staffApi<StaffDirectory>("/api/tenant/staff"));
    } catch (e) {
      const msg = (e as Error).message || "Could not load staff directory.";
      setDirError(msg);
      onNotify(msg);
    } finally {
      setDirLoading(false);
    }
  }, [onNotify]);

  // Reload both HR directory and workspace bootstrap (keeps login accounts in sync after approvals)
  const reloadDirectoryAndUsers = useCallback(async () => {
    await loadDirectory();
    if (canManageUsers) {
      await onReload();
    }
  }, [loadDirectory, canManageUsers, onReload]);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const pc = directory?.pendingCounts;
  const totalPending =
    (pc?.staff ?? 0) + (pc?.hiring ?? 0) + (pc?.payroll ?? 0) + (pc?.advances ?? 0);

  const withBadge = (label: string, count?: number) =>
    count && count > 0 ? `${label} (${count})` : label;

  const tabs: Array<{ value: StaffSubTab; label: string }> = [
    { value: "STAFF", label: withBadge("HR Directory", pc?.staff) },
    { value: "HIRING", label: withBadge("Hiring", pc?.hiring) },
    { value: "ATTENDANCE", label: "Attendance" },
    ...(canViewPayroll
      ? [
          { value: "PAYROLL" as const, label: withBadge("Payroll", pc?.payroll) },
          { value: "ADVANCES" as const, label: withBadge("Advances", pc?.advances) },
          { value: "HEADS" as const, label: "Salary heads" },
        ]
      : []),
    ...(canManageUsers
      ? [{ value: "LOGINS" as const, label: withBadge("Logins & Access", data.users.length) }]
      : []),
  ];

  const subtitle = canApproveHr
    ? "Unified HR workspace — manage faculty, hiring, payroll, Owner approvals, and HR login access"
    : canManageStaff
    ? "HR workspace — manage hiring, staff profiles, attendance, advances, and payroll (submitted to School Owner for approval)"
    : canViewPayroll
    ? "Staff directory, monthly payroll sheets, advances, and salary disbursements"
    : "Staff directory and daily/monthly attendance";

  return (
    <div className="space-y-5">
      <PageHeader title="Staff & HR" subtitle={subtitle} />

      <div className="overflow-x-auto pb-1">
        <SegmentedButton value={tab} onChange={setTab} options={tabs} />
      </div>

      {/* Unified Owner Pending Approvals Strip */}
      {canApproveHr && totalPending > 0 && pc && (
        <AlertBanner
          tone="warning"
          actions={
            <>
              {pc.staff > 0 && (
                <Button variant="tonal" size="sm" onClick={() => setTab("STAFF")}>
                  Staff ({pc.staff})
                </Button>
              )}
              {pc.hiring > 0 && (
                <Button variant="tonal" size="sm" onClick={() => setTab("HIRING")}>
                  Hiring ({pc.hiring})
                </Button>
              )}
              {pc.payroll > 0 && (
                <Button variant="tonal" size="sm" onClick={() => setTab("PAYROLL")}>
                  Payroll ({pc.payroll})
                </Button>
              )}
              {pc.advances > 0 && (
                <Button variant="tonal" size="sm" onClick={() => setTab("ADVANCES")}>
                  Advances ({pc.advances})
                </Button>
              )}
            </>
          }
        >
          <strong>{totalPending}</strong> item{totalPending === 1 ? "" : "s"} submitted by HR awaiting your approval.
        </AlertBanner>
      )}

      {dirError && !directory && !dirLoading && (tab === "STAFF" || tab === "HEADS") ? (
        <Card className="space-y-2.5">
          <p className="text-sm font-medium text-md-error" role="alert">
            {dirError}
          </p>
          <Button variant="tonal" size="sm" onClick={() => void loadDirectory()}>
            Retry
          </Button>
        </Card>
      ) : (
        <>
          {tab === "STAFF" && (
            <StaffDirectoryPanel
              directory={directory}
              school={school}
              canManageStaff={canManageStaff}
              canApproveHr={canApproveHr}
              canManagePayroll={canManagePayroll}
              onReload={reloadDirectoryAndUsers}
              onNotify={onNotify}
            />
          )}
          {tab === "HIRING" && (
            <StaffHiringPanel
              school={school}
              canManageStaff={canManageStaff}
              canApproveHr={canApproveHr}
              canManagePayroll={canManagePayroll}
              onHired={reloadDirectoryAndUsers}
              onNotify={onNotify}
            />
          )}
          {tab === "ATTENDANCE" && (
            <StaffAttendancePanel
              school={school}
              canMark={canMarkAttendance}
              showPayrollNote={canViewPayroll}
              onNotify={onNotify}
            />
          )}
          {tab === "PAYROLL" && canViewPayroll && (
            <PayrollPanel
              school={school}
              canManage={canManagePayroll}
              canApproveHr={canApproveHr}
              canPay={canPayPayroll}
              onStatusChanged={loadDirectory}
              onNotify={onNotify}
            />
          )}
          {tab === "ADVANCES" && canViewPayroll && (
            <AdvancesPanel
              directory={directory}
              canManage={canManagePayroll}
              canApproveHr={canApproveHr}
              onReload={loadDirectory}
              onNotify={onNotify}
            />
          )}
          {tab === "HEADS" && canViewPayroll && (
            <SalaryHeadsPanel
              directory={directory}
              canManage={canManagePayroll}
              onReload={loadDirectory}
              onNotify={onNotify}
            />
          )}
          {tab === "LOGINS" && canManageUsers && (
            <StaffUsersView
              embedded
              data={data}
              onReload={reloadDirectoryAndUsers}
              onNotify={onNotify}
              onOpenDirectory={() => setTab("STAFF")}
            />
          )}
        </>
      )}
    </div>
  );
}
