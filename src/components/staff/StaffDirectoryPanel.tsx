"use client";

import React, { useEffect, useMemo, useState } from "react";
import { FileDown, Pencil, Plus, Trash2, UserPlus, Wallet } from "lucide-react";
import { Button, Card, ConfirmDialog, EmptyState, M3Select, PaginationBar, StatusChip } from "@/components/ui/m3";
import { withPdfModule, type PdfSchoolInfo } from "@/lib/pdf/school-info";
import {
  fromRupeeInput,
  inputClass,
  MODE_LABEL,
  pkr,
  staffApi,
  toRupeeInput,
  type PaymentMode,
  type StaffDirectory,
  type StaffMember,
} from "./staff-api";

type ProfileForm = {
  employeeCode: string;
  fullName: string;
  fatherName: string;
  cnic: string;
  phone: string;
  email: string;
  address: string;
  designation: string;
  department: string;
  joinDate: string;
  leaveDate: string;
  status: "ACTIVE" | "LEFT";
  userId: string;
  notes: string;
};

const emptyProfile: ProfileForm = {
  employeeCode: "",
  fullName: "",
  fatherName: "",
  cnic: "",
  phone: "",
  email: "",
  address: "",
  designation: "",
  department: "",
  joinDate: "",
  leaveDate: "",
  status: "ACTIVE",
  userId: "",
  notes: "",
};

function monthlyNet(s: StaffMember, components: StaffDirectory["components"]) {
  if (!s.salary) return null;
  const kind = new Map(components.map((c) => [c.id, c.kind]));
  return s.salary.items.reduce(
    (t, i) => (kind.get(i.componentId) === "DEDUCTION" ? t - i.amountMinor : t + i.amountMinor),
    s.salary.basicMinor
  );
}

export default function StaffDirectoryPanel({
  directory,
  school,
  canManageStaff,
  canManagePayroll,
  onReload,
  onNotify,
}: {
  directory: StaffDirectory | null;
  school: PdfSchoolInfo;
  canManageStaff: boolean;
  canManagePayroll: boolean;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [filter, setFilter] = useState<"ACTIVE" | "LEFT" | "ALL">("ACTIVE");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<{ id: string | null; form: ProfileForm } | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof ProfileForm, string>>>({});
  const [salaryFor, setSalaryFor] = useState<StaffMember | null>(null);
  const [deleting, setDeleting] = useState<StaffMember | null>(null);
  const [busy, setBusy] = useState(false);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const showSalary = Boolean(directory?.staff.some((s) => s.salary));
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (directory?.staff ?? []).filter(
      (s) =>
        (filter === "ALL" || s.status === filter) &&
        (!q ||
          [s.fullName, s.employeeCode, s.designation, s.department, s.phone].some((v) => v.toLowerCase().includes(q)))
    );
  }, [directory, filter, search]);

  useEffect(() => {
    setPage(1);
  }, [filter, search]);

  const pagedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return rows.slice(start, start + pageSize);
  }, [rows, page, pageSize]);

  const unlinkedLogins = useMemo(() => {
    const linked = new Set((directory?.staff ?? []).map((s) => s.userId).filter(Boolean));
    return (directory?.loginUsers ?? []).filter((u) => !linked.has(u.id) && u.role !== "PARENT");
  }, [directory]);

  function openEdit(s: StaffMember | null) {
    setErrors({});
    setEditing({
      id: s?.id ?? null,
      form: s
        ? {
            employeeCode: s.employeeCode,
            fullName: s.fullName,
            fatherName: s.fatherName,
            cnic: s.cnic,
            phone: s.phone,
            email: s.email,
            address: s.address,
            designation: s.designation,
            department: s.department,
            joinDate: s.joinDate ?? "",
            leaveDate: s.leaveDate ?? "",
            status: s.status,
            userId: s.userId ?? "",
            notes: s.notes,
          }
        : { ...emptyProfile, joinDate: new Date().toISOString().slice(0, 10) },
    });
  }

  async function saveProfile() {
    if (!editing) return;
    const f = editing.form;
    const errs: typeof errors = {};
    if (f.fullName.trim().length < 2) errs.fullName = "Enter the staff member's name.";
    if (f.cnic && !/^\d{5}-?\d{7}-?\d$/.test(f.cnic.trim())) errs.cnic = "CNIC should look like 12345-1234567-1.";
    if (f.leaveDate && f.joinDate && f.leaveDate < f.joinDate) errs.leaveDate = "Leaving date is before the joining date.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const body = { ...f, joinDate: f.joinDate || null, leaveDate: f.leaveDate || null, userId: f.userId || null };
      if (editing.id) {
        await staffApi(`/api/tenant/staff/${editing.id}`, { method: "PATCH", json: body });
        onNotify(`Saved ${f.fullName}.`);
      } else {
        await staffApi("/api/tenant/staff", { method: "POST", json: body });
        onNotify(`Added ${f.fullName}.`);
      }
      setEditing(null);
      await onReload();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function importLogins() {
    setBusy(true);
    try {
      const res = await staffApi<{ created: number }>("/api/tenant/staff/import-logins", { method: "POST" });
      onNotify(res.created ? `Created ${res.created} staff profile(s) from login accounts.` : "Every login already has a staff profile.");
      await onReload();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    try {
      await staffApi(`/api/tenant/staff/${deleting.id}`, { method: "DELETE" });
      onNotify(`Deleted ${deleting.fullName}.`);
      setDeleting(null);
      await onReload();
    } catch (e) {
      onNotify((e as Error).message);
      setDeleting(null);
    } finally {
      setBusy(false);
    }
  }

  const field = (key: keyof ProfileForm, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) =>
    editing && (
      <label className="block text-xs space-y-1">
        <span className="text-md-on-surface-variant">{label}</span>
        <input
          {...props}
          value={editing.form[key]}
          aria-invalid={errors[key] ? true : undefined}
          onChange={(e) => setEditing({ ...editing, form: { ...editing.form, [key]: e.target.value } })}
          className={`${inputClass} w-full ${errors[key] ? "border-md-error ring-2 ring-md-error/15" : ""}`}
        />
        {errors[key] && <span className="text-md-error">{errors[key]}</span>}
      </label>
    );

  return (
    <div className="space-y-6">
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              placeholder="Search name, code, designation…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search staff"
              className={`${inputClass} w-64 max-w-full`}
            />
            <M3Select
              ariaLabel="Status filter"
              value={filter}
              onChange={(v) => setFilter(v as typeof filter)}
              options={[
                { value: "ACTIVE", label: "Current staff" },
                { value: "LEFT", label: "Left" },
                { value: "ALL", label: "All" },
              ]}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="tonal"
              size="sm"
              disabled={rows.length === 0}
              icon={<FileDown className="w-4 h-4" />}
              onClick={async () => {
                const ok = await withPdfModule(
                  (pdf) =>
                    pdf.downloadStaffDirectoryPdf(
                      school,
                      rows.map((s) => ({
                        employeeCode: s.employeeCode,
                        fullName: s.fullName,
                        designation: s.designation,
                        department: s.department,
                        phone: s.phone,
                        joiningDate: s.joinDate,
                        status: s.status,
                      }))
                    ),
                  onNotify
                );
                if (ok) onNotify(`Downloaded Staff Directory PDF (${rows.length} staff).`);
              }}
            >
              Staff PDF
            </Button>
            {canManageStaff && (
              <>
                {unlinkedLogins.length > 0 && (
                  <Button variant="outlined" size="sm" disabled={busy} onClick={importLogins} icon={<UserPlus className="w-4 h-4" />}>
                    Add {unlinkedLogins.length} from logins
                  </Button>
                )}
                <Button variant="filled" size="sm" onClick={() => openEdit(null)} icon={<Plus className="w-4 h-4" />}>
                  Add staff
                </Button>
              </>
            )}
          </div>
        </div>

        {!directory ? (
          <p className="text-sm text-md-on-surface-variant">Loading staff…</p>
        ) : rows.length === 0 ? (
          <EmptyState
            title={directory.staff.length ? "No staff match" : "No staff profiles yet"}
            subtitle={
              directory.staff.length
                ? "Try another search or filter."
                : "Add teachers, admin staff, guards and drivers here. Staff don't need a login to be paid."
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm md-table">
              <thead>
                <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Code</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Name</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Designation</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Phone</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Login</th>
                  {showSalary && <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Monthly pay</th>}
                  {showSalary && <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Advance due</th>}
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-md-divider/60">
                {pagedRows.map((s) => {
                  const net = monthlyNet(s, directory.components);
                  return (
                    <tr key={s.id}>
                      <td className="py-2.5 px-3 font-mono text-xs whitespace-nowrap">{s.employeeCode}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium">{s.fullName}</div>
                        {s.department && <div className="text-xs text-md-on-surface-variant">{s.department}</div>}
                      </td>
                      <td className="py-2.5 px-3">{s.designation || "—"}</td>
                      <td className="py-2.5 px-3 text-xs whitespace-nowrap">{s.phone || "—"}</td>
                      <td className="py-2.5 px-3 text-xs whitespace-nowrap">{s.login?.username ? `@${s.login.username}` : <span className="text-md-on-surface-variant">No login</span>}</td>
                      {showSalary && (
                        <td className="py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap">
                          {net === null ? "—" : s.salary && s.salary.basicMinor === 0 && net === 0 ? <span className="italic text-md-on-surface-variant">Not set</span> : pkr(net)}
                        </td>
                      )}
                      {showSalary && (
                        <td className="py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap">
                          {s.salary?.advanceOutstandingMinor ? pkr(s.salary.advanceOutstandingMinor) : "—"}
                        </td>
                      )}
                      <td className="py-2.5 px-3">
                        <StatusChip label={s.status === "ACTIVE" ? "Active" : "Left"} variant={s.status === "ACTIVE" ? "success" : "neutral"} />
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex justify-end gap-1">
                          {canManagePayroll && (
                            <Button variant="text" size="sm" onClick={() => setSalaryFor(s)} icon={<Wallet className="w-4 h-4" />}>
                              Salary
                            </Button>
                          )}
                          {canManageStaff && (
                            <>
                              <Button variant="icon" size="sm" aria-label={`Edit ${s.fullName}`} onClick={() => openEdit(s)} icon={<Pencil className="w-4 h-4" />} />
                              <Button variant="icon" size="sm" aria-label={`Delete ${s.fullName}`} onClick={() => setDeleting(s)} icon={<Trash2 className="w-4 h-4" />} />
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > 0 && (
          <PaginationBar
            page={page}
            pageSize={pageSize}
            total={rows.length}
            onPageChange={setPage}
            onPageSizeChange={(next) => {
              setPageSize(next);
              setPage(1);
            }}
            itemLabel="staff"
          />
        )}
      </Card>

      {editing && (
        <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] md-anim-fade flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <Card className="w-full max-w-2xl max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog">
            <h3 className="text-base font-semibold">{editing.id ? `Edit ${editing.form.fullName}` : "Add staff member"}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {field("fullName", "Full name *", { maxLength: 120, autoFocus: true })}
              {field("fatherName", "Father / husband name", { maxLength: 120 })}
              {field("designation", "Designation", { maxLength: 80, placeholder: "e.g. Senior Teacher, Clerk, Guard" })}
              {field("department", "Department", { maxLength: 80, placeholder: "e.g. Academics, Admin" })}
              {field("cnic", "CNIC", { maxLength: 15, placeholder: "12345-1234567-1" })}
              {field("phone", "Phone", { maxLength: 30, inputMode: "tel" })}
              {field("email", "Email", { maxLength: 120, type: "email" })}
              {field("employeeCode", "Employee code", { maxLength: 30, placeholder: "Leave blank to auto-number" })}
              {field("joinDate", "Joining date", { type: "date" })}
              {field("leaveDate", "Leaving date", { type: "date" })}
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Status</span>
                <M3Select
                  ariaLabel="Status"
                  value={editing.form.status}
                  onChange={(v) => setEditing({ ...editing, form: { ...editing.form, status: v as "ACTIVE" | "LEFT" } })}
                  options={[
                    { value: "ACTIVE", label: "Active" },
                    { value: "LEFT", label: "Left the school" },
                  ]}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Linked login (optional)</span>
                <M3Select
                  ariaLabel="Linked login"
                  value={editing.form.userId}
                  onChange={(v) => setEditing({ ...editing, form: { ...editing.form, userId: v } })}
                  options={[
                    { value: "", label: "No login" },
                    ...(directory?.loginUsers ?? [])
                      .filter((u) => u.id === editing.form.userId || unlinkedLogins.some((x) => x.id === u.id))
                      .map((u) => ({ value: u.id, label: `${u.fullName} (@${u.username})` })),
                  ]}
                />
              </label>
              <div className="sm:col-span-2">{field("address", "Address", { maxLength: 300 })}</div>
              <div className="sm:col-span-2">{field("notes", "Notes", { maxLength: 500 })}</div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="text" onClick={() => setEditing(null)} disabled={busy}>
                Cancel
              </Button>
              <Button variant="filled" onClick={saveProfile} disabled={busy}>
                {busy ? "Saving…" : editing.id ? "Save" : "Add staff"}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {salaryFor && directory && (
        <SalaryModal
          staff={salaryFor}
          components={directory.components}
          onClose={() => setSalaryFor(null)}
          onSaved={async () => {
            setSalaryFor(null);
            await onReload();
          }}
          onNotify={onNotify}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        title={`Delete ${deleting?.fullName ?? ""}?`}
        description="This removes the staff profile. Staff with payroll history can't be deleted; set them to 'Left' instead. Their login (if any) is not affected."
        confirmLabel="Delete"
        danger
        busy={busy}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

function SalaryModal({
  staff,
  components,
  onClose,
  onSaved,
  onNotify,
}: {
  staff: StaffMember;
  components: StaffDirectory["components"];
  onClose: () => void;
  onSaved: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const current = staff.salary;
  const [basic, setBasic] = useState(toRupeeInput(current?.basicMinor ?? 0));
  const [mode, setMode] = useState<PaymentMode>(current?.paymentMode ?? "CASH");
  const [bankName, setBankName] = useState(current?.bankName ?? "");
  const [bankAccount, setBankAccount] = useState(current?.bankAccount ?? "");
  const [amounts, setAmounts] = useState<Record<string, string>>(
    Object.fromEntries((current?.items ?? []).map((i) => [i.componentId, toRupeeInput(i.amountMinor)]))
  );
  const [busy, setBusy] = useState(false);

  const basicMinor = fromRupeeInput(basic);
  const parsed = components.map((c) => ({ c, minor: fromRupeeInput(amounts[c.id] ?? "") }));
  const invalid = Number.isNaN(basicMinor) || parsed.some((p) => Number.isNaN(p.minor));
  const earnings = parsed.filter((p) => p.c.kind === "EARNING").reduce((t, p) => t + (p.minor || 0), 0);
  const deductions = parsed.filter((p) => p.c.kind === "DEDUCTION").reduce((t, p) => t + (p.minor || 0), 0);

  async function save() {
    if (invalid) return onNotify("Enter amounts as numbers, e.g. 45000.");
    setBusy(true);
    try {
      await staffApi(`/api/tenant/staff/${staff.id}/salary`, {
        method: "PUT",
        json: {
          basicMinor,
          paymentMode: mode,
          bankName,
          bankAccount,
          items: parsed.filter((p) => p.minor > 0).map((p) => ({ componentId: p.c.id, amountMinor: p.minor })),
        },
      });
      onNotify(`Saved salary for ${staff.fullName}.`);
      await onSaved();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const money = (label: string, value: string, onChange: (v: string) => void, key?: string) => (
    <label key={key} className="flex items-center justify-between gap-3 text-sm">
      <span>{label}</span>
      <input
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="0"
        aria-label={label}
        aria-invalid={Number.isNaN(fromRupeeInput(value)) || undefined}
        className={`${inputClass} w-36 text-right font-mono ${Number.isNaN(fromRupeeInput(value)) ? "border-md-error" : ""}`}
      />
    </label>
  );

  return (
    <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] md-anim-fade flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <Card className="w-full max-w-lg max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog">
        <div>
          <h3 className="text-base font-semibold">Monthly salary · {staff.fullName}</h3>
          <p className="text-xs text-md-on-surface-variant">Amounts in PKR per month. Changes apply to payroll runs you generate or recalculate after saving.</p>
        </div>
        <div className="space-y-2">
          {money("Basic salary", basic, setBasic)}
          {components.filter((c) => c.kind === "EARNING").map((c) =>
            money(c.name, amounts[c.id] ?? "", (v) => setAmounts({ ...amounts, [c.id]: v }), c.id)
          )}
          {components.some((c) => c.kind === "DEDUCTION") && (
            <div className="pt-2 text-xs font-semibold text-md-on-surface-variant">Withheld every month</div>
          )}
          {components.filter((c) => c.kind === "DEDUCTION").map((c) =>
            money(c.name, amounts[c.id] ?? "", (v) => setAmounts({ ...amounts, [c.id]: v }), c.id)
          )}
          {components.length === 0 && (
            <p className="text-xs text-md-on-surface-variant">Add allowances such as house rent, and withholdings such as tax or EOBI, under the Salary heads tab.</p>
          )}
        </div>
        {!invalid && (
          <div className="rounded-xl bg-md-surface-container p-3 text-sm flex justify-between">
            <span>Monthly net before attendance and advances</span>
            <strong className="font-mono">{pkr((basicMinor || 0) + earnings - deductions)}</strong>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="block text-xs space-y-1">
            <span className="text-md-on-surface-variant">Paid by</span>
            <M3Select
              ariaLabel="Paid by"
              value={mode}
              onChange={(v) => setMode(v as PaymentMode)}
              options={(["CASH", "BANK_TRANSFER"] as const).map((m) => ({ value: m, label: MODE_LABEL[m] }))}
            />
          </label>
          {mode === "BANK_TRANSFER" && (
            <>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Bank</span>
                <input value={bankName} maxLength={80} onChange={(e) => setBankName(e.target.value)} className={`${inputClass} w-full`} />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Account / IBAN</span>
                <input value={bankAccount} maxLength={40} onChange={(e) => setBankAccount(e.target.value)} className={`${inputClass} w-full font-mono`} />
              </label>
            </>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="text" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="filled" onClick={save} disabled={busy || invalid}>
            {busy ? "Saving…" : "Save salary"}
          </Button>
        </div>
      </Card>
    </div>
  );
}
