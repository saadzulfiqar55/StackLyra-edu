"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Award, Eye, Pencil, Plus, Printer, Trash2 } from "lucide-react";
import { Button, Card, ConfirmDialog, EmptyState, M3Select, Switch } from "@/components/ui/m3";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";
import StudentPicker from "@/components/fees/StudentPicker";
import { admApi, inputClass } from "./admissions-api";

interface Template {
  id: string;
  name: string;
  title: string;
  body: string;
  leftSignature: string;
  rightSignature: string;
  showWatermark: boolean;
}
interface ListResponse {
  templates: Template[];
  issued: Array<{ id: string; certificateNo: string; title: string; issuedAt: string; studentName: string; admissionNo: string; issuedBy: string | null }>;
  placeholders: Array<{ key: string; label: string }>;
}

export default function CertificatesPanel({ data, onNotify }: { data: WorkspaceBootstrapData; onNotify: (m: string) => void }) {
  const [res, setRes] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [studentId, setStudentId] = useState("");
  const [preview, setPreview] = useState<{ title: string; body: string } | null>(null);
  const [editing, setEditing] = useState<Template | "new" | null>(null);
  const [deleting, setDeleting] = useState<Template | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const r = await admApi<ListResponse>("/api/tenant/certificates");
      setRes(r);
      setTemplateId((cur) => (cur && r.templates.some((t) => t.id === cur) ? cur : r.templates[0]?.id ?? ""));
    } catch (e) {
      const msg = (e as Error).message || "Could not load certificates.";
      setLoadError(msg);
      onNotify(msg);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setPreview(null), [templateId, studentId]);

  async function addDefaults() {
    setBusy(true);
    try {
      const r = await admApi<{ added: number }>("/api/tenant/certificates/defaults", { method: "POST" });
      onNotify(r.added ? `Added ${r.added} ready-made templates.` : "The ready-made templates are already there.");
      await load();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function makePreview() {
    if (!templateId || !studentId) return setError("Choose a certificate and a student.");
    setBusy(true);
    setError("");
    try {
      setPreview(await admApi<{ title: string; body: string }>("/api/tenant/certificates/preview", { method: "POST", json: { templateId, studentId } }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function issue() {
    if (!preview) return;
    // Open the window now (a click), then point it at the certificate once it's issued.
    const win = window.open("", "_blank");
    if (win) win.opener = null;
    setBusy(true);
    setError("");
    try {
      const cert = await admApi<{ id: string; certificateNo: string }>("/api/tenant/certificates/issue", {
        method: "POST",
        json: { templateId, studentId, title: preview.title, body: preview.body },
      });
      onNotify(`Issued certificate ${cert.certificateNo}.`);
      if (win) win.location.href = `/print/certificate?id=${cert.id}`;
      setPreview(null);
      setStudentId("");
      await load();
    } catch (e) {
      win?.close();
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (loading && !res) return <Card><p className="text-sm text-md-on-surface-variant">Loading…</p></Card>;
  if (!res) {
    return (
      <Card className="space-y-2.5">
        <p className="text-sm text-md-error font-medium" role="alert">
          {loadError || "Could not load certificates."}
        </p>
        <Button variant="tonal" size="sm" onClick={() => void load()}>
          Retry
        </Button>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="space-y-4">
        <div>
          <h3 className="text-base font-semibold">Issue a certificate</h3>
          <p className="text-xs text-md-on-surface-variant">The text is filled in from the student&apos;s record. Check and correct it before issuing; issued certificates are numbered and kept in the register below.</p>
        </div>
        {res.templates.length === 0 ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-md-on-surface-variant">No templates yet.</p>
            <Button variant="filled" size="sm" disabled={busy} onClick={addDefaults}>
              Add leaving, character and bonafide certificates
            </Button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Certificate</span>
                <M3Select ariaLabel="Certificate" value={templateId} onChange={setTemplateId} options={res.templates.map((t) => ({ value: t.id, label: t.name }))} />
              </label>
              <StudentPicker students={data.students} value={studentId} onChange={setStudentId} includeLeft />
            </div>
            {!preview && (
              <div className="flex justify-end">
                <Button variant="tonal" size="sm" disabled={busy} icon={<Eye className="w-4 h-4" />} onClick={makePreview}>
                  Preview
                </Button>
              </div>
            )}
            {preview && (
              <div className="space-y-3 rounded-xl border border-md-outline-variant/60 p-3">
                <label className="block text-xs space-y-1">
                  <span className="text-md-on-surface-variant">Heading</span>
                  <input value={preview.title} maxLength={120} onChange={(e) => setPreview({ ...preview, title: e.target.value })} className={`${inputClass} w-full font-semibold`} />
                </label>
                <label className="block text-xs space-y-1">
                  <span className="text-md-on-surface-variant">Text</span>
                  <textarea rows={8} maxLength={6000} value={preview.body} onChange={(e) => setPreview({ ...preview, body: e.target.value })} className={`${inputClass} w-full leading-relaxed`} />
                </label>
                {/\{\{/.test(preview.body) && <p className="text-xs text-md-error">Some placeholders weren&apos;t recognised (shown in {"{{ }}"}). Fix the template or edit the text.</p>}
                <div className="flex justify-end gap-2">
                  <Button variant="text" size="sm" disabled={busy} onClick={() => setPreview(null)}>
                    Cancel
                  </Button>
                  <Button variant="filled" size="sm" disabled={busy} icon={<Award className="w-4 h-4" />} onClick={issue}>
                    {busy ? "Issuing…" : "Issue & print"}
                  </Button>
                </div>
              </div>
            )}
            {error && <p className="text-sm text-md-error font-medium" role="alert">{error}</p>}
          </>
        )}
      </Card>

      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold">Templates</h3>
          <div className="flex gap-2">
            {res.templates.length > 0 && res.templates.length < 3 && (
              <Button variant="text" size="sm" disabled={busy} onClick={addDefaults}>
                Add ready-made
              </Button>
            )}
            <Button variant="outlined" size="sm" icon={<Plus className="w-4 h-4" />} onClick={() => setEditing("new")}>
              New template
            </Button>
          </div>
        </div>
        <ul className="divide-y divide-md-divider/60">
          {res.templates.map((t) => (
            <li key={t.id} className="py-2 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-medium">{t.name}</div>
                <div className="text-xs text-md-on-surface-variant truncate">{t.body.slice(0, 110)}…</div>
              </div>
              <div className="flex shrink-0">
                <Button variant="icon" aria-label={`Edit ${t.name}`} onClick={() => setEditing(t)}>
                  <Pencil className="w-4 h-4" />
                </Button>
                <Button variant="icon" aria-label={`Delete ${t.name}`} onClick={() => setDeleting(t)}>
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card className="space-y-3">
        <h3 className="text-base font-semibold">Issued certificates</h3>
        {res.issued.length === 0 ? (
          <EmptyState title="None issued yet" subtitle="Every issued certificate gets a number and is listed here for reprinting." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm md-table">
              <thead>
                <tr className="text-xs text-md-on-surface-variant border-b border-md-divider">
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">No.</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Certificate</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Student</th>
                  <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Issued</th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap" />
                </tr>
              </thead>
              <tbody className="divide-y divide-md-divider/60">
                {res.issued.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 px-3 font-mono text-xs whitespace-nowrap">{c.certificateNo}</td>
                    <td className="py-2.5 px-3">{c.title}</td>
                    <td className="py-2.5 px-3">
                      {c.studentName} <span className="text-xs text-md-on-surface-variant">{c.admissionNo}</span>
                    </td>
                    <td className="py-2.5 px-3 text-xs whitespace-nowrap">
                      {new Date(c.issuedAt).toLocaleDateString("en-GB")}
                      {c.issuedBy ? ` · ${c.issuedBy}` : ""}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <Button variant="icon" aria-label={`Reprint ${c.certificateNo}`} onClick={() => window.open(`/print/certificate?id=${c.id}`, "_blank", "noopener,noreferrer")}>
                        <Printer className="w-4 h-4" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {editing && (
        <TemplateEditor
          template={editing === "new" ? null : editing}
          placeholders={res.placeholders}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            onNotify("Template saved.");
            await load();
          }}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        danger
        busy={busy}
        title={`Delete "${deleting?.name}"?`}
        description="Certificates already issued from it are kept and can still be reprinted."
        confirmLabel="Delete"
        onConfirm={async () => {
          setBusy(true);
          try {
            await admApi(`/api/tenant/certificates/templates/${deleting!.id}`, { method: "DELETE" });
            setDeleting(null);
            await load();
          } catch (e) {
            onNotify((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

function TemplateEditor({
  template,
  placeholders,
  onClose,
  onSaved,
}: {
  template: Template | null;
  placeholders: Array<{ key: string; label: string }>;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [t, setT] = useState({
    name: template?.name ?? "",
    title: template?.title ?? "",
    body: template?.body ?? "",
    leftSignature: template?.leftSignature ?? "Class Teacher",
    rightSignature: template?.rightSignature ?? "Principal",
    showWatermark: template?.showWatermark ?? true,
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const bodyRef = React.useRef<HTMLTextAreaElement>(null);

  function insert(key: string) {
    const el = bodyRef.current;
    const token = `{{${key}}}`;
    if (!el) return setT({ ...t, body: t.body + token });
    const start = el.selectionStart ?? t.body.length;
    const end = el.selectionEnd ?? start;
    const next = t.body.slice(0, start) + token + t.body.slice(end);
    setT({ ...t, body: next });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  }

  async function save() {
    if (t.name.trim().length < 2) return setError("Give the template a name.");
    if (t.title.trim().length < 2) return setError("Enter the certificate heading.");
    if (t.body.trim().length < 10) return setError("Write the certificate text.");
    setBusy(true);
    setError("");
    try {
      await admApi(template ? `/api/tenant/certificates/templates/${template.id}` : "/api/tenant/certificates", { method: template ? "PUT" : "POST", json: t });
      await onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] md-anim-fade flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <Card className="w-full max-w-3xl max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog">
        <h3 className="text-base font-semibold">{template ? `Edit ${template.name}` : "New certificate template"}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-xs space-y-1">
            <span className="text-md-on-surface-variant">Template name</span>
            <input value={t.name} maxLength={80} onChange={(e) => setT({ ...t, name: e.target.value })} className={`${inputClass} w-full`} />
          </label>
          <label className="block text-xs space-y-1">
            <span className="text-md-on-surface-variant">Heading on the certificate</span>
            <input value={t.title} maxLength={120} onChange={(e) => setT({ ...t, title: e.target.value })} className={`${inputClass} w-full`} />
          </label>
        </div>
        <label className="block text-xs space-y-1">
          <span className="text-md-on-surface-variant">Text</span>
          <textarea ref={bodyRef} rows={9} maxLength={5000} value={t.body} onChange={(e) => setT({ ...t, body: e.target.value })} className={`${inputClass} w-full leading-relaxed`} />
        </label>
        <div className="text-xs space-y-1.5">
          <span className="text-md-on-surface-variant">Insert from the student&apos;s record</span>
          <div className="flex flex-wrap gap-1.5">
            {placeholders.map((p) => (
              <button key={p.key} type="button" title={p.label} onClick={() => insert(p.key)} className="px-2 py-1 rounded-lg border border-md-outline-variant text-[11px] hover:bg-md-surface-container-high">
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <label className="block text-xs space-y-1">
            <span className="text-md-on-surface-variant">Left signature</span>
            <input value={t.leftSignature} maxLength={60} onChange={(e) => setT({ ...t, leftSignature: e.target.value })} className={`${inputClass} w-full`} />
          </label>
          <label className="block text-xs space-y-1">
            <span className="text-md-on-surface-variant">Right signature</span>
            <input value={t.rightSignature} maxLength={60} onChange={(e) => setT({ ...t, rightSignature: e.target.value })} className={`${inputClass} w-full`} />
          </label>
          <Switch label="School name watermark" checked={t.showWatermark} onChange={(v) => setT({ ...t, showWatermark: v })} />
        </div>
        {error && <p className="text-sm text-md-error font-medium" role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="text" size="sm" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="filled" size="sm" disabled={busy} onClick={save}>
            {busy ? "Saving…" : "Save template"}
          </Button>
        </div>
      </Card>
    </div>
  );
}
