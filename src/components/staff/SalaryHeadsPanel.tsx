"use client";

import React, { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, Card, ConfirmDialog, EmptyState, M3Select, StatusChip } from "@/components/ui/m3";
import { inputClass, staffApi, type StaffDirectory } from "./staff-api";

export default function SalaryHeadsPanel({
  directory,
  canManage,
  onReload,
  onNotify,
}: {
  directory: StaffDirectory | null;
  canManage: boolean;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"EARNING" | "DEDUCTION">("EARNING");
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const existing = new Set((directory?.components ?? []).map((c) => c.name.toLowerCase()));
  const missingCommon = (directory?.commonComponents ?? []).filter((c) => !existing.has(c.name.toLowerCase()));

  async function add(list: Array<{ name: string; kind: "EARNING" | "DEDUCTION" }>) {
    setBusy(true);
    try {
      const res = await staffApi<{ created: number }>("/api/tenant/payroll/components", {
        method: "POST",
        json: { components: list },
      });
      onNotify(res.created ? `Added ${res.created} salary head(s).` : "Those salary heads already exist.");
      setName("");
      await onReload();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmRemove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await staffApi(`/api/tenant/payroll/components/${deleting.id}`, { method: "DELETE" });
      onNotify(`Deleted ${deleting.name}.`);
      setDeleting(null);
      await onReload();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-4">
      <div>
        <h3 className="text-base font-semibold">Salary heads</h3>
        <p className="text-xs text-md-on-surface-variant">
          Allowances are added to pay. Withholdings (tax, EOBI, provident fund) are deducted and held in
          &quot;Payroll Withholdings Payable&quot; until you deposit them. Set each person&apos;s amounts from the Salary button on the HR Directory tab.
        </p>
      </div>

      {canManage && (
        <div className="flex flex-wrap items-end gap-2.5">
          <label className="block text-xs space-y-1">
            <span className="text-md-on-surface-variant">Name</span>
            <input
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Fuel Allowance"
              className={`${inputClass} w-56`}
            />
          </label>
          <label className="block text-xs space-y-1 min-w-[220px]">
            <span className="text-md-on-surface-variant">Type</span>
            <M3Select
              ariaLabel="Type"
              value={kind}
              triggerClassName={`${inputClass} w-full`}
              onChange={(v) => setKind(v as "EARNING" | "DEDUCTION")}
              options={[
                { value: "EARNING", label: "Allowance (adds to pay)" },
                { value: "DEDUCTION", label: "Withholding (deducted)" },
              ]}
            />
          </label>
          <Button
            variant="filled"
            size="sm"
            disabled={busy || name.trim().length < 2}
            onClick={() => add([{ name, kind }])}
            icon={<Plus className="w-4 h-4" />}
          >
            Add
          </Button>
          {missingCommon.length > 0 && (
            <Button variant="outlined" size="sm" disabled={busy} onClick={() => add(missingCommon)}>
              Add common heads ({missingCommon.length})
            </Button>
          )}
        </div>
      )}

      {!directory ? (
        <p className="text-sm text-md-on-surface-variant">Loading…</p>
      ) : directory.components.length === 0 ? (
        <EmptyState title="No salary heads yet" subtitle="Staff can still be paid a basic salary without any heads." />
      ) : (
        <ul className="divide-y divide-md-divider/60">
          {directory.components.map((c) => (
            <li key={c.id} className="flex items-center justify-between py-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">{c.name}</span>
                <StatusChip
                  label={c.kind === "EARNING" ? "Allowance" : "Withholding"}
                  variant={c.kind === "EARNING" ? "primary" : "neutral"}
                />
              </div>
              {canManage && (
                <Button
                  variant="icon"
                  size="sm"
                  aria-label={`Delete ${c.name}`}
                  disabled={busy}
                  onClick={() => setDeleting({ id: c.id, name: c.name })}
                  className="hover:text-md-error!"
                  icon={<Trash2 className="w-4 h-4" />}
                />
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        danger
        busy={busy}
        title={`Delete salary head "${deleting?.name ?? ""}"?`}
        description="Heads currently assigned to any staff member's salary package cannot be deleted."
        confirmLabel="Delete head"
        onCancel={() => setDeleting(null)}
        onConfirm={confirmRemove}
      />
    </Card>
  );
}
