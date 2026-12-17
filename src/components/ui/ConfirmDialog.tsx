"use client";

import React, { useEffect } from "react";
import { AlertTriangle, X } from "lucide-react";
import { Button } from "./Button";

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      className="fixed inset-0 z-[65] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 md-anim-fade"
      onClick={() => !busy && onCancel()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-[32px] bg-md-surface-container-lowest shadow-(--md-elevation-3) p-6 space-y-4 md-anim-dialog"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div
              className={`w-11 h-11 rounded-[16px] flex items-center justify-center shrink-0 ${
                danger
                  ? "bg-md-error-container text-md-on-error-container"
                  : "bg-md-primary-container text-md-on-primary-container"
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 className="font-display text-lg font-bold text-md-on-surface leading-snug">
              {title}
            </h3>
          </div>
          <Button
            variant="icon"
            aria-label="Close confirmation"
            disabled={busy}
            onClick={onCancel}
            className="w-9! h-9!"
          >
            <X className="w-4 h-4" />
          </Button>
        </div>

        <p className="text-sm text-md-on-surface-variant leading-relaxed">
          {description}
        </p>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="text" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button
            variant="filled"
            disabled={busy}
            onClick={() => void onConfirm()}
            className={
              danger
                ? "bg-md-error! text-white! shadow-[0_4px_14px_rgba(200,35,51,0.32)]! hover:opacity-90"
                : ""
            }
          >
            {busy ? "Processing…" : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
