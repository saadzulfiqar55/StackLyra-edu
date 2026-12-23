"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Eye,
  EyeOff,
  FileCheck2,
  LockKeyhole,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { Button, ThemeToggle } from "@/components/ui/m3";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { resolveBrandDisplay, type TenantBranding } from "@/core/branding";
import { EDU_VERSION_TAG } from "@/lib/version";

const MARKETING_SITE_URL =
  process.env.NEXT_PUBLIC_MARKETING_SITE_URL || "https://stacklyra.com";
const ROOT_DOMAIN =
  process.env.NEXT_PUBLIC_ROOT_DOMAIN || "edu.stacklyra.com";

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

  const inputClass =
    "w-full h-11 sm:h-12 px-3.5 rounded-[12px] sm:rounded-[14px] bg-md-surface-container-lowest border border-md-outline-variant focus:border-md-primary focus:ring-3 focus:ring-md-primary/15 text-sm font-mono text-md-on-surface placeholder:text-md-on-surface-variant/60 outline-none transition-all";

  return (
    <div className="min-h-dvh m3-expressive-canvas flex items-center justify-center p-4 sm:p-8 overscroll-none">
      <div className="max-w-md lg:max-w-4xl w-full bg-md-surface-container-lowest border-0 shadow-(--md-elevation-3) rounded-[28px] lg:rounded-[32px] overflow-hidden grid grid-cols-1 lg:grid-cols-12 md-anim-rise">
        {/* Left 6 Cols: desktop only for a clean single-screen mobile sign-in */}
        <div className="hidden lg:flex lg:col-span-6 p-6 sm:p-9 flex-col justify-between gap-8 lg:border-r border-md-divider">
          {/* Top Brand Bar */}
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo
              logoUrl={brand.logoUrl}
              alt={brand.displayName}
              size={44}
              className="shrink-0 drop-shadow-xs"
            />
            <div className="min-w-0">
              <div className="font-display text-lg font-extrabold text-md-on-surface tracking-tight truncate">
                {brand.displayName}
              </div>
              <div className="text-xs text-md-on-surface-variant truncate">
                {brand.isCustom ? "School Workspace Portal" : "School Operating System"}
              </div>
            </div>
          </div>

          {/* Minimal Center Statement */}
          <div className="space-y-5">
            <div className="space-y-2">
              <h1 className="font-display text-2xl sm:text-[28px] leading-tight font-extrabold text-md-on-surface tracking-[-0.025em]">
                {brand.isCustom
                  ? `Welcome to ${brand.displayName}`
                  : "Everything your school runs on, in one place."}
              </h1>
              <p className="text-sm text-md-on-surface-variant leading-relaxed">
                Admissions, attendance, exams, fee billing, payroll, and student 360° reports —
                in one dedicated workspace.
              </p>
            </div>

            <ul className="space-y-2.5 text-xs text-md-on-surface-variant">
              <li className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-md-primary-container text-md-on-primary-container flex items-center justify-center shrink-0">
                  <LockKeyhole className="w-3.5 h-3.5" strokeWidth={2} />
                </span>
                <span>Strictly isolated school data &amp; audited ledger</span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-md-secondary-container text-md-on-secondary-container flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5" strokeWidth={2} />
                </span>
                <span>Role-based access for owners, principals, accounts &amp; teachers</span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-md-success-container text-md-on-success-container flex items-center justify-center shrink-0">
                  <FileCheck2 className="w-3.5 h-3.5" strokeWidth={2} />
                </span>
                <span>Instant hard-copy PDFs for challans, registers &amp; dossiers</span>
              </li>
            </ul>
          </div>

          {/* Subtle Footer */}
          <div className="flex items-center justify-between gap-3 pt-4 border-t border-md-divider text-xs text-md-on-surface-variant">
            <span className="font-mono">{EDU_VERSION_TAG}</span>
            {!brand.isCustom && (
              <a
                href={MARKETING_SITE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-md-primary hover:underline whitespace-nowrap"
              >
                <span>stacklyra.com</span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              </a>
            )}
          </div>
        </div>

        {/* Right 6 Cols: Sign-In Form */}
        <div className="relative lg:col-span-6 bg-md-surface-container-low p-5 pt-8 sm:p-9 flex flex-col justify-center">
          <div className="absolute top-3.5 right-3.5 sm:top-5 sm:right-5">
            <ThemeToggle />
          </div>
          <form
            onSubmit={handleLogin}
            className="space-y-3.5 sm:space-y-4 max-w-sm mx-auto w-full"
          >
            <div className="text-center">
              <BrandLogo
                logoUrl={brand.logoUrl}
                alt={brand.displayName}
                size={40}
                className="lg:hidden mx-auto mb-2.5 drop-shadow-xs"
              />
              <div className="hidden lg:flex w-12 h-12 rounded-[16px] bg-md-primary text-md-on-primary shadow-[0_2px_6px_rgba(255,91,31,0.28)] items-center justify-center mx-auto mb-3">
                <UserCheck className="w-5 h-5" strokeWidth={2} />
              </div>
              <h2 className="font-display text-[22px] sm:text-[24px] leading-[28px] sm:leading-[30px] font-bold text-md-on-surface">
                {brand.isCustom ? brand.displayName : "School Sign-In"}
              </h2>
              <p className="text-xs sm:text-sm text-md-on-surface-variant mt-0.5 sm:mt-1">
                {boundSlug
                  ? `Workspace: ${boundSlug}.${ROOT_DOMAIN}`
                  : "Enter your school slug, username & password"}
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-md-error-container text-md-on-error-container text-xs text-center font-medium leading-relaxed"
              >
                {error}
              </div>
            )}

            {!boundSlug && (
              <div className="space-y-1">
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
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={tenantSlug}
                  onChange={(e) => {
                    setError("");
                    setTenantSlug(e.target.value);
                  }}
                  placeholder="e.g. alnoor-grammar"
                  className={inputClass}
                />
              </div>
            )}

            <div className="space-y-1">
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
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                value={username}
                onChange={(e) => {
                  setError("");
                  setUsername(e.target.value);
                }}
                placeholder="Enter username"
                className={inputClass}
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="edu-password"
                className="block text-xs font-medium text-md-on-surface-variant"
              >
                Password
              </label>
              <div className="relative flex items-center rounded-[12px] sm:rounded-[14px] bg-md-surface-container-lowest border border-md-outline-variant focus-within:border-md-primary focus-within:ring-3 focus-within:ring-md-primary/15 transition-all">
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
                  className="w-full h-11 sm:h-12 pl-3.5 pr-11 rounded-[inherit] bg-transparent text-sm text-md-on-surface placeholder:text-md-on-surface-variant/60 outline-none"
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
          </form>
        </div>
      </div>
    </div>
  );
}
