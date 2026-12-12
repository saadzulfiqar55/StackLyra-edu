"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PrintShell, SchoolHeader, isPrintUuid } from "@/components/exams/PrintShell";
import { feeApi, monthLabel, type FamilyDetail } from "@/components/fees/fee-extras-api";
import { withPdfModule } from "@/lib/pdf/school-info";

const n = (minor: number) => (Math.round(minor) / 100).toLocaleString("en-PK", { maximumFractionDigits: 2 });

/** One voucher listing every unpaid challan of a family's children, with a bank and school copy. */
function FamilyVoucherInner() {
  const params = useSearchParams();
  const [d, setD] = useState<FamilyDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const guardianId = params.get("guardianId");
    if (!isPrintUuid(guardianId)) {
      setError("Invalid or missing family ID.");
      return;
    }
    feeApi<FamilyDetail>(`/api/tenant/fees/families/${encodeURIComponent(guardianId)}`)
      .then(setD)
      .catch((e) => setError((e as Error).message));
  }, [params]);

  const childName = new Map((d?.children ?? []).map((c) => [c.studentId, c]));
  const latestDue = d?.challans.reduce((m, c) => (c.dueDate > m ? c.dueDate : m), "") ?? "";

  const copy = (label: string) =>
    d && (
      <div className="border border-black p-3 mb-4" style={{ breakInside: "avoid" }}>
        <div className="flex justify-between text-xs mb-2">
          <strong>Family Fee Voucher · {label}</strong>
          <span>Family {d.guardian.familyCode}</span>
        </div>
        <div className="grid grid-cols-2 gap-x-6 text-xs mb-2">
          <div>
            Parent: <strong>{d.guardian.fullName}</strong>
          </div>
          <div>Phone: {d.guardian.phone}</div>
        </div>
        <table>
          <thead>
            <tr>
              <th>Child</th>
              <th>Class</th>
              <th>Challan</th>
              <th>Month</th>
              <th>Due date</th>
              <th style={{ textAlign: "right" }}>Amount (PKR)</th>
            </tr>
          </thead>
          <tbody>
            {d.challans.map((c) => {
              const child = childName.get(c.studentId);
              return (
                <tr key={c.id}>
                  <td>{child?.name}</td>
                  <td>{child?.className ? `${child.className}-${child.sectionName}` : ""}</td>
                  <td>{c.challanNo}</td>
                  <td>{monthLabel(c.billingMonth)}</td>
                  <td>{c.dueDate}</td>
                  <td style={{ textAlign: "right" }}>
                    {n(c.balanceMinor)}
                    {c.lateFeeMinor > 0 ? ` (incl. fine ${n(c.lateFeeMinor)})` : ""}
                  </td>
                </tr>
              );
            })}
            <tr>
              <td colSpan={5}>
                <strong>Total payable</strong>
              </td>
              <td style={{ textAlign: "right" }}>
                <strong>{n(d.totalDueMinor)}</strong>
              </td>
            </tr>
          </tbody>
        </table>
        <div className="flex justify-between text-xs mt-6">
          <span>
            {latestDue && latestDue < new Date().toISOString().slice(0, 10)
              ? "Overdue: please pay now. Late fines may increase."
              : `Pay by ${latestDue || "—"}. Late payment may attract a fine.`}
          </span>
          <span className="border-t border-black pt-1 w-40 text-center">Received by</span>
        </div>
      </div>
    );

  return (
    <PrintShell
      title={`Family voucher${d ? ` · ${d.guardian.familyCode}` : ""}`}
      loading={!d && !error}
      error={error}
      schoolName={d?.school.name}
      onDownloadPdf={
        d && d.challans.length > 0
          ? () => {
              void withPdfModule(
                (pdf) => pdf.downloadFamilyVoucherPdf(d.school, d),
                (msg) => window.alert(msg)
              );
            }
          : undefined
      }
    >
      {d && (
        <>
          <SchoolHeader school={d.school} subtitle="Family Fee Voucher" />
          {d.challans.length === 0 ? <p className="text-sm">Nothing is due for this family.</p> : (
            <>
              {copy("Parent copy")}
              {copy("School copy")}
            </>
          )}
        </>
      )}
    </PrintShell>
  );
}

export default function FamilyVoucherPage() {
  return (
    <Suspense fallback={null}>
      <FamilyVoucherInner />
    </Suspense>
  );
}
