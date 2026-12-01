"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PrintShell, SchoolHeader, isPrintUuid } from "@/components/exams/PrintShell";
import { staffApi, type PayrollRunDetail } from "@/components/staff/staff-api";

const n = (minor: number) => (minor ? (Math.round(minor) / 100).toLocaleString("en-PK", { maximumFractionDigits: 2 }) : "—");

function SalarySheetInner() {
  const params = useSearchParams();
  const [data, setData] = useState<PayrollRunDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const runId = params.get("runId");
    if (!isPrintUuid(runId)) {
      setError("Invalid or missing payroll run ID.");
      return;
    }
    staffApi<PayrollRunDetail>(`/api/tenant/payroll/runs/${encodeURIComponent(runId)}`)
      .then(setData)
      .catch((e) => setError((e as Error).message));
  }, [params]);

  const sum = (f: (p: PayrollRunDetail["payslips"][number]) => number) => (data?.payslips ?? []).reduce((t, p) => t + f(p), 0);

  return (
    <PrintShell title={`Salary sheet${data ? ` · ${data.run.label}` : ""}`} loading={!data && !error} error={error} landscape>
      {data && (
        <>
          <style>{`.print-root th, .print-root td { font-size: 10.5px; padding: 3px 4px; }`}</style>
          <SchoolHeader school={data.school} subtitle={`Salary Sheet · ${data.run.label}${data.run.status === "DRAFT" ? " (DRAFT)" : ""}`} />
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Code</th>
                <th>Name</th>
                <th>Designation</th>
                <th style={{ textAlign: "right" }}>Basic</th>
                <th style={{ textAlign: "right" }}>Allow.</th>
                <th style={{ textAlign: "right" }}>Bonus</th>
                <th style={{ textAlign: "right" }}>Gross</th>
                <th style={{ textAlign: "right" }}>Unpaid days</th>
                <th style={{ textAlign: "right" }}>Absence</th>
                <th style={{ textAlign: "right" }}>Tax etc.</th>
                <th style={{ textAlign: "right" }}>Other</th>
                <th style={{ textAlign: "right" }}>Advance</th>
                <th style={{ textAlign: "right" }}>Net pay</th>
                <th>Mode</th>
                <th style={{ width: "10%" }}>Signature</th>
              </tr>
            </thead>
            <tbody>
              {data.payslips.map((p, i) => (
                <tr key={p.id}>
                  <td>{i + 1}</td>
                  <td>{p.employeeCode}</td>
                  <td>{p.staffName}</td>
                  <td>{p.designation}</td>
                  <td style={{ textAlign: "right" }}>{n(p.basicMinor)}</td>
                  <td style={{ textAlign: "right" }}>{n(p.allowancesMinor)}</td>
                  <td style={{ textAlign: "right" }}>{n(p.bonusMinor)}</td>
                  <td style={{ textAlign: "right" }}>{n(p.grossMinor)}</td>
                  <td style={{ textAlign: "right" }}>{p.unpaidDays || "—"}</td>
                  <td style={{ textAlign: "right" }}>{n(p.absenceDeductionMinor)}</td>
                  <td style={{ textAlign: "right" }}>{n(p.withholdingsMinor)}</td>
                  <td style={{ textAlign: "right" }}>{n(p.otherDeductionMinor)}</td>
                  <td style={{ textAlign: "right" }}>{n(p.advanceRecoveryMinor)}</td>
                  <td style={{ textAlign: "right" }}><strong>{n(p.netMinor)}</strong></td>
                  <td>{p.paymentMode === "CASH" ? "Cash" : `Bank${p.bankAccount ? ` ${p.bankAccount}` : ""}`}</td>
                  <td />
                </tr>
              ))}
              <tr>
                <td colSpan={4}><strong>Total ({data.payslips.length} staff)</strong></td>
                <td style={{ textAlign: "right" }}><strong>{n(sum((p) => p.basicMinor))}</strong></td>
                <td style={{ textAlign: "right" }}><strong>{n(sum((p) => p.allowancesMinor))}</strong></td>
                <td style={{ textAlign: "right" }}><strong>{n(sum((p) => p.bonusMinor))}</strong></td>
                <td style={{ textAlign: "right" }}><strong>{n(sum((p) => p.grossMinor))}</strong></td>
                <td />
                <td style={{ textAlign: "right" }}><strong>{n(sum((p) => p.absenceDeductionMinor))}</strong></td>
                <td style={{ textAlign: "right" }}><strong>{n(sum((p) => p.withholdingsMinor))}</strong></td>
                <td style={{ textAlign: "right" }}><strong>{n(sum((p) => p.otherDeductionMinor))}</strong></td>
                <td style={{ textAlign: "right" }}><strong>{n(sum((p) => p.advanceRecoveryMinor))}</strong></td>
                <td style={{ textAlign: "right" }}><strong>{n(sum((p) => p.netMinor))}</strong></td>
                <td colSpan={2} />
              </tr>
            </tbody>
          </table>
          <div className="flex justify-between mt-12 text-xs">
            <div className="border-t border-black pt-1 w-48 text-center">Prepared by (Accountant)</div>
            <div className="border-t border-black pt-1 w-48 text-center">Checked by</div>
            <div className="border-t border-black pt-1 w-48 text-center">Approved by (Principal / Director)</div>
          </div>
        </>
      )}
    </PrintShell>
  );
}

export default function SalarySheetPage() {
  return (
    <Suspense fallback={null}>
      <SalarySheetInner />
    </Suspense>
  );
}
