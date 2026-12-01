"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Loader2, Sparkles } from "lucide-react";
import { Button, Card, OutlinedTextField, StatusChip } from "@/components/ui/m3";
import { StackLyraLogo } from "@/components/ui/StackLyraLogo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";

const ROOT_DOMAIN =
  process.env.NEXT_PUBLIC_ROOT_DOMAIN || "edu.stacklyra.com";

function SignupWizardInner() {
  const router = useRouter();
  const params = useSearchParams();
  const initialPlan = (params.get("plan") || "STARTER").toUpperCase();
  const validPlan =
    initialPlan === "GROWTH" || initialPlan === "ENTERPRISE"
      ? initialPlan
      : "STARTER";

  const [schoolName, setSchoolName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugStatus, setSlugStatus] = useState<string>("");
  const [planCode, setPlanCode] = useState<"STARTER" | "GROWTH" | "ENTERPRISE">(
    validPlan
  );
  const [billingCycle, setBillingCycle] = useState<"MONTHLY" | "ANNUAL">(
    "MONTHLY"
  );
  const [ownerFullName, setOwnerFullName] = useState("");
  const [ownerUsername, setOwnerUsername] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");
  const [campusName, setCampusName] = useState("Main Campus");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  function handleSchoolNameChange(val: string) {
    setSchoolName(val);
    if (!slug || slug === toSlug(schoolName)) {
      setSlug(toSlug(val));
      setSlugStatus("");
    }
  }

  function toSlug(s: string) {
    return s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
  }

  async function checkSlugAvailability() {
    if (slug.trim().length < 3) return;
    try {
      const res = await fetch(
        `/api/saas/check-slug?slug=${encodeURIComponent(slug.trim())}`
      );
      const json = await res.json();
      if (!res.ok) {
        setSlugStatus(json.error || "Invalid slug");
      } else {
        setSlugStatus(
          json.available ? "Available" : "Already taken — pick another"
        );
      }
    } catch {
      setSlugStatus("");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/saas/provision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          schoolName,
          slug,
          planCode,
          billingCycle,
          ownerFullName,
          ownerUsername,
          ownerEmail,
          ownerPhone,
          ownerPassword,
          campusName,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to provision workspace.");
        return;
      }
      router.push("/workspace");
    } catch {
      setError("Network error while provisioning school workspace.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen m3-expressive-canvas text-md-on-surface flex flex-col">
      <header className="h-16 px-3 sm:px-8 border-b border-md-divider bg-md-surface/85 backdrop-blur-md flex items-center justify-between gap-2">
        <Link href="/" className="flex items-center gap-2.5 min-w-0">
          <StackLyraLogo size={36} className="shrink-0" />
          <span className="font-display font-extrabold text-base tracking-tight truncate">StackLyra Edu</span>
        </Link>
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <ThemeToggle className="shrink-0" />
          <Link
            href="/login"
            className="h-9 px-3.5 sm:px-4 inline-flex items-center shrink-0 whitespace-nowrap rounded-full text-xs font-semibold bg-md-surface-container-low hover:bg-md-secondary-container transition"
          >
            Sign In
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-10 space-y-6 md-anim-rise">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-md-primary hover:underline mb-2"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              Back to StackLyra Edu
            </Link>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-[-0.03em]">
              Create Your School Workspace
            </h1>
            <p className="text-sm text-md-on-surface-variant mt-1">
              14-day free trial · Clean slate (zero demo data) · PostgreSQL RLS isolated
            </p>
          </div>
          <StatusChip label={`${planCode} Plan`} variant="primary" />
        </div>

        <Card>
          <form onSubmit={handleSubmit} className="space-y-5">
            {error && (
              <div className="p-3.5 rounded-xl bg-md-error-container text-md-on-error-container text-sm">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <OutlinedTextField
                label="School / Institution Name"
                required
                value={schoolName}
                onChange={handleSchoolNameChange}
                placeholder="e.g. Al-Noor Grammar School"
              />
              <OutlinedTextField
                label="Workspace URL Slug"
                required
                mono
                value={slug}
                onChange={(v) => {
                  setSlug(toSlug(v));
                  setSlugStatus("");
                }}
                placeholder="alnoor-grammar"
                helperText={
                  slugStatus
                    ? `${slugStatus} · ${slug || "school"}.${ROOT_DOMAIN}`
                    : `${slug || "school"}.${ROOT_DOMAIN}`
                }
              />
            </div>

            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 flex-1 min-w-0">
                {(["STARTER", "GROWTH", "ENTERPRISE"] as const).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setPlanCode(code)}
                    className={`p-3 rounded-xl text-left transition ${
                      planCode === code
                        ? "bg-md-primary-container text-md-on-primary-container ring-2 ring-md-primary"
                        : "bg-md-surface-container-low text-md-on-surface-variant hover:bg-md-surface-container-high"
                    }`}
                  >
                    <div className="text-xs font-semibold">{code}</div>
                    <div className="text-[11px] opacity-85">
                      {code === "STARTER"
                        ? "PKR 7,500/mo · ≤300"
                        : code === "GROWTH"
                        ? "PKR 18,000/mo · ≤1,200"
                        : "PKR 40,000/mo · Unlimited"}
                    </div>
                  </button>
                ))}
              </div>
              <Button
                variant="tonal"
                size="sm"
                onClick={checkSlugAvailability}
              >
                Verify Slug
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <OutlinedTextField
                label="Billing Cycle"
                value={billingCycle}
                onChange={(v) => setBillingCycle(v as "MONTHLY" | "ANNUAL")}
                options={[
                  { value: "MONTHLY", label: "Monthly Billing" },
                  { value: "ANNUAL", label: "Annual Billing (2 Months Free)" },
                ]}
              />
              <OutlinedTextField
                label="Primary Campus Name"
                value={campusName}
                onChange={setCampusName}
                placeholder="Main Campus"
              />
            </div>

            <div className="border-t border-md-divider pt-4 space-y-4">
              <div className="text-sm font-medium text-md-on-surface">
                Owner Administrator Account
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <OutlinedTextField
                  label="Owner Full Name"
                  required
                  value={ownerFullName}
                  onChange={setOwnerFullName}
                  placeholder="e.g. Tariq Mahmood"
                />
                <OutlinedTextField
                  label="Owner Username"
                  required
                  mono
                  value={ownerUsername}
                  onChange={setOwnerUsername}
                  placeholder="e.g. tariq.owner"
                />
                <OutlinedTextField
                  label="Owner Email"
                  type="email"
                  required
                  value={ownerEmail}
                  onChange={setOwnerEmail}
                  placeholder="principal@school.edu.pk"
                />
                <OutlinedTextField
                  label="Phone / WhatsApp"
                  value={ownerPhone}
                  onChange={setOwnerPhone}
                  placeholder="0300-0000000"
                />
              </div>
              <OutlinedTextField
                label="Password (min 8 characters)"
                type="password"
                required
                value={ownerPassword}
                onChange={setOwnerPassword}
                placeholder="••••••••••••"
              />
            </div>

            <div className="flex items-center justify-between flex-wrap gap-3 pt-2">
              <div className="flex items-center gap-2 text-xs text-md-on-surface-variant">
                <CheckCircle2 className="w-4 h-4 text-md-primary shrink-0" />
                <span>Seeds only Chart of Accounts, Fiscal Period & Fee Heads</span>
              </div>
              <Button
                type="submit"
                variant="filled"
                size="lg"
                disabled={submitting}
                icon={
                  submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )
                }
              >
                {submitting ? "Provisioning Workspace…" : "Launch School Workspace"}
              </Button>
            </div>
          </form>
        </Card>
      </main>
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense>
      <SignupWizardInner />
    </Suspense>
  );
}
