"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Button, Card, PageHeader, SegmentedButton } from "@/components/ui/m3";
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

type SubTab = "STAFF" | "HIRING" | "ATTENDANCE" | "PAYROLL" | "ADVANCES" | "HEADS";

export default function StaffView({
  data,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  onNotify: (msg: string) => void;
}) {
  const role = data.actor.role;
  const payrollFeatureEnabled = Boolean(data.entitlements.features.payroll);
  const canManageStaff = hasTenantPermission(role, "staff:manage");
  const canApproveHr = hasTenantPermission(role, "hr:approve");
  const canMarkAttendance = hasTenantPermission(role, "staff:attendance:mark");
  const canViewPayroll = payrollFeatureEnabled && hasTenantPermission(role, "payroll:view");
  const canManagePayroll = payrollFeatureEnabled && hasTenantPermission(role, "payroll:manage");

  const [tab, setTab] = useState<SubTab>("STAFF");
  const [directory, setDirectory] = useState<StaffDirectory | null>(null);
  const [dirLoading, setDirLoading] = useState(true);
  const [dirError, setDirError] = useState("");
  const school = schoolInfoFromBootstrap(data);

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

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const tabs: Array<{ value: SubTab; label: string }> = [
    { value: "STAFF", label: "HR Directory" },
    { value: "HIRING", label: "Hiring" },
    { value: "ATTENDANCE", label: "Attendance" },
    ...(canViewPayroll
      ? [
          { value: "PAYROLL" as const, label: "Payroll" },
          { value: "ADVANCES" as const, label: "Advances" },
          { value: "HEADS" as const, label: "Salary heads" },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Staff & HR"
        subtitle={
          canApproveHr
            ? "Owner approval & oversight over HR hiring, staff onboarding, salary packages, advances, and monthly payroll"
            : canManageStaff
            ? "HR workspace — manage hiring, staff profiles, attendance, advances, and payroll (submitted to School Owner for approval)"
            : "Staff directory and daily/monthly attendance"
        }
        actions={<SegmentedButton value={tab} onChange={setTab} options={tabs} />}
      />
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
              onReload={loadDirectory}
              onNotify={onNotify}
            />
          )}
          {tab === "HIRING" && (
            <StaffHiringPanel
              school={school}
              canManageStaff={canManageStaff}
              canApproveHr={canApproveHr}
              canManagePayroll={canManagePayroll}
              onHired={loadDirectory}
              onNotify={onNotify}
            />
          )}
          {tab === "ATTENDANCE" && (
            <StaffAttendancePanel school={school} canMark={canMarkAttendance} onNotify={onNotify} />
          )}
          {tab === "PAYROLL" && canViewPayroll && (
            <PayrollPanel
              school={school}
              canManage={canManagePayroll}
              canApproveHr={canApproveHr}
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
        </>
      )}
    </div>
  );
}
