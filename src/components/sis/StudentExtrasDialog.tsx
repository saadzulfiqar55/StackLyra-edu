"use client";

import React, { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button, Card, M3Select } from "@/components/ui/m3";
import { examApi, inputClass, isAbortError } from "@/components/exams/exam-api";
import { formatStudentName } from "@/lib/student-name";

interface Extras {
  fields: Array<{ id: string; label: string; fieldType: "TEXT" | "NUMBER" | "DATE" | "SELECT"; options: string[] }>;
  values: Record<string, string>;
  family: { guardianId: string; familyCode: string; fullName: string; phone: string } | null;
  siblings: Array<{ id: string; name: string; admissionNo: string; status: string }>;
}

/** Family, siblings and the school's custom fields for one student. */
export default function StudentExtrasDialog({
  student,
  canEdit,
  onClose,
  onNotify,
}: {
  student: { id: string; firstName: string; lastName: string; admissionNo: string };
  canEdit: boolean;
  onClose: () => void;
  onNotify: (m: string) => void;
}) {
  const [d, setD] = useState<Extras | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError("");
      try {
        const res = await examApi<Extras>(`/api/tenant/students/${student.id}/extras`, { signal });
        setD(res);
        setValues(res.values);
      } catch (e) {
        if (isAbortError(e)) return;
        setError((e as Error).message || "Could not load student details.");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [student.id]
  );

  useEffect(() => {
    const ctrl = new AbortController();
    setD(null);
    void load(ctrl.signal);
    return () => ctrl.abort();
  }, [load]);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const all = Object.fromEntries((d?.fields ?? []).map((f) => [f.id, values[f.id] ?? ""]));
      await examApi(`/api/tenant/students/${student.id}/extras`, { method: "PUT", json: { values: all } });
      onNotify("Extra details saved.");
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] md-anim-fade flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <Card className="w-full max-w-lg max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold">
              {formatStudentName(student.firstName, student.lastName)}
            </h3>
            <p className="text-xs text-md-on-surface-variant">{student.admissionNo} · extra details</p>
          </div>
          <Button variant="icon" aria-label="Close" onClick={onClose}>
            <X className="w-4 h-4" />
          </Button>
        </div>
        {loading && !d ? (
          <p className="text-sm text-md-on-surface-variant">Loading…</p>
        ) : !d ? (
          <div className="space-y-2.5">
            <p className="text-sm text-md-error font-medium" role="alert">
              {error || "Could not load extra details."}
            </p>
            <Button variant="tonal" size="sm" onClick={() => void load()}>
              Try Again
            </Button>
          </div>
        ) : (
          <>
            <div className="rounded-xl bg-md-surface-container-low p-3 text-sm space-y-1">
              <div>
                Family <strong className="font-mono">{d.family?.familyCode || "—"}</strong>
                {d.family ? ` · ${d.family.fullName}, ${d.family.phone}` : ""}
              </div>
              <div className="text-xs text-md-on-surface-variant">
                {d.siblings.length ? `Siblings: ${d.siblings.map((s) => `${s.name} (${s.admissionNo}${s.status !== "ACTIVE" ? `, ${s.status.toLowerCase()}` : ""})`).join(", ")}` : "No siblings in this school."}
              </div>
            </div>
            {d.fields.length === 0 ? (
              <p className="text-xs text-md-on-surface-variant">Your school hasn&apos;t added extra student fields. Add them under Admissions → Student fields.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {d.fields.map((f) => (
                  <label key={f.id} className="block text-xs space-y-1">
                    <span className="text-md-on-surface-variant">{f.label}</span>
                    {f.fieldType === "SELECT" ? (
                      <M3Select
                        ariaLabel={f.label}
                        disabled={!canEdit}
                        value={values[f.id] ?? ""}
                        onChange={(v) => setValues({ ...values, [f.id]: v })}
                        options={[{ value: "", label: "—" }, ...f.options.map((o) => ({ value: o, label: o }))]}
                      />
                    ) : (
                      <input
                        disabled={!canEdit}
                        type={f.fieldType === "DATE" ? "date" : "text"}
                        inputMode={f.fieldType === "NUMBER" ? "decimal" : undefined}
                        value={values[f.id] ?? ""}
                        maxLength={500}
                        onChange={(e) => setValues({ ...values, [f.id]: e.target.value })}
                        className={`${inputClass} w-full`}
                      />
                    )}
                  </label>
                ))}
              </div>
            )}
            {error && <p className="text-sm text-md-error font-medium" role="alert">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="text" size="sm" onClick={onClose}>
                Close
              </Button>
              {canEdit && d.fields.length > 0 && (
                <Button variant="filled" size="sm" disabled={busy} onClick={save}>
                  {busy ? "Saving…" : "Save"}
                </Button>
              )}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
