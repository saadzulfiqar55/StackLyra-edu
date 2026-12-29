"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button, Card, ConfirmDialog, EmptyState, M3Select, StatusChip, Switch } from "@/components/ui/m3";
import { admApi, inputClass, textareaClass } from "./admissions-api";

export interface CustomField {
  id: string;
  label: string;
  fieldType: "TEXT" | "NUMBER" | "DATE" | "SELECT";
  options: string[];
  isActive: boolean;
  displayOrder: number;
}

const TYPE_LABEL: Record<CustomField["fieldType"], string> = { TEXT: "Text", NUMBER: "Number", DATE: "Date", SELECT: "List of choices" };

/** School-defined extra fields on student records (e.g. Transport route, House, Religion). */
export default function CustomFieldsPanel({ onNotify }: { onNotify: (m: string) => void }) {
  const [fields, setFields] = useState<CustomField[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [editing, setEditing] = useState<{ id?: string; label: string; fieldType: CustomField["fieldType"]; options: string; isActive: boolean } | null>(null);
  const [deleting, setDeleting] = useState<CustomField | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      setFields((await admApi<{ fields: CustomField[] }>("/api/tenant/custom-fields")).fields);
    } catch (e) {
      const msg = (e as Error).message || "Could not load extra student fields.";
      setLoadError(msg);
      onNotify(msg);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);
  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    if (!editing) return;
    if (!editing.label.trim()) return setError("Give the field a name.");
    const options = editing.options.split(/\n|,/).map((o) => o.trim()).filter(Boolean);
    if (editing.fieldType === "SELECT" && options.length < 2) return setError("Enter at least two choices, one per line.");
    setBusy(true);
    setError("");
    try {
      const json = { label: editing.label.trim(), fieldType: editing.fieldType, options, isActive: editing.isActive };
      await admApi(editing.id ? `/api/tenant/custom-fields/${editing.id}` : "/api/tenant/custom-fields", { method: editing.id ? "PATCH" : "POST", json });
      onNotify(`Field "${json.label}" saved.`);
      setEditing(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold">Extra student fields</h3>
          <p className="text-xs text-md-on-surface-variant">
            Add the details your school keeps that aren&apos;t on the standard form, such as transport route, house, religion or medical notes. Fill them in from a student&apos;s &quot;Extra details&quot; in Students &amp; SIS.
          </p>
        </div>
        <Button variant="filled" size="sm" icon={<Plus className="w-4 h-4" />} onClick={() => setEditing({ label: "", fieldType: "TEXT", options: "", isActive: true })}>
          Add field
        </Button>
      </div>
      {loading && fields === null ? (
        <p className="text-sm text-md-on-surface-variant">Loading…</p>
      ) : fields === null ? (
        <div className="space-y-2.5">
          <p className="text-sm text-md-error font-medium" role="alert">
            {loadError || "Could not load extra student fields."}
          </p>
          <Button variant="tonal" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : fields.length === 0 ? (
        <EmptyState title="No extra fields" subtitle="Add up to 30 fields." />
      ) : (
        <ul className="divide-y divide-md-divider/60">
          {fields.map((f) => (
            <li key={f.id} className="py-2 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium">{f.label}</div>
                <div className="text-xs text-md-on-surface-variant">
                  {TYPE_LABEL[f.fieldType]}
                  {f.fieldType === "SELECT" ? `: ${f.options.join(", ")}` : ""}
                </div>
              </div>
              <div className="flex items-center gap-1">
                {!f.isActive && <StatusChip label="Hidden" variant="neutral" />}
                <Button variant="icon" aria-label={`Edit ${f.label}`} onClick={() => setEditing({ id: f.id, label: f.label, fieldType: f.fieldType, options: f.options.join("\n"), isActive: f.isActive })}>
                  <Pencil className="w-4 h-4" />
                </Button>
                <Button variant="icon" aria-label={`Delete ${f.label}`} onClick={() => setDeleting(f)}>
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] md-anim-fade flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <Card className="w-full max-w-md max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog">
            <h3 className="text-base font-semibold">{editing.id ? "Edit field" : "New field"}</h3>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Name</span>
              <input autoFocus value={editing.label} maxLength={60} placeholder="e.g. Transport route" onChange={(e) => setEditing({ ...editing, label: e.target.value })} className={`${inputClass} w-full`} />
            </label>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Type</span>
              <M3Select
                ariaLabel="Field type"
                value={editing.fieldType}
                onChange={(v) => setEditing({ ...editing, fieldType: v as CustomField["fieldType"] })}
                options={(Object.keys(TYPE_LABEL) as CustomField["fieldType"][]).map((k) => ({ value: k, label: TYPE_LABEL[k] }))}
              />
            </label>
            {editing.fieldType === "SELECT" && (
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Choices, one per line</span>
                <textarea rows={4} value={editing.options} onChange={(e) => setEditing({ ...editing, options: e.target.value })} className={`${textareaClass} w-full`} />
              </label>
            )}
            {editing.id && <Switch label="Show on student records" checked={editing.isActive} onChange={(v) => setEditing({ ...editing, isActive: v })} />}
            {error && <p className="text-sm text-md-error font-medium" role="alert">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="text" size="sm" disabled={busy} onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button variant="filled" size="sm" disabled={busy} onClick={save}>
                Save
              </Button>
            </div>
          </Card>
        </div>
      )}
      <ConfirmDialog
        open={deleting !== null}
        danger
        busy={busy}
        title={`Delete "${deleting?.label}"?`}
        description="The field is removed from every student. To keep the values but stop showing it, edit it and switch it off instead."
        confirmLabel="Delete field"
        onConfirm={async () => {
          setBusy(true);
          try {
            await admApi(`/api/tenant/custom-fields/${deleting!.id}`, { method: "DELETE" });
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
    </Card>
  );
}
