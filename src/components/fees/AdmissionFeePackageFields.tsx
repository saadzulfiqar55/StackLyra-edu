"use client";

import React from "react";
import { Checkbox, SegmentedButton, StatusChip } from "@/components/ui/m3";
import { schoolTodayIso } from "@/core/time";
import { inputClass } from "./fee-extras-api";

export interface AdmissionFeePackageFormState {
  admissionFeePkr: string;
  registrationFeePkr: string;
  annualDuesPkr: string;
  acChargesPkr: string;
  securityFeePkr: string;
  installments: 1 | 2 | 3;
  startMonth: string;
  dueDate: string;
  issueFirstVoucherNow: boolean;
  includeMonthlyTuition: boolean;
}

export function defaultAdmissionPackageState(): AdmissionFeePackageFormState {
  const today = schoolTodayIso();
  const [y, m, d] = today.split("-").map(Number);
  // Default voucher due date: 10 days from today in school calendar
  const due = new Date(Date.UTC(y, m - 1, d + 10));
  const dueIso = `${due.getUTCFullYear()}-${String(due.getUTCMonth() + 1).padStart(2, "0")}-${String(
    due.getUTCDate()
  ).padStart(2, "0")}`;
  return {
    admissionFeePkr: "",
    registrationFeePkr: "",
    annualDuesPkr: "",
    acChargesPkr: "",
    securityFeePkr: "",
    installments: 1,
    startMonth: today.slice(0, 7),
    dueDate: dueIso,
    issueFirstVoucherNow: true,
    includeMonthlyTuition: false,
  };
}

export function computeAdmissionPackageTotalPkr(state: AdmissionFeePackageFormState): number {
  const vals = [
    state.admissionFeePkr,
    state.registrationFeePkr,
    state.annualDuesPkr,
    state.acChargesPkr,
    state.securityFeePkr,
  ];
  return vals.reduce((sum, raw) => {
    const n = Number(raw || 0);
    return sum + (Number.isFinite(n) && n > 0 ? n : 0);
  }, 0);
}

export function buildAdmissionPackagePayload(state: AdmissionFeePackageFormState) {
  return {
    admissionFeePkr: Math.max(0, Number(state.admissionFeePkr || 0) || 0),
    registrationFeePkr: Math.max(0, Number(state.registrationFeePkr || 0) || 0),
    annualDuesPkr: Math.max(0, Number(state.annualDuesPkr || 0) || 0),
    acChargesPkr: Math.max(0, Number(state.acChargesPkr || 0) || 0),
    securityFeePkr: Math.max(0, Number(state.securityFeePkr || 0) || 0),
    installments: state.installments,
    startMonth: state.startMonth,
    dueDate: state.issueFirstVoucherNow ? state.dueDate : undefined,
    issueFirstVoucherNow: state.issueFirstVoucherNow,
    includeMonthlyTuition: state.includeMonthlyTuition,
  };
}

function addMonthIso(ym: string, offset: number): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  const [y, m] = ym.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + offset, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

export default function AdmissionFeePackageFields({
  value,
  onChange,
  compact = false,
}: {
  value: AdmissionFeePackageFormState;
  onChange: (next: AdmissionFeePackageFormState) => void;
  compact?: boolean;
}) {
  const totalPkr = computeAdmissionPackageTotalPkr(value);
  const perInst =
    totalPkr > 0 ? Math.floor(totalPkr / value.installments) : 0;
  const lastInst =
    totalPkr > 0 ? totalPkr - perInst * (value.installments - 1) : 0;

  const setNum = (field: keyof AdmissionFeePackageFormState) => (raw: string) => {
    const clean = raw.replace(/[^0-9.]/g, "");
    onChange({ ...value, [field]: clean });
  };

  return (
    <div className="space-y-3">
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          compact ? "lg:grid-cols-3" : "lg:grid-cols-5"
        } gap-2.5`}
      >
        <label className="block text-xs space-y-1">
          <span className="text-md-on-surface-variant font-medium">Admission Fee (PKR)</span>
          <input
            type="text"
            inputMode="decimal"
            placeholder="0"
            value={value.admissionFeePkr}
            onChange={(e) => setNum("admissionFeePkr")(e.target.value)}
            className={`${inputClass} w-full font-mono`}
          />
        </label>
        <label className="block text-xs space-y-1">
          <span className="text-md-on-surface-variant font-medium">Registration Fee (PKR)</span>
          <input
            type="text"
            inputMode="decimal"
            placeholder="0"
            value={value.registrationFeePkr}
            onChange={(e) => setNum("registrationFeePkr")(e.target.value)}
            className={`${inputClass} w-full font-mono`}
          />
        </label>
        <label className="block text-xs space-y-1">
          <span className="text-md-on-surface-variant font-medium">Annual Dues (PKR)</span>
          <input
            type="text"
            inputMode="decimal"
            placeholder="0"
            value={value.annualDuesPkr}
            onChange={(e) => setNum("annualDuesPkr")(e.target.value)}
            className={`${inputClass} w-full font-mono`}
          />
        </label>
        <label className="block text-xs space-y-1">
          <span className="text-md-on-surface-variant font-medium">AC Charges (PKR)</span>
          <input
            type="text"
            inputMode="decimal"
            placeholder="0"
            value={value.acChargesPkr}
            onChange={(e) => setNum("acChargesPkr")(e.target.value)}
            className={`${inputClass} w-full font-mono`}
          />
        </label>
        <label className="block text-xs space-y-1">
          <span className="text-md-on-surface-variant font-medium">Security Fee (Refundable)</span>
          <input
            type="text"
            inputMode="decimal"
            placeholder="0"
            value={value.securityFeePkr}
            onChange={(e) => setNum("securityFeePkr")(e.target.value)}
            className={`${inputClass} w-full font-mono`}
          />
        </label>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <span className="block text-xs text-md-on-surface-variant font-medium">
            Payment Plan
          </span>
          <SegmentedButton
            value={String(value.installments)}
            onChange={(v) =>
              onChange({ ...value, installments: Number(v) as 1 | 2 | 3 })
            }
            options={[
              { value: "1", label: "Full (1)" },
              { value: "2", label: "2 Installments" },
              { value: "3", label: "3 Installments" },
            ]}
          />
        </div>

        <label className="block text-xs space-y-1">
          <span className="text-md-on-surface-variant font-medium">Start Billing Month</span>
          <input
            type="month"
            value={value.startMonth}
            onChange={(e) => onChange({ ...value, startMonth: e.target.value })}
            className={`${inputClass} font-mono`}
          />
        </label>

        {value.issueFirstVoucherNow && (
          <label className="block text-xs space-y-1">
            <span className="text-md-on-surface-variant font-medium">Voucher Due Date *</span>
            <input
              type="date"
              required
              value={value.dueDate}
              onChange={(e) => onChange({ ...value, dueDate: e.target.value })}
              className={`${inputClass} font-mono`}
            />
          </label>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-4 pt-1">
        <label className="inline-flex items-center gap-2 text-xs text-md-on-surface cursor-pointer select-none">
          <Checkbox
            checked={value.issueFirstVoucherNow}
            onChange={(next) => onChange({ ...value, issueFirstVoucherNow: next })}
            ariaLabel="Issue first fee voucher immediately"
          />
          <span>Issue Voucher #1 now (with selected due date)</span>
        </label>

        {value.issueFirstVoucherNow && (
          <label className="inline-flex items-center gap-2 text-xs text-md-on-surface-variant cursor-pointer select-none">
            <Checkbox
              checked={value.includeMonthlyTuition}
              onChange={(next) => onChange({ ...value, includeMonthlyTuition: next })}
              ariaLabel="Include monthly tuition on voucher"
            />
            <span>Also include monthly class tuition on Voucher #1</span>
          </label>
        )}
      </div>

      {totalPkr > 0 && (
        <div className="rounded-xl bg-md-surface-container-low px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="space-y-0.5">
            <div className="font-semibold text-md-on-surface">
              Package Total:{" "}
              <span className="font-mono text-md-primary">
                PKR {totalPkr.toLocaleString("en-PK")}
              </span>
            </div>
            <div className="text-md-on-surface-variant">
              {value.installments === 1
                ? `Single payment billed in ${value.startMonth}${
                    value.issueFirstVoucherNow ? ` · Due ${value.dueDate}` : ""
                  }`
                : `${value.installments} monthly instalments: ${Array.from(
                    { length: value.installments },
                    (_, i) =>
                      `${addMonthIso(value.startMonth, i)}: PKR ${(i === value.installments - 1
                        ? lastInst
                        : perInst
                      ).toLocaleString("en-PK")}`
                  ).join(" · ")}`}
            </div>
          </div>
          {Number(value.securityFeePkr || 0) > 0 && (
            <StatusChip label="Security tracked as Refundable Deposit" variant="success" />
          )}
        </div>
      )}
    </div>
  );
}
