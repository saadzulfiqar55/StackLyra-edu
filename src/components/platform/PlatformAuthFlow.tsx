"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  ShieldCheck,
  Smartphone,
  X,
} from "lucide-react";
import { Button, Card, OutlinedTextField, StatusChip } from "@/components/ui/m3";
import { StackLyraLogo } from "@/components/ui/StackLyraLogo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { EDU_VERSION_TAG } from "@/lib/version";

export type PlatformAuthStage =
  | { kind: "password" }
  | { kind: "totp" }
  | { kind: "enroll"; secret: string; otpauthUri: string }
  | { kind: "recovery-codes"; codes: string[] };

/**
 * Generates the TOTP QR code locally in the browser as a dark-on-white PNG data URI.
 * The 2FA secret never leaves the client to any third-party QR service.
 */
function TotpQrCode({ uri }: { uri: string }) {
  const [dataUrl, setDataUrl] = useState("");
  useEffect(() => {
    let alive = true;
    import("qrcode")
      .then((mod) =>
        mod.default.toDataURL(uri, {
          errorCorrectionLevel: "M",
          margin: 2,
          width: 208,
          color: { dark: "#0E1B3D", light: "#FFFFFF" },
        })
      )
      .then((url) => {
        if (alive) setDataUrl(url);
      })
      .catch(() => {
        if (alive) setDataUrl("");
      });
    return () => {
      alive = false;
    };
  }, [uri]);

  if (!dataUrl) {
    return (
      <div className="w-48 h-48 rounded-2xl bg-white border border-md-outline-variant/60 flex items-center justify-center text-xs text-md-on-surface-variant">
        Generating QR…
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- locally generated TOTP QR data URI
    <img
      src={dataUrl}
      alt="QR code to add StackLyra Edu Platform to your authenticator app"
      className="w-48 h-48 p-2 rounded-2xl bg-white border border-md-outline-variant/60 shadow-xs"
    />
  );
}

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  }
  return (
    <Button
      type="button"
      variant="tonal"
      size="sm"
      icon={copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
      onClick={() => void handleCopy()}
    >
      {copied ? "Copied" : label}
    </Button>
  );
}

function downloadRecoveryCodesFile(codes: string[]) {
  const content = [
    "StackLyra Edu — Platform Control Plane Recovery Codes",
    `Generated: ${new Date().toISOString()}`,
    "",
    "Keep these codes in a password manager or offline safe.",
    "Each code can be used ONCE if you lose access to your authenticator app:",
    "",
    ...codes.map((c, i) => `${String(i + 1).padStart(2, " ")}. ${c}`),
    "",
  ].join("\n");
  const blob = new Blob([content], { type: "text/plain;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "stacklyra-edu-platform-recovery-codes.txt";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function CodeField({
  value,
  onChange,
  autoFocus,
  label = "6-Digit Authenticator Code",
}: {
  value: string;
  onChange: (next: string) => void;
  autoFocus?: boolean;
  label?: string;
}) {
  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium text-md-on-surface-variant">{label}</label>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus={autoFocus}
        maxLength={6}
        placeholder="000000"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
        className="w-full h-12 px-4 rounded-xl bg-md-surface-container-lowest border border-md-outline-variant focus:border-md-primary focus:ring-3 focus:ring-md-primary/15 text-center font-mono text-2xl tracking-[0.45em] text-md-on-surface outline-none transition"
      />
    </div>
  );
}

export function PlatformAuthFlow({
  onAuthenticated,
}: {
  onAuthenticated: (notice?: string) => Promise<void>;
}) {
  const [stage, setStage] = useState<PlatformAuthStage>({ kind: "password" });
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState("");
  const [savedConfirmed, setSavedConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/platform/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "LOGIN", username, password }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        next?: "TOTP" | "ENROLL";
        secret?: string;
        otpauthUri?: string;
      };
      if (!res.ok) {
        setError(json.error || `Sign in failed (HTTP ${res.status}).`);
        return;
      }
      setPassword("");
      setCode("");
      setRecoveryCode("");
      setUseRecovery(false);
      if (json.next === "ENROLL" && json.secret && json.otpauthUri) {
        setStage({ kind: "enroll", secret: json.secret, otpauthUri: json.otpauthUri });
      } else if (json.next === "TOTP") {
        setStage({ kind: "totp" });
      } else {
        await onAuthenticated();
      }
    } catch {
      setError("Network error while signing in. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitEnroll(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/platform/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ENROLL", code }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        restart?: boolean;
        recoveryCodes?: string[];
      };
      if (!res.ok) {
        setError(json.error || `2FA setup failed (HTTP ${res.status}).`);
        if (json.restart) setStage({ kind: "password" });
        return;
      }
      setCode("");
      setSavedConfirmed(false);
      if (json.recoveryCodes && json.recoveryCodes.length > 0) {
        setStage({ kind: "recovery-codes", codes: json.recoveryCodes });
      } else {
        await onAuthenticated("Two-factor authentication enabled.");
      }
    } catch {
      setError("Network error while verifying authenticator code.");
    } finally {
      setBusy(false);
    }
  }

  async function submitVerify(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const payload = useRecovery
        ? { action: "VERIFY", recoveryCode: recoveryCode.trim() }
        : { action: "VERIFY", code };
      const res = await fetch("/api/auth/platform/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        restart?: boolean;
        recoveryCodesLeft?: number;
      };
      if (!res.ok) {
        setError(json.error || `Verification failed (HTTP ${res.status}).`);
        if (json.restart) setStage({ kind: "password" });
        return;
      }
      setCode("");
      setRecoveryCode("");
      const notice =
        typeof json.recoveryCodesLeft === "number"
          ? `Signed in with a recovery code (${json.recoveryCodesLeft} left). Regenerate codes in Account Security if running low.`
          : undefined;
      await onAuthenticated(notice);
    } catch {
      setError("Network error while verifying 2FA code.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-dvh m3-expressive-canvas text-md-on-surface flex items-center justify-center p-4 relative overscroll-none">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>

      {stage.kind === "password" && (
        <Card className="w-full max-w-md space-y-5 shadow-(--md-elevation-3) rounded-[32px] md-anim-rise">
          <div className="flex items-center gap-3.5">
            <StackLyraLogo size={48} className="shrink-0 drop-shadow-xs" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-display text-xl font-extrabold tracking-tight">
                  Platform Control Plane
                </h1>
                <StatusChip label={EDU_VERSION_TAG} variant="primary" />
              </div>
              <p className="text-xs text-md-on-surface-variant">
                Protected by Authenticator App 2FA. School staff sign in at /login.
              </p>
            </div>
          </div>

          {error && (
            <div
              className="p-3 rounded-xl bg-md-error-container text-md-on-error-container text-xs font-medium"
              role="alert"
            >
              {error}
            </div>
          )}

          <form onSubmit={submitPassword} className="space-y-4">
            <OutlinedTextField
              label="Platform Operator Username"
              name="username"
              autoComplete="username"
              mono
              required
              value={username}
              onChange={setUsername}
            />
            <OutlinedTextField
              label="Password"
              name="password"
              type="password"
              autoComplete="current-password"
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
              {busy ? "Verifying…" : "Continue to 2FA Verification"}
            </Button>
          </form>
        </Card>
      )}

      {stage.kind === "enroll" && (
        <Card className="w-full max-w-md space-y-5 shadow-(--md-elevation-3) rounded-[32px] md-anim-rise">
          <div className="flex items-start gap-3">
            <span className="w-11 h-11 rounded-2xl bg-md-primary-container text-md-on-primary-container flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h1 className="font-display text-xl font-extrabold tracking-tight">
                Set Up Authenticator App (2FA)
              </h1>
              <p className="text-xs text-md-on-surface-variant mt-0.5">
                Required for Platform Control Plane access. Works with Google Authenticator, Microsoft Authenticator, Authy, or 1Password.
              </p>
            </div>
          </div>

          {error && (
            <div
              className="p-3 rounded-xl bg-md-error-container text-md-on-error-container text-xs font-medium"
              role="alert"
            >
              {error}
            </div>
          )}

          <ol className="space-y-3.5 text-sm">
            <li className="flex items-start gap-2.5">
              <span className="w-6 h-6 rounded-full bg-md-primary-container text-md-on-primary-container text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                1
              </span>
              <span className="text-xs sm:text-sm text-md-on-surface-variant">
                Open your authenticator app and tap <strong className="text-md-on-surface">Add account → Scan a QR code</strong>.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="w-6 h-6 rounded-full bg-md-primary-container text-md-on-primary-container text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                2
              </span>
              <div className="space-y-2.5 flex-1 min-w-0">
                <div className="flex justify-center py-1">
                  <TotpQrCode uri={stage.otpauthUri} />
                </div>
                <div className="p-2.5 rounded-xl bg-md-surface-container-low border border-md-outline-variant/60 space-y-2">
                  <div className="text-[11px] text-md-on-surface-variant">
                    Can&apos;t scan? Enter this setup key manually:
                  </div>
                  <div className="font-mono text-xs font-semibold tracking-wider text-md-on-surface break-all">
                    {stage.secret.match(/.{1,4}/g)?.join(" ") || stage.secret}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CopyButton text={stage.secret} label="Copy key" />
                    <a
                      href={stage.otpauthUri}
                      className="inline-flex items-center h-8 px-3 rounded-full text-xs font-medium text-md-primary hover:bg-md-primary-container/35 transition"
                    >
                      Open in authenticator app
                    </a>
                  </div>
                </div>
              </div>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="w-6 h-6 rounded-full bg-md-primary-container text-md-on-primary-container text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                3
              </span>
              <span className="text-xs sm:text-sm text-md-on-surface-variant">
                Enter the 6-digit code shown in the app below to finish turning on 2FA.
              </span>
            </li>
          </ol>

          <form onSubmit={submitEnroll} className="space-y-3.5">
            <CodeField value={code} onChange={setCode} autoFocus />
            <Button
              type="submit"
              variant="filled"
              size="lg"
              className="w-full"
              disabled={busy || code.length !== 6}
              icon={<ShieldCheck className="w-4 h-4" />}
            >
              {busy ? "Activating 2FA…" : "Verify & Enable 2FA"}
            </Button>
            <Button
              type="button"
              variant="text"
              size="sm"
              className="w-full"
              icon={<ArrowLeft className="w-3.5 h-3.5" />}
              onClick={() => {
                setError("");
                setCode("");
                setStage({ kind: "password" });
              }}
            >
              Back to password
            </Button>
          </form>
        </Card>
      )}

      {stage.kind === "totp" && (
        <Card className="w-full max-w-md space-y-5 shadow-(--md-elevation-3) rounded-[32px] md-anim-rise">
          <div className="flex items-start gap-3">
            <span className="w-11 h-11 rounded-2xl bg-md-primary-container text-md-on-primary-container flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h1 className="font-display text-xl font-extrabold tracking-tight">
                Two-Factor Verification
              </h1>
              <p className="text-xs text-md-on-surface-variant mt-0.5">
                {useRecovery
                  ? "Enter one of your unused 10-character recovery codes."
                  : "Enter the 6-digit code from your authenticator app."}
              </p>
            </div>
          </div>

          {error && (
            <div
              className="p-3 rounded-xl bg-md-error-container text-md-on-error-container text-xs font-medium"
              role="alert"
            >
              {error}
            </div>
          )}

          <form onSubmit={submitVerify} className="space-y-4">
            {useRecovery ? (
              <OutlinedTextField
                label="Recovery Code (e.g. k7m2q-9xw4p)"
                mono
                required
                value={recoveryCode}
                onChange={setRecoveryCode}
              />
            ) : (
              <CodeField value={code} onChange={setCode} autoFocus />
            )}

            <Button
              type="submit"
              variant="filled"
              size="lg"
              className="w-full"
              disabled={busy || (useRecovery ? recoveryCode.trim().length < 8 : code.length !== 6)}
              icon={<ShieldCheck className="w-4 h-4" />}
            >
              {busy ? "Verifying…" : "Verify & Sign In"}
            </Button>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setError("");
                  setUseRecovery((v) => !v);
                }}
                className="text-xs font-medium text-md-primary hover:underline cursor-pointer"
              >
                {useRecovery ? "Use authenticator code" : "Lost phone? Use a recovery code"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setError("");
                  setCode("");
                  setRecoveryCode("");
                  setStage({ kind: "password" });
                }}
                className="text-xs text-md-on-surface-variant hover:text-md-on-surface cursor-pointer"
              >
                Start over
              </button>
            </div>
          </form>
        </Card>
      )}

      {stage.kind === "recovery-codes" && (
        <Card className="w-full max-w-md space-y-5 shadow-(--md-elevation-3) rounded-[32px] md-anim-rise">
          <div className="flex items-start gap-3">
            <span className="w-11 h-11 rounded-2xl bg-md-warning-container text-md-on-warning-container flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h1 className="font-display text-xl font-extrabold tracking-tight">
                Save Your One-Time Recovery Codes
              </h1>
              <p className="text-xs text-md-on-surface-variant mt-0.5">
                These 10 codes are shown <strong>only once</strong>. Save them securely so you can still sign in if you ever lose your phone.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 p-3.5 rounded-2xl bg-md-surface-container-low border border-md-outline-variant/60 font-mono text-sm">
            {stage.codes.map((c) => (
              <div
                key={c}
                className="px-2.5 py-1.5 rounded-lg bg-md-surface-container-lowest border border-md-outline-variant/50 text-center font-semibold tracking-wide"
              >
                {c}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <CopyButton text={stage.codes.join("\n")} label="Copy all codes" />
            <Button
              type="button"
              variant="outlined"
              size="sm"
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={() => downloadRecoveryCodesFile(stage.codes)}
            >
              Download .txt
            </Button>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-md-on-surface cursor-pointer select-none">
            <input
              type="checkbox"
              checked={savedConfirmed}
              onChange={(e) => setSavedConfirmed(e.target.checked)}
              className="w-4 h-4 accent-(--md-primary)"
            />
            <span>I have saved these recovery codes in a safe place.</span>
          </label>

          <Button
            type="button"
            variant="filled"
            size="lg"
            className="w-full"
            disabled={!savedConfirmed || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onAuthenticated("Two-factor authentication is now active on your account.");
              } finally {
                setBusy(false);
              }
            }}
          >
            Continue to Platform Control Plane
          </Button>
        </Card>
      )}
    </div>
  );
}

export function PlatformSecurityModal({
  open,
  onClose,
  onNotify,
  onSignedOutAll,
}: {
  open: boolean;
  onClose: () => void;
  onNotify: (msg: string) => void;
  onSignedOutAll: () => void;
}) {
  const [section, setSection] = useState<"CODES" | "PASSWORD" | "SESSIONS">("CODES");
  const [code, setCode] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [freshCodes, setFreshCodes] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  function resetAndClose() {
    setCode("");
    setCurrentPassword("");
    setNewPassword("");
    setFreshCodes(null);
    setError("");
    onClose();
  }

  async function handleRegenCodes(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/platform/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "REGENERATE_RECOVERY_CODES", code }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        recoveryCodes?: string[];
      };
      if (!res.ok) {
        setError(json.error || `Request failed (HTTP ${res.status}).`);
        return;
      }
      setCode("");
      setFreshCodes(json.recoveryCodes ?? []);
      onNotify("Generated 10 fresh recovery codes. Previous codes are now invalid.");
    } catch {
      setError("Network error while regenerating recovery codes.");
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/platform/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CHANGE_PASSWORD",
          currentPassword,
          newPassword,
          code,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(json.error || `Request failed (HTTP ${res.status}).`);
        return;
      }
      onNotify("Platform password updated and all other sessions signed out.");
      resetAndClose();
    } catch {
      setError("Network error while changing password.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLogoutAll() {
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/platform/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "LOGOUT_ALL" }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(json.error || `Failed to sign out all devices (HTTP ${res.status}).`);
        return;
      }
      resetAndClose();
      onSignedOutAll();
    } catch {
      setError("Network error while signing out all sessions.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 md-anim-fade"
      role="dialog"
      aria-modal="true"
    >
      <Card className="w-full max-w-lg max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] shadow-(--md-elevation-3) md-anim-dialog">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-md-primary-container text-md-on-primary-container flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-base font-bold">Operator Account Security &amp; 2FA</h3>
              <p className="text-xs text-md-on-surface-variant">
                Authenticator App 2FA is active on this account.
              </p>
            </div>
          </div>
          <Button variant="icon" aria-label="Close" onClick={resetAndClose}>
            <X className="w-4 h-4" />
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-md-divider pb-3">
          {(
            [
              ["CODES", "Recovery Codes"],
              ["PASSWORD", "Change Password"],
              ["SESSIONS", "Sessions"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSection(id);
                setError("");
              }}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
                section === id
                  ? "bg-md-primary text-md-on-primary"
                  : "bg-md-surface-container-low text-md-on-surface-variant hover:bg-md-surface-container"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div
            className="p-3 rounded-xl bg-md-error-container text-md-on-error-container text-xs font-medium"
            role="alert"
          >
            {error}
          </div>
        )}

        {section === "CODES" && (
          <div className="space-y-4">
            {freshCodes ? (
              <>
                <p className="text-xs text-md-on-surface-variant">
                  Save these 10 new recovery codes now — they replace all previous codes and are shown only once.
                </p>
                <div className="grid grid-cols-2 gap-2 p-3 rounded-2xl bg-md-surface-container-low border border-md-outline-variant/60 font-mono text-xs">
                  {freshCodes.map((c) => (
                    <div
                      key={c}
                      className="px-2 py-1.5 rounded-lg bg-md-surface-container-lowest border border-md-outline-variant/50 text-center font-semibold"
                    >
                      {c}
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <CopyButton text={freshCodes.join("\n")} label="Copy all codes" />
                  <Button
                    type="button"
                    variant="outlined"
                    size="sm"
                    icon={<Download className="w-3.5 h-3.5" />}
                    onClick={() => downloadRecoveryCodesFile(freshCodes)}
                  >
                    Download .txt
                  </Button>
                </div>
              </>
            ) : (
              <form onSubmit={handleRegenCodes} className="space-y-4">
                <p className="text-xs text-md-on-surface-variant">
                  Generating new recovery codes invalidates any unused previous codes. Confirm with a current 6-digit authenticator code.
                </p>
                <CodeField value={code} onChange={setCode} />
                <div className="flex justify-end gap-2">
                  <Button variant="text" onClick={resetAndClose}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="filled"
                    disabled={busy || code.length !== 6}
                    icon={<KeyRound className="w-4 h-4" />}
                  >
                    {busy ? "Generating…" : "Regenerate 10 Codes"}
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}

        {section === "PASSWORD" && (
          <form onSubmit={handleChangePassword} className="space-y-3.5">
            <OutlinedTextField
              label="Current Password"
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={setCurrentPassword}
            />
            <OutlinedTextField
              label="New Password (min 12 characters)"
              type="password"
              autoComplete="new-password"
              required
              value={newPassword}
              onChange={setNewPassword}
            />
            <CodeField value={code} onChange={setCode} />
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="text" onClick={resetAndClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="filled"
                disabled={busy || !currentPassword || newPassword.length < 12 || code.length !== 6}
                icon={<Lock className="w-4 h-4" />}
              >
                {busy ? "Updating…" : "Update Password"}
              </Button>
            </div>
          </form>
        )}

        {section === "SESSIONS" && (
          <div className="space-y-4">
            <p className="text-xs text-md-on-surface-variant leading-relaxed">
              Sign out this operator account on every browser and device immediately by bumping the server session token version.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="text" onClick={resetAndClose}>
                Cancel
              </Button>
              <Button
                variant="filled"
                className="bg-md-error text-md-on-error"
                disabled={busy}
                icon={<LogOut className="w-4 h-4" />}
                onClick={() => void handleLogoutAll()}
              >
                {busy ? "Signing out…" : "Sign Out All Devices"}
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
