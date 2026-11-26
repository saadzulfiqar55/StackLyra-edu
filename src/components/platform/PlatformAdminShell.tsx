"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Building2,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Sliders,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import {
  Button,
  Card,
  ConfirmDialog,
  OutlinedTextField,
  PageHeader,
  SegmentedButton,
  Snackbar,
  StatCard,
  StatusChip,
  mapStatusToChipVariant,
} from "@/components/ui/m3";
import { StackLyraLogo } from "@/components/ui/StackLyraLogo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { formatPkr } from "@/core/money";
import type { BillingCycle, PlanCode } from "@/db/schema/platform";
import { EDU_VERSION_TAG } from "@/lib/version";

interface PlatformOverviewPayload {
  admin: {
    id: string;
    username: string;
    fullName: string;
    email: string;
    role: string;
  };
  kpis: {
    totalTenants: number;
    activeCount: number;
    trialingCount: number;
    pastDueCount: number;
    suspendedCount: number;
    mrrMinor: number;
    totalStudentsAcrossPlatform: number;
    pendingIbftCount: number;
  };
  tenants: Array<{
    id: string;
    slug: string;
    name: string;
    customDomain: string | null;
    status: string;
    planCode: PlanCode;
    planName: string;
    billingCycle: BillingCycle;
    maxStudents: number | null;
    trialEndsAt: string | null;
    usage: {
      activeStudents: number;
      totalStaff: number;
      totalCampuses: number;
    };
  }>;
  invoices: Array<{
    id: string;
    invoiceNo: string;
    tenantName: string;
    tenantSlug: string;
    planName: string;
    billingCycle: string;
    amountMinor: number;
    status: string;
    ibftReferenceNo: string | null;
    ibftBankName: string | null;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: string;
    action: string;
    entityType: string;
    entityId: string | null;
    metadata: Record<string, unknown>;
    createdAt: string;
  }>;
}

export default function PlatformAdminShell() {
  const [tab, setTab] = useState<"TENANTS" | "IBFT" | "AUDIT">("TENANTS");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [data, setData] = useState<PlatformOverviewPayload | null>(null);
  const [username, setUsername] = useState("saad");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [busy, setBusy] = useState(false);
  const [snackbar, setSnackbar] = useState("");

  // Provision School Modal
  const [showProvisionModal, setShowProvisionModal] = useState(false);
  const [provName, setProvName] = useState("");
  const [provSlug, setProvSlug] = useState("");
  const [provPlan, setProvPlan] = useState<PlanCode>("GROWTH");
  const [provCycle, setProvCycle] = useState<BillingCycle>("MONTHLY");
  const [provStatus, setProvStatus] = useState<"ACTIVE" | "TRIALING">("ACTIVE");
  const [provOwnerName, setProvOwnerName] = useState("");
  const [provOwnerUser, setProvOwnerUser] = useState("");
  const [provOwnerEmail, setProvOwnerEmail] = useState("");
  const [provOwnerPass, setProvOwnerPass] = useState("");

  // Edit / Delete Tenant
  const [editingTenant, setEditingTenant] = useState<
    PlatformOverviewPayload["tenants"][number] | null
  >(null);
  const [editTenantName, setEditTenantName] = useState("");
  const [editTenantPlan, setEditTenantPlan] = useState<PlanCode>("STARTER");
  const [editTenantCycle, setEditTenantCycle] = useState<BillingCycle>("MONTHLY");
  const [deletingTenant, setDeletingTenant] = useState<
    PlatformOverviewPayload["tenants"][number] | null
  >(null);

  // Override Modal
  const [overrideTenantId, setOverrideTenantId] = useState<string | null>(null);
  const [overrideKey, setOverrideKey] = useState("max_students");
  const [overrideVal, setOverrideVal] = useState("2500");
  const [overrideReason, setOverrideReason] = useState("Enterprise pilot grant");

  const loadOverview = useCallback(async () => {
    try {
      const res = await fetch("/api/platform/overview", { cache: "no-store" });
      if (res.status === 401) {
        setNeedsAuth(true);
        setData(null);
        return;
      }
      if (!res.ok) return;
      const json = (await res.json()) as PlatformOverviewPayload;
      setData(json);
      setNeedsAuth(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const filteredTenants = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    if (!q) return data.tenants;
    return data.tenants.filter((t) =>
      `${t.name} ${t.slug} ${t.planName} ${t.status}`.toLowerCase().includes(q)
    );
  }, [data, search]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/platform/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const json = await res.json();
      if (!res.ok) {
        setAuthError(json.error || "Sign in failed.");
        return;
      }
      setPassword("");
      await loadOverview();
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/platform/login", { method: "DELETE" });
    setNeedsAuth(true);
    setData(null);
  }

  async function handleProvisionSchool(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/platform/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          schoolName: provName,
          slug: provSlug,
          planCode: provPlan,
          billingCycle: provCycle,
          initialStatus: provStatus,
          ownerFullName: provOwnerName,
          ownerUsername: provOwnerUser,
          ownerEmail: provOwnerEmail,
          ownerPassword: provOwnerPass,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setSnackbar(json.error || "Provisioning failed.");
        return;
      }
      setShowProvisionModal(false);
      setProvName("");
      setProvSlug("");
      setProvOwnerName("");
      setProvOwnerUser("");
      setProvOwnerEmail("");
      setProvOwnerPass("");
      await loadOverview();
      setSnackbar(`Provisioned school "${json.tenant?.name}" (${json.tenant?.slug}).`);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveTenantEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTenant) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/platform/tenants/${editingTenant.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editTenantName,
          planCode: editTenantPlan,
          billingCycle: editTenantCycle,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setSnackbar(json.error || "Failed to update tenant.");
        return;
      }
      setEditingTenant(null);
      await loadOverview();
      setSnackbar(`Updated "${editTenantName}".`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteTenant() {
    if (!deletingTenant) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/platform/tenants/${deletingTenant.id}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        setSnackbar(json.error || "Failed to delete tenant.");
        return;
      }
      setDeletingTenant(null);
      await loadOverview();
      setSnackbar(`Deleted school "${deletingTenant.name}".`);
    } finally {
      setBusy(false);
    }
  }

  async function runTenantAction(
    tenantId: string,
    payload: Record<string, unknown>,
    successMsg: string
  ) {
    setBusy(true);
    try {
      const res = await fetch(`/api/platform/tenants/${tenantId}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setSnackbar(json.error || "Action failed.");
        return;
      }
      await loadOverview();
      setSnackbar(successMsg);
    } finally {
      setBusy(false);
    }
  }

  async function reviewIbft(invoiceId: string, decision: "APPROVE" | "REJECT") {
    setBusy(true);
    try {
      const res = await fetch("/api/platform/billing/ibft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId,
          decision,
          reviewNotes:
            decision === "APPROVE"
              ? "Verified IBFT deposit by Saad"
              : "IBFT reference could not be verified",
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setSnackbar(json.error || "Failed to process IBFT invoice.");
        return;
      }
      await loadOverview();
      setSnackbar(
        decision === "APPROVE"
          ? "IBFT payment approved and school activated."
          : "IBFT invoice rejected."
      );
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-md-surface flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-md-primary" />
      </div>
    );
  }

  if (needsAuth || !data) {
    return (
      <div className="min-h-screen bg-md-surface text-md-on-surface flex items-center justify-center p-4 relative">
        <div className="absolute top-4 right-4">
          <ThemeToggle />
        </div>
        <Card className="w-full max-w-md space-y-5">
          <div className="flex items-center gap-3">
            <StackLyraLogo size={44} />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-semibold">
                  Platform Control Plane
                </h1>
                <StatusChip label={EDU_VERSION_TAG} variant="primary" />
              </div>
              <p className="text-xs text-md-on-surface-variant">
                admin.edu.stacklyra.com · Owner (Saad) Operator Auth
              </p>
            </div>
          </div>

          {authError && (
            <div className="p-3 rounded-xl bg-md-error-container text-md-on-error-container text-xs">
              {authError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <OutlinedTextField
              label="Platform Operator Username"
              mono
              required
              value={username}
              onChange={setUsername}
            />
            <OutlinedTextField
              label="Password"
              type="password"
              required
              value={password}
              onChange={setPassword}
            />
            <Button
              type="submit"
              variant="filled"
              size="lg"
              className="w-full"
              disabled={busy}
              icon={<LogIn className="w-4 h-4" />}
            >
              Sign In to Control Plane
            </Button>
          </form>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-md-surface text-md-on-surface">
      <header className="sticky top-0 z-30 h-16 px-4 sm:px-8 border-b border-md-divider bg-md-surface/90 backdrop-blur-md flex items-center justify-between">
        <div className="flex items-center gap-3">
          <StackLyraLogo size={36} />
          <div>
            <div className="font-semibold text-sm flex items-center gap-2">
              <span>StackLyra Edu Control Plane</span>
              <StatusChip label="SCOPE: PLATFORM" variant="primary" />
            </div>
            <div className="text-[11px] font-mono text-md-on-surface-variant">
              Signed in as {data.admin.fullName} (@{data.admin.username})
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Button
            variant="outlined"
            size="sm"
            icon={<LogOut className="w-4 h-4" />}
            onClick={handleLogout}
          >
            Sign Out
          </Button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-8 py-6 space-y-6">
        <PageHeader
          title="SaaS Platform Overview"
          subtitle="Provision schools, track MRR & quotas, approve IBFT payments, and manage tenants"
          actions={
            <div className="flex items-center gap-3 flex-wrap">
              <Button
                variant="filled"
                size="sm"
                icon={<Plus className="w-4 h-4" />}
                onClick={() => setShowProvisionModal(true)}
              >
                Provision School
              </Button>
              <SegmentedButton
                value={tab}
                onChange={setTab}
                options={[
                  {
                    value: "TENANTS",
                    label: `Tenants (${data.kpis.totalTenants})`,
                  },
                  {
                    value: "IBFT",
                    label: `IBFT Queue (${data.kpis.pendingIbftCount})`,
                  },
                  { value: "AUDIT", label: "Platform Audit" },
                ]}
              />
            </div>
          }
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <StatCard
            label="Estimated MRR"
            value={formatPkr(data.kpis.mrrMinor)}
            icon={<CreditCard className="w-5 h-5" />}
            chipLabel={`${data.kpis.activeCount} active paid`}
            chipVariant="success"
          />
          <StatCard
            label="Total School Tenants"
            value={String(data.kpis.totalTenants)}
            icon={<Building2 className="w-5 h-5" />}
            chipLabel={`${data.kpis.trialingCount} trialing · ${data.kpis.suspendedCount} suspended`}
            chipVariant="primary"
          />
          <StatCard
            label="Platform Active Students"
            value={String(data.kpis.totalStudentsAcrossPlatform)}
            icon={<Activity className="w-5 h-5" />}
            chipLabel="Aggregated via SECURITY DEFINER"
            chipVariant="neutral"
          />
          <StatCard
            label="Pending IBFT Approvals"
            value={String(data.kpis.pendingIbftCount)}
            icon={<ShieldCheck className="w-5 h-5" />}
            chipLabel={
              data.kpis.pendingIbftCount > 0 ? "Action required" : "Queue clear"
            }
            chipVariant={
              data.kpis.pendingIbftCount > 0 ? "warning" : "success"
            }
          />
        </div>

        {tab === "TENANTS" && (
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-semibold">
                Tenant Schools Directory ({filteredTenants.length})
              </h3>
              <div className="h-9 px-3.5 rounded-full bg-md-surface-container-low border border-md-outline-variant/60 flex items-center gap-2 w-64">
                <Search className="w-4 h-4 text-md-on-surface-variant shrink-0" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search school, slug, plan…"
                  className="w-full bg-transparent text-xs outline-none text-md-on-surface"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-md-divider text-xs text-md-on-surface-variant">
                    <th className="py-3 px-3">School &amp; Slug</th>
                    <th className="py-3 px-3">Plan</th>
                    <th className="py-3 px-3">Usage (Students / Staff)</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3 text-right">Governance Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-md-divider/60">
                  {filteredTenants.map((t) => (
                    <tr key={t.id}>
                      <td className="py-3 px-3">
                        <div className="font-medium">{t.name}</div>
                        <div className="font-mono text-xs text-md-on-surface-variant">
                          {t.slug}.edu.stacklyra.com
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <StatusChip label={t.planName} variant="primary" />
                      </td>
                      <td className="py-3 px-3 font-mono text-xs">
                        {t.usage.activeStudents} / {t.maxStudents ?? "∞"}{" "}
                        students · {t.usage.totalStaff} staff
                      </td>
                      <td className="py-3 px-3">
                        <StatusChip
                          label={t.status}
                          variant={mapStatusToChipVariant(t.status)}
                        />
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                          <Button
                            variant="tonal"
                            size="sm"
                            disabled={busy}
                            onClick={() =>
                              void runTenantAction(
                                t.id,
                                { action: "EXTEND_TRIAL", extraDays: 14 },
                                `Extended trial by +14 days for ${t.slug}.`
                              )
                            }
                          >
                            +14d Trial
                          </Button>
                          <Button
                            variant="outlined"
                            size="sm"
                            icon={<Sliders className="w-3.5 h-3.5" />}
                            onClick={() => setOverrideTenantId(t.id)}
                          >
                            Override
                          </Button>
                          {t.status === "SUSPENDED" ? (
                            <Button
                              variant="filled"
                              size="sm"
                              disabled={busy}
                              onClick={() =>
                                void runTenantAction(
                                  t.id,
                                  { action: "REACTIVATE" },
                                  `Reactivated ${t.slug}.`
                                )
                              }
                            >
                              Reactivate
                            </Button>
                          ) : (
                            <Button
                              variant="outlined"
                              size="sm"
                              disabled={busy}
                              icon={<Lock className="w-3.5 h-3.5" />}
                              onClick={() =>
                                void runTenantAction(
                                  t.id,
                                  { action: "SUSPEND" },
                                  `Placed ${t.slug} into read-only suspension.`
                                )
                              }
                            >
                              Suspend
                            </Button>
                          )}
                          <Button
                            variant="icon"
                            aria-label="Edit tenant"
                            className="w-8! h-8!"
                            onClick={() => {
                              setEditingTenant(t);
                              setEditTenantName(t.name);
                              setEditTenantPlan(t.planCode);
                              setEditTenantCycle(t.billingCycle);
                            }}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="icon"
                            aria-label="Delete tenant"
                            className="w-8! h-8! hover:text-md-error!"
                            onClick={() => setDeletingTenant(t)}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {tab === "IBFT" && (
          <Card className="space-y-4">
            <h3 className="text-base font-semibold">
              Pakistan IBFT &amp; Subscription Invoices Queue
            </h3>
            <div className="space-y-3">
              {data.invoices.map((inv) => (
                <div
                  key={inv.id}
                  className="p-4 rounded-xl bg-md-surface-container-low flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold">
                        {inv.invoiceNo}
                      </span>
                      <StatusChip
                        label={inv.status}
                        variant={mapStatusToChipVariant(inv.status)}
                      />
                    </div>
                    <div className="text-sm font-medium">
                      {inv.tenantName} ({inv.tenantSlug}) — {inv.planName}{" "}
                      {inv.billingCycle}
                    </div>
                    <div className="text-xs font-mono text-md-on-surface-variant">
                      {formatPkr(inv.amountMinor)} · IBFT Ref:{" "}
                      {inv.ibftReferenceNo || "Pending"} ({inv.ibftBankName || "—"})
                    </div>
                  </div>
                  {inv.status === "SUBMITTED_FOR_REVIEW" && (
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outlined"
                        size="sm"
                        disabled={busy}
                        icon={<XCircle className="w-4 h-4" />}
                        onClick={() => void reviewIbft(inv.id, "REJECT")}
                      >
                        Reject
                      </Button>
                      <Button
                        variant="filled"
                        size="sm"
                        disabled={busy}
                        icon={<CheckCircle2 className="w-4 h-4" />}
                        onClick={() => void reviewIbft(inv.id, "APPROVE")}
                      >
                        Approve &amp; Activate
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>
        )}

        {tab === "AUDIT" && (
          <Card className="space-y-4">
            <div className="flex items-center gap-2">
              <ClipboardList className="w-5 h-5 text-md-primary" />
              <h3 className="text-base font-semibold">Platform Audit Logs</h3>
            </div>
            <div className="space-y-2">
              {data.auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="p-3 rounded-xl bg-md-surface-container-low flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <StatusChip label={log.action} variant="primary" />
                    <span className="font-mono text-md-on-surface-variant">
                      {log.entityType} {log.entityId ? `(${log.entityId})` : ""}
                    </span>
                  </div>
                  <span className="font-mono text-md-on-surface-variant">
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        )}
      </main>

      {/* Provision New School Modal */}
      {showProvisionModal && (
        <div className="fixed inset-0 z-50 bg-md-on-surface/40 flex items-center justify-center p-4 overflow-y-auto">
          <Card className="w-full max-w-xl my-8 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                Provision New School Workspace
              </h3>
              <Button
                variant="icon"
                onClick={() => setShowProvisionModal(false)}
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
            <form onSubmit={handleProvisionSchool} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <OutlinedTextField
                  label="School Name"
                  required
                  value={provName}
                  onChange={(v) => {
                    setProvName(v);
                    if (!provSlug) {
                      setProvSlug(
                        v
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, "-")
                          .replace(/^-+|-+$/g, "")
                          .slice(0, 48)
                      );
                    }
                  }}
                />
                <OutlinedTextField
                  label="Workspace Slug"
                  required
                  mono
                  value={provSlug}
                  onChange={setProvSlug}
                  helperText={`${provSlug || "slug"}.edu.stacklyra.com`}
                />
                <OutlinedTextField
                  label="Plan"
                  value={provPlan}
                  onChange={(v) => setProvPlan(v as PlanCode)}
                  options={[
                    { value: "STARTER", label: "Starter (≤300)" },
                    { value: "GROWTH", label: "Growth (≤1,200)" },
                    { value: "ENTERPRISE", label: "Enterprise (Unlimited)" },
                  ]}
                />
                <OutlinedTextField
                  label="Initial Status"
                  value={provStatus}
                  onChange={(v) => setProvStatus(v as "ACTIVE" | "TRIALING")}
                  options={[
                    { value: "ACTIVE", label: "Active (Paid)" },
                    { value: "TRIALING", label: "14-Day Trial" },
                  ]}
                />
                <OutlinedTextField
                  label="Billing Cycle"
                  value={provCycle}
                  onChange={(v) => setProvCycle(v as BillingCycle)}
                  options={[
                    { value: "MONTHLY", label: "Monthly" },
                    { value: "ANNUAL", label: "Annual" },
                  ]}
                />
                <OutlinedTextField
                  label="Owner Full Name"
                  required
                  value={provOwnerName}
                  onChange={setProvOwnerName}
                />
                <OutlinedTextField
                  label="Owner Username"
                  required
                  mono
                  value={provOwnerUser}
                  onChange={setProvOwnerUser}
                />
                <OutlinedTextField
                  label="Owner Email"
                  type="email"
                  required
                  value={provOwnerEmail}
                  onChange={setProvOwnerEmail}
                />
              </div>
              <OutlinedTextField
                label="Owner Initial Password (min 8 chars)"
                type="password"
                required
                value={provOwnerPass}
                onChange={setProvOwnerPass}
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  variant="text"
                  onClick={() => setShowProvisionModal(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="filled" disabled={busy}>
                  {busy ? "Provisioning…" : "Provision School"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Edit Tenant Modal */}
      {editingTenant && (
        <div className="fixed inset-0 z-50 bg-md-on-surface/40 flex items-center justify-center p-4">
          <Card className="w-full max-w-md space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                Edit School ({editingTenant.slug})
              </h3>
              <Button variant="icon" onClick={() => setEditingTenant(null)}>
                <X className="w-4 h-4" />
              </Button>
            </div>
            <form onSubmit={handleSaveTenantEdit} className="space-y-3">
              <OutlinedTextField
                label="School Name"
                required
                value={editTenantName}
                onChange={setEditTenantName}
              />
              <OutlinedTextField
                label="Subscription Plan"
                value={editTenantPlan}
                onChange={(v) => setEditTenantPlan(v as PlanCode)}
                options={[
                  { value: "STARTER", label: "Starter" },
                  { value: "GROWTH", label: "Growth" },
                  { value: "ENTERPRISE", label: "Enterprise" },
                ]}
              />
              <OutlinedTextField
                label="Billing Cycle"
                value={editTenantCycle}
                onChange={(v) => setEditTenantCycle(v as BillingCycle)}
                options={[
                  { value: "MONTHLY", label: "Monthly" },
                  { value: "ANNUAL", label: "Annual" },
                ]}
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="text" onClick={() => setEditingTenant(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="filled" disabled={busy}>
                  Save Changes
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {overrideTenantId && (
        <div className="fixed inset-0 z-50 bg-md-on-surface/40 flex items-center justify-center p-4">
          <Card className="w-full max-w-md space-y-4">
            <h3 className="text-lg font-semibold">
              Set Tenant Entitlement Override
            </h3>
            <OutlinedTextField
              label="Override Key"
              value={overrideKey}
              onChange={setOverrideKey}
              options={[
                { value: "max_students", label: "max_students (number)" },
                { value: "feature:ledger", label: "feature:ledger (true/false)" },
                { value: "feature:payroll", label: "feature:payroll (true/false)" },
                {
                  value: "feature:multiCampus",
                  label: "feature:multiCampus (true/false)",
                },
              ]}
            />
            <OutlinedTextField
              label="Override Value"
              mono
              value={overrideVal}
              onChange={setOverrideVal}
            />
            <OutlinedTextField
              label="Audit Reason"
              value={overrideReason}
              onChange={setOverrideReason}
            />
            <div className="flex justify-end gap-2">
              <Button variant="text" onClick={() => setOverrideTenantId(null)}>
                Cancel
              </Button>
              <Button
                variant="filled"
                disabled={busy}
                onClick={async () => {
                  const parsedVal = overrideKey.startsWith("feature:")
                    ? overrideVal === "true"
                    : Number(overrideVal);
                  await runTenantAction(
                    overrideTenantId,
                    {
                      action: "SET_OVERRIDE",
                      overrideKey,
                      overrideValue: parsedVal,
                      reason: overrideReason,
                    },
                    `Applied entitlement override ${overrideKey}.`
                  );
                  setOverrideTenantId(null);
                }}
              >
                Apply Override
              </Button>
            </div>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deletingTenant)}
        danger
        busy={busy}
        title={`Delete School "${deletingTenant?.name}" (${deletingTenant?.slug})?`}
        description="Permanently removes this school workspace and all its students, challans, attendance, and staff data from PostgreSQL. Use Suspend instead to preserve data safely."
        confirmLabel="Permanently Delete School"
        onCancel={() => setDeletingTenant(null)}
        onConfirm={handleDeleteTenant}
      />

      <Snackbar message={snackbar} onClose={() => setSnackbar("")} />
    </div>
  );
}
