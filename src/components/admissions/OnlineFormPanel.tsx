"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ClipboardCopy, ExternalLink, Save } from "lucide-react";
import { Button, Card, StatusChip, Switch } from "@/components/ui/m3";
import { admApi, textareaClass } from "./admissions-api";

interface Settings {
  slug: string;
  onlineAdmissionEnabled: boolean;
  onlineAdmissionNote: string;
}

export default function OnlineFormPanel({ onNotify }: { onNotify: (m: string) => void }) {
  const [s, setS] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [draft, setDraft] = useState({ enabled: false, note: "" });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const res = await admApi<Settings>("/api/tenant/admissions/settings");
      setS(res);
      setDraft({ enabled: res.onlineAdmissionEnabled, note: res.onlineAdmissionNote });
    } catch (e) {
      const msg = (e as Error).message || "Could not load online admission form settings.";
      setLoadError(msg);
      onNotify(msg);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);
  useEffect(() => {
    void load();
  }, [load]);

  const link = s && typeof window !== "undefined" ? `${window.location.origin}/apply/${s.slug}` : "";

  async function save() {
    setBusy(true);
    try {
      await admApi("/api/tenant/admissions/settings", { method: "PUT", json: { onlineAdmissionEnabled: draft.enabled, onlineAdmissionNote: draft.note } });
      onNotify(draft.enabled ? "Online admission form is open." : "Online admission form is closed.");
      await load();
    } catch (e) {
      onNotify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(`${what} copied.`);
    } catch {
      onNotify("Couldn't copy in this browser.");
    }
  }

  if (loading && !s) return <Card><p className="text-sm text-md-on-surface-variant">Loading…</p></Card>;
  if (!s) {
    return (
      <Card className="space-y-2.5">
        <p className="text-sm text-md-error font-medium" role="alert">
          {loadError || "Could not load online admission form settings."}
        </p>
        <Button variant="tonal" size="sm" onClick={() => void load()}>
          Retry
        </Button>
      </Card>
    );
  }
  const dirty = draft.enabled !== s.onlineAdmissionEnabled || draft.note !== s.onlineAdmissionNote;
  const message = `Admissions are open at ${link}`;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
      <Card className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold">Online admission form</h3>
            <p className="text-xs text-md-on-surface-variant">
              Parents fill it in from their phone. Each form becomes an inquiry here, marked &quot;Online form&quot;. No sign-in is needed, and parents can&apos;t see anything else.
            </p>
          </div>
          <StatusChip label={s.onlineAdmissionEnabled ? "Open" : "Closed"} variant={s.onlineAdmissionEnabled ? "success" : "neutral"} />
        </div>
        <Switch label="Accept online applications" checked={draft.enabled} onChange={(v) => setDraft({ ...draft, enabled: v })} />
        <label className="block text-xs space-y-1">
          <span className="text-md-on-surface-variant">Message shown on the form (optional)</span>
          <textarea
            rows={3}
            maxLength={1000}
            value={draft.note}
            placeholder="e.g. Admissions open for Playgroup to Class 8. Admission test on Saturdays at 10 am."
            onChange={(e) => setDraft({ ...draft, note: e.target.value })}
            className={`${textareaClass} w-full`}
          />
        </label>
        <div className="flex justify-end">
          <Button variant="filled" size="sm" disabled={busy || !dirty} icon={<Save className="w-4 h-4" />} onClick={save}>
            Save
          </Button>
        </div>
      </Card>

      <Card className="space-y-3">
        <h3 className="text-base font-semibold">Share the link</h3>
        <div className="rounded-xl bg-md-surface-container-low p-3 font-mono text-xs break-all">{link}</div>
        <div className="flex flex-wrap gap-2">
          <Button variant="tonal" size="sm" icon={<ClipboardCopy className="w-4 h-4" />} onClick={() => copy(link, "Link")}>
            Copy link
          </Button>
          <Button variant="outlined" size="sm" icon={<ClipboardCopy className="w-4 h-4" />} onClick={() => copy(message, "Message")}>
            Copy WhatsApp message
          </Button>
          <Button variant="text" size="sm" icon={<ExternalLink className="w-4 h-4" />} disabled={!s.onlineAdmissionEnabled} onClick={() => window.open(link, "_blank", "noopener,noreferrer")}>
            Open form
          </Button>
        </div>
        {!s.onlineAdmissionEnabled && <p className="text-xs text-md-on-surface-variant">The link shows &quot;admissions closed&quot; until you switch the form on.</p>}
      </Card>
    </div>
  );
}
