"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PrintShell, SchoolHeader, isPrintUuid } from "@/components/exams/PrintShell";
import { MODE_LABEL, pkr, staffApi, type PayrollRunDetail } from "@/components/staff/staff-api";

function PayslipsInner() {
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

  const only = params.get("payslipId");
  const slips = (data?.payslips ?? []).filter((p) => !only || p.id === only);

  return (
    <PrintShell title={`Payslips${data ? ` · ${data.run.label}` : ""}`} loading={!data && !error} error={error}>
      {data && slips.length === 0 && <p className="text-sm">No payslips to print.</p>}
      {data &&
        slips.map((p, idx) => {
          const earnings = [
            { name: "Basic salary", amount: p.basicMinor },
            ...p.lines.filter((l) => l.kind === "EARNING").map((l) => ({ name: l.name, amount: l.amountMinor })),
            ...(p.bonusMinor ? [{ name: "Bonus", amount: p.bonusMinor }] : []),
          ];
          const deductions = [
            ...(p.absenceDeductionMinor ? [{ name: `Absence (${p.unpaidDays} day${p.unpaidDays === 1 ? "" : "s"})`, amount: p.absenceDeductionMinor }] : []),
            ...p.lines.filter((l) => l.kind === "DEDUCTION").map((l) => ({ name: l.name, amount: l.amountMinor })),
            ...(p.otherDeductionMinor ? [{ name: "Other deduction", amount: p.otherDeductionMinor }] : []),
            ...(p.advanceRecoveryMinor ? [{ name: "Advance recovery", amount: p.advanceRecoveryMinor }] : []),
          ];
          const totalDed = deductions.reduce((t, d) => t + d.amount, 0);
          const rows = Math.max(earnings.length, deductions.length);
          return (
            <div key={p.id} className={idx < slips.length - 1 ? "page-break mb-10" : ""}>
              <SchoolHeader school={data.school} subtitle={`Salary Slip · ${data.run.label}${data.run.status === "DRAFT" ? " (DRAFT)" : ""}`} />
              <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs mb-3">
                <div><strong>Name:</strong> {p.staffName}</div>
                <div><strong>Employee code:</strong> {p.employeeCode}</div>
                <div><strong>Designation:</strong> {p.designation || "—"}</div>
                <div><strong>Department:</strong> {p.department || "—"}</div>
                <div><strong>CNIC:</strong> {p.cnic || "—"}</div>
                <div>
                  <strong>Paid by:</strong> {MODE_LABEL[p.paymentMode]}
                  {p.paymentMode === "BANK_TRANSFER" && p.bankName ? ` · ${p.bankName} ${p.bankAccount}` : ""}
                </div>
                <div className="col-span-2">
                  <strong>Attendance:</strong> present {p.attendance.present}, late {p.attendance.late}, half day {p.attendance.halfDay},
                  leave {p.attendance.leave}, absent {p.attendance.absent}, not marked {p.attendance.unmarked}
                </div>
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Earnings</th>
                    <th style={{ width: "18%", textAlign: "right" }}>PKR</th>
                    <th>Deductions</th>
                    <th style={{ width: "18%", textAlign: "right" }}>PKR</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: rows }).map((_, i) => (
                    <tr key={i}>
                      <td>{earnings[i]?.name ?? ""}</td>
                      <td style={{ textAlign: "right" }}>{earnings[i] ? pkr(earnings[i].amount).replace("PKR ", "") : ""}</td>
                      <td>{deductions[i]?.name ?? ""}</td>
                      <td style={{ textAlign: "right" }}>{deductions[i] ? pkr(deductions[i].amount).replace("PKR ", "") : ""}</td>
                    </tr>
                  ))}
                  <tr>
                    <td><strong>Gross pay</strong></td>
                    <td style={{ textAlign: "right" }}><strong>{pkr(p.grossMinor).replace("PKR ", "")}</strong></td>
                    <td><strong>Total deductions</strong></td>
                    <td style={{ textAlign: "right" }}><strong>{pkr(totalDed).replace("PKR ", "")}</strong></td>
                  </tr>
                </tbody>
              </table>
              <div className="flex justify-between items-center border border-black p-2 mt-3 text-sm">
                <span className="font-semibold">Net pay</span>
                <span className="font-bold">{pkr(p.netMinor)}</span>
              </div>
              {data.run.status === "FINALIZED" && (
                <div className="text-xs mt-1">
                  Paid: {pkr(p.paidMinor)}
                  {p.netMinor > p.paidMinor ? ` · Balance due: ${pkr(p.netMinor - p.paidMinor)}` : ""}
                </div>
              )}
              {p.remarks && <div className="text-xs mt-2"><strong>Remarks:</strong> {p.remarks}</div>}
              <div className="flex justify-between mt-12 text-xs">
                <div className="border-t border-black pt-1 w-44 text-center">Accountant</div>
                <div className="border-t border-black pt-1 w-44 text-center">Principal</div>
                <div className="border-t border-black pt-1 w-44 text-center">Received by</div>
              </div>
            </div>
          );
        })}
    </PrintShell>
  );
}

export default function PayslipsPage() {
  return (
    <Suspense fallback={null}>
      <PayslipsInner />
    </Suspense>
  );
}
