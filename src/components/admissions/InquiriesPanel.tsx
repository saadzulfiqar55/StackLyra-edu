"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FileDown, Plus, Search, UserPlus, X } from "lucide-react";
import { Button, Card, Checkbox, ConfirmDialog, EmptyState, M3Select, PaginationBar, StatCard, StatusChip } from "@/components/ui/m3";
import AdmissionFeePackageFields, {
  buildAdmissionPackagePayload,
  computeAdmissionPackageTotalPkr,
  defaultAdmissionPackageForClass,
  type AdmissionFeePackageFormState,
} from "@/components/fees/AdmissionFeePackageFields";
import { hasTenantPermission } from "@/core/auth/permissions";
import { schoolInfoFromBootstrap, withPdfModule } from "@/lib/pdf/school-info";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import {
  admApi,
  inputClass,
  textareaClass,
  SOURCE_LABEL,
  STATUS_LABEL,
  STATUS_VARIANT,
  todayIso,
  type FamilyMatch,
  type Inquiry,
  type InquirySource,
  type InquiryStatus,
} from "./admissions-api";

interface ListResponse {
  inquiries: Inquiry[];
  summary: { open: number; dueToday: number; thisMonth: number; admittedThisMonth: number };
  classes: Array<{ id: string; name: string }>;
  studyGroups: Array<{ id: string; classId: string; name: string }>;
}

type Filter = "OPEN" | "DUE" | "ALL" | InquiryStatus;

export default function InquiriesPanel({ data, onReload, onNotify }: { data: WorkspaceBootstrapData; onReload: () => Promise<void>; onNotify: (m: string) => void }) {
  const canAdmit = hasTenantPermission(data.actor.role, "sis:students:write");
  const [res, setRes] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState<Filter>("OPEN");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [editing, setEditing] = useState<Inquiry | "new" | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      setRes(await admApi<ListResponse>("/api/tenant/admissions/inquiries"));
    } catch (e) {
      const msg = (e as Error).message || "Could not load inquiries.";
      setLoadError(msg);
      onNotify(msg);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);
  useEffect(() => {
    void load();
  }, [load]);

  const today = todayIso();
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (res?.inquiries ?? []).filter((i) => {
      const open = !["ADMITTED", "CLOSED"].includes(i.status);
      if (filter === "OPEN" && !open) return false;
      if (filter === "DUE" && !(open && i.nextFollowUp && i.nextFollowUp <= today)) return false;
      if (!["OPEN", "DUE", "ALL"].includes(filter) && i.status !== filter) return false;
      return !t || i.studentName.toLowerCase().includes(t) || i.guardianName.toLowerCase().includes(t) || i.guardianPhone.includes(t) || i.inquiryNo.toLowerCase().includes(t);
    });
  }, [res, filter, q, today]);

  useEffect(() => {
    setPage(1);
  }, [filter, q]);

  const pagedShown = useMemo(() => {
    const start = (page - 1) * pageSize;
    return shown.slice(start, start + pageSize);
  }, [shown, page, pageSize]);

  return (
    <div className="space-y-4">
      {res && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard label="Open inquiries" value={String(res.summary.open)} icon={<UserPlus className="w-5 h-5" />} chipLabel="In progress" chipVariant="primary" />
          <StatCard label="Follow-ups due" value={String(res.summary.dueToday)} icon={<UserPlus className="w-5 h-5" />} chipLabel="Today or earlier" chipVariant={res.summary.dueToday ? "warning" : "neutral"} />
          <StatCard label="New this month" value={String(res.summary.thisMonth)} icon={<UserPlus className="w-5 h-5" />} chipLabel="Inquiries" chipVariant="neutral" />
          <StatCard label="Admitted this month" value={String(res.summary.admittedThisMonth)} icon={<UserPlus className="w-5 h-5" />} chipLabel="From inquiries" chipVariant="success" />
        </div>
      )}

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-md-on-surface-variant" />
            <input aria-label="Search inquiries" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Child, parent, phone or inquiry no." className={`${inputClass} w-full pl-9`} />
          </div>
          <div className="w-48">
            <M3Select
              ariaLabel="Filter"
              value={filter}
              onChange={(v) => setFilter(v as Filter)}
              options={[
                { value: "OPEN", label: "Open" },
                { value: "DUE", label: "Follow-up due" },
                ...(Object.keys(STATUS_LABEL) as InquiryStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s] })),
                { value: "ALL", label: "All" },
              ]}
            />
          </div>
          <Button
            variant="tonal"
            size="sm"
            icon={<FileDown className="w-4 h-4" />}
            disabled={!res || shown.length === 0}
            onClick={async () => {
              if (!res) return;
              const ok = await withPdfModule(
                (pdf) =>
                  pdf.downloadInquiriesReportPdf(
                    schoolInfoFromBootstrap(data),
                    shown,
                    res.summary,
                    `Filter: ${filter}`
                  ),
                onNotify
              );
              if (ok) onNotify(`Downloaded Admissions Inquiries PDF (${shown.length} inquiries).`);
            }}
          >
            Report PDF
          </Button>
          <Button variant="filled" size="sm" icon={<Plus className="w-4 h-4" />} onClick={() => setEditing("new")}>
            New inquiry
          </Button>
        </div>

        {loading && !res ? (
          <p className="text-sm text-md-on-surface-variant">Loading…</p>
        ) : !res ? (
          <div className="space-y-2.5">
            <p className="text-sm text-md-error font-medium" role="alert">
              {loadError || "Could not load inquiries."}
            </p>
            <Button variant="tonal" size="sm" onClick={() => void load()}>
              Retry
            </Button>
          </div>
        ) : shown.length === 0 ? (
          <EmptyState title="No inquiries" subtitle="Record walk-ins and phone calls here, or switch on the online admission form." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm md-table">
              <thead>
                <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Child</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Parent</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Class</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Next follow-up</th>
                  <th className="py-2.5 px-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-md-divider/60">
                {pagedShown.map((i) => {
                  const overdue = i.nextFollowUp && i.nextFollowUp <= today && !["ADMITTED", "CLOSED"].includes(i.status);
                  return (
                    <tr key={i.id}>
                      <td className="py-2.5 px-3">
                        <div className="font-medium">{i.studentName}</div>
                        <div className="text-xs text-md-on-surface-variant">
                          {i.inquiryNo} · {SOURCE_LABEL[i.source]}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div>{i.guardianName}</div>
                        <div className="text-xs text-md-on-surface-variant">{i.guardianPhone}</div>
                      </td>
                      <td className="py-2.5 px-3 text-xs">
                        <div>{i.className ?? "—"}</div>
                        {i.studyGroupName && (
                          <div className="text-[11px] text-md-on-surface-variant">
                            {i.studyGroupName}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusChip label={STATUS_LABEL[i.status]} variant={STATUS_VARIANT[i.status]} />
                      </td>
                      <td className={`py-2.5 px-3 text-xs whitespace-nowrap ${overdue ? "text-md-error font-semibold" : ""}`}>{i.nextFollowUp ?? "—"}</td>
                      <td className="py-2.5 px-3 text-right">
                        <Button variant="outlined" size="sm" onClick={() => setOpenId(i.id)}>
                          Open
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {shown.length > 0 && (
          <PaginationBar
            page={page}
            pageSize={pageSize}
            total={shown.length}
            onPageChange={setPage}
            onPageSizeChange={(next) => {
              setPageSize(next);
              setPage(1);
            }}
            itemLabel="inquiries"
          />
        )}
      </Card>

      {editing && (
        <InquiryForm
          inquiry={editing === "new" ? null : editing}
          classes={res?.classes ?? []}
          studyGroups={res?.studyGroups ?? []}
          onClose={() => setEditing(null)}
          onSaved={async (msg) => {
            setEditing(null);
            onNotify(msg);
            await load();
          }}
        />
      )}
      {openId && (
        <InquiryDetail
          id={openId}
          data={data}
          studyGroups={res?.studyGroups ?? []}
          canAdmit={canAdmit}
          onClose={() => setOpenId(null)}
          onEdit={(inq) => {
            setOpenId(null);
            setEditing(inq);
          }}
          onChanged={async (msg, admitted) => {
            onNotify(msg);
            await load();
            if (admitted) {
              setOpenId(null);
              await onReload();
            }
          }}
        />
      )}
    </div>
  );
}

function Field({ label, children, error }: { label: string; children: React.ReactNode; error?: string }) {
  return (
    <label className="block text-xs space-y-1">
      <span className="text-md-on-surface-variant">{label}</span>
      {children}
      {error && <span className="text-md-error">{error}</span>}
    </label>
  );
}

function InquiryForm({
  inquiry,
  classes,
  studyGroups,
  onClose,
  onSaved,
}: {
  inquiry: Inquiry | null;
  classes: Array<{ id: string; name: string }>;
  studyGroups: Array<{ id: string; classId: string; name: string }>;
  onClose: () => void;
  onSaved: (msg: string) => Promise<void>;
}) {
  const [f, setF] = useState({
    studentName: inquiry?.studentName ?? "",
    gender: inquiry?.gender ?? "",
    dateOfBirth: inquiry?.dateOfBirth ?? "",
    classId: inquiry?.classId ?? "",
    studyGroupId: inquiry?.studyGroupId ?? "",
    previousSchool: inquiry?.previousSchool ?? "",
    guardianName: inquiry?.guardianName ?? "",
    guardianPhone: inquiry?.guardianPhone ?? "",
    guardianEmail: inquiry?.guardianEmail ?? "",
    address: inquiry?.address ?? "",
    source: (inquiry?.source ?? "WALK_IN") as InquirySource,
    nextFollowUp: inquiry?.nextFollowUp ?? "",
    notes: inquiry?.notes ?? "",
  });
  const classGroups = studyGroups.filter((g) => g.classId === f.classId);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  async function save() {
    const errs: Record<string, string> = {};
    if (f.studentName.trim().length < 2) errs.studentName = "Enter the child's name.";
    if (f.guardianName.trim().length < 2) errs.guardianName = "Enter the parent's name.";
    if (f.guardianPhone.replace(/\D/g, "").length < 7) errs.guardianPhone = "Enter a valid phone number.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const body = { ...f, gender: f.gender || null };
      if (inquiry) {
        await admApi(`/api/tenant/admissions/inquiries/${inquiry.id}`, { method: "PATCH", json: body });
        await onSaved("Inquiry updated.");
      } else {
        const res = await admApi<{ inquiry: Inquiry; duplicates: { inquiries: unknown[]; families: FamilyMatch[] } }>("/api/tenant/admissions/inquiries", { method: "POST", json: body });
        const fam = res.duplicates.families[0];
        await onSaved(
          fam
            ? `Inquiry ${res.inquiry.inquiryNo} saved. This phone belongs to family ${fam.familyCode} (${fam.children.join(", ")}).`
            : res.duplicates.inquiries.length
            ? `Inquiry ${res.inquiry.inquiryNo} saved. There is an earlier inquiry from this phone number.`
            : `Inquiry ${res.inquiry.inquiryNo} saved.`
        );
      }
    } catch (e) {
      setErrors({ form: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] md-anim-fade flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <Card className="w-full max-w-2xl max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog">
        <h3 className="text-base font-semibold">{inquiry ? `Edit ${inquiry.inquiryNo}` : "New admission inquiry"}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Child's name *" error={errors.studentName}>
            <input autoFocus value={f.studentName} maxLength={120} onChange={set("studentName")} className={`${inputClass} w-full`} />
          </Field>
          <Field label="Class sought">
            <M3Select
              ariaLabel="Class"
              value={f.classId}
              onChange={(v) => setF({ ...f, classId: v, studyGroupId: "" })}
              options={[{ value: "", label: "Not decided" }, ...classes.map((c) => ({ value: c.id, label: c.name }))]}
            />
          </Field>
          {classGroups.length > 0 && (
            <Field label="Study group">
              <M3Select
                ariaLabel="Study group"
                value={f.studyGroupId}
                onChange={(v) => setF({ ...f, studyGroupId: v })}
                options={[
                  { value: "", label: "Not decided" },
                  ...classGroups.map((g) => ({ value: g.id, label: g.name })),
                ]}
              />
            </Field>
          )}
          <Field label="Gender">
            <M3Select
              ariaLabel="Gender"
              value={f.gender}
              onChange={(v) => setF({ ...f, gender: v as typeof f.gender })}
              options={[
                { value: "", label: "—" },
                { value: "MALE", label: "Boy" },
                { value: "FEMALE", label: "Girl" },
              ]}
            />
          </Field>
          <Field label="Date of birth">
            <input type="date" value={f.dateOfBirth} max={todayIso()} onChange={set("dateOfBirth")} className={`${inputClass} w-full`} />
          </Field>
          <Field label="Parent's name *" error={errors.guardianName}>
            <input value={f.guardianName} maxLength={120} onChange={set("guardianName")} className={`${inputClass} w-full`} />
          </Field>
          <Field label="Phone / WhatsApp *" error={errors.guardianPhone}>
            <input inputMode="tel" value={f.guardianPhone} maxLength={30} onChange={set("guardianPhone")} placeholder="03XX-XXXXXXX" className={`${inputClass} w-full`} />
          </Field>
          <Field label="Email">
            <input type="email" value={f.guardianEmail} maxLength={120} onChange={set("guardianEmail")} className={`${inputClass} w-full`} />
          </Field>
          <Field label="Previous school">
            <input value={f.previousSchool} maxLength={160} onChange={set("previousSchool")} className={`${inputClass} w-full`} />
          </Field>
          <Field label="How they heard of us">
            <M3Select ariaLabel="Source" value={f.source} onChange={(v) => setF({ ...f, source: v as InquirySource })} options={(Object.keys(SOURCE_LABEL) as InquirySource[]).map((s) => ({ value: s, label: SOURCE_LABEL[s] }))} />
          </Field>
          <Field label="Next follow-up">
            <input type="date" value={f.nextFollowUp} onChange={set("nextFollowUp")} className={`${inputClass} w-full`} />
          </Field>
        </div>
        <Field label="Address">
          <input value={f.address} maxLength={300} onChange={set("address")} className={`${inputClass} w-full`} />
        </Field>
        <Field label="Notes">
          <textarea value={f.notes} maxLength={2000} rows={3} onChange={set("notes")} className={`${textareaClass} w-full`} />
        </Field>
        {errors.form && <p className="text-sm text-md-error font-medium" role="alert">{errors.form}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="text" size="sm" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="filled" size="sm" disabled={busy} onClick={save}>
            {busy ? "Saving…" : "Save inquiry"}
          </Button>
        </div>
      </Card>
    </div>
  );
}

interface DetailResponse {
  inquiry: Inquiry;
  followUps: Array<{ id: string; note: string; createdAt: string; by: string | null }>;
  siblings: FamilyMatch[];
}

function InquiryDetail({
  id,
  data,
  studyGroups,
  canAdmit,
  onClose,
  onEdit,
  onChanged,
}: {
  id: string;
  data: WorkspaceBootstrapData;
  studyGroups: Array<{ id: string; classId: string; name: string }>;
  canAdmit: boolean;
  onClose: () => void;
  onEdit: (i: Inquiry) => void;
  onChanged: (msg: string, admitted?: boolean) => Promise<void>;
}) {
  const [d, setD] = useState<DetailResponse | null>(null);
  const [note, setNote] = useState("");
  const [next, setNext] = useState("");
  const [status, setStatus] = useState<InquiryStatus | "">("");
  const [admitting, setAdmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setD(await admApi<DetailResponse>(`/api/tenant/admissions/inquiries/${id}`));
    } catch (e) {
      setError((e as Error).message || "Could not load inquiry details.");
    } finally {
      setLoading(false);
    }
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  async function addNote() {
    if (note.trim().length < 2) {
      setError("Write what happened.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await admApi(`/api/tenant/admissions/inquiries/${id}/follow-up`, { method: "POST", json: { note, nextFollowUp: next || null, status: status || undefined } });
      setNote("");
      setNext("");
      setStatus("");
      await load();
      await onChanged("Follow-up saved.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await admApi(`/api/tenant/admissions/inquiries/${id}`, { method: "DELETE" });
      onClose();
      await onChanged("Inquiry deleted.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const i = d?.inquiry;
  const closed = i ? ["ADMITTED", "CLOSED"].includes(i.status) : false;

  return (
    <div
      className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] md-anim-fade flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <Card className="w-full max-w-2xl max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog">
        {!i ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold">Admission Inquiry</h3>
              <Button variant="icon" aria-label="Close" onClick={onClose}>
                <X className="w-4 h-4" />
              </Button>
            </div>
            {loading ? (
              <p className="text-sm text-md-on-surface-variant">Loading…</p>
            ) : (
              <div className="space-y-2.5">
                <p className="text-sm text-md-error font-medium" role="alert">
                  {error || "Could not load inquiry details."}
                </p>
                <div className="flex items-center gap-2">
                  <Button variant="tonal" size="sm" onClick={() => void load()}>
                    Retry
                  </Button>
                  <Button variant="text" size="sm" onClick={onClose}>
                    Close
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : admitting ? (
          <AdmitForm
            inquiry={i}
            data={data}
            studyGroups={studyGroups}
            families={d!.siblings}
            onCancel={() => setAdmitting(false)}
            onAdmitted={async (msg) => {
              await onChanged(msg, true);
            }}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {i.photoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={i.photoUrl}
                    alt={i.studentName}
                    className="w-14 h-14 rounded-2xl object-cover border border-md-outline-variant shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <h3 className="text-base font-semibold truncate">{i.studentName}</h3>
                  <p className="text-xs text-md-on-surface-variant">
                    {i.inquiryNo} · {SOURCE_LABEL[i.source]} · {new Date(i.createdAt).toLocaleDateString("en-GB")}
                  </p>
                </div>
              </div>
              <StatusChip label={STATUS_LABEL[i.status]} variant={STATUS_VARIANT[i.status]} />
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
              <div>
                <dt className="text-xs text-md-on-surface-variant inline">Parent: </dt>
                <dd className="inline">{i.guardianName}</dd>
              </div>
              <div>
                <dt className="text-xs text-md-on-surface-variant inline">Phone: </dt>
                <dd className="inline">
                  <a className="underline" href={`tel:${i.guardianPhone}`}>{i.guardianPhone}</a>
                </dd>
              </div>
              {i.alternatePhone && (
                <div>
                  <dt className="text-xs text-md-on-surface-variant inline">Emergency phone: </dt>
                  <dd className="inline font-mono text-xs">{i.alternatePhone}</dd>
                </div>
              )}
              {i.guardianOccupation && (
                <div>
                  <dt className="text-xs text-md-on-surface-variant inline">Occupation: </dt>
                  <dd className="inline">{i.guardianOccupation}</dd>
                </div>
              )}
              <div>
                <dt className="text-xs text-md-on-surface-variant inline">Class: </dt>
                <dd className="inline">
                  {data.classes.find((c) => c.id === i.classId)?.name ?? "—"}
                  {i.sectionId
                    ? ` · Sec ${data.sections.find((s) => s.id === i.sectionId)?.name ?? ""}`
                    : ""}
                </dd>
              </div>
              {(i.studyGroupName || i.studyGroupId) && (
                <div>
                  <dt className="text-xs text-md-on-surface-variant inline">Study group: </dt>
                  <dd className="inline font-medium">
                    {i.studyGroupName ??
                      studyGroups.find((g) => g.id === i.studyGroupId)?.name ??
                      "—"}
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-xs text-md-on-surface-variant inline">Date of birth: </dt>
                <dd className="inline">{i.dateOfBirth ?? "—"}</dd>
              </div>
              {i.bFormNo && (
                <div>
                  <dt className="text-xs text-md-on-surface-variant inline">B-Form / CNIC: </dt>
                  <dd className="inline font-mono text-xs">{i.bFormNo}</dd>
                </div>
              )}
              {i.previousSchool && (
                <div>
                  <dt className="text-xs text-md-on-surface-variant inline">Previous school: </dt>
                  <dd className="inline">{i.previousSchool}</dd>
                </div>
              )}
              {(i.address || i.city || i.province) && (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-md-on-surface-variant inline">Address: </dt>
                  <dd className="inline">
                    {[i.address, i.city, i.province].filter(Boolean).join(", ")}
                  </dd>
                </div>
              )}
            </dl>
            {i.notes && <p className="text-sm whitespace-pre-wrap rounded-xl bg-md-surface-container-low p-3">{i.notes}</p>}
            {d!.siblings.length > 0 && (
              <p className="text-xs rounded-xl bg-md-primary-container/50 text-md-on-primary-container p-3">
                Existing family with this phone: {d!.siblings.map((s) => `${s.familyCode} ${s.fullName} (${s.children.join(", ") || "no current students"})`).join("; ")}.
              </p>
            )}

            {!closed && (
              <div className="space-y-2 border-t border-md-divider pt-3">
                <h4 className="text-sm font-semibold">Add a follow-up</h4>
                <textarea value={note} rows={2} maxLength={1000} placeholder="e.g. Called, will visit on Saturday with documents" onChange={(e) => setNote(e.target.value)} className={`${textareaClass} w-full`} />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Next follow-up">
                    <input type="date" value={next} onChange={(e) => setNext(e.target.value)} className={`${inputClass} w-full`} />
                  </Field>
                  <Field label="Status">
                    <M3Select
                      ariaLabel="Status"
                      value={status}
                      onChange={(v) => setStatus(v as InquiryStatus)}
                      options={[{ value: "", label: "Keep as is" }, ...(["FOLLOW_UP", "VISITED", "TEST", "CLOSED"] as InquiryStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s] }))]}
                    />
                  </Field>
                </div>
                <div className="flex justify-end">
                  <Button variant="tonal" size="sm" disabled={busy} onClick={addNote}>
                    Save follow-up
                  </Button>
                </div>
              </div>
            )}
            {error && <p className="text-sm text-md-error font-medium" role="alert">{error}</p>}

            <div className="space-y-2">
              <h4 className="text-sm font-semibold">History</h4>
              {d!.followUps.length === 0 ? (
                <p className="text-xs text-md-on-surface-variant">No follow-ups yet.</p>
              ) : (
                <ul className="space-y-2">
                  {d!.followUps.map((fu) => (
                    <li key={fu.id} className="text-sm border-l-2 border-md-primary/40 pl-3">
                      <div>{fu.note}</div>
                      <div className="text-xs text-md-on-surface-variant">
                        {new Date(fu.createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}
                        {fu.by ? ` · ${fu.by}` : ""}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex flex-wrap justify-between gap-2 border-t border-md-divider pt-3">
              <div className="flex gap-2">
                <Button variant="text" size="sm" disabled={busy} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                {!closed && (
                  <Button variant="text" size="sm" onClick={() => onEdit(i)}>
                    Edit details
                  </Button>
                )}
              </div>
              <div className="flex gap-2">
                <Button variant="outlined" size="sm" onClick={onClose}>
                  Close
                </Button>
                {canAdmit && i.status !== "ADMITTED" && (
                  <Button variant="filled" size="sm" icon={<UserPlus className="w-4 h-4" />} onClick={() => setAdmitting(true)}>
                    Admit
                  </Button>
                )}
              </div>
            </div>
          </>
        )}
      </Card>
      <ConfirmDialog
        open={confirmDelete}
        danger
        busy={busy}
        title="Delete this inquiry?"
        description="The inquiry and its follow-up history will be deleted. An admitted student is not affected."
        confirmLabel="Delete"
        onConfirm={remove}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}

function AdmitForm({
  inquiry,
  data,
  studyGroups,
  families,
  onCancel,
  onAdmitted,
}: {
  inquiry: Inquiry;
  data: WorkspaceBootstrapData;
  studyGroups: Array<{ id: string; classId: string; name: string }>;
  families: FamilyMatch[];
  onCancel: () => void;
  onAdmitted: (msg: string) => Promise<void>;
}) {
  const [f, setF] = useState({
    fullName: inquiry.studentName.trim(),
    classId: inquiry.classId ?? "",
    sectionId: inquiry.sectionId ?? "",
    studyGroupId: inquiry.studyGroupId ?? "",
    gender: inquiry.gender ?? "",
    dateOfBirth: inquiry.dateOfBirth ?? "",
    family: families[0]?.guardianId ?? "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const canIssueAdmissionFees = hasTenantPermission(data.actor.role, "fees:challan:generate");
  const [feePkg, setFeePkg] = useState<AdmissionFeePackageFormState>(() =>
    defaultAdmissionPackageForClass(data, inquiry.classId)
  );
  const [enableFees, setEnableFees] = useState(
    () =>
      canIssueAdmissionFees &&
      computeAdmissionPackageTotalPkr(defaultAdmissionPackageForClass(data, inquiry.classId)) > 0
  );
  const sections = data.sections.filter((s) => s.classId === f.classId);
  const classGroups = studyGroups.filter((g) => g.classId === f.classId);

  async function admit() {
    if (!f.fullName.trim()) return setError("Enter the student's full name.");
    if (!f.classId || !f.sectionId) return setError("Choose the class and section.");
    const includePkg =
      canIssueAdmissionFees && enableFees && computeAdmissionPackageTotalPkr(feePkg) > 0;
    if (includePkg && feePkg.issueFirstVoucherNow && !feePkg.dueDate) {
      return setError("Select a due date for the admission fee voucher.");
    }
    setBusy(true);
    setError("");
    try {
      const res = await admApi<{
        admissionNo: string;
        familyCode: string;
        feePackage?: { challan?: { challanNo?: string; dueDate?: string } | null } | null;
      }>(`/api/tenant/admissions/inquiries/${inquiry.id}/admit`, {
        method: "POST",
        json: {
          classId: f.classId,
          sectionId: f.sectionId,
          studyGroupId: f.studyGroupId || null,
          firstName: f.fullName.trim(),
          lastName: "",
          gender: f.gender || undefined,
          dateOfBirth: f.dateOfBirth || undefined,
          existingGuardianId: f.family || undefined,
          ...(includePkg
            ? { admissionFeePackage: buildAdmissionPackagePayload(feePkg) }
            : {}),
        },
      });
      const ch = res.feePackage?.challan;
      await onAdmitted(
        ch?.challanNo
          ? `${f.fullName.trim()} admitted as ${res.admissionNo} (family ${res.familyCode}) · voucher ${ch.challanNo} due ${ch.dueDate}.`
          : `${f.fullName.trim()} admitted as ${res.admissionNo} (family ${res.familyCode}).`
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold">Admit {inquiry.studentName}</h3>
        <p className="text-xs text-md-on-surface-variant">Creates the student record, closes the inquiry, and optionally schedules admission fees &amp; issues Voucher #1.</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2">
          <Field label="Student full name *">
            <input
              value={f.fullName}
              maxLength={160}
              placeholder="e.g. Muhammad Ali"
              onChange={(e) => setF({ ...f, fullName: e.target.value })}
              className={`${inputClass} w-full`}
            />
          </Field>
        </div>
        <Field label="Class">
          <M3Select
            ariaLabel="Class"
            value={f.classId}
            onChange={(v) => {
              setF({ ...f, classId: v, sectionId: "", studyGroupId: "" });
              const nextPkg = defaultAdmissionPackageForClass(data, v, feePkg);
              setFeePkg(nextPkg);
              if (canIssueAdmissionFees && computeAdmissionPackageTotalPkr(nextPkg) > 0) {
                setEnableFees(true);
              }
            }}
            options={[{ value: "", label: "Choose…" }, ...data.classes.map((c) => ({ value: c.id, label: c.name }))]}
          />
        </Field>
        <Field label="Section">
          <M3Select ariaLabel="Section" value={f.sectionId} onChange={(v) => setF({ ...f, sectionId: v })} options={[{ value: "", label: f.classId ? "Choose…" : "Choose a class first" }, ...sections.map((s) => ({ value: s.id, label: s.name }))]} />
        </Field>
        {classGroups.length > 0 && (
          <Field label="Study group">
            <M3Select
              ariaLabel="Study group"
              value={f.studyGroupId}
              onChange={(v) => setF({ ...f, studyGroupId: v })}
              options={[
                { value: "", label: "None / assign later" },
                ...classGroups.map((g) => ({ value: g.id, label: g.name })),
              ]}
            />
          </Field>
        )}
      </div>
      <div className="text-xs space-y-1.5">
        <span className="text-md-on-surface-variant">Family</span>
        {families.map((fam) => (
          <label key={fam.guardianId} className="flex items-center gap-2">
            <input type="radio" checked={f.family === fam.guardianId} onChange={() => setF({ ...f, family: fam.guardianId })} />
            Sibling: join {fam.familyCode} · {fam.fullName}
            {fam.children.length ? ` (${fam.children.join(", ")})` : ""}
          </label>
        ))}
        <label className="flex items-center gap-2">
          <input type="radio" checked={f.family === ""} onChange={() => setF({ ...f, family: "" })} />
          New family: {inquiry.guardianName}, {inquiry.guardianPhone}
        </label>
      </div>
      {canIssueAdmissionFees && (
        <div className="border-t border-md-divider pt-3 space-y-3">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-md-on-surface cursor-pointer select-none">
            <Checkbox
              checked={enableFees}
              onChange={setEnableFees}
              ariaLabel="Configure admission fee package and voucher"
            />
            <span>Admission &amp; Monthly Fee Charges (Tuition, Admission, Security, AC — editable)</span>
          </label>
          {enableFees && (
            <AdmissionFeePackageFields
              compact
              value={feePkg}
              onChange={setFeePkg}
              defaultsLabel={`Pre-filled from ${
                data.classes.find((c) => c.id === f.classId)?.name ?? "class"
              } defaults — edit any charge for this student.`}
              onResetDefaults={() =>
                setFeePkg(defaultAdmissionPackageForClass(data, f.classId, feePkg))
              }
            />
          )}
        </div>
      )}
      {error && <p className="text-sm text-md-error font-medium" role="alert">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="text" size="sm" disabled={busy} onClick={onCancel}>
          Back
        </Button>
        <Button variant="filled" size="sm" disabled={busy} onClick={admit}>
          {busy ? "Admitting…" : "Admit student"}
        </Button>
      </div>
    </div>
  );
}
