"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Building2,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Loader2,
  Lock,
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
import { PlatformAuthFlow, PlatformSecurityModal } from "./PlatformAuthFlow";
import {
  Button,
  Card,
  ConfirmDialog,
  OutlinedTextField,
  PageHeader,
  PaginationBar,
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

const ROOT_DOMAIN =
  process.env.NEXT_PUBLIC_ROOT_DOMAIN || "edu.stacklyra.com";

interface PlatformIbftInvoice {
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
}

interface PlatformAuditLogItem {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  ipAddress: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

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
}

type ProvisionField =
  | "schoolName"
  | "slug"
  | "ownerFullName"
  | "ownerUsername"
  | "ownerEmail"
  | "ownerPassword";

type ProvisionErrors = Partial<Record<ProvisionField | "_form", string>>;

const PROVISION_FIELD_ORDER: ProvisionField[] = [
  "schoolName",
  "slug",
  "ownerFullName",
  "ownerEmail",
  "ownerUsername",
  "ownerPassword",
];

/** Mirrors the server rules in /api/platform/tenants and provision.service.ts. */
const RESERVED_SLUGS = new Set([
  "admin", "www", "api", "app", "auth", "billing", "cdn", "edu", "help", "mail",
  "platform", "platform-admin", "root", "signup", "login", "static", "status", "support",
]);

function toSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+/, "")
    .slice(0, 48);
}

function validateProvisionForm(v: Record<ProvisionField, string>): ProvisionErrors {
  const e: ProvisionErrors = {};
  const name = v.schoolName.trim();
  if (!name) e.schoolName = "Enter the school's name.";
  else if (name.length < 2) e.schoolName = "School name must be at least 2 characters.";

  const slug = v.slug.replace(/-+$/, "");
  if (!slug) e.slug = "Enter a workspace slug.";
  else if (slug.length < 3) e.slug = "Slug must be at least 3 characters.";
  else if (!/^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/.test(slug))
    e.slug = "Use lowercase letters, numbers and hyphens; start and end with a letter or number.";
  else if (RESERVED_SLUGS.has(slug)) e.slug = `"${slug}" is reserved. Choose another slug.`;

  const owner = v.ownerFullName.trim();
  if (!owner) e.ownerFullName = "Enter the owner's full name.";
  else if (owner.length < 2) e.ownerFullName = "Full name must be at least 2 characters.";

  const email = v.ownerEmail.trim();
  if (!email) e.ownerEmail = "Enter the owner's email address.";
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) e.ownerEmail = "Enter a valid email address.";

  const user = v.ownerUsername.trim();
  if (!user) e.ownerUsername = "Choose a username for the owner.";
  else if (user.length < 3) e.ownerUsername = "Username must be at least 3 characters.";
  else if (!/^[a-zA-Z0-9._-]+$/.test(user))
    e.ownerUsername = "Only letters, numbers, dots, underscores and hyphens.";

  if (!v.ownerPassword) e.ownerPassword = "Set an initial password.";
  else if (v.ownerPassword.length < 8) e.ownerPassword = "Password must be at least 8 characters.";

  return e;
}

export default function PlatformAdminShell() {
  const [tab, setTab] = useState<"TENANTS" | "IBFT" | "AUDIT">("TENANTS");
  const [search, setSearch] = useState("");
  const [tenantsPage, setTenantsPage] = useState(1);
  const [tenantsPageSize, setTenantsPageSize] = useState(25);

  // Lazy server-paginated IBFT invoices state
  const [ibftRows, setIbftRows] = useState<PlatformIbftInvoice[]>([]);
  const [ibftPage, setIbftPage] = useState(1);
  const [ibftLimit, setIbftLimit] = useState(25);
  const [ibftTotal, setIbftTotal] = useState(0);
  const [ibftStatus, setIbftStatus] = useState("ALL");
  const [ibftLoading, setIbftLoading] = useState(false);
  const [ibftError, setIbftError] = useState("");

  // Lazy server-paginated Platform Audit Logs state
  const [auditRows, setAuditRows] = useState<PlatformAuditLogItem[]>([]);
  const [auditPage, setAuditPage] = useState(1);
  const [auditLimit, setAuditLimit] = useState(25);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditSearch, setAuditSearch] = useState("");
  const [auditQuery, setAuditQuery] = useState("");
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState("");

  const [loading, setLoading] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [data, setData] = useState<PlatformOverviewPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [snackbar, setSnackbar] = useState("");
  const [securityModalOpen, setSecurityModalOpen] = useState(false);

  // Provision School Modal
  const [showProvisionModal, setShowProvisionModal] = useState(false);
  const [provName, setProvName] = useState("");
  const [provSlug, setProvSlug] = useState("");
  const [provPlan, setProvPlan] = useState<PlanCode>("GROWTH");
  const [provCycle, setProvCycle] = useState<BillingCycle>("MONTHLY");
  const [provStatus, setProvStatus] = useState<"ACTIVE" | "TRIALING">("TRIALING");
  const [provOwnerName, setProvOwnerName] = useState("");
  const [provOwnerUser, setProvOwnerUser] = useState("");
  const [provOwnerEmail, setProvOwnerEmail] = useState("");
  const [provOwnerPass, setProvOwnerPass] = useState("");
  const [provSlugTouched, setProvSlugTouched] = useState(false);
  const [provSubmitted, setProvSubmitted] = useState(false);
  const [provErrors, setProvErrors] = useState<ProvisionErrors>({});
  const provFieldRefs = useRef<Partial<Record<ProvisionField, HTMLInputElement | null>>>({});

  const provValues: Record<ProvisionField, string> = {
    schoolName: provName,
    slug: provSlug,
    ownerFullName: provOwnerName,
    ownerUsername: provOwnerUser,
    ownerEmail: provOwnerEmail,
    ownerPassword: provOwnerPass,
  };

  // After the first submit attempt, re-validate live as the user fixes fields.
  useEffect(() => {
    if (!provSubmitted) return;
    setProvErrors(validateProvisionForm(provValues));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provSubmitted, provName, provSlug, provOwnerName, provOwnerUser, provOwnerEmail, provOwnerPass]);

  function focusFirstProvisionError(errors: ProvisionErrors) {
    const first = PROVISION_FIELD_ORDER.find((f) => errors[f]);
    if (first) provFieldRefs.current[first]?.focus();
  }

  function resetProvisionForm() {
    setProvName("");
    setProvSlug("");
    setProvSlugTouched(false);
    setProvPlan("GROWTH");
    setProvCycle("MONTHLY");
    setProvStatus("TRIALING");
    setProvOwnerName("");
    setProvOwnerUser("");
    setProvOwnerEmail("");
    setProvOwnerPass("");
    setProvSubmitted(false);
    setProvErrors({});
  }

  function closeProvisionModal() {
    setShowProvisionModal(false);
    resetProvisionForm();
  }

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
        setOverviewError(null);
        setData(null);
        return;
      }
      const json = (await res.json().catch(() => null)) as
        | (PlatformOverviewPayload & { error?: string })
        | null;
      if (!res.ok) {
        const msg = json?.error || `Failed to load platform overview (HTTP ${res.status}).`;
        setOverviewError(msg);
        setSnackbar(msg);
        return;
      }
      if (!json || !json.admin) {
        const msg = "Received an unexpected response from the platform server.";
        setOverviewError(msg);
        setSnackbar(msg);
        return;
      }
      setData(json);
      setNeedsAuth(false);
      setOverviewError(null);
    } catch {
      const msg = "Network error while loading platform overview. Check your connection and retry.";
      setOverviewError(msg);
      setSnackbar(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const ibftAbortRef = useRef<AbortController | null>(null);
  const auditAbortRef = useRef<AbortController | null>(null);

  const loadIbft = useCallback(
    async (page = ibftPage, limit = ibftLimit, status = ibftStatus) => {
      ibftAbortRef.current?.abort();
      const ctrl = new AbortController();
      ibftAbortRef.current = ctrl;
      setIbftLoading(true);
      setIbftError("");
      try {
        const qs = new URLSearchParams({
          page: String(page),
          limit: String(limit),
          status,
        });
        const res = await fetch(`/api/platform/billing/ibft?${qs.toString()}`, {
          cache: "no-store",
          signal: ctrl.signal,
        });
        const json = (await res.json().catch(() => ({}))) as {
          invoices?: PlatformIbftInvoice[];
          pagination?: { total: number; page: number };
          error?: string;
        };
        if (ctrl.signal.aborted) return;
        if (!res.ok) {
          setIbftError(json.error || `Failed to load IBFT queue (HTTP ${res.status}).`);
          return;
        }
        setIbftRows(json.invoices ?? []);
        setIbftTotal(json.pagination?.total ?? 0);
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setIbftError("Network error while loading IBFT queue.");
      } finally {
        if (!ctrl.signal.aborted) setIbftLoading(false);
      }
    },
    [ibftPage, ibftLimit, ibftStatus]
  );

  const loadAuditLogs = useCallback(
    async (page = auditPage, limit = auditLimit, q = auditQuery) => {
      auditAbortRef.current?.abort();
      const ctrl = new AbortController();
      auditAbortRef.current = ctrl;
      setAuditLoading(true);
      setAuditError("");
      try {
        const qs = new URLSearchParams({
          page: String(page),
          limit: String(limit),
        });
        if (q.trim()) qs.set("search", q.trim());
        const res = await fetch(`/api/platform/audit-logs?${qs.toString()}`, {
          cache: "no-store",
          signal: ctrl.signal,
        });
        const json = (await res.json().catch(() => ({}))) as {
          logs?: PlatformAuditLogItem[];
          pagination?: { total: number; page: number };
          error?: string;
        };
        if (ctrl.signal.aborted) return;
        if (!res.ok) {
          setAuditError(json.error || `Failed to load audit logs (HTTP ${res.status}).`);
          return;
        }
        setAuditRows(json.logs ?? []);
        setAuditTotal(json.pagination?.total ?? 0);
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setAuditError("Network error while loading platform audit logs.");
      } finally {
        if (!ctrl.signal.aborted) setAuditLoading(false);
      }
    },
    [auditPage, auditLimit, auditQuery]
  );

  useEffect(() => {
    return () => {
      ibftAbortRef.current?.abort();
      auditAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!data || tab !== "IBFT") return;
    void loadIbft(ibftPage, ibftLimit, ibftStatus);
  }, [data, tab, ibftPage, ibftLimit, ibftStatus, loadIbft]);

  useEffect(() => {
    const t = setTimeout(() => {
      setAuditQuery(auditSearch);
      setAuditPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [auditSearch]);

  useEffect(() => {
    if (!data || tab !== "AUDIT") return;
    void loadAuditLogs(auditPage, auditLimit, auditQuery);
  }, [data, tab, auditPage, auditLimit, auditQuery, loadAuditLogs]);

  const filteredTenants = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    if (!q) return data.tenants;
    return data.tenants.filter((t) =>
      `${t.name} ${t.slug} ${t.planName} ${t.status}`.toLowerCase().includes(q)
    );
  }, [data, search]);

  useEffect(() => {
    setTenantsPage(1);
  }, [search]);

  const pagedTenants = useMemo(() => {
    const start = (tenantsPage - 1) * tenantsPageSize;
    return filteredTenants.slice(start, start + tenantsPageSize);
  }, [filteredTenants, tenantsPage, tenantsPageSize]);

  async function handleLogout() {
    await fetch("/api/auth/platform/login", { method: "DELETE" }).catch(() => undefined);
    setNeedsAuth(true);
    setOverviewError(null);
    setData(null);
  }

  async function handleProvisionSchool(e: React.FormEvent) {
    e.preventDefault();
    setProvSubmitted(true);
    const clientErrors = validateProvisionForm(provValues);
    setProvErrors(clientErrors);
    if (Object.keys(clientErrors).length > 0) {
      focusFirstProvisionError(clientErrors);
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/platform/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          schoolName: provName.trim(),
          slug: provSlug.replace(/-+$/, ""),
          planCode: provPlan,
          billingCycle: provCycle,
          initialStatus: provStatus,
          ownerFullName: provOwnerName.trim(),
          ownerUsername: provOwnerUser.trim(),
          ownerEmail: provOwnerEmail.trim(),
          ownerPassword: provOwnerPass,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const serverErrors: ProvisionErrors = {};
        const fieldErrors = (json.fieldErrors || {}) as Record<string, string>;
        for (const f of PROVISION_FIELD_ORDER) {
          if (fieldErrors[f]) serverErrors[f] = fieldErrors[f];
        }
        if (json.code === "SLUG_TAKEN" || json.code === "INVALID_SLUG") {
          serverErrors.slug = json.error;
        }
        if (Object.keys(serverErrors).length === 0) {
          serverErrors._form = json.error || "Provisioning failed. Please try again.";
        }
        // Stop live re-validation from wiping server-side errors until the next submit.
        setProvSubmitted(false);
        setProvErrors(serverErrors);
        focusFirstProvisionError(serverErrors);
        return;
      }
      closeProvisionModal();
      await loadOverview();
      await loadIbft(ibftPage, ibftLimit, ibftStatus);
      setSnackbar(`Provisioned school "${json.tenant?.name}" (${json.tenant?.slug}).`);
    } catch {
      setProvErrors({ _form: "Network error. Check your connection and try again." });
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
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setSnackbar(json.error || `Failed to update tenant (HTTP ${res.status}).`);
        return;
      }
      setEditingTenant(null);
      await loadOverview();
      await loadIbft(ibftPage, ibftLimit, ibftStatus);
      setSnackbar(`Updated "${editTenantName}".`);
    } catch {
      setSnackbar("Network error while updating tenant.");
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
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setSnackbar(json.error || `Failed to delete tenant (HTTP ${res.status}).`);
        return;
      }
      setDeletingTenant(null);
      await loadOverview();
      await loadIbft(ibftPage, ibftLimit, ibftStatus);
      setSnackbar(`Deleted school "${deletingTenant.name}".`);
    } catch {
      setSnackbar("Network error while deleting tenant.");
    } finally {
      setBusy(false);
    }
  }

  async function runTenantAction(
    tenantId: string,
    payload: Record<string, unknown>,
    successMsg: string
  ): Promise<boolean> {
    setBusy(true);
    try {
      const res = await fetch(`/api/platform/tenants/${tenantId}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setSnackbar(json.error || `Action failed (HTTP ${res.status}).`);
        return false;
      }
      await loadOverview();
      await loadIbft(ibftPage, ibftLimit, ibftStatus);
      setSnackbar(successMsg);
      return true;
    } catch {
      setSnackbar("Network error while running tenant action.");
      return false;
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
              ? `Verified IBFT deposit by ${data?.admin.fullName || "Platform Admin"}`
              : `IBFT reference rejected by ${data?.admin.fullName || "Platform Admin"}`,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setSnackbar(json.error || `Failed to process IBFT invoice (HTTP ${res.status}).`);
        return;
      }
      await loadOverview();
      await loadIbft(ibftPage, ibftLimit, ibftStatus);
      setSnackbar(
        decision === "APPROVE"
          ? "IBFT payment approved and school activated."
          : "IBFT invoice rejected."
      );
    } catch {
      setSnackbar("Network error while processing IBFT invoice.");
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

  if (!needsAuth && !data) {
    return (
      <div className="min-h-screen m3-expressive-canvas text-md-on-surface flex items-center justify-center p-4">
        <Card className="w-full max-w-md space-y-4 text-center rounded-[32px] shadow-(--md-elevation-3)">
          <h1 className="font-display text-xl font-bold text-md-on-surface">
            Unable to load Platform Control Plane
          </h1>
          <p className="text-sm text-md-error" role="alert">
            {overviewError || "Could not load platform data right now."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Button
              variant="filled"
              size="sm"
              onClick={() => {
                setLoading(true);
                setOverviewError(null);
                void loadOverview();
              }}
            >
              Retry
            </Button>
            <Button
              variant="outlined"
              size="sm"
              onClick={() => {
                setOverviewError(null);
                setNeedsAuth(true);
              }}
            >
              Sign In
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (needsAuth || !data) {
    return (
      <PlatformAuthFlow
        onAuthenticated={async (notice) => {
          await loadOverview();
          if (notice) setSnackbar(notice);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-md-surface text-md-on-surface">
      <header className="sticky top-0 z-30 h-16 border-b border-md-divider bg-md-surface/90 backdrop-blur-md">
        <div className="w-full h-full px-4 sm:px-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <StackLyraLogo size={36} className="shrink-0" />
            <div className="min-w-0">
              <div className="font-display font-bold text-sm flex items-center gap-2 min-w-0">
                <span className="truncate">StackLyra Edu Control Plane</span>
                <StatusChip label="SCOPE: PLATFORM" variant="primary" />
              </div>
              <div className="text-[11px] font-mono text-md-on-surface-variant truncate">
                Signed in as {data.admin.fullName} (@{data.admin.username})
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <ThemeToggle className="shrink-0" />
            <Button
              variant="tonal"
              size="sm"
              icon={<ShieldCheck className="w-4 h-4" />}
              onClick={() => setSecurityModalOpen(true)}
            >
              Security &amp; 2FA
            </Button>
            <Button
              variant="outlined"
              size="sm"
              icon={<LogOut className="w-4 h-4" />}
              onClick={handleLogout}
            >
              Sign Out
            </Button>
          </div>
        </div>
      </header>

      <main className="w-full px-4 sm:px-6 py-4 sm:py-5 space-y-5">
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

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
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
              <h3 className="font-display text-base font-bold">
                Tenant Schools Directory ({filteredTenants.length})
              </h3>
              <div className="h-9 px-3.5 rounded-full bg-md-surface-container-low border border-md-outline-variant/60 flex items-center gap-2 w-full sm:w-64 min-w-0">
                <Search className="w-4 h-4 text-md-on-surface-variant shrink-0" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search school, slug, plan…"
                  className="w-full min-w-0 bg-transparent text-xs outline-none text-md-on-surface"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm md-table">
                <thead>
                  <tr className="border-b border-md-divider text-xs text-md-on-surface-variant">
                    <th className="py-3 px-3 whitespace-nowrap">School &amp; Slug</th>
                    <th className="py-3 px-3 whitespace-nowrap">Plan</th>
                    <th className="py-3 px-3 whitespace-nowrap">Usage (Students / Staff)</th>
                    <th className="py-3 px-3 whitespace-nowrap">Status</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Governance Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-md-divider/60">
                  {pagedTenants.map((t) => (
                    <tr key={t.id}>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-medium">{t.name}</div>
                        <div className="font-mono text-xs text-md-on-surface-variant">
                          {t.slug}.{ROOT_DOMAIN}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusChip label={t.planName} variant="primary" />
                      </td>
                      <td className="py-3 px-3 font-mono text-xs whitespace-nowrap">
                        {t.usage.activeStudents} / {t.maxStudents ?? "∞"}{" "}
                        students · {t.usage.totalStaff} staff
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusChip
                          label={t.status}
                          variant={mapStatusToChipVariant(t.status)}
                        />
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          {t.status !== "ACTIVE" && (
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
                          )}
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
            <PaginationBar
              page={tenantsPage}
              pageSize={tenantsPageSize}
              total={filteredTenants.length}
              onPageChange={setTenantsPage}
              onPageSizeChange={(next) => {
                setTenantsPageSize(next);
                setTenantsPage(1);
              }}
              itemLabel="schools"
            />
          </Card>
        )}

        {tab === "IBFT" && (
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-semibold">
                Pakistan IBFT &amp; Subscription Invoices Queue
              </h3>
              <div className="flex items-center gap-2 flex-wrap">
                {(
                  [
                    ["ALL", "All"],
                    ["SUBMITTED_FOR_REVIEW", "Pending Review"],
                    ["PAID", "Paid"],
                    ["PROFORMA_PENDING", "Proforma"],
                    ["FAILED", "Rejected"],
                  ] as const
                ).map(([st, lbl]) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      setIbftStatus(st);
                      setIbftPage(1);
                    }}
                    className={`px-3 py-1 rounded-full text-xs font-medium transition cursor-pointer ${
                      ibftStatus === st
                        ? "bg-md-primary text-md-on-primary"
                        : "bg-md-surface-container-low text-md-on-surface-variant hover:bg-md-surface-container"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
            {ibftError && (
              <div className="p-3 rounded-xl bg-md-error-container text-md-on-error-container text-xs flex items-center justify-between gap-2">
                <span>{ibftError}</span>
                <Button variant="tonal" size="sm" onClick={() => void loadIbft()}>
                  Retry
                </Button>
              </div>
            )}
            {ibftLoading && ibftRows.length === 0 ? (
              <p className="text-sm text-md-on-surface-variant">Loading IBFT invoices…</p>
            ) : ibftRows.length === 0 ? (
              <p className="text-sm text-md-on-surface-variant">No invoices match this filter.</p>
            ) : (
              <div className="space-y-3">
                {ibftRows.map((inv) => (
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
            )}
            <PaginationBar
              page={ibftPage}
              pageSize={ibftLimit}
              total={ibftTotal}
              loading={ibftLoading}
              onPageChange={setIbftPage}
              onPageSizeChange={(next) => {
                setIbftLimit(next);
                setIbftPage(1);
              }}
              itemLabel="invoices"
            />
          </Card>
        )}

        {tab === "AUDIT" && (
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ClipboardList className="w-5 h-5 text-md-primary shrink-0" />
                <h3 className="text-base font-semibold">Platform Audit Logs</h3>
              </div>
              <div className="h-9 px-3.5 rounded-full bg-md-surface-container-low border border-md-outline-variant/60 flex items-center gap-2 w-full sm:w-72 min-w-0">
                <Search className="w-4 h-4 text-md-on-surface-variant shrink-0" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Filter by action, entity, IP…"
                  className="w-full min-w-0 bg-transparent text-xs outline-none text-md-on-surface"
                />
              </div>
            </div>
            {auditError && (
              <div className="p-3 rounded-xl bg-md-error-container text-md-on-error-container text-xs flex items-center justify-between gap-2">
                <span>{auditError}</span>
                <Button variant="tonal" size="sm" onClick={() => void loadAuditLogs()}>
                  Retry
                </Button>
              </div>
            )}
            {auditLoading && auditRows.length === 0 ? (
              <p className="text-sm text-md-on-surface-variant">Loading audit logs…</p>
            ) : auditRows.length === 0 ? (
              <p className="text-sm text-md-on-surface-variant">No audit events match your filter.</p>
            ) : (
              <div className="space-y-2">
                {auditRows.map((log) => (
                  <div
                    key={log.id}
                    className="p-3 rounded-xl bg-md-surface-container-low flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <StatusChip label={log.action} variant="primary" />
                      <span className="font-mono text-md-on-surface-variant break-all">
                        {log.entityType} {log.entityId ? `(${log.entityId})` : ""}
                      </span>
                      {log.ipAddress && (
                        <span className="font-mono text-[11px] text-md-on-surface-variant">
                          · IP {log.ipAddress}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-md-on-surface-variant shrink-0 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <PaginationBar
              page={auditPage}
              pageSize={auditLimit}
              total={auditTotal}
              loading={auditLoading}
              onPageChange={setAuditPage}
              onPageSizeChange={(next) => {
                setAuditLimit(next);
                setAuditPage(1);
              }}
              itemLabel="events"
            />
          </Card>
        )}
      </main>

      {/* Provision New School Modal */}
      {showProvisionModal && (
        <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto md-anim-fade">
          <Card className="w-full max-w-2xl max-h-[90vh] overflow-y-auto my-8 space-y-5 rounded-[32px] shadow-(--md-elevation-3) md-anim-dialog">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-semibold">Provision New School Workspace</h3>
                <p className="text-xs text-md-on-surface-variant mt-0.5">
                  Creates the school, its owner account and a clean workspace. Fields marked * are required.
                </p>
              </div>
              <Button variant="icon" onClick={closeProvisionModal}>
                <X className="w-4 h-4" />
              </Button>
            </div>

            {(provErrors._form ||
              PROVISION_FIELD_ORDER.some((f) => provErrors[f])) && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-md-error-container text-md-on-error-container text-sm"
              >
                {provErrors._form || "Please fix the highlighted fields below."}
              </div>
            )}

            {/* autoComplete="off" + "new-password" stop the browser from filling the
                admin's own saved login into the new owner's credentials. */}
            <form
              onSubmit={handleProvisionSchool}
              noValidate
              autoComplete="off"
              className="space-y-5"
            >
              <fieldset className="space-y-4">
                <legend className="text-xs font-semibold uppercase tracking-wide text-md-on-surface-variant mb-3">
                  School
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-4">
                  <OutlinedTextField
                    label="School Name"
                    name="schoolName"
                    autoComplete="off"
                    required
                    autoFocus
                    maxLength={120}
                    value={provName}
                    errorText={provErrors.schoolName}
                    inputRef={(el) => {
                      provFieldRefs.current.schoolName = el;
                    }}
                    onChange={(v) => {
                      setProvName(v);
                      if (!provSlugTouched) setProvSlug(toSlug(v));
                    }}
                  />
                  <OutlinedTextField
                    label="Workspace Slug"
                    name="workspaceSlug"
                    autoComplete="off"
                    required
                    mono
                    maxLength={48}
                    value={provSlug}
                    errorText={provErrors.slug}
                    helperText={`${provSlug.replace(/-+$/, "") || "your-school"}.${ROOT_DOMAIN}`}
                    inputRef={(el) => {
                      provFieldRefs.current.slug = el;
                    }}
                    onChange={(v) => {
                      setProvSlugTouched(true);
                      setProvSlug(toSlug(v));
                    }}
                  />
                </div>
              </fieldset>

              <fieldset className="space-y-4">
                <legend className="text-xs font-semibold uppercase tracking-wide text-md-on-surface-variant mb-3">
                  Subscription
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-3 gap-y-4">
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
                    label="Billing Cycle"
                    value={provCycle}
                    onChange={(v) => setProvCycle(v as BillingCycle)}
                    options={[
                      { value: "MONTHLY", label: "Monthly" },
                      { value: "ANNUAL", label: "Annual" },
                    ]}
                  />
                  <OutlinedTextField
                    label="Initial Status"
                    value={provStatus}
                    onChange={(v) => setProvStatus(v as "ACTIVE" | "TRIALING")}
                    options={[
                      { value: "TRIALING", label: "14-Day Trial" },
                      { value: "ACTIVE", label: "Active (Paid)" },
                    ]}
                  />
                </div>
              </fieldset>

              <fieldset className="space-y-4">
                <legend className="text-xs font-semibold uppercase tracking-wide text-md-on-surface-variant mb-3">
                  Owner account
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-4">
                  <OutlinedTextField
                    label="Owner Full Name"
                    name="ownerFullName"
                    autoComplete="off"
                    required
                    maxLength={100}
                    value={provOwnerName}
                    errorText={provErrors.ownerFullName}
                    inputRef={(el) => {
                      provFieldRefs.current.ownerFullName = el;
                    }}
                    onChange={setProvOwnerName}
                  />
                  <OutlinedTextField
                    label="Owner Email"
                    name="ownerEmail"
                    type="email"
                    inputMode="email"
                    autoComplete="off"
                    required
                    value={provOwnerEmail}
                    errorText={provErrors.ownerEmail}
                    inputRef={(el) => {
                      provFieldRefs.current.ownerEmail = el;
                    }}
                    onChange={setProvOwnerEmail}
                  />
                  <OutlinedTextField
                    label="Owner Username"
                    name="newOwnerUsername"
                    autoComplete="off"
                    required
                    mono
                    maxLength={40}
                    value={provOwnerUser}
                    errorText={provErrors.ownerUsername}
                    helperText="Used to sign in to the school workspace."
                    inputRef={(el) => {
                      provFieldRefs.current.ownerUsername = el;
                    }}
                    onChange={setProvOwnerUser}
                  />
                  <OutlinedTextField
                    label="Initial Password"
                    name="newOwnerPassword"
                    type="password"
                    autoComplete="new-password"
                    required
                    maxLength={128}
                    value={provOwnerPass}
                    errorText={provErrors.ownerPassword}
                    helperText="At least 8 characters. Share it with the owner securely."
                    inputRef={(el) => {
                      provFieldRefs.current.ownerPassword = el;
                    }}
                    onChange={setProvOwnerPass}
                  />
                </div>
              </fieldset>

              <div className="flex justify-end gap-2 pt-1">
                <Button variant="text" onClick={closeProvisionModal}>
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
        <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 md-anim-fade">
          <Card className="w-full max-w-md max-h-[90vh] overflow-y-auto space-y-4 rounded-[32px] shadow-(--md-elevation-3) md-anim-dialog">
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
        <div className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 md-anim-fade">
          <Card className="w-full max-w-md max-h-[90vh] overflow-y-auto space-y-4 rounded-[32px] shadow-(--md-elevation-3) md-anim-dialog">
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
                  let parsedVal: number | boolean | null;
                  if (overrideKey.startsWith("feature:")) {
                    if (overrideVal.trim() !== "true" && overrideVal.trim() !== "false") {
                      setSnackbar('Feature override value must be "true" or "false".');
                      return;
                    }
                    parsedVal = overrideVal.trim() === "true";
                  } else if (overrideVal.trim().toLowerCase() === "unlimited" || overrideVal.trim() === "") {
                    parsedVal = null;
                  } else {
                    const n = Number(overrideVal.trim());
                    if (!Number.isInteger(n) || n < 0) {
                      setSnackbar('Enter a whole number (0 or higher) or "unlimited".');
                      return;
                    }
                    parsedVal = n;
                  }
                  const ok = await runTenantAction(
                    overrideTenantId,
                    {
                      action: "SET_OVERRIDE",
                      overrideKey,
                      overrideValue: parsedVal,
                      reason: overrideReason,
                    },
                    `Applied entitlement override ${overrideKey}.`
                  );
                  if (ok) setOverrideTenantId(null);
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

      <PlatformSecurityModal
        open={securityModalOpen}
        onClose={() => setSecurityModalOpen(false)}
        onNotify={setSnackbar}
        onSignedOutAll={() => {
          setNeedsAuth(true);
          setOverviewError(null);
          setData(null);
          setSnackbar("Signed out of all devices.");
        }}
      />

      <Snackbar message={snackbar} onClose={() => setSnackbar("")} />
    </div>
  );
}
