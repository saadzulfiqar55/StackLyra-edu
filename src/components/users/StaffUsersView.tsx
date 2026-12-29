"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  FileSpreadsheet,
  Pencil,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import {
  AlertBanner,
  BulkImportModal,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  FilterChip,
  OutlinedTextField,
  PageHeader,
  StatusChip,
  Switch,
} from "@/components/ui/m3";
import { pickField } from "@/lib/csv-import";
import { ROLE_LABELS, canManageRole } from "@/core/auth/permissions";
import type { TenantRole } from "@/db/schema/tenant";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";

interface BulkHrRow {
  fullName: string;
  username: string;
  email: string;
  phone?: string;
  role: "HR";
  password: string;
}

const ROLE_DISPLAY_ORDER: TenantRole[] = [
  "TENANT_OWNER",
  "HR",
  "PRINCIPAL",
  "ACCOUNTANT",
  "TEACHER",
];

export default function StaffUsersView({
  data,
  onReload,
  onNotify,
  embedded = false,
  onOpenDirectory,
}: {
  data: WorkspaceBootstrapData;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
  embedded?: boolean;
  onOpenDirectory?: () => void;
}) {
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [showBulkModal, setShowBulkModal] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<
    WorkspaceBootstrapData["users"][number] | null
  >(null);
  const [deletingUser, setDeletingUser] = useState<
    WorkspaceBootstrapData["users"][number] | null
  >(null);

  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<TenantRole>("HR");
  const [isActive, setIsActive] = useState(true);
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) setModalOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalOpen, saving]);

  const roleCounts = useMemo(() => {
    const counts = new Map<TenantRole, number>();
    for (const u of data.users) {
      counts.set(u.role, (counts.get(u.role) ?? 0) + 1);
    }
    return counts;
  }, [data.users]);

  const activeRoles = useMemo(
    () => ROLE_DISPLAY_ORDER.filter((r) => (roleCounts.get(r) ?? 0) > 0),
    [roleCounts]
  );

  // Reset filter to ALL if a selected role no longer has any accounts (e.g., after deletion).
  const effectiveRoleFilter =
    roleFilter === "ALL" || activeRoles.includes(roleFilter as TenantRole)
      ? roleFilter
      : "ALL";

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.users.filter((u) => {
      if (effectiveRoleFilter !== "ALL" && u.role !== effectiveRoleFilter) return false;
      if (q) {
        const hay = `${u.fullName} ${u.username} ${u.email} ${u.phone} ${u.role}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.users, effectiveRoleFilter, search]);

  function openAddHr() {
    setEditingUser(null);
    setFullName("");
    setUsername("");
    setEmail("");
    setPhone("");
    setRole("HR");
    setIsActive(true);
    setPassword("");
    setModalOpen(true);
  }

  function openEdit(u: WorkspaceBootstrapData["users"][number]) {
    setEditingUser(u);
    setFullName(u.fullName);
    setUsername(u.username);
    setEmail(u.email);
    setPhone(u.phone);
    setRole(u.role);
    setIsActive(u.isActive);
    setPassword("");
    setModalOpen(true);
  }

  async function handleSaveUser(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingUser) {
        const res = await fetch(`/api/tenant/users/${editingUser.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fullName,
            email,
            phone,
            ...(role !== editingUser.role ? { role } : {}),
            isActive,
            ...(password.trim() ? { password } : {}),
          }),
        });
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          onNotify(json.error || `Failed to update login account (HTTP ${res.status}).`);
          return;
        }
        setModalOpen(false);
        await onReload();
        onNotify(`Updated "${editingUser.username}".`);
      } else {
        const res = await fetch("/api/tenant/users", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fullName,
            username,
            email,
            phone,
            role: "HR",
            password,
          }),
        });
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          onNotify(json.error || `Failed to create HR login (HTTP ${res.status}).`);
          return;
        }
        setModalOpen(false);
        await onReload();
        onNotify("HR Manager login created.");
      }
    } catch {
      onNotify("Network error while saving login account. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteUser() {
    if (!deletingUser) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/tenant/users/${deletingUser.id}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Failed to delete user (HTTP ${res.status}).`);
        return;
      }
      setDeletingUser(null);
      await onReload();
      onNotify(`Deleted "${deletingUser.username}".`);
    } catch {
      onNotify("Network error while deleting user. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const actionButtons = (
    <div className="flex items-center gap-2 flex-wrap">
      <Button
        variant="outlined"
        size="sm"
        icon={<FileSpreadsheet className="w-4 h-4" />}
        onClick={() => setShowBulkModal(true)}
      >
        Bulk Import HR
      </Button>
      <Button
        variant="filled"
        size="sm"
        icon={<UserPlus className="w-4 h-4" />}
        onClick={openAddHr}
      >
        Add HR Manager
      </Button>
    </div>
  );

  return (
    <div className="space-y-5">
      {!embedded && (
        <PageHeader
          title="Logins & Access"
          subtitle="Owner-only access control for provisioning HR Manager accounts and managing active school logins"
          actions={actionButtons}
        />
      )}

      <AlertBanner
        tone="info"
        actions={
          onOpenDirectory ? (
            <Button variant="tonal" size="sm" onClick={onOpenDirectory}>
              Open HR Directory
            </Button>
          ) : undefined
        }
      >
        <div className="font-semibold">Owner &amp; HR Access Structure</div>
        <p className="opacity-90 mt-0.5">
          Create <strong>HR Manager</strong> logins here — HR sees only <strong>Staff &amp; HR</strong>. Teaching, Admin, and Support faculty are managed in <strong>HR Directory</strong> and automatically appear here once approved with a login account.
        </p>
      </AlertBanner>

      <Card className="space-y-4">
        {embedded && (
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-md-divider">
            <div>
              <h2 className="font-display text-base font-bold text-md-on-surface">
                Active System Logins ({data.users.length})
              </h2>
              <p className="text-xs text-md-on-surface-variant mt-0.5">
                Provision HR Manager accounts or manage passwords and access for active school logins
              </p>
            </div>
            {actionButtons}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          {activeRoles.length > 1 ? (
            <div className="flex items-center gap-2 overflow-x-auto max-w-full py-1 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <FilterChip
                label="All"
                count={data.users.length}
                selected={effectiveRoleFilter === "ALL"}
                onClick={() => setRoleFilter("ALL")}
              />
              {activeRoles.map((r) => (
                <FilterChip
                  key={r}
                  label={ROLE_LABELS[r]}
                  count={roleCounts.get(r) ?? 0}
                  selected={effectiveRoleFilter === r}
                  onClick={() => setRoleFilter(r)}
                />
              ))}
            </div>
          ) : (
            <div className="text-xs text-md-on-surface-variant">
              Showing {filteredUsers.length} of {data.users.length} active login{data.users.length === 1 ? "" : "s"}
            </div>
          )}

          <div className="h-9 px-3.5 rounded-full bg-md-surface-container-low border border-md-outline-variant/60 flex items-center gap-2 w-full sm:w-64 min-w-0">
            <Search className="w-4 h-4 text-md-on-surface-variant shrink-0" />
            <input
              type="text"
              value={search}
              aria-label="Search login accounts"
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, username, email…"
              className="w-full min-w-0 bg-transparent text-xs outline-none text-md-on-surface"
            />
          </div>
        </div>

        {filteredUsers.length === 0 ? (
          <EmptyState
            title="No login accounts match"
            subtitle="Add an HR Manager account to delegate staff hiring, attendance, and payroll preparation."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm md-table">
              <thead>
                <tr className="border-b border-md-divider text-xs text-md-on-surface-variant">
                  <th className="py-2.5 px-3 whitespace-nowrap">Name</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Username</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Email &amp; Phone</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Role</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-md-divider/60">
                {filteredUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-md-surface-container-low/50">
                    <td className="py-2.5 px-3 font-medium whitespace-nowrap">{u.fullName}</td>
                    <td className="py-2.5 px-3 font-mono text-xs whitespace-nowrap">{u.username}</td>
                    <td className="py-2.5 px-3 text-xs whitespace-nowrap">
                      <div>{u.email}</div>
                      {u.phone && (
                        <div className="font-mono text-md-on-surface-variant">
                          {u.phone}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <StatusChip
                        label={ROLE_LABELS[u.role] ?? u.role}
                        variant={u.role === "HR" ? "warning" : u.role === "TENANT_OWNER" ? "success" : "primary"}
                      />
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <StatusChip
                        label={u.isActive ? "Active" : "Disabled"}
                        variant={u.isActive ? "success" : "error"}
                      />
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          variant="icon"
                          size="sm"
                          aria-label="Edit user"
                          onClick={() => openEdit(u)}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                        {u.id !== data.actor.id && (
                          <Button
                            variant="icon"
                            size="sm"
                            aria-label="Delete user"
                            className="hover:text-md-error!"
                            onClick={() => setDeletingUser(u)}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Bulk Import HR Managers Modal */}
      <BulkImportModal<BulkHrRow>
        open={showBulkModal}
        title="Bulk Import HR Managers"
        subtitle="Upload CSV or paste from Excel/Google Sheets. Every account created here is assigned the HR Manager role."
        templateFilename="stacklyra-hr-template.csv"
        templateHeaders={["full_name", "username", "email", "phone", "password"]}
        sampleRows={[
          [
            "Nadia HR",
            "nadia.hr",
            "hr@school.edu.pk",
            "0300-1112233",
            "ChangeMe!2026a",
          ],
        ]}
        mapRow={(raw) => {
          const fName = pickField(raw, ["full_name", "name"]);
          const uName = pickField(raw, ["username", "user_name", "login"]);
          const mail = pickField(raw, ["email", "mail"]);
          const ph = pickField(raw, ["phone", "mobile", "contact"]);
          const pwd = pickField(raw, ["password", "temp_password"]);

          if (!fName || !uName || !mail) {
            return { error: "Missing full_name, username, or email" };
          }
          if (!pwd || pwd.length < 8) {
            return { error: "Missing password (minimum 8 characters required)" };
          }

          return {
            value: {
              fullName: fName,
              username: uName.replace(/\s+/g, ".").toLowerCase(),
              email: mail,
              phone: ph,
              role: "HR",
              password: pwd,
            },
          };
        }}
        previewColumns={[
          { label: "Full Name", render: (r) => r.fullName },
          { label: "Username", render: (r) => r.username },
          { label: "Role", render: () => "HR Manager" },
          { label: "Email", render: (r) => r.email },
        ]}
        onSubmit={async (rows) => {
          const res = await fetch("/api/tenant/users/bulk", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rows }),
          });
          const json = (await res.json().catch(() => ({}))) as {
            error?: string;
            imported?: number;
            skipped?: number;
            errors?: string[];
          };
          if (!res.ok) throw new Error(json.error || `HR import failed (HTTP ${res.status}).`);
          await onReload();
          return {
            summaryText: `Imported ${json.imported} HR manager account(s) (${json.skipped} skipped).`,
            errors: json.errors,
          };
        }}
        onClose={() => setShowBulkModal(false)}
      />

      {/* Add HR / Edit Existing User Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 md-anim-fade"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !saving) setModalOpen(false);
          }}
        >
          <Card className="w-full max-w-md max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] sm:rounded-[32px] shadow-(--md-elevation-3) md-anim-dialog">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                {editingUser ? `Edit @${editingUser.username}` : "Add HR Manager Login"}
              </h3>
              <Button variant="icon" aria-label="Close" onClick={() => setModalOpen(false)}>
                <X className="w-4 h-4" />
              </Button>
            </div>
            <form onSubmit={handleSaveUser} className="space-y-3">
              {!editingUser && (
                <div className="rounded-xl bg-md-surface-container-low p-3 text-xs flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-md-primary shrink-0" />
                  <span>
                    Role: <strong>HR Manager</strong> (scoped exclusively to Staff &amp; HR)
                  </span>
                </div>
              )}
              <OutlinedTextField
                label="Full Name"
                required
                value={fullName}
                onChange={setFullName}
              />
              <OutlinedTextField
                label="Username"
                required={!editingUser}
                readOnly={Boolean(editingUser)}
                mono
                value={username}
                onChange={setUsername}
              />
              <OutlinedTextField
                label="Email"
                type="email"
                required
                value={email}
                onChange={setEmail}
              />
              <OutlinedTextField
                label="Phone"
                mono
                value={phone}
                onChange={setPhone}
              />
              {editingUser && (
                <>
                  <OutlinedTextField
                    label="Role"
                    value={role}
                    onChange={(v) => setRole(v as TenantRole)}
                    options={(
                      [
                        { value: "TENANT_OWNER", label: "School Owner" },
                        { value: "HR", label: "HR Manager" },
                        { value: "PRINCIPAL", label: "Principal" },
                        { value: "ACCOUNTANT", label: "Accountant" },
                        { value: "TEACHER", label: "Teacher" },
                      ] as Array<{ value: TenantRole; label: string }>
                    ).filter(
                      (opt) =>
                        opt.value === editingUser.role ||
                        (opt.value !== "TENANT_OWNER" && canManageRole(data.actor.role, opt.value))
                    )}
                  />
                  <Switch
                    checked={isActive}
                    onChange={setIsActive}
                    label="Account Active"
                    helperText="Disable to revoke login access without deleting history"
                  />
                </>
              )}
              <OutlinedTextField
                label={
                  editingUser
                    ? "New Password (leave blank to keep current)"
                    : "Temporary Password (min 8 chars)"
                }
                type="password"
                required={!editingUser}
                value={password}
                onChange={setPassword}
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="text" onClick={() => setModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="filled" disabled={saving}>
                  {saving
                    ? "Saving…"
                    : editingUser
                    ? "Save Changes"
                    : "Create HR Login"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deletingUser)}
        danger
        busy={saving}
        title={`Delete "${deletingUser?.fullName}" (@${deletingUser?.username})?`}
        description="This permanently removes their login credentials. Consider disabling the account instead if they have historical attendance or billing entries."
        confirmLabel="Delete Account"
        onCancel={() => setDeletingUser(null)}
        onConfirm={handleDeleteUser}
      />
    </div>
  );
}
