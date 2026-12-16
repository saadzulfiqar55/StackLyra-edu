"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Eye,
  EyeOff,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import {
  Button,
  Card,
  FilterChip,
  StatusChip,
  ThemeToggle,
} from "@/components/ui/m3";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { hasTenantPermission } from "@/core/auth/permissions";
import { resolveBrandDisplay, type TenantBranding } from "@/core/branding";
import type { TenantRole } from "@/db/schema/tenant";
import { EDU_VERSION_TAG } from "@/lib/version";

const MARKETING_SITE_URL =
  process.env.NEXT_PUBLIC_MARKETING_SITE_URL || "https://stacklyra.com";
const ROOT_DOMAIN =
  process.env.NEXT_PUBLIC_ROOT_DOMAIN || "edu.stacklyra.com";

const PREVIEW_ROLES: TenantRole[] = [
  "TENANT_OWNER",
  "PRINCIPAL",
  "ACCOUNTANT",
  "TEACHER",
  "PARENT",
];

export default function TenantLoginForm({
  boundSlug,
  hostBranding,
  onSuccess,
}: {
  boundSlug?: string;
  hostBranding?: { schoolName: string; branding: TenantBranding } | null;
  onSuccess?: () => void;
}) {
  const router = useRouter();
  const [previewRole, setPreviewRole] = useState<TenantRole>("TENANT_OWNER");

  const brand = resolveBrandDisplay({
    branding: hostBranding?.branding,
    schoolName: hostBranding?.schoolName,
    defaultProductName: "StackLyra Edu",
  });

  const [tenantSlug, setTenantSlug] = useState(boundSlug || "");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/tenant/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantSlug: boundSlug || tenantSlug,
          username: username.trim(),
          password,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(json.error || `Sign-in failed (HTTP ${res.status}).`);
        return;
      }
      if (onSuccess) {
        onSuccess();
      } else {
        router.push("/workspace");
        router.refresh();
      }
    } catch {
      setError("Network error while establishing JWT session.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen m3-expressive-canvas flex items-center justify-center p-4 sm:p-8">
      <div className="max-w-5xl w-full bg-md-surface-container-lowest border-0 shadow-(--md-elevation-3) rounded-[32px] overflow-hidden grid grid-cols-1 lg:grid-cols-12 md-anim-rise">
        {/* Left 7 Cols (below Sign-In on mobile so phone users can log in immediately) */}
        <div className="order-last lg:order-first lg:col-span-7 p-5 sm:p-10 flex flex-col justify-between lg:border-r border-md-divider">
          <div>
            {/* Brand Row */}
            <div className="flex items-start justify-between gap-4 mb-6">
              <div className="flex items-center gap-4 min-w-0">
                <BrandLogo
                  logoUrl={brand.logoUrl}
                  alt={brand.displayName}
                  size={52}
                  className="shrink-0 drop-shadow-xs"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h1 className="font-display text-[26px] leading-[30px] font-extrabold text-md-on-surface tracking-tight">
                      {brand.displayName}
                    </h1>
                    {!brand.isCustom && (
                      <StatusChip label="Material 3 Expressive" variant="primary" />
                    )}
                    <StatusChip label={EDU_VERSION_TAG} variant="neutral" />
                  </div>
                  <p className="text-sm text-md-on-surface-variant mt-0.5">
                    {brand.isCustom
                      ? "School Portal · Role-Based Access · Isolated Workspace"
                      : "School Operating System · Role-Based Access · Isolated Workspaces"}
                  </p>
                </div>
              </div>
              <ThemeToggle className="shrink-0" />
            </div>

              <div className="space-y-4">
                <Card variant="tonal" className="space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center flex-wrap gap-2">
                      <StatusChip label="ISOLATED SCHOOL WORKSPACE" variant="primary" />
                      <span className="text-xs font-medium text-md-on-surface-variant whitespace-nowrap">
                        Role-Based Security
                      </span>
                    </div>
                    <a
                      href={MARKETING_SITE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-md-primary hover:underline whitespace-nowrap"
                    >
                      <span>Get a Plan on stacklyra.com</span>
                      <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                    </a>
                  </div>
                  <p className="text-sm text-md-on-surface leading-relaxed">
                    Every school workspace is strictly isolated with dedicated tenant boundaries,
                    audited financial records, and role-based permissions for owners, principals,
                    accountants, and teachers.
                  </p>
                </Card>

                <div>
                  <h2 className="text-xs font-medium uppercase tracking-wider text-md-on-surface-variant mb-2.5">
                    Preview School Hierarchy Roles
                  </h2>
                  <div className="flex flex-wrap items-center gap-1.5 py-1.5 px-0.5">
                    {PREVIEW_ROLES.map((r) => (
                      <FilterChip
                        key={r}
                        label={r === "TENANT_OWNER" ? "OWNER" : r}
                        selected={previewRole === r}
                        onClick={() => setPreviewRole(r)}
                      />
                    ))}
                  </div>
                </div>
              </div>
          </div>

          {/* Role Capabilities Box (Matches StackLyra ERP AuthScreen bottom box) */}
          <Card variant="tonal" className="mt-6 p-4! space-y-1.5">
            <div className="text-sm font-medium text-md-on-surface flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-md-primary shrink-0" strokeWidth={1.8} />
              {previewRole === "TENANT_OWNER" ? "OWNER" : previewRole}{" "}
              RBAC Hierarchy Permissions:
            </div>
              <div className="grid grid-cols-2 gap-1.5 text-xs text-md-on-surface-variant pt-1">
                <span>
                  • Ledger, Faculty &amp; Billing:{" "}
                  <strong className="text-md-on-surface">
                    {hasTenantPermission(previewRole, "accounting:ledger:view")
                      ? "Allowed"
                      : "Restricted"}
                  </strong>
                </span>
                <span>
                  • Scholarships &amp; Discounts:{" "}
                  <strong className="text-md-on-surface">
                    {hasTenantPermission(previewRole, "fees:discount:manage")
                      ? "Owner / Principal"
                      : "Restricted"}
                  </strong>
                </span>
                <span>
                  • Admissions &amp; Bulk Import:{" "}
                  <strong className="text-md-on-surface">
                    {hasTenantPermission(previewRole, "sis:students:write")
                      ? "Add / Edit / Import"
                      : "View Only"}
                  </strong>
                </span>
                <span>
                  • Fee POS &amp; Attendance:{" "}
                  <strong className="text-md-on-surface">
                    {hasTenantPermission(previewRole, "fees:payment:collect")
                      ? "Fee Counter POS"
                      : hasTenantPermission(previewRole, "attendance:mark")
                      ? "Daily Roll Call"
                      : "Read-Only"}
                  </strong>
                </span>
              </div>
          </Card>
        </div>

        {/* Right 5 Cols (first on mobile): Sign-In Form */}
        <div className="order-first lg:order-last lg:col-span-5 bg-md-surface-container-low p-5 sm:p-10 flex flex-col justify-center border-b lg:border-b-0 border-md-divider">
          <form
            onSubmit={handleLogin}
            className="space-y-5 max-w-sm mx-auto w-full"
          >
            <div className="text-center">
              <div className="w-12 h-12 rounded-[16px] bg-md-primary text-md-on-primary shadow-[0_2px_6px_rgba(255,91,31,0.28)] flex items-center justify-center mx-auto mb-3">
                <UserCheck className="w-5 h-5" strokeWidth={2} />
              </div>
              <h3 className="font-display text-[24px] leading-[30px] font-bold text-md-on-surface">
                School Sign-In
              </h3>
              <p className="text-sm text-md-on-surface-variant mt-1">
                {boundSlug
                  ? `Workspace: ${boundSlug}.${ROOT_DOMAIN}`
                  : "Enter your school slug, username & password"}
              </p>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-md-error-container text-md-on-error-container text-xs text-center font-medium leading-relaxed">
                {error}
              </div>
            )}

            <div className="space-y-4">
              {!boundSlug && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="edu-school-slug"
                    className="block text-xs font-medium text-md-on-surface-variant"
                  >
                    School Workspace Slug
                  </label>
                  <input
                    id="edu-school-slug"
                    type="text"
                    required
                    value={tenantSlug}
                    onChange={(e) => {
                      setError("");
                      setTenantSlug(e.target.value);
                    }}
                    placeholder="e.g. alnoor-grammar"
                    className="w-full h-12 px-3.5 rounded-[14px] bg-md-surface-container-lowest border border-md-outline-variant focus:border-md-primary focus:ring-3 focus:ring-md-primary/15 text-sm font-mono text-md-on-surface placeholder:text-md-on-surface-variant/60 outline-none transition-all"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="edu-username"
                  className="block text-xs font-medium text-md-on-surface-variant"
                >
                  Username
                </label>
                <input
                  id="edu-username"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => {
                    setError("");
                    setUsername(e.target.value);
                  }}
                  placeholder="Enter username"
                  className="w-full h-12 px-3.5 rounded-[14px] bg-md-surface-container-lowest border border-md-outline-variant focus:border-md-primary focus:ring-3 focus:ring-md-primary/15 text-sm font-mono text-md-on-surface placeholder:text-md-on-surface-variant/60 outline-none transition-all"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edu-password"
                  className="block text-xs font-medium text-md-on-surface-variant"
                >
                  Password
                </label>
                <div className="relative flex items-center rounded-[14px] bg-md-surface-container-lowest border border-md-outline-variant focus-within:border-md-primary focus-within:ring-3 focus-within:ring-md-primary/15 transition-all">
                  <input
                    id="edu-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => {
                      setError("");
                      setPassword(e.target.value);
                    }}
                    placeholder="Enter password"
                    className="w-full h-12 pl-3.5 pr-11 bg-transparent text-sm text-md-on-surface placeholder:text-md-on-surface-variant/60 outline-none"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="border-0 absolute right-2 w-8 h-8 rounded-full flex items-center justify-center text-md-on-surface-variant hover:bg-md-surface-container-high"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" strokeWidth={1.8} />
                    ) : (
                      <Eye className="w-4 h-4" strokeWidth={1.8} />
                    )}
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                variant="filled"
                size="lg"
                disabled={
                  loading ||
                  !username.trim() ||
                  !password ||
                  (!boundSlug && !tenantSlug.trim())
                }
                className="w-full"
              >
                {loading ? "Verifying…" : "Sign In to Workspace"}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
