"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PrintShell, isPrintUuid } from "@/components/exams/PrintShell";
import { admApi } from "@/components/admissions/admissions-api";

interface IssuedCertificate {
  school: { name: string; address: string; phone: string };
  certificate: {
    certificateNo: string;
    title: string;
    body: string;
    leftSignature: string;
    rightSignature: string;
    showWatermark: boolean;
    issuedAt: string;
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmt = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, "0")}-${MONTHS[d.getMonth()]}-${d.getFullYear()}`;
};

/** A4 landscape certificate with a double border, the school name as watermark and two signature lines. */
function CertificateInner() {
  const params = useSearchParams();
  const [d, setD] = useState<IssuedCertificate | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const id = params.get("id");
    if (!isPrintUuid(id)) {
      setError("Invalid or missing certificate ID.");
      return;
    }
    admApi<IssuedCertificate>(`/api/tenant/certificates/issued/${encodeURIComponent(id)}`)
      .then(setD)
      .catch((e) => setError((e as Error).message));
  }, [params]);

  return (
    <PrintShell title={d ? `${d.certificate.title} · ${d.certificate.certificateNo}` : "Certificate"} loading={!d && !error} error={error} landscape>
      {d && (
        <div
          className="relative overflow-hidden"
          style={{ border: "6px double #222", padding: "14mm 16mm", minHeight: "178mm", fontFamily: "Georgia, 'Times New Roman', serif" }}
        >
          {d.certificate.showWatermark && (
            <div
              aria-hidden
              className="absolute inset-0 flex items-center justify-center pointer-events-none select-none"
              style={{ fontSize: "64px", fontWeight: 700, color: "rgba(0,0,0,0.05)", transform: "rotate(-24deg)", textTransform: "uppercase", textAlign: "center", lineHeight: 1.1 }}
            >
              {d.school.name}
            </div>
          )}
          <div className="relative">
            <div className="flex justify-between text-xs mb-2">
              <span>No. {d.certificate.certificateNo}</span>
              <span>Date: {fmt(d.certificate.issuedAt)}</span>
            </div>
            <div className="text-center mb-6">
              <div style={{ fontSize: "26px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" }}>{d.school.name}</div>
              {(d.school.address || d.school.phone) && <div className="text-xs">{[d.school.address, d.school.phone].filter(Boolean).join(" · ")}</div>}
              <div className="inline-block mt-5 px-6 py-1" style={{ fontSize: "22px", fontWeight: 700, borderBottom: "2px solid #222" }}>
                {d.certificate.title}
              </div>
            </div>
            <div style={{ fontSize: "16px", lineHeight: 2, textAlign: "justify" }}>
              {d.certificate.body.split(/\n+/).map((para, i) => (
                <p key={i} style={{ textIndent: "2.5em", marginBottom: "0.6em" }}>
                  {para}
                </p>
              ))}
            </div>
            <div className="flex justify-between" style={{ marginTop: "24mm", fontSize: "14px" }}>
              <div className="border-t border-black pt-1 w-56 text-center">{d.certificate.leftSignature || " "}</div>
              <div className="border-t border-black pt-1 w-56 text-center">{d.certificate.rightSignature || " "}</div>
            </div>
          </div>
        </div>
      )}
    </PrintShell>
  );
}

export default function CertificatePrintPage() {
  return (
    <Suspense fallback={null}>
      <CertificateInner />
    </Suspense>
  );
}
