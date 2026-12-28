"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Button, Card, PageHeader, SegmentedButton } from "@/components/ui/m3";
import { hasTenantPermission } from "@/core/auth/permissions";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import { examApi, type AcademicsOverview, type ExamTerm } from "./exam-api";
import ExamsPanel from "./ExamsPanel";
import DateSheetStudioPanel from "./DateSheetStudioPanel";
import MarksPanel from "./MarksPanel";
import ResultsPanel from "./ResultsPanel";
import SetupPanel from "./SetupPanel";

type SubTab = "RESULTS" | "MARKS" | "EXAMS" | "STUDIO" | "SETUP";

export default function ExamsView({
  data,
  onReload,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  onReload?: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const role = data.actor.role;
  const canManage = hasTenantPermission(role, "exams:manage");
  const canEnterMarks = hasTenantPermission(role, "exams:marks:enter");

  const [tab, setTab] = useState<SubTab>(canEnterMarks && !canManage ? "MARKS" : "RESULTS");
  const [overview, setOverview] = useState<AcademicsOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState("");
  const [terms, setTerms] = useState<ExamTerm[]>([]);
  const [yearName, setYearName] = useState("");
  const [termId, setTermId] = useState("");

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    setOverviewError("");
    try {
      setOverview(await examApi<AcademicsOverview>("/api/tenant/academics"));
    } catch (e) {
      const msg = (e as Error).message || "Could not load academic setup.";
      setOverviewError(msg);
      onNotify(msg);
    } finally {
      setOverviewLoading(false);
    }
  }, [onNotify]);

  const loadTerms = useCallback(async () => {
    try {
      const res = await examApi<{ academicYear: { name: string }; terms: ExamTerm[] }>("/api/tenant/exams");
      setTerms(res.terms);
      setYearName(res.academicYear.name);
      setTermId((current) =>
        current && res.terms.some((t) => t.id === current) ? current : res.terms[res.terms.length - 1]?.id ?? ""
      );
    } catch (e) {
      onNotify((e as Error).message);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadOverview();
    void loadTerms();
  }, [loadOverview, loadTerms]);

  const tabs: Array<{ value: SubTab; label: string }> = [
    { value: "RESULTS", label: "Results" },
    ...(canEnterMarks ? [{ value: "MARKS" as const, label: "Marks entry" }] : []),
    ...(canManage
      ? [
          { value: "EXAMS" as const, label: "Exams & date sheet" },
          { value: "STUDIO" as const, label: "Auto Date Sheet Studio" },
          { value: "SETUP" as const, label: "Setup" },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Exams & Results"
        subtitle={`Exam terms, marks entry, grading and printable result cards${yearName ? ` · Session ${yearName}` : ""}`}
        actions={<SegmentedButton value={tab} onChange={setTab} options={tabs} />}
      />

      {tab === "RESULTS" && (
        <ResultsPanel
          data={data}
          terms={terms}
          termId={termId}
          onSelectTerm={setTermId}
          canEnterRemarks={canEnterMarks}
          canWritePrincipalRemarks={canManage}
          onNotify={onNotify}
        />
      )}
      {tab === "MARKS" && (
        <MarksPanel data={data} terms={terms} termId={termId} onSelectTerm={setTermId} canManage={canManage} onNotify={onNotify} />
      )}
      {(tab === "EXAMS" || tab === "STUDIO" || tab === "SETUP") && !overview && (
        <Card className="space-y-2.5">
          {overviewLoading ? (
            <p className="text-sm text-md-on-surface-variant">Loading academic setup…</p>
          ) : (
            <>
              <p className="text-sm font-medium text-md-error" role="alert">
                {overviewError || "Could not load academic setup."}
              </p>
              <Button variant="tonal" size="sm" onClick={() => void loadOverview()}>
                Retry
              </Button>
            </>
          )}
        </Card>
      )}
      {tab === "EXAMS" && overview && (
        <ExamsPanel
          data={data}
          overview={overview}
          terms={terms}
          termId={termId}
          onSelectTerm={setTermId}
          onTermsChanged={loadTerms}
          onOpenStudio={() => setTab("STUDIO")}
          onNotify={onNotify}
        />
      )}
      {tab === "STUDIO" && overview && (
        <DateSheetStudioPanel
          data={data}
          overview={overview}
          terms={terms}
          initialTermId={termId}
          onTermsChanged={loadTerms}
          onNotify={onNotify}
        />
      )}
      {tab === "SETUP" && overview && (
        <SetupPanel
          data={data}
          overview={overview}
          onChanged={async () => {
            await loadOverview();
            if (onReload) await onReload();
          }}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
