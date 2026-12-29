"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  Award,
  Banknote,
  Bell,
  BookOpen,
  CalendarCheck2,
  CalendarClock,
  CalendarDays,
  UserPlus,
  CreditCard,
  GraduationCap,
  HelpCircle,
  Info,
  LayoutDashboard,
  LogOut,
  Menu,
  Palette,
  Plus,
  Receipt,
  RefreshCw,
  Users,
  X,
} from "lucide-react";
import {
  Avatar,
  Button,
  ExtendedFab,
  NavItem,
  SearchBar,
  Snackbar,
} from "@/components/ui/m3";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { ROLE_LABELS, hasTenantPermission } from "@/core/auth/permissions";
import { resolveBrandDisplay, type TenantBranding } from "@/core/branding";
import {
  clearTenantWorkspaceCache,
  readDurableTenantSnapshotAsync,
  readTenantOutboxAsync,
  tenantStorageKeys,
  writeDurableTenantSnapshot,
  writeTenantOutbox,
  type QueuedTenantMutation,
} from "@/lib/crash-safe-store";
import { EDU_BRAND_CONFIG, EDU_NAV_ITEMS } from "@/lib/nav";
import { EDU_VERSION_TAG } from "@/lib/version";
import type { WorkspaceBootstrapData, WorkspaceTab } from "@/lib/workspace-types";
import TenantLoginForm from "@/components/auth/TenantLoginForm";
import WorkspaceSplash from "./WorkspaceSplash";
import { BillingBanner } from "./BillingBanner";
import CommandPalette from "./CommandPalette";
const ViewFallback = () => (
  <div className="rounded-[24px] bg-md-surface-container-lowest p-6 text-sm text-md-on-surface-variant animate-pulse">
    Loading view…
  </div>
);

const DashboardView = dynamic(() => import("@/components/dashboard/DashboardView"), { loading: ViewFallback });
const StudentsView = dynamic(() => import("@/components/sis/StudentsView"), { loading: ViewFallback });
const FeesView = dynamic(() => import("@/components/fees/FeesView"), { loading: ViewFallback });
const AttendanceView = dynamic(() => import("@/components/attendance/AttendanceView"), { loading: ViewFallback });
const ExamsView = dynamic(() => import("@/components/exams/ExamsView"), { loading: ViewFallback });
const StaffView = dynamic(() => import("@/components/staff/StaffView"), { loading: ViewFallback });
const TimetableView = dynamic(() => import("@/components/timetable/TimetableView"), { loading: ViewFallback });
const AcademicCalendarView = dynamic(() => import("@/components/calendar/AcademicCalendarView"), { loading: ViewFallback });
const AdmissionsView = dynamic(() => import("@/components/admissions/AdmissionsView"), { loading: ViewFallback });
const LedgerView = dynamic(() => import("@/components/ledger/LedgerView"), { loading: ViewFallback });
const BrandingSettingsView = dynamic(() => import("@/components/settings/BrandingSettingsView"), { loading: ViewFallback });
const BillingView = dynamic(() => import("@/components/billing/BillingView"), { loading: ViewFallback });
const AboutView = dynamic(() => import("@/components/about/AboutView"), { loading: ViewFallback });
const StudentProfileModal = dynamic(() => import("@/components/sis/StudentProfileModal"));

const TAB_ICON: Record<WorkspaceTab, React.ReactNode> = {
  dashboard: <LayoutDashboard className="w-5 h-5" strokeWidth={1.8} />,
  students: <GraduationCap className="w-5 h-5" strokeWidth={1.8} />,
  fees: <Receipt className="w-5 h-5" strokeWidth={1.8} />,
  attendance: <CalendarCheck2 className="w-5 h-5" strokeWidth={1.8} />,
  exams: <Award className="w-5 h-5" strokeWidth={1.8} />,
  timetable: <CalendarClock className="w-5 h-5" strokeWidth={1.8} />,
  calendar: <CalendarDays className="w-5 h-5" strokeWidth={1.8} />,
  admissions: <UserPlus className="w-5 h-5" strokeWidth={1.8} />,
  staff: <Banknote className="w-5 h-5" strokeWidth={1.8} />,
  ledger: <BookOpen className="w-5 h-5" strokeWidth={1.8} />,
  users: <Users className="w-5 h-5" strokeWidth={1.8} />,
  branding: <Palette className="w-5 h-5" strokeWidth={1.8} />,
  billing: <CreditCard className="w-5 h-5" strokeWidth={1.8} />,
  about: <Info className="w-5 h-5" strokeWidth={1.8} />,
};

export default function EduWorkspaceShell({
  initialTab = "dashboard",
  hostTenantSlug,
  hostBranding,
}: {
  initialTab?: WorkspaceTab;
  hostTenantSlug?: string;
  hostBranding?: { schoolName: string; branding: TenantBranding } | null;
}) {
  const [tab, setTab] = useState<WorkspaceTab>(initialTab);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [quickProfileStudentId, setQuickProfileStudentId] = useState<string | null>(null);
  const [feeSearchJump, setFeeSearchJump] = useState<{ query: string; nonce: number } | null>(null);
  const [staffSubTabRequest, setStaffSubTabRequest] = useState<{ tab: "STAFF" | "LOGINS"; nonce: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [data, setData] = useState<WorkspaceBootstrapData | null>(null);
  const [outbox, setOutbox] = useState<QueuedTenantMutation[]>([]);
  const [isOnline, setIsOnline] = useState(true);
  const [snackbar, setSnackbar] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [autoSyncRequested, setAutoSyncRequested] = useState(false);

  const lastTenantIdRef = useRef<string | null>(null);
  const lastActorIdRef = useRef<string | null>(null);
  const bootstrapReqIdRef = useRef(0);

  const loadBootstrap = useCallback(async () => {
    const reqId = ++bootstrapReqIdRef.current;
    try {
      const res = await fetch("/api/tenant/bootstrap", { cache: "no-store" });
      if (reqId !== bootstrapReqIdRef.current) return;
      if (res.status === 401) {
        if (lastTenantIdRef.current) {
          void clearTenantWorkspaceCache(
            lastTenantIdRef.current,
            lastActorIdRef.current ?? undefined
          );
        }
        setNeedsLogin(true);
        setBootstrapError(null);
        setData(null);
        return;
      }
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        const msg = errJson.error || `Unable to load school workspace (HTTP ${res.status}).`;
        setBootstrapError(msg);
        setSnackbar(msg);
        return;
      }
      const json = (await res.json().catch(() => null)) as WorkspaceBootstrapData | null;
      if (reqId !== bootstrapReqIdRef.current) return;
      if (!json || !json.tenant?.id || !json.actor?.id) {
        const msg = "Received an unexpected response while loading the workspace.";
        setBootstrapError(msg);
        setSnackbar(msg);
        return;
      }
      setData(json);
      setNeedsLogin(false);
      setBootstrapError(null);

      // Strip high-sensitivity PII/staff/ledger payloads before persisting offline cache.
      const { auditLogs: _omitAudit, ...restJson } = json as WorkspaceBootstrapData & {
        auditLogs?: unknown[];
      };
      void _omitAudit;
      const sanitizedCache: WorkspaceBootstrapData = {
        ...restJson,
        students: json.students.map((s) => ({
          ...s,
          bFormNo: "",
          guardianAddress: "",
        })),
        users: [],
        ledger: { accounts: [], entries: [], fiscalPeriods: [] },
      };
      const { cacheKey } = tenantStorageKeys(json.tenant.id, json.actor.id);
      writeDurableTenantSnapshot(json.tenant.id, cacheKey, sanitizedCache);
      const pending = await readTenantOutboxAsync(json.tenant.id);
      if (reqId !== bootstrapReqIdRef.current) return;
      setOutbox(pending);
      if (pending.some((i) => i.userId === json.actor.id && !i.failedAt)) {
        setAutoSyncRequested(true);
      }
    } catch {
      if (reqId !== bootstrapReqIdRef.current) return;
      const lastTenantId = lastTenantIdRef.current;
      const lastActorId = lastActorIdRef.current;
      if (lastTenantId && lastActorId) {
        const { cacheKey } = tenantStorageKeys(lastTenantId, lastActorId);
        const cached =
          await readDurableTenantSnapshotAsync<WorkspaceBootstrapData>(
            lastTenantId,
            cacheKey
          );
        if (reqId !== bootstrapReqIdRef.current) return;
        if (cached && cached.actor?.id === lastActorId) {
          setData(cached);
          setBootstrapError(null);
          setSnackbar("Offline mode: showing last synced workspace snapshot.");
          return;
        }
      }
      const msg = "Could not connect to the school server. Check your internet connection and retry.";
      setBootstrapError(msg);
      setSnackbar(msg);
    } finally {
      if (reqId === bootstrapReqIdRef.current) setLoading(false);
    }
    // Stable identity: depending on `data` here made the mount effect below
    // re-run after the first load and fetch the whole workspace a second time.
  }, []);

  useEffect(() => {
    lastTenantIdRef.current = data?.tenant.id ?? lastTenantIdRef.current;
    lastActorIdRef.current = data?.actor.id ?? lastActorIdRef.current;
  }, [data?.tenant.id, data?.actor.id]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  const handleConsumeFeeSearchJump = useCallback(() => {
    setFeeSearchJump(null);
  }, []);

  const handleConsumeStaffSubTabRequest = useCallback(() => {
    setStaffSubTabRequest(null);
  }, []);

  useEffect(() => {
    if (!createMenuOpen && !avatarMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCreateMenuOpen(false);
        setAvatarMenuOpen(false);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-shell-menu]")) return;
      setCreateMenuOpen(false);
      setAvatarMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [createMenuOpen, avatarMenuOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The outbox store is shared per school on this device; each user only sees
  // and replays the items they queued themselves.
  const actorId = data?.actor.id;
  const myPending = useMemo(
    () => outbox.filter((i) => i.userId === actorId && !i.failedAt),
    [outbox, actorId]
  );
  const myFailed = useMemo(
    () => outbox.filter((i) => i.userId === actorId && i.failedAt),
    [outbox, actorId]
  );

  const flushOutbox = useCallback(async () => {
    const tenantId = data?.tenant.id;
    if (!tenantId || myPending.length === 0 || syncing) return;
    setSyncing(true);
    const updates = new Map<string, QueuedTenantMutation | null>(); // null = remove
    let synced = 0;
    let failed = 0;
    let deferred = 0;
    let sessionExpired = false;

    try {
      for (const item of myPending) {
        try {
          const res = await fetch(item.url, {
            method: item.method,
            headers: {
              "Content-Type": "application/json",
              "Idempotency-Key": item.idempotencyKey,
            },
            body: JSON.stringify(item.payload),
          });
          if (res.ok) {
            updates.set(item.id, null);
            synced += 1;
          } else if (res.status === 401) {
            // Keep everything queued; it replays after the user signs in again.
            sessionExpired = true;
            break;
          } else if (res.status >= 500) {
            // Transient server error: leave queued for the next sync.
            deferred += 1;
          } else {
            // Business rejection (validation, quota, locked period, conflict…):
            // never retry automatically and never drop silently.
            const errJson = (await res.json().catch(() => ({}))) as { error?: string };
            updates.set(item.id, {
              ...item,
              failedAt: new Date().toISOString(),
              lastError: errJson.error || `Rejected by server (HTTP ${res.status}).`,
            });
            failed += 1;
          }
        } catch {
          // Network error: leave queued.
          deferred += 1;
        }
      }

      if (updates.size > 0) {
        setOutbox((prev) => {
          const next = prev
            .map((i) => (updates.has(i.id) ? updates.get(i.id)! : i))
            .filter((i): i is QueuedTenantMutation => i !== null);
          writeTenantOutbox(tenantId, next);
          return next;
        });
      }
    } finally {
      setSyncing(false);
    }

    if (sessionExpired) {
      setNeedsLogin(true);
      setSnackbar(
        "Your session expired. Sign in again to sync your queued changes — they are still saved on this device."
      );
      return;
    }
    if (synced > 0) await loadBootstrap();
    if (failed > 0) {
      setSnackbar(
        `${failed} queued change${failed === 1 ? " was" : "s were"} rejected by the server and need${failed === 1 ? "s" : ""} attention.${synced > 0 ? ` ${synced} synced.` : ""}`
      );
    } else if (synced > 0) {
      setSnackbar(`Synced ${synced} queued change${synced === 1 ? "" : "s"}.`);
    } else if (deferred > 0) {
      setSnackbar(
        `Still unable to reach the server. ${deferred} queued change${deferred === 1 ? " remains" : "s remain"} saved safely on this device.`
      );
    }
  }, [data?.tenant.id, myPending, syncing, loadBootstrap]);

  // Replay the signed-in user's queue once after (re)loading the workspace.
  useEffect(() => {
    if (!autoSyncRequested || syncing || myPending.length === 0) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    setAutoSyncRequested(false);
    void flushOutbox();
  }, [autoSyncRequested, syncing, myPending.length, flushOutbox]);

  function dismissFailedOutboxItem(id: string) {
    if (!data?.tenant.id) return;
    const next = outbox.filter((i) => i.id !== id);
    writeTenantOutbox(data.tenant.id, next);
    setOutbox(next);
  }

  useEffect(() => {
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    const onOnline = () => {
      setIsOnline(true);
      void flushOutbox();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [flushOutbox]);

  function enqueueOffline(item: {
    url: string;
    method: "POST";
    payload: Record<string, unknown>;
    idempotencyKey: string;
    label: string;
  }) {
    if (!data?.tenant.id) return;
    const entry: QueuedTenantMutation = {
      id: item.idempotencyKey,
      tenantId: data.tenant.id,
      url: item.url,
      method: item.method,
      payload: item.payload,
      idempotencyKey: item.idempotencyKey,
      createdAt: new Date().toISOString(),
      label: item.label,
      userId: data.actor.id,
    };
    const tenantId = data.tenant.id;
    setOutbox((prev) => {
      const next = [...prev, entry];
      writeTenantOutbox(tenantId, next);
      return next;
    });
  }

  async function handleLogout() {
    if (
      myPending.length > 0 &&
      !window.confirm(
        `You have ${myPending.length} unsynced change${myPending.length === 1 ? "" : "s"} (e.g. offline fee collections). They stay saved on this device and will sync the next time you sign in here. Sign out anyway?`
      )
    ) {
      return;
    }
    const tenantId = data?.tenant.id;
    const currentActorId = data?.actor.id;
    await fetch("/api/auth/tenant/login", { method: "DELETE" }).catch(() => undefined);
    // Wipe cached student/guardian/fee data so the next person on this PC can't read it.
    if (tenantId) await clearTenantWorkspaceCache(tenantId, currentActorId);
    setOutbox([]);
    setNeedsLogin(true);
    setData(null);
  }

  const permittedNavItems = useMemo(() => {
    if (!data) return [];
    return EDU_NAV_ITEMS.filter(
      (n) =>
        !n.excludeRoles?.includes(data.actor.role) &&
        (!n.permission || hasTenantPermission(data.actor.role, n.permission))
    );
  }, [data]);

  const activeTab: WorkspaceTab =
    permittedNavItems.length === 0 || permittedNavItems.some((n) => n.key === tab)
      ? tab
      : permittedNavItems[0].key;

  // Keep the active tab state aligned with the actor's permitted views (zero 1-frame flash for HR).
  useEffect(() => {
    if (!data || permittedNavItems.length === 0) return;
    if (activeTab !== tab) {
      setTab(activeTab);
    }
  }, [data, permittedNavItems.length, activeTab, tab]);

  // Views call this to jump between tabs; never open a tab the role can't use.
  const navigateTo = useCallback(
    (next: WorkspaceTab) => {
      if (next === "users") {
        if (data && hasTenantPermission(data.actor.role, "users:manage")) {
          setTab("staff");
          setStaffSubTabRequest({ tab: "LOGINS", nonce: Date.now() });
        } else {
          setSnackbar("That section isn't available for your role.");
        }
        return;
      }
      if (permittedNavItems.some((n) => n.key === next)) {
        setTab(next);
      } else {
        setSnackbar("That section isn't available for your role.");
      }
    },
    [data, permittedNavItems]
  );

  const primaryNavItems = useMemo(
    () => permittedNavItems.filter((i) => i.section === "PRIMARY"),
    [permittedNavItems]
  );
  const systemNavItems = useMemo(
    () => permittedNavItems.filter((i) => i.section === "SYSTEM"),
    [permittedNavItems]
  );

  const brand = useMemo(
    () =>
      resolveBrandDisplay({
        branding: data?.branding ?? hostBranding?.branding,
        schoolName: data?.tenant.name ?? hostBranding?.schoolName,
        defaultProductName: EDU_BRAND_CONFIG.productName,
        versionTag: EDU_VERSION_TAG,
      }),
    [data?.branding, data?.tenant.name, hostBranding]
  );

  useEffect(() => {
    document.title = brand.isCustom
      ? `${brand.displayName} · School Workspace`
      : "StackLyra Edu — School Operating System";
  }, [brand.isCustom, brand.displayName]);

  if (loading) {
    return (
      <WorkspaceSplash
        brandName={brand.isCustom ? brand.displayName : undefined}
        brandLogoUrl={brand.logoUrl}
      />
    );
  }

  if (needsLogin) {
    return (
      <TenantLoginForm
        boundSlug={hostTenantSlug}
        hostBranding={hostBranding}
        onSuccess={() => {
          setLoading(true);
          setBootstrapError(null);
          void loadBootstrap();
        }}
      />
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen m3-expressive-canvas text-md-on-surface flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-[28px] bg-md-surface-container-lowest border border-md-outline-variant/60 shadow-(--md-elevation-3) p-6 sm:p-8 text-center space-y-4">
          <div className="space-y-1.5">
            <h1 className="font-display text-xl font-bold text-md-on-surface">
              Unable to load workspace
            </h1>
            <p className="text-sm text-md-error" role="alert">
              {bootstrapError || "The workspace data could not be loaded right now."}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Button
              variant="filled"
              size="sm"
              onClick={() => {
                setLoading(true);
                setBootstrapError(null);
                void loadBootstrap();
              }}
            >
              Retry
            </Button>
            <Button
              variant="outlined"
              size="sm"
              onClick={() => {
                setBootstrapError(null);
                setNeedsLogin(true);
              }}
            >
              Sign in again
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const initials = data.actor.fullName
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const openChallansCount = data.fees.challans.filter(
    (c) => c.status === "UNPAID" || c.status === "PARTIAL"
  ).length;
  const activeStudentsCount = data.students.filter(
    (s) => s.status === "ACTIVE"
  ).length;

  function getNavBadgeCount(key: WorkspaceTab): number | undefined {
    if (!data) return undefined;
    switch (key) {
      case "students":
        return activeStudentsCount;
      case "fees":
        return openChallansCount;
      case "attendance":
        return data.sections.length;
      case "ledger":
        return data.ledger.entries.length;
      case "users":
        return data.users.length;
      default:
        return undefined;
    }
  }

  return (
    <div className="min-h-screen flex bg-md-surface text-md-on-surface">
      {/* =================================================================== */}
      {/* 1. MATERIAL 3 NAVIGATION DRAWER (≥1024px: 264px, 600-1023px: 80px)  */}
      {/*    Matches AlbarkaMaterial3ERP.tsx 1:1                              */}
      {/* =================================================================== */}
      <aside className="hidden sm:flex flex-col justify-between shrink-0 sticky top-0 h-screen z-30 bg-md-surface-container-low border-r border-md-divider w-20 lg:w-[264px] p-3">
        <div className="flex flex-col min-h-0 flex-1 gap-4">
          {/* Pinned Brand Row + Extended FAB (kept outside overflow-y-auto so the Create menu never clips on tablet rail) */}
          <div className="space-y-4 shrink-0">
            {/* Brand Row */}
            <div className="flex items-center gap-3 px-2 py-2">
              <BrandLogo
                logoUrl={brand.logoUrl}
                alt={brand.displayName}
                size={40}
                className="shrink-0 drop-shadow-2xs"
              />
              <div className="hidden lg:block min-w-0">
                <div className="font-display font-extrabold text-base text-md-on-surface truncate leading-tight tracking-tight">
                  {brand.displayName}
                </div>
                <div className="text-xs text-md-on-surface-variant truncate">
                  {brand.subtitle}
                </div>
              </div>
            </div>

            {/* Extended FAB (+ Create Menu — hidden when HR has only Staff & HR) */}
            {data.actor.role !== "HR" && (
            <div data-shell-menu="create" className="relative">
              <div className="hidden lg:block">
                <ExtendedFab
                  icon={<Plus className="w-5 h-5" strokeWidth={2.2} />}
                  label="Create"
                  onClick={() => {
                    setAvatarMenuOpen(false);
                    setCreateMenuOpen((prev) => !prev);
                  }}
                />
              </div>
              <div className="lg:hidden flex justify-center">
                <ExtendedFab
                  collapsed
                  icon={<Plus className="w-5 h-5" strokeWidth={2.2} />}
                  label="Create"
                  onClick={() => {
                    setAvatarMenuOpen(false);
                    setCreateMenuOpen((prev) => !prev);
                  }}
                />
              </div>

              {createMenuOpen && (
                <div data-shell-menu="create" className="absolute left-0 top-16 z-40 w-60 rounded-[22px] bg-md-surface-container-lowest border border-md-outline-variant/60 shadow-(--md-elevation-3) p-1.5 text-sm md-anim-fade">
                  {hasTenantPermission(data.actor.role, "sis:students:write") && (
                    <button
                      type="button"
                      onClick={() => {
                        setTab("students");
                        setCreateMenuOpen(false);
                      }}
                      className="w-full px-4 py-2.5 text-left rounded-xl hover:bg-md-surface-container-low text-md-on-surface font-medium"
                    >
                      New student / bulk import
                    </button>
                  )}
                  {(hasTenantPermission(data.actor.role, "fees:payment:collect") ||
                    hasTenantPermission(data.actor.role, "fees:challan:generate")) && (
                    <button
                      type="button"
                      onClick={() => {
                        setTab("fees");
                        setCreateMenuOpen(false);
                      }}
                      className="w-full px-4 py-2.5 text-left rounded-xl hover:bg-md-surface-container-low text-md-on-surface"
                    >
                      {hasTenantPermission(data.actor.role, "fees:payment:collect")
                        ? "Collect fee (POS) / challans"
                        : "Generate challans"}
                    </button>
                  )}
                  {hasTenantPermission(data.actor.role, "attendance:mark") && (
                    <button
                      type="button"
                      onClick={() => {
                        setTab("attendance");
                        setCreateMenuOpen(false);
                      }}
                      className="w-full px-4 py-2.5 text-left rounded-xl hover:bg-md-surface-container-low text-md-on-surface"
                    >
                      Mark daily attendance
                    </button>
                  )}
                  {hasTenantPermission(data.actor.role, "staff:manage") && (
                    <button
                      type="button"
                      onClick={() => {
                        setTab("staff");
                        setCreateMenuOpen(false);
                      }}
                      className="w-full px-4 py-2.5 text-left rounded-xl hover:bg-md-surface-container-low text-md-on-surface"
                    >
                      Staff &amp; HR / Hiring
                    </button>
                  )}
                  {hasTenantPermission(data.actor.role, "users:manage") && (
                    <button
                      type="button"
                      onClick={() => {
                        setTab("staff");
                        setStaffSubTabRequest({ tab: "LOGINS", nonce: Date.now() });
                        setCreateMenuOpen(false);
                      }}
                      className="w-full px-4 py-2.5 text-left rounded-xl hover:bg-md-surface-container-low text-md-on-surface"
                    >
                      Add HR manager login
                    </button>
                  )}
                </div>
              )}
            </div>
            )}
          </div>

          {/* Scrollable Primary Navigation Items */}
          <div className="flex-1 min-h-0 overflow-y-auto -mx-1.5 px-1.5 pb-2">
            <nav aria-label="Main navigation" className="space-y-1">
              {primaryNavItems.map((item) => (
                <div key={item.key}>
                  <div className="hidden lg:block">
                    <NavItem
                      icon={TAB_ICON[item.key]}
                      label={item.label}
                      active={tab === item.key}
                      badgeCount={getNavBadgeCount(item.key)}
                      onClick={() => setTab(item.key)}
                    />
                  </div>
                  <div className="lg:hidden">
                    <NavItem
                      collapsed
                      icon={TAB_ICON[item.key]}
                      label={item.label}
                      active={tab === item.key}
                      onClick={() => setTab(item.key)}
                    />
                  </div>
                </div>
              ))}

              <div className="my-2 border-t border-md-divider" />

              {systemNavItems.map((item) => (
                <div key={item.key}>
                  <div className="hidden lg:block">
                    <NavItem
                      icon={TAB_ICON[item.key]}
                      label={item.label}
                      active={tab === item.key}
                      onClick={() => setTab(item.key)}
                    />
                  </div>
                  <div className="lg:hidden">
                    <NavItem
                      collapsed
                      icon={TAB_ICON[item.key]}
                      label={item.label}
                      active={tab === item.key}
                      onClick={() => setTab(item.key)}
                    />
                  </div>
                </div>
              ))}
            </nav>
          </div>
        </div>

        {/* Bottom Active User Chip */}
        <div className="hidden lg:flex items-center justify-between px-3 py-2.5 rounded-2xl bg-md-surface-container-lowest border border-md-outline-variant">
          <div className="flex items-center gap-2.5 min-w-0">
            <Avatar initials={initials || "ED"} size="sm" />
            <div className="min-w-0">
              <div className="text-xs font-medium text-md-on-surface truncate">
                {data.actor.fullName}
              </div>
              <div className="text-[11px] text-md-on-surface-variant truncate">
                {ROLE_LABELS[data.actor.role] ?? data.actor.role} · <span className="font-mono">{data.tenant.slug}</span>
              </div>
            </div>
          </div>
          <Button
            variant="icon"
            aria-label="Sign out"
            onClick={handleLogout}
            className="w-9! h-9!"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.8} />
          </Button>
        </div>
      </aside>

      {/* Mobile Modal Drawer (<600px) */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-(--md-scrim) backdrop-blur-[2px] sm:hidden md-anim-fade"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="w-[264px] h-full bg-md-surface-container-low p-4 flex flex-col justify-between shadow-(--md-elevation-3)"
          >
            <div className="space-y-4 overflow-y-auto -mx-1.5 px-1.5 pb-2">
              <div className="flex items-center justify-between px-2 gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <BrandLogo
                    logoUrl={brand.logoUrl}
                    alt={brand.displayName}
                    size={40}
                    className="shrink-0"
                  />
                  <span className="font-display font-extrabold text-base tracking-tight truncate">
                    {brand.displayName}
                  </span>
                </div>
                <Button
                  variant="icon"
                  aria-label="Close drawer"
                  onClick={() => setMobileDrawerOpen(false)}
                >
                  <X className="w-5 h-5" />
                </Button>
              </div>

              <nav className="space-y-1">
                {permittedNavItems.map((item) => (
                  <NavItem
                    key={item.key}
                    icon={TAB_ICON[item.key]}
                    label={item.label}
                    active={tab === item.key}
                    badgeCount={getNavBadgeCount(item.key)}
                    onClick={() => {
                      setTab(item.key);
                      setMobileDrawerOpen(false);
                    }}
                  />
                ))}
              </nav>
            </div>
          </aside>
        </div>
      )}

      {/* =================================================================== */}
      {/* 2. MAIN CONTENT AREA + MATERIAL 3 TOP BAR                           */}
      {/*    Matches AlbarkaMaterial3ERP.tsx 1:1                              */}
      {/* =================================================================== */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (matches <main> full-width px-4 sm:px-6 container 1:1 on every screen width) */}
        <header className="sticky top-0 z-20 bg-md-surface/90 backdrop-blur-md border-b border-md-divider">
          <div className="w-full px-4 sm:px-6 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0 max-w-2xl">
              <Button
                variant="icon"
                aria-label="Open navigation menu"
                onClick={() => setMobileDrawerOpen(true)}
                className="sm:hidden shrink-0"
              >
                <Menu className="w-5 h-5" strokeWidth={1.8} />
              </Button>

              <SearchBar
                onOpenPalette={() => setPaletteOpen(true)}
                placeholder={
                  hasTenantPermission(data.actor.role, "sis:students:view") ||
                  hasTenantPermission(data.actor.role, "fees:challan:view")
                    ? "Search students, challans, classes, faculty…"
                    : "Jump to workspace module (Ctrl+K)…"
                }
              />
            </div>

            {/* Right Side Touch-Target Action Icons & User Menu */}
            <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0 relative">
              {(!isOnline || myPending.length > 0) && (
                <button
                  type="button"
                  onClick={() => void flushOutbox()}
                  title="Click to sync pending offline changes"
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold border flex items-center shrink-0 whitespace-nowrap gap-1.5 transition ${
                    !isOnline
                      ? "bg-md-error-container text-md-on-error-container border-md-error/30"
                      : "bg-md-warning-container text-md-on-warning-container border-md-outline-variant"
                  }`}
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 shrink-0 ${syncing ? "animate-spin" : ""}`}
                  />
                  <span>
                    {!isOnline
                      ? `Offline${myPending.length > 0 ? ` (${myPending.length})` : ""}`
                      : syncing
                      ? "Syncing…"
                      : `Sync ${myPending.length} queued`}
                  </span>
                </button>
              )}

              <ThemeToggle className="shrink-0" />

              <Button
                variant="icon"
                aria-label="About StackLyra Edu and shortcuts"
                onClick={() => setTab("about")}
                className="shrink-0"
              >
                <HelpCircle className="w-5 h-5" strokeWidth={1.8} />
              </Button>

              {permittedNavItems.some((n) => n.key === "dashboard") && (
                <div className="relative shrink-0">
                  <Button
                    variant="icon"
                    aria-label="Notifications"
                    onClick={() => navigateTo("dashboard")}
                    className="shrink-0"
                  >
                    <Bell className="w-5 h-5" strokeWidth={1.8} />
                  </Button>
                  {openChallansCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 sm:top-2 sm:right-2 w-4 h-4 rounded-full bg-md-error text-md-on-primary text-[10px] font-bold flex items-center justify-center pointer-events-none">
                      {openChallansCount > 9 ? "9+" : openChallansCount}
                    </span>
                  )}
                </div>
              )}

              <button
                type="button"
                data-shell-menu="avatar"
                aria-label="User profile and workspace menu"
                onClick={() => {
                  setCreateMenuOpen(false);
                  setAvatarMenuOpen((prev) => !prev);
                }}
                className="w-10 h-10 sm:w-11 sm:h-11 shrink-0 rounded-full flex items-center justify-center hover:bg-md-surface-container-high transition"
              >
                <Avatar initials={initials || "ED"} variant="tertiary" />
              </button>

              {avatarMenuOpen && (
                <div data-shell-menu="avatar" className="absolute right-0 top-14 z-40 w-64 rounded-[22px] bg-md-surface-container-lowest border border-md-outline-variant/60 shadow-(--md-elevation-3) p-1.5 text-sm md-anim-fade">
                  <div className="px-4 py-2.5 border-b border-md-divider">
                    <div className="font-medium text-md-on-surface">
                      {data.actor.fullName}
                    </div>
                    <div className="text-xs text-md-on-surface-variant truncate">
                      {data.actor.email} · {ROLE_LABELS[data.actor.role] ?? data.actor.role}
                    </div>
                  </div>
                  {hasTenantPermission(data.actor.role, "users:manage") && (
                    <button
                      type="button"
                      onClick={() => {
                        setTab("staff");
                        setStaffSubTabRequest({ tab: "LOGINS", nonce: Date.now() });
                        setAvatarMenuOpen(false);
                      }}
                      className="w-full px-4 py-2.5 text-left rounded-xl hover:bg-md-surface-container-low text-md-on-surface"
                    >
                      Logins &amp; Access
                    </button>
                  )}
                  {hasTenantPermission(data.actor.role, "billing:manage") && (
                    <button
                      type="button"
                      onClick={() => {
                        setTab("billing");
                        setAvatarMenuOpen(false);
                      }}
                      className="w-full px-4 py-2.5 text-left rounded-xl hover:bg-md-surface-container-low text-md-on-surface"
                    >
                      Subscription &amp; IBFT billing
                    </button>
                  )}
                  <div className="my-1 border-t border-md-divider" />
                  <button
                    type="button"
                    onClick={() => {
                      setAvatarMenuOpen(false);
                      void handleLogout();
                    }}
                    className="w-full px-4 py-2.5 text-left rounded-xl hover:bg-md-error-container text-md-error font-medium"
                  >
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Container (matches <header> full-width px-4 sm:px-6, compact vertical rhythm) */}
        <main className="w-full px-4 sm:px-6 py-4 sm:py-5 flex-1">
          <BillingBanner
            status={data.tenant.status}
            trialEndsAt={data.tenant.trialEndsAt}
            isReadOnlyLocked={data.tenant.isReadOnlyLocked}
            onOpenBilling={
              hasTenantPermission(data.actor.role, "billing:manage")
                ? () => setTab("billing")
                : undefined
            }
          />

          {myFailed.length > 0 && (
            <div
              role="alert"
              className="mb-5 p-4 rounded-2xl border border-md-error/30 bg-md-error-container text-md-on-error-container space-y-2"
            >
              <div className="text-sm font-semibold">
                {myFailed.length} offline change{myFailed.length === 1 ? " was" : "s were"} rejected by the server and{" "}
                {myFailed.length === 1 ? "was" : "were"} not saved
              </div>
              <p className="text-xs">
                Re-enter these manually (for fee collections, check the cash drawer), then dismiss each one.
              </p>
              <ul className="space-y-1.5">
                {myFailed.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-start justify-between gap-3 text-xs bg-md-surface-container-lowest/60 rounded-lg px-3 py-2"
                  >
                    <span>
                      <span className="font-medium">{item.label}</span>
                      <span className="block opacity-80">
                        Queued {new Date(item.createdAt).toLocaleString()} · {item.lastError}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => dismissFailedOutboxItem(item.id)}
                      className="shrink-0 underline font-medium"
                    >
                      Dismiss
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {activeTab === "dashboard" && (
            <DashboardView data={data} onNavigate={navigateTo} />
          )}
          {activeTab === "students" && (
            <StudentsView
              data={data}
              onReload={loadBootstrap}
              onNotify={setSnackbar}
              onNavigate={navigateTo}
            />
          )}
          {activeTab === "fees" && (
            <FeesView
              data={data}
              onReload={loadBootstrap}
              onNotify={setSnackbar}
              onEnqueueOffline={enqueueOffline}
              searchJump={feeSearchJump}
              onConsumeSearchJump={handleConsumeFeeSearchJump}
            />
          )}
          {activeTab === "attendance" && (
            <AttendanceView
              data={data}
              onReload={loadBootstrap}
              onNotify={setSnackbar}
              onEnqueueOffline={enqueueOffline}
            />
          )}
          {activeTab === "exams" && <ExamsView data={data} onReload={loadBootstrap} onNotify={setSnackbar} />}
          {activeTab === "timetable" && <TimetableView data={data} onNotify={setSnackbar} />}
          {activeTab === "calendar" && (
            <AcademicCalendarView
              data={data}
              onNotify={setSnackbar}
              onNavigate={navigateTo}
            />
          )}
          {activeTab === "admissions" && <AdmissionsView data={data} onReload={loadBootstrap} onNotify={setSnackbar} />}
          {activeTab === "staff" && (
            <StaffView
              data={data}
              onReload={loadBootstrap}
              onNotify={setSnackbar}
              subTabRequest={staffSubTabRequest}
              onConsumeSubTabRequest={handleConsumeStaffSubTabRequest}
            />
          )}
          {activeTab === "ledger" && (
            <LedgerView
              data={data}
              onReload={loadBootstrap}
              onNotify={setSnackbar}
              onNavigate={navigateTo}
            />
          )}
          {activeTab === "branding" && (
            <BrandingSettingsView
              data={data}
              onReload={loadBootstrap}
              onNotify={setSnackbar}
            />
          )}
          {activeTab === "billing" && (
            <BillingView
              data={data}
              onReload={loadBootstrap}
              onNotify={setSnackbar}
            />
          )}
          {activeTab === "about" && <AboutView />}
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigate={navigateTo}
        onSelectStudent={(studentId) => setQuickProfileStudentId(studentId)}
        onSelectChallan={(challanNo) => {
          setFeeSearchJump({ query: challanNo, nonce: Date.now() });
          navigateTo("fees");
        }}
        data={data}
      />
      {quickProfileStudentId && (
        <StudentProfileModal
          studentId={quickProfileStudentId}
          onClose={() => setQuickProfileStudentId(null)}
          onNotify={setSnackbar}
        />
      )}
      <Snackbar message={snackbar} onClose={() => setSnackbar("")} />
    </div>
  );
}
