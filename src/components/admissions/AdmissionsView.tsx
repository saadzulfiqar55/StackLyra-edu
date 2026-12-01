"use client";

import React, { useState } from "react";
import { PageHeader, SegmentedButton } from "@/components/ui/m3";
import { hasTenantPermission } from "@/core/auth/permissions";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import CertificatesPanel from "./CertificatesPanel";
import CustomFieldsPanel from "./CustomFieldsPanel";
import InquiriesPanel from "./InquiriesPanel";
import OnlineFormPanel from "./OnlineFormPanel";

type SubTab = "INQUIRIES" | "ONLINE" | "CERTIFICATES" | "FIELDS";

export default function AdmissionsView({
  data,
  onReload,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const role = data.actor.role;
  const tabs: Array<{ value: SubTab; label: string }> = [
    ...(hasTenantPermission(role, "admissions:manage")
      ? [
          { value: "INQUIRIES" as const, label: "Inquiries" },
          { value: "ONLINE" as const, label: "Online form" },
        ]
      : []),
    ...(hasTenantPermission(role, "sis:students:write") ? [{ value: "CERTIFICATES" as const, label: "Certificates" }] : []),
    ...(hasTenantPermission(role, "settings:manage") ? [{ value: "FIELDS" as const, label: "Student fields" }] : []),
  ];
  const [tab, setTab] = useState<SubTab>(tabs[0]?.value ?? "INQUIRIES");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admissions"
        subtitle="Inquiries and follow-ups, the online admission form, certificates and extra student fields"
        actions={tabs.length > 1 ? <SegmentedButton value={tab} onChange={setTab} options={tabs} /> : undefined}
      />
      {tab === "INQUIRIES" && <InquiriesPanel data={data} onReload={onReload} onNotify={onNotify} />}
      {tab === "ONLINE" && <OnlineFormPanel onNotify={onNotify} />}
      {tab === "CERTIFICATES" && <CertificatesPanel data={data} onNotify={onNotify} />}
      {tab === "FIELDS" && <CustomFieldsPanel onNotify={onNotify} />}
    </div>
  );
}
