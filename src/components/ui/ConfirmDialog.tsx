"use client";

import React from "react";
import { AlertTriangle, X } from "lucide-react";
import { Button } from "./Button";
import { Card } from "./Card";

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
  if (!open) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-md-on-surface/40 flex items-center justify-center p-4"
      onClick={() => !busy && onCancel()}
    >
      <Card
        className="w-full max-w-md space-y-4"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  danger
                    ? "bg-md-error-container text-md-on-error-container"
                    : "bg-md-primary-container text-md-on-primary-container"
                }`}
              >
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-md-on-surface">
                {title}
              </h3>
            </div>
            <Button
              variant="icon"
              aria-label="Close confirmation"
              disabled={busy}
              onClick={onCancel}
              className="w-8! h-8!"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>

          <p className="text-sm text-md-on-surface-variant leading-relaxed">
            {description}
          </p>

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="text" disabled={busy} onClick={onCancel}>
              {cancelLabel}
            </Button>
            <Button
              variant="filled"
              disabled={busy}
              onClick={() => void onConfirm()}
              className={
                danger
                  ? "bg-md-error! text-white! hover:opacity-90"
                  : ""
              }
            >
              {busy ? "Processing…" : confirmLabel}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
