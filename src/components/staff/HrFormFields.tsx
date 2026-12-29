"use client";

import React, { useEffect, useId, useRef } from "react";
import { Briefcase, GraduationCap, Plus, Trash2, Upload, User, Wallet, X } from "lucide-react";
import { Button } from "@/components/ui/m3";
import {
  fromRupeeInput,
  inputClass,
  pkr,
  type PaymentMode,
  type SalaryComponent,
  type StaffEducationEntry,
  type StaffExperienceEntry,
} from "./staff-api";

const MAX_PHOTO_FILE_BYTES = 5 * 1024 * 1024;
const MAX_PHOTO_DATA_URI_LEN = 165_000;
const PHOTO_DIM = 300;

export function HrModal({
  open,
  onClose,
  title,
  maxWidth = "max-w-3xl",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-(--md-scrim) backdrop-blur-[2px] md-anim-fade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div
        className={`w-full ${maxWidth} max-h-[90vh] flex flex-col rounded-[28px] bg-md-surface-container-lowest border border-md-outline-variant/60 shadow-(--md-elevation-3) overflow-hidden md-anim-dialog`}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-md-divider shrink-0">
          <h3 id={titleId} className="text-base font-bold truncate">{title}</h3>
          <Button variant="icon" aria-label="Close modal" onClick={onClose} className="w-8! h-8!">
            <X className="w-4 h-4" />
          </Button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export async function optimizeStaffPhoto(file: File): Promise<string> {
  if (file.size > MAX_PHOTO_FILE_BYTES) {
    throw new Error("Photo must be 5 MB or smaller.");
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("Could not read image. Choose a JPG, PNG, or WebP photo."));
      i.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = PHOTO_DIM;
    canvas.height = PHOTO_DIM;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable in this browser.");
    const side = Math.min(img.naturalWidth || 1, img.naturalHeight || 1);
    const sx = ((img.naturalWidth || side) - side) / 2;
    const sy = ((img.naturalHeight || side) - side) / 2;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, PHOTO_DIM, PHOTO_DIM);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, PHOTO_DIM, PHOTO_DIM);
    let dataUrl = canvas.toDataURL("image/jpeg", 0.8);
    if (dataUrl.length > MAX_PHOTO_DATA_URI_LEN) {
      dataUrl = canvas.toDataURL("image/jpeg", 0.62);
    }
    if (dataUrl.length > MAX_PHOTO_DATA_URI_LEN) {
      throw new Error("Image is still too large after compression.");
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function StaffPhotoPicker({
  photoUrl,
  onChange,
  onError,
  label = "Passport Photo (optional)",
}: {
  photoUrl: string;
  onChange: (dataUrl: string) => void;
  onError?: (msg: string) => void;
  label?: string;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const optimized = await optimizeStaffPhoto(file);
      onChange(optimized);
    } catch (err) {
      onError?.((err as Error).message || "Could not process photo.");
    }
  }

  return (
    <div className="flex items-center gap-3.5">
      <div className="w-16 h-16 rounded-2xl bg-md-surface-container border border-md-outline-variant overflow-hidden flex items-center justify-center shrink-0">
        {photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrl} alt="Staff photo" className="w-full h-full object-cover" />
        ) : (
          <User className="w-7 h-7 text-md-on-surface-variant/60" />
        )}
      </div>
      <div className="space-y-1.5">
        <div className="text-xs font-medium text-md-on-surface">{label}</div>
        <div className="flex flex-wrap gap-2">
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={onPick}
            className="hidden"
          />
          <Button
            type="button"
            variant="tonal"
            size="sm"
            icon={<Upload className="w-3.5 h-3.5" />}
            onClick={() => inputRef.current?.click()}
          >
            {photoUrl ? "Change photo" : "Upload photo"}
          </Button>
          {photoUrl && (
            <Button
              type="button"
              variant="text"
              size="sm"
              onClick={() => onChange("")}
            >
              Remove
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export function EducationHistoryEditor({
  entries,
  onChange,
}: {
  entries: StaffEducationEntry[];
  onChange: (next: StaffEducationEntry[]) => void;
}) {
  const addRow = () =>
    onChange([...entries, { degree: "", institution: "", fieldOfStudy: "", year: "", grade: "" }]);
  const update = (idx: number, patch: Partial<StaffEducationEntry>) =>
    onChange(entries.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  const remove = (idx: number) => onChange(entries.filter((_, i) => i !== idx));

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-md-on-surface">
          <GraduationCap className="w-4 h-4 text-md-primary" />
          Education & Degrees
        </div>
        <Button type="button" variant="tonal" size="sm" icon={<Plus className="w-3.5 h-3.5" />} onClick={addRow}>
          Add degree
        </Button>
      </div>
      {entries.length === 0 ? (
        <p className="text-xs text-md-on-surface-variant rounded-xl bg-md-surface-container-low px-3 py-2.5">
          Add degrees, diplomas, or teaching certifications (e.g., BS Computer Science, M.A English, B.Ed).
        </p>
      ) : (
        <div className="space-y-2">
          {entries.map((row, idx) => (
            <div
              key={idx}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-2.5 rounded-xl bg-md-surface-container-low border border-md-outline-variant/40"
            >
              <input
                value={row.degree}
                aria-label={`Degree ${idx + 1}`}
                onChange={(e) => update(idx, { degree: e.target.value })}
                placeholder="Degree (e.g. M.Phil / BS / B.Ed)"
                maxLength={100}
                className={`${inputClass} sm:col-span-3`}
              />
              <input
                value={row.fieldOfStudy}
                aria-label={`Major or subject ${idx + 1}`}
                onChange={(e) => update(idx, { fieldOfStudy: e.target.value })}
                placeholder="Major / Subject"
                maxLength={100}
                className={`${inputClass} sm:col-span-3`}
              />
              <input
                value={row.institution}
                aria-label={`University or board ${idx + 1}`}
                onChange={(e) => update(idx, { institution: e.target.value })}
                placeholder="University / Board"
                maxLength={140}
                className={`${inputClass} sm:col-span-3`}
              />
              <input
                value={row.year}
                aria-label={`Passing year ${idx + 1}`}
                onChange={(e) => update(idx, { year: e.target.value })}
                placeholder="Year (2022)"
                maxLength={20}
                className={`${inputClass} sm:col-span-1 min-w-[72px]`}
              />
              <div className="sm:col-span-2 flex gap-1.5">
                <input
                  value={row.grade}
                  aria-label={`Grade or CGPA ${idx + 1}`}
                  onChange={(e) => update(idx, { grade: e.target.value })}
                  placeholder="CGPA / Div"
                  maxLength={40}
                  className={`${inputClass} w-full`}
                />
                <Button
                  type="button"
                  variant="icon"
                  onClick={() => remove(idx)}
                  aria-label={`Remove degree ${idx + 1}`}
                  className="w-8! h-8! shrink-0 hover:text-md-error!"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ExperienceHistoryEditor({
  entries,
  onChange,
}: {
  entries: StaffExperienceEntry[];
  onChange: (next: StaffExperienceEntry[]) => void;
}) {
  const addRow = () =>
    onChange([...entries, { organization: "", role: "", fromYear: "", toYear: "", highlights: "" }]);
  const update = (idx: number, patch: Partial<StaffExperienceEntry>) =>
    onChange(entries.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  const remove = (idx: number) => onChange(entries.filter((_, i) => i !== idx));

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-md-on-surface">
          <Briefcase className="w-4 h-4 text-md-primary" />
          Work & Teaching Experience
        </div>
        <Button type="button" variant="tonal" size="sm" icon={<Plus className="w-3.5 h-3.5" />} onClick={addRow}>
          Add experience
        </Button>
      </div>
      {entries.length === 0 ? (
        <p className="text-xs text-md-on-surface-variant rounded-xl bg-md-surface-container-low px-3 py-2.5">
          Add previous schools, academies, or employers (leave empty for fresh graduates).
        </p>
      ) : (
        <div className="space-y-2">
          {entries.map((row, idx) => (
            <div
              key={idx}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-2.5 rounded-xl bg-md-surface-container-low border border-md-outline-variant/40"
            >
              <input
                value={row.organization}
                aria-label={`Organization ${idx + 1}`}
                onChange={(e) => update(idx, { organization: e.target.value })}
                placeholder="School / Organization"
                maxLength={140}
                className={`${inputClass} sm:col-span-4`}
              />
              <input
                value={row.role}
                aria-label={`Role ${idx + 1}`}
                onChange={(e) => update(idx, { role: e.target.value })}
                placeholder="Role / Designation"
                maxLength={100}
                className={`${inputClass} sm:col-span-4`}
              />
              <input
                value={row.fromYear}
                aria-label={`From year ${idx + 1}`}
                onChange={(e) => update(idx, { fromYear: e.target.value })}
                placeholder="From (2021)"
                maxLength={20}
                className={`${inputClass} sm:col-span-2`}
              />
              <input
                value={row.toYear}
                aria-label={`To year ${idx + 1}`}
                onChange={(e) => update(idx, { toYear: e.target.value })}
                placeholder="To (2025)"
                maxLength={20}
                className={`${inputClass} sm:col-span-2`}
              />
              <div className="sm:col-span-12 flex gap-1.5">
                <input
                  value={row.highlights}
                  aria-label={`Highlights ${idx + 1}`}
                  onChange={(e) => update(idx, { highlights: e.target.value })}
                  placeholder="Subjects taught / key responsibilities"
                  maxLength={240}
                  className={`${inputClass} w-full`}
                />
                <Button
                  type="button"
                  variant="icon"
                  onClick={() => remove(idx)}
                  aria-label={`Remove experience ${idx + 1}`}
                  className="w-8! h-8! shrink-0 hover:text-md-error!"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export interface SalaryPackageDraft {
  basic: string;
  paymentMode: PaymentMode;
  bankName: string;
  bankAccount: string;
  amounts: Record<string, string>;
}

export function SalaryPackageEditor({
  value,
  components,
  onChange,
  title = "Monthly Salary Package",
}: {
  value: SalaryPackageDraft;
  components: SalaryComponent[];
  onChange: (next: SalaryPackageDraft) => void;
  title?: string;
}) {
  const basicMinor = fromRupeeInput(value.basic);
  const earningsMinor = components
    .filter((c) => c.kind === "EARNING")
    .reduce((sum, c) => {
      const m = fromRupeeInput(value.amounts[c.id] ?? "");
      return sum + (Number.isNaN(m) ? 0 : m);
    }, 0);
  const deductionsMinor = components
    .filter((c) => c.kind === "DEDUCTION")
    .reduce((sum, c) => {
      const m = fromRupeeInput(value.amounts[c.id] ?? "");
      return sum + (Number.isNaN(m) ? 0 : m);
    }, 0);
  const grossMinor = (Number.isNaN(basicMinor) ? 0 : basicMinor) + earningsMinor;
  const netMinor = Math.max(0, grossMinor - deductionsMinor);

  const earnings = components.filter((c) => c.kind === "EARNING");
  const deductions = components.filter((c) => c.kind === "DEDUCTION");

  return (
    <div className="space-y-3 rounded-2xl bg-md-surface-container-low p-3.5 border border-md-outline-variant/50">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-md-on-surface">
          <Wallet className="w-4 h-4 text-md-primary" />
          {title}
        </div>
        <div className="flex flex-wrap gap-3 text-xs">
          <span>
            Gross: <strong className="tabular-nums">{pkr(grossMinor)}</strong>
          </span>
          {deductionsMinor > 0 && (
            <span className="text-md-error">
              Deductions: <strong className="tabular-nums">-{pkr(deductionsMinor)}</strong>
            </span>
          )}
          <span className="text-md-primary">
            Est. Net: <strong className="tabular-nums">{pkr(netMinor)}</strong>
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <label className="block text-xs space-y-1">
          <span className="text-md-on-surface-variant">Basic salary (PKR)</span>
          <input
            type="number"
            min="0"
            step="100"
            value={value.basic}
            onChange={(e) => onChange({ ...value, basic: e.target.value })}
            placeholder="e.g. 45000"
            className={`${inputClass} w-full`}
          />
        </label>
        <label className="block text-xs space-y-1">
          <span className="text-md-on-surface-variant">Payment mode</span>
          <select
            value={value.paymentMode}
            onChange={(e) => onChange({ ...value, paymentMode: e.target.value as PaymentMode })}
            className={`${inputClass} w-full`}
          >
            <option value="CASH">Cash</option>
            <option value="BANK_TRANSFER">Bank transfer</option>
          </select>
        </label>
        <label className="block text-xs space-y-1">
          <span className="text-md-on-surface-variant">Bank name</span>
          <input
            value={value.bankName}
            maxLength={80}
            onChange={(e) => onChange({ ...value, bankName: e.target.value })}
            placeholder="e.g. Meezan / HBL"
            className={`${inputClass} w-full`}
          />
        </label>
        <label className="block text-xs space-y-1">
          <span className="text-md-on-surface-variant">Account / IBAN</span>
          <input
            value={value.bankAccount}
            maxLength={40}
            onChange={(e) => onChange({ ...value, bankAccount: e.target.value })}
            placeholder="Account or IBAN"
            className={`${inputClass} w-full`}
          />
        </label>
      </div>

      {(earnings.length > 0 || deductions.length > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
          {[...earnings, ...deductions].map((c) => (
            <label key={c.id} className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant flex items-center justify-between gap-1">
                <span>{c.name}</span>
                <span className={c.kind === "EARNING" ? "text-md-success" : "text-md-error"}>
                  {c.kind === "EARNING" ? "+Allowance" : "-Deduction"}
                </span>
              </span>
              <input
                type="number"
                min="0"
                step="100"
                value={value.amounts[c.id] ?? ""}
                onChange={(e) =>
                  onChange({ ...value, amounts: { ...value.amounts, [c.id]: e.target.value } })
                }
                placeholder="0"
                className={`${inputClass} w-full`}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
