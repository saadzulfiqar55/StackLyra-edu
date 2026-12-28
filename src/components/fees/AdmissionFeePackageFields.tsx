"use client";

import React from "react";
import { RotateCcw } from "lucide-react";
import { Checkbox, SegmentedButton, StatusChip } from "@/components/ui/m3";
import { fromMinorUnits } from "@/core/money";
import { schoolTodayIso } from "@/core/time";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import { inputClass } from "./fee-extras-api";

export interface AdmissionFeePackageFormState {
  tuitionFeePkr: string;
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
    tuitionFeePkr: "",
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

function minorToEditablePkr(minor: number | undefined | null): string {
  if (!minor || minor <= 0) return "";
  const pkr = fromMinorUnits(minor);
  return Number.isInteger(pkr) ? String(pkr) : String(pkr);
}

/**
 * Builds an editable AdmissionFeePackageFormState pre-filled with the selected class's
 * configured Fee Structure defaults (Monthly Tuition, Admission, Registration, Annual Dues,
 * AC Charges, Security Fee), falling back to school-wide fee-head defaults when set.
 */
export function defaultAdmissionPackageForClass(
  data: Pick<WorkspaceBootstrapData, "classes" | "fees">,
  classId: string | undefined | null,
  preserveSchedule?: Pick<
    AdmissionFeePackageFormState,
    "installments" | "startMonth" | "dueDate" | "issueFirstVoucherNow"
  >
): AdmissionFeePackageFormState {
  const base = defaultAdmissionPackageState();
  const next: AdmissionFeePackageFormState = preserveSchedule
    ? {
        ...base,
        installments: preserveSchedule.installments,
        startMonth: preserveSchedule.startMonth,
        dueDate: preserveSchedule.dueDate,
        issueFirstVoucherNow: preserveSchedule.issueFirstVoucherNow,
      }
    : base;

  if (!classId) return next;

  const cls = data.classes.find((c) => c.id === classId);
  const headById = new Map(data.fees.feeHeads.map((h) => [h.id, h]));
  const headByCode = new Map(data.fees.feeHeads.map((h) => [h.code, h]));

  const amountByCode = new Map<string, number>();
  for (const st of data.fees.structures) {
    if (st.classId !== classId || st.amountMinor <= 0) continue;
    const head = headById.get(st.feeHeadId);
    if (!head) continue;
    // Prefer MONTHLY for TUITION if multiple frequencies exist
    if (!amountByCode.has(head.code) || (head.code === "TUITION" && st.frequency === "MONTHLY")) {
      amountByCode.set(head.code, st.amountMinor);
    }
  }

  const getDefaultMinor = (code: string, fallbackMinor = 0): number => {
    const classVal = amountByCode.get(code);
    if (classVal && classVal > 0) return classVal;
    if (fallbackMinor > 0) return fallbackMinor;
    const headDefault = headByCode.get(code)?.defaultAmountMinor ?? 0;
    return headDefault > 0 ? headDefault : 0;
  };

  next.tuitionFeePkr = minorToEditablePkr(
    getDefaultMinor("TUITION", cls?.monthlyTuitionMinor ?? 0)
  );
  next.admissionFeePkr = minorToEditablePkr(getDefaultMinor("ADMISSION"));
  next.registrationFeePkr = minorToEditablePkr(getDefaultMinor("REGISTRATION"));
  next.annualDuesPkr = minorToEditablePkr(getDefaultMinor("ANNUAL_DUES"));
  next.acChargesPkr = minorToEditablePkr(getDefaultMinor("AC_CHARGES"));
  next.securityFeePkr = minorToEditablePkr(getDefaultMinor("SECURITY"));

  return next;
}

function parsePkr(raw: string): number {
  const n = Number(raw || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function computeAdmissionChargesOnlyPkr(state: AdmissionFeePackageFormState): number {
  return (
    parsePkr(state.admissionFeePkr) +
    parsePkr(state.registrationFeePkr) +
    parsePkr(state.annualDuesPkr) +
    parsePkr(state.acChargesPkr) +
    parsePkr(state.securityFeePkr)
  );
}

export function computeAdmissionPackageTotalPkr(state: AdmissionFeePackageFormState): number {
  return parsePkr(state.tuitionFeePkr) + computeAdmissionChargesOnlyPkr(state);
}

export function buildAdmissionPackagePayload(state: AdmissionFeePackageFormState) {
  const tuitionFeePkr = parsePkr(state.tuitionFeePkr);
  return {
    tuitionFeePkr,
    admissionFeePkr: parsePkr(state.admissionFeePkr),
    registrationFeePkr: parsePkr(state.registrationFeePkr),
    annualDuesPkr: parsePkr(state.annualDuesPkr),
    acChargesPkr: parsePkr(state.acChargesPkr),
    securityFeePkr: parsePkr(state.securityFeePkr),
    installments: state.installments,
    startMonth: state.startMonth,
    dueDate: state.issueFirstVoucherNow ? state.dueDate : undefined,
    issueFirstVoucherNow: state.issueFirstVoucherNow,
    includeMonthlyTuition: tuitionFeePkr > 0 ? false : state.includeMonthlyTuition,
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
  defaultsLabel,
  onResetDefaults,
}: {
  value: AdmissionFeePackageFormState;
  onChange: (next: AdmissionFeePackageFormState) => void;
  compact?: boolean;
  defaultsLabel?: string;
  onResetDefaults?: () => void;
}) {
  const tuitionPkr = parsePkr(value.tuitionFeePkr);
  const annualDuesPkr = parsePkr(value.annualDuesPkr);
  const otherUpfrontPkr =
    parsePkr(value.admissionFeePkr) +
    parsePkr(value.registrationFeePkr) +
    parsePkr(value.acChargesPkr) +
    parsePkr(value.securityFeePkr);
  const upfrontTotalPkr = tuitionPkr + otherUpfrontPkr;
  const totalPkr = upfrontTotalPkr + annualDuesPkr;
  const annualPerInst =
    annualDuesPkr > 0 ? Math.floor(annualDuesPkr / value.installments) : 0;
  const annualLastInst =
    annualDuesPkr > 0
      ? annualDuesPkr - annualPerInst * (value.installments - 1)
      : 0;
  const voucherOnePkr =
    upfrontTotalPkr + (value.installments === 1 ? annualDuesPkr : annualPerInst);

  const setNum = (field: keyof AdmissionFeePackageFormState) => (raw: string) => {
    const clean = raw.replace(/[^0-9.]/g, "");
    onChange({ ...value, [field]: clean });
  };

  return (
    <div className="space-y-3">
      {(defaultsLabel || onResetDefaults) && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-md-on-surface-variant">
          <span>
            {defaultsLabel || "Class fee defaults pre-filled — edit any amount below for this student."}
          </span>
          {onResetDefaults && (
            <button
              type="button"
              onClick={onResetDefaults}
              className="inline-flex items-center gap-1 font-semibold text-md-primary hover:underline cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset to defaults</span>
            </button>
          )}
        </div>
      )}

      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          compact ? "lg:grid-cols-3" : "lg:grid-cols-3"
        } gap-2.5`}
      >
        <label className="block text-xs space-y-1">
          <span className="text-md-on-surface-variant font-medium">
            Monthly Tuition Fee (PKR)
          </span>
          <input
            type="text"
            inputMode="decimal"
            placeholder="0"
            value={value.tuitionFeePkr}
            onChange={(e) => setNum("tuitionFeePkr")(e.target.value)}
            className={`${inputClass} w-full font-mono`}
          />
        </label>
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
            Annual Dues Installments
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

      <p className="text-[11px] text-md-on-surface-variant">
        Only <strong>Annual Dues</strong> are split into installments; Tuition, Admission, Registration, AC Charges &amp; Security Fee are billed in full on Voucher #1.
      </p>

      <div className="flex flex-wrap items-center gap-4 pt-1">
        <label className="inline-flex items-center gap-2 text-xs text-md-on-surface cursor-pointer select-none">
          <Checkbox
            checked={value.issueFirstVoucherNow}
            onChange={(next) => onChange({ ...value, issueFirstVoucherNow: next })}
            ariaLabel="Issue first fee voucher immediately"
          />
          <span>Issue Voucher #1 now (with selected due date)</span>
        </label>
      </div>

      {totalPkr > 0 && (
        <div className="rounded-xl bg-md-surface-container-low px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="space-y-0.5">
            <div className="font-semibold text-md-on-surface">
              Total Charges:{" "}
              <span className="font-mono text-md-primary">
                PKR {totalPkr.toLocaleString("en-PK")}
              </span>
              {value.issueFirstVoucherNow && value.installments > 1 && annualDuesPkr > 0 && (
                <span className="ml-2 font-normal text-md-on-surface-variant">
                  (Voucher #1 now:{" "}
                  <strong className="font-mono text-md-on-surface">
                    PKR {voucherOnePkr.toLocaleString("en-PK")}
                  </strong>
                  )
                </span>
              )}
            </div>
            <div className="text-md-on-surface-variant">
              {upfrontTotalPkr > 0 && (
                <span>
                  Full on {value.startMonth}: PKR {upfrontTotalPkr.toLocaleString("en-PK")}
                  {annualDuesPkr > 0 ? " · " : value.issueFirstVoucherNow ? ` · Due ${value.dueDate}` : ""}
                </span>
              )}
              {annualDuesPkr > 0 &&
                (value.installments === 1
                  ? `Annual Dues billed in full in ${value.startMonth}${
                      value.issueFirstVoucherNow ? ` · Due ${value.dueDate}` : ""
                    }`
                  : `Annual Dues in ${value.installments} monthly instalments: ${Array.from(
                      { length: value.installments },
                      (_, i) =>
                        `${addMonthIso(value.startMonth, i)}: PKR ${(i === value.installments - 1
                          ? annualLastInst
                          : annualPerInst
                        ).toLocaleString("en-PK")}`
                    ).join(" · ")}`)}
            </div>
          </div>
          {parsePkr(value.securityFeePkr) > 0 && (
            <StatusChip label="Security tracked as Refundable Deposit" variant="success" />
          )}
        </div>
      )}
    </div>
  );
}
