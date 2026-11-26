"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Building2,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import {
  Button,
  Card,
  FilterChip,
  SegmentedButton,
  StatusChip,
  ThemeToggle,
} from "@/components/ui/m3";
import { StackLyraLogo } from "@/components/ui/StackLyraLogo";
import { hasTenantPermission } from "@/core/auth/permissions";
import type { TenantRole } from "@/db/schema/tenant";
import { EDU_VERSION_TAG } from "@/lib/version";

const MARKETING_SITE_URL =
  process.env.NEXT_PUBLIC_MARKETING_SITE_URL || "https://stacklyra.com";

const PREVIEW_ROLES: TenantRole[] = [
  "TENANT_OWNER",
  "PRINCIPAL",
  "ACCOUNTANT",
  "TEACHER",
  "PARENT",
];

export default function TenantLoginForm({
  boundSlug,
  onSuccess,
}: {
  boundSlug?: string;
  onSuccess?: () => void;
}) {
  const router = useRouter();
  const [authMode, setAuthMode] = useState<"TENANT_WORKSPACE" | "PLATFORM_ADMIN">(
    "TENANT_WORKSPACE"
  );
  const [previewRole, setPreviewRole] = useState<TenantRole>("TENANT_OWNER");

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
      if (authMode === "PLATFORM_ADMIN") {
        const res = await fetch("/api/auth/platform/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: username.trim(),
            password,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          setError(json.error || "Platform Admin sign-in failed.");
          return;
        }
        router.push("/platform-admin");
        router.refresh();
        return;
      }

      const res = await fetch("/api/auth/tenant/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantSlug: boundSlug || tenantSlug,
          username: username.trim(),
          password,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Sign-in failed.");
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
    <div className="min-h-screen bg-md-surface flex items-center justify-center p-4 sm:p-8">
      <div className="max-w-5xl w-full bg-md-surface-container-lowest border-0 shadow-(--md-card-shadow) rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left 7 Cols: Brand Identity, Scope Mode & RBAC Hierarchy Preview (Exact StackLyra ERP Layout) */}
        <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-md-divider">
          <div>
            {/* Brand Row */}
            <div className="flex items-start justify-between gap-4 mb-6">
              <div className="flex items-center gap-4">
                <StackLyraLogo size={48} className="shrink-0" />
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h1 className="text-[22px] leading-[28px] font-normal text-md-on-surface">
                      StackLyra Edu
                    </h1>
                    <StatusChip label="Material 3" variant="primary" />
                    <StatusChip label={EDU_VERSION_TAG} variant="neutral" />
                  </div>
                  <p className="text-sm text-md-on-surface-variant mt-0.5">
                    HS256 JWT Session · Role-Based Hierarchy · PostgreSQL RLS
                  </p>
                </div>
              </div>
              <ThemeToggle />
            </div>

            {/* Scope Switcher: School Workspace vs Platform Control Plane */}
            <div className="mb-6">
              <SegmentedButton
                value={authMode}
                onChange={(mode) => {
                  setAuthMode(mode);
                  setError("");
                  if (mode === "PLATFORM_ADMIN" && !username) {
                    setUsername("saad");
                  }
                }}
                options={[
                  {
                    value: "TENANT_WORKSPACE",
                    label: "School Workspace",
                    icon: <Building2 className="w-3.5 h-3.5" strokeWidth={1.8} />,
                  },
                  {
                    value: "PLATFORM_ADMIN",
                    label: "Platform Admin",
                    icon: <Lock className="w-3.5 h-3.5" strokeWidth={1.8} />,
                  },
                ]}
              />
            </div>

            {authMode === "TENANT_WORKSPACE" ? (
              <div className="space-y-4">
                <Card variant="tonal" className="space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <StatusChip label="TENANT ISOLATED (RLS)" variant="primary" />
                      <span className="text-xs font-medium text-md-on-surface-variant">
                        Multi-Session JWT + scrypt
                      </span>
                    </div>
                    <a
                      href={MARKETING_SITE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-md-primary hover:underline"
                    >
                      <span>Get a Plan on stacklyra.com</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </a>
                  </div>
                  <p className="text-sm text-md-on-surface leading-relaxed">
                    Every school workspace is strictly isolated in PostgreSQL via{" "}
                    <code className="font-mono text-xs bg-md-surface-container-high px-1.5 py-0.5 rounded">
                      FORCE ROW LEVEL SECURITY
                    </code>{" "}
                    and salted{" "}
                    <code className="font-mono text-xs bg-md-surface-container-high px-1.5 py-0.5 rounded">
                      scrypt
                    </code>{" "}
                    password hashes.
                  </p>
                </Card>

                <div>
                  <h2 className="text-xs font-medium uppercase tracking-wider text-md-on-surface-variant mb-2.5">
                    Preview School Hierarchy Roles
                  </h2>
                  <div className="flex flex-wrap gap-1.5">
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
            ) : (
              <Card variant="tonal" className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <StatusChip label="PLATFORM CONTROL PLANE" variant="primary" />
                  <span className="text-xs font-medium text-md-on-surface-variant">
                    admin.edu.stacklyra.com · Saad
                  </span>
                </div>
                <p className="text-sm text-md-on-surface leading-relaxed">
                  Platform Super Admin credentials use salted{" "}
                  <code className="font-mono text-xs bg-md-surface-container-high px-1.5 py-0.5 rounded">
                    scrypt
                  </code>{" "}
                  hashing and issue an isolated{" "}
                  <code className="font-mono text-xs bg-md-surface-container-high px-1.5 py-0.5 rounded">
                    scope: &quot;platform&quot;
                  </code>{" "}
                  JWT cookie.
                </p>
                <p className="text-xs text-md-on-surface-variant">
                  Full control over school provisioning, MRR &amp; student quotas, Pakistan IBFT proforma approvals, trial extensions, and entitlement overrides.
                </p>
              </Card>
            )}
          </div>

          {/* Role Capabilities Box (Matches StackLyra ERP AuthScreen bottom box) */}
          <Card variant="tonal" className="mt-6 p-4! space-y-1.5">
            <div className="text-sm font-medium text-md-on-surface flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-md-primary" strokeWidth={1.8} />
              {authMode === "PLATFORM_ADMIN"
                ? "PLATFORM SUPER ADMIN"
                : previewRole}{" "}
              RBAC Hierarchy Permissions:
            </div>
            {authMode === "PLATFORM_ADMIN" ? (
              <div className="grid grid-cols-2 gap-1.5 text-xs text-md-on-surface-variant pt-1">
                <span>
                  • Provision &amp; Suspend Schools:{" "}
                  <strong className="text-md-on-surface">Full Control</strong>
                </span>
                <span>
                  • IBFT Proforma Approvals:{" "}
                  <strong className="text-md-on-surface">Allowed</strong>
                </span>
                <span>
                  • Quota &amp; Feature Overrides:{" "}
                  <strong className="text-md-on-surface">Allowed</strong>
                </span>
                <span>
                  • Platform Audit Trail:{" "}
                  <strong className="text-md-on-surface">Full Visibility</strong>
                </span>
              </div>
            ) : (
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
            )}
          </Card>
        </div>

        {/* Right 5 Cols: Sign-In Form (Exact StackLyra ERP Right Column) */}
        <div className="lg:col-span-5 bg-md-surface-container-low p-6 sm:p-10 flex flex-col justify-center">
          <form
            onSubmit={handleLogin}
            className="space-y-5 max-w-xs mx-auto w-full"
          >
            <div className="text-center">
              <div className="w-12 h-12 rounded-2xl bg-md-primary-container text-md-on-primary-container flex items-center justify-center mx-auto mb-3">
                {authMode === "PLATFORM_ADMIN" ? (
                  <Lock className="w-5 h-5" strokeWidth={1.8} />
                ) : (
                  <UserCheck className="w-5 h-5" strokeWidth={1.8} />
                )}
              </div>
              <h3 className="text-[22px] leading-[28px] font-normal text-md-on-surface">
                {authMode === "PLATFORM_ADMIN"
                  ? "Control Plane Sign-In"
                  : "Workspace Sign-In"}
              </h3>
              <p className="text-sm text-md-on-surface-variant mt-1">
                {authMode === "PLATFORM_ADMIN"
                  ? "Enter Platform Super Admin credentials"
                  : boundSlug
                  ? `Workspace: ${boundSlug}.edu.stacklyra.com`
                  : "Enter your school slug, username & password"}
              </p>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-md-error-container text-md-on-error-container text-xs text-center font-medium leading-relaxed">
                {error}
              </div>
            )}

            <div className="space-y-4">
              {authMode === "TENANT_WORKSPACE" && !boundSlug && (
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
                    className="w-full h-12 px-3.5 rounded-[10px] bg-md-surface-container-lowest border border-md-outline-variant/85 focus:border-md-primary focus:ring-3 focus:ring-md-primary/12 text-sm font-mono text-md-on-surface placeholder:text-md-on-surface-variant/60 outline-none transition-all"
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
                  placeholder={
                    authMode === "PLATFORM_ADMIN"
                      ? "saad"
                      : "Enter username"
                  }
                  className="w-full h-12 px-3.5 rounded-[10px] bg-md-surface-container-lowest border border-md-outline-variant/85 focus:border-md-primary focus:ring-3 focus:ring-md-primary/12 text-sm font-mono text-md-on-surface placeholder:text-md-on-surface-variant/60 outline-none transition-all"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edu-password"
                  className="block text-xs font-medium text-md-on-surface-variant"
                >
                  Password
                </label>
                <div className="relative flex items-center rounded-[10px] bg-md-surface-container-lowest border border-md-outline-variant/85 focus-within:border-md-primary focus-within:ring-3 focus-within:ring-md-primary/12 transition-all">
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
                  (authMode === "TENANT_WORKSPACE" &&
                    !boundSlug &&
                    !tenantSlug.trim())
                }
                className="w-full"
              >
                {loading
                  ? "Verifying…"
                  : authMode === "PLATFORM_ADMIN"
                  ? "Sign In as Platform Admin"
                  : "Sign In to Workspace"}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
