"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ImagePlus,
  Loader2,
  Palette,
  RotateCcw,
  Save,
  Trash2,
} from "lucide-react";
import {
  Button,
  Card,
  OutlinedTextField,
  PageHeader,
  StatusChip,
  Switch,
} from "@/components/ui/m3";
import { BrandLogo } from "@/components/ui/BrandLogo";
import {
  EMPTY_BRANDING,
  MAX_BRAND_LOGO_LENGTH,
  resolveBrandDisplay,
} from "@/core/branding";
import { EDU_VERSION_TAG } from "@/lib/version";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB raw image before client resize
const TARGET_MAX_DIM = 256;

/**
 * Resizes an uploaded PNG/JPEG/WebP image onto a crisp <=256x256 canvas
 * and encodes a compact raster data URI guaranteed to fit server limits.
 */
async function compressLogoFile(file: File): Promise<string> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    throw new Error("Please upload a PNG, JPEG, or WebP image (SVG is not supported).");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error("Image file is too large (maximum 5 MB before optimization).");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read this image file."));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) {
      throw new Error("Invalid image dimensions.");
    }

    const scale = Math.min(1, TARGET_MAX_DIM / Math.max(srcW, srcH));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Browser canvas is unavailable.");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, width, height);

    // Prefer PNG for crisp transparent school crests; fall back to WebP/JPEG if large.
    let dataUri = canvas.toDataURL("image/png");
    if (dataUri.length > MAX_BRAND_LOGO_LENGTH) {
      dataUri = canvas.toDataURL("image/webp", 0.9);
    }
    if (dataUri.length > MAX_BRAND_LOGO_LENGTH) {
      dataUri = canvas.toDataURL("image/jpeg", 0.88);
    }
    if (dataUri.length > MAX_BRAND_LOGO_LENGTH) {
      throw new Error("Compressed logo is still too large. Please try a simpler image.");
    }
    return dataUri;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export default function BrandingSettingsView({
  data,
  onReload,
  onNotify,
}: {
  data: WorkspaceBootstrapData;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const initial = data.branding ?? EMPTY_BRANDING;
  const [useCustomBranding, setUseCustomBranding] = useState(initial.useCustomBranding);
  const [brandName, setBrandName] = useState(initial.brandName);
  const [brandLogoUrl, setBrandLogoUrl] = useState(initial.brandLogoUrl);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const readOnly = data.tenant.isReadOnlyLocked;

  const isDirty =
    useCustomBranding !== initial.useCustomBranding ||
    brandName.trim() !== initial.brandName.trim() ||
    brandLogoUrl !== initial.brandLogoUrl;

  const preview = useMemo(
    () =>
      resolveBrandDisplay({
        branding: { useCustomBranding, brandName, brandLogoUrl },
        schoolName: data.tenant.name,
        versionTag: EDU_VERSION_TAG,
      }),
    [useCustomBranding, brandName, brandLogoUrl, data.tenant.name]
  );

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    try {
      const dataUri = await compressLogoFile(file);
      setBrandLogoUrl(dataUri);
      if (!useCustomBranding) {
        setUseCustomBranding(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process logo image.");
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    setError("");
    setSaving(true);
    try {
      const res = await fetch("/api/tenant/branding", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          useCustomBranding,
          brandName: brandName.trim(),
          brandLogoUrl,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Failed to save branding settings.");
        return;
      }
      await onReload();
      onNotify(
        useCustomBranding
          ? `Workspace branding updated to "${preview.displayName}".`
          : "Restored StackLyra Edu default branding."
      );
    } catch {
      setError("Network error while saving branding settings.");
    } finally {
      setSaving(false);
    }
  }

  function handleResetDefaults() {
    setError("");
    setUseCustomBranding(false);
    setBrandName("");
    setBrandLogoUrl("");
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        title="School Branding"
        subtitle="Display your school's own name and logo in place of StackLyra Edu across the workspace, sign-in screen, and online admission form."
        actions={
          <StatusChip
            label={useCustomBranding ? "Custom Branding Active" : "StackLyra Default"}
            variant={useCustomBranding ? "success" : "neutral"}
          />
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 cols: Controls */}
        <Card className="lg:col-span-7">
          <form onSubmit={handleSave} className="space-y-6">
            {error && (
              <div className="p-3.5 rounded-xl bg-md-error-container text-md-on-error-container text-sm font-medium">
                {error}
              </div>
            )}

            <div className="p-4 rounded-2xl bg-md-surface-container-low border border-md-outline-variant/60">
              <Switch
                checked={useCustomBranding}
                onChange={(next) => {
                  if (!readOnly) setUseCustomBranding(next);
                }}
                label="Display school name & logo instead of StackLyra Edu"
                helperText="Replaces the StackLyra Edu logo and title in the navigation sidebar, mobile drawer, browser tab, school sign-in page, and public admission form."
              />
            </div>

            <div className="space-y-4">
              <OutlinedTextField
                label="School Display Name"
                value={brandName}
                onChange={(v) => setBrandName(v.slice(0, 100))}
                placeholder={data.tenant.name}
                readOnly={readOnly}
                maxLength={100}
                helperText={`Leave blank to automatically display "${data.tenant.name}".`}
              />

              <div className="space-y-2.5">
                <div className="text-xs font-medium text-md-on-surface-variant">
                  School Logo (PNG, JPEG, or WebP — transparent square crests work best)
                </div>

                <div className="flex items-center flex-wrap gap-4 p-4 rounded-2xl bg-md-surface-container-low border border-dashed border-md-outline-variant">
                  <BrandLogo
                    logoUrl={brandLogoUrl}
                    alt={brandName.trim() || data.tenant.name}
                    size={56}
                    className="shadow-xs"
                  />
                  <div className="flex-1 min-w-[180px] space-y-1">
                    <div className="text-sm font-semibold text-md-on-surface">
                      {brandLogoUrl ? "Custom school logo uploaded" : "Using default StackLyra mark"}
                    </div>
                    <div className="text-xs text-md-on-surface-variant">
                      Automatically optimized to 256×256px for crisp light &amp; dark display.
                    </div>
                  </div>
                  <div className="flex items-center flex-wrap gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleFileChange}
                      className="hidden"
                      disabled={readOnly}
                    />
                    <Button
                      variant="tonal"
                      size="sm"
                      disabled={readOnly}
                      icon={<ImagePlus className="w-4 h-4" />}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {brandLogoUrl ? "Change Logo" : "Upload Logo"}
                    </Button>
                    {brandLogoUrl && (
                      <Button
                        variant="outlined"
                        size="sm"
                        disabled={readOnly}
                        icon={<Trash2 className="w-4 h-4" />}
                        onClick={() => setBrandLogoUrl("")}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between flex-wrap gap-3 pt-2 border-t border-md-divider">
              <Button
                variant="text"
                size="sm"
                disabled={readOnly || saving || (!useCustomBranding && !brandName && !brandLogoUrl)}
                icon={<RotateCcw className="w-4 h-4" />}
                onClick={handleResetDefaults}
              >
                Reset to StackLyra Default
              </Button>
              <Button
                type="submit"
                variant="filled"
                disabled={readOnly || saving || !isDirty}
                icon={
                  saving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )
                }
              >
                {saving ? "Saving…" : "Save Branding"}
              </Button>
            </div>
          </form>
        </Card>

        {/* Right 5 cols: Live Preview */}
        <div className="lg:col-span-5 space-y-4">
          <Card variant="tonal" className="space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-md-on-surface-variant">
              <Palette className="w-4 h-4 text-md-primary shrink-0" />
              Live Workspace Preview
            </div>

            {/* Sidebar header mockup */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-md-on-surface-variant">
                Navigation Sidebar Header
              </div>
              <div className="p-3.5 rounded-2xl bg-md-surface-container-lowest border border-md-outline-variant/70 flex items-center gap-3">
                <BrandLogo
                  logoUrl={preview.logoUrl}
                  alt={preview.displayName}
                  size={40}
                  className="drop-shadow-2xs"
                />
                <div className="min-w-0">
                  <div className="font-display font-extrabold text-base text-md-on-surface truncate leading-tight tracking-tight">
                    {preview.displayName}
                  </div>
                  <div className="text-xs text-md-on-surface-variant truncate">
                    {preview.subtitle}
                  </div>
                </div>
              </div>
            </div>

            {/* Sign-in header mockup */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-md-on-surface-variant">
                School Sign-In &amp; Admission Form Header
              </div>
              <div className="p-4 rounded-2xl bg-md-surface-container-lowest border border-md-outline-variant/70 flex items-center gap-3.5">
                <BrandLogo
                  logoUrl={preview.logoUrl}
                  alt={preview.displayName}
                  size={48}
                  className="drop-shadow-2xs"
                />
                <div className="min-w-0">
                  <div className="font-display font-extrabold text-lg text-md-on-surface truncate leading-tight">
                    {preview.displayName}
                  </div>
                  <div className="text-xs text-md-on-surface-variant truncate mt-0.5">
                    {data.tenant.slug} · School Portal
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-start gap-2 text-xs text-md-on-surface-variant pt-1">
              <CheckCircle2 className="w-4 h-4 text-md-primary shrink-0 mt-0.5" />
              <span>
                Applies immediately for all staff roles in your school. Other schools remain
                completely unaffected.
              </span>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
