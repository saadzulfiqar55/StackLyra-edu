"use client";

import React, { useCallback, useEffect, useState } from "react";
import { PageHeader, SegmentedButton } from "@/components/ui/m3";
import { hasTenantPermission } from "@/core/auth/permissions";
import { schoolInfoFromBootstrap } from "@/lib/pdf/school-info";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import { staffApi, type StaffDirectory } from "./staff-api";
import StaffDirectoryPanel from "./StaffDirectoryPanel";
import StaffAttendancePanel from "./StaffAttendancePanel";
import PayrollPanel from "./PayrollPanel";
import AdvancesPanel from "./AdvancesPanel";
import SalaryHeadsPanel from "./SalaryHeadsPanel";

type SubTab = "STAFF" | "ATTENDANCE" | "PAYROLL" | "ADVANCES" | "HEADS";

export default function StaffView({
  data,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  onNotify: (msg: string) => void;
}) {
  const role = data.actor.role;
  const canManageStaff = hasTenantPermission(role, "staff:manage");
  const canMarkAttendance = hasTenantPermission(role, "staff:attendance:mark");
  const canViewPayroll = hasTenantPermission(role, "payroll:view");
  const canManagePayroll = hasTenantPermission(role, "payroll:manage");

  const [tab, setTab] = useState<SubTab>("STAFF");
  const [directory, setDirectory] = useState<StaffDirectory | null>(null);
  const school = schoolInfoFromBootstrap(data);

  const loadDirectory = useCallback(async () => {
    try {
      setDirectory(await staffApi<StaffDirectory>("/api/tenant/staff"));
    } catch (e) {
      onNotify((e as Error).message);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const tabs: Array<{ value: SubTab; label: string }> = [
    { value: "STAFF", label: "Staff" },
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
    <div className="space-y-6">
      <PageHeader
        title="Staff & Payroll"
        subtitle={
          canViewPayroll
            ? "Staff profiles, daily attendance, salaries, advances and monthly payroll posted to the ledger"
            : "Staff profiles and daily staff attendance"
        }
        actions={<SegmentedButton value={tab} onChange={setTab} options={tabs} />}
      />
      {tab === "STAFF" && (
        <StaffDirectoryPanel
          directory={directory}
          school={school}
          canManageStaff={canManageStaff}
          canManagePayroll={canManagePayroll}
          onReload={loadDirectory}
          onNotify={onNotify}
        />
      )}
      {tab === "ATTENDANCE" && <StaffAttendancePanel school={school} canMark={canMarkAttendance} onNotify={onNotify} />}
      {tab === "PAYROLL" && canViewPayroll && <PayrollPanel school={school} canManage={canManagePayroll} onNotify={onNotify} />}
      {tab === "ADVANCES" && canViewPayroll && (
        <AdvancesPanel directory={directory} canManage={canManagePayroll} onReload={loadDirectory} onNotify={onNotify} />
      )}
      {tab === "HEADS" && canViewPayroll && (
        <SalaryHeadsPanel directory={directory} canManage={canManagePayroll} onReload={loadDirectory} onNotify={onNotify} />
      )}
    </div>
  );
}
