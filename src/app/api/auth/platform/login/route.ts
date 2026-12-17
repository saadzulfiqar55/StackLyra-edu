import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { platformAuditLogs, platformUsers, revokedSessions } from "@/db/schema/platform";
import { PLATFORM_COOKIE_NAME, signPlatformJwt, verifyPlatformJwt } from "@/core/auth/jwt";
import {
  burnPasswordCheck,
  hashPassword,
  needsPasswordRehash,
  verifyPassword,
} from "@/core/auth/password";
import {
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  matchRecoveryCodeIndex,
  PLATFORM_CHALLENGE_COOKIE_NAME,
  PLATFORM_CHALLENGE_TTL_SEC,
  SecretKeyMismatchError,
  signChallengePayload,
  verifyChallengePayload,
} from "@/core/auth/platform-crypto";
import {
  requirePlatformSession,
  revokeSessionSid,
  tryResolvePlatformSession,
} from "@/core/auth/session";
import { generateTotpSecret, totpUri, verifyTotp } from "@/core/auth/totp";
import { AuthError, DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import { readJson } from "@/core/http/tenant-route";
import {
  assertNotLockedOut,
  clearBucket,
  clientIp,
  enforceRateLimit,
  LOGIN_LIMITS,
  recordFailure,
} from "@/core/security/rate-limit";

const LoginActionSchema = z.object({
  action: z.literal("LOGIN").optional(),
  username: z.string().min(1).max(60),
  password: z.string().min(1).max(128),
});

const EnrollActionSchema = z.object({
  action: z.literal("ENROLL"),
  code: z.string().min(6).max(12),
});

const VerifyActionSchema = z.object({
  action: z.literal("VERIFY"),
  code: z.string().max(12).optional(),
  recoveryCode: z.string().max(32).optional(),
});

const RegenCodesSchema = z.object({
  action: z.literal("REGENERATE_RECOVERY_CODES"),
  code: z.string().min(6).max(12),
});

const ChangePasswordSchema = z.object({
  action: z.literal("CHANGE_PASSWORD"),
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(12, "Use at least 12 characters for the new password.").max(128),
  code: z.string().min(6).max(12),
});

const LogoutAllSchema = z.object({
  action: z.literal("LOGOUT_ALL"),
});

const PLATFORM_SESSION_MAX_AGE_SEC = 8 * 60 * 60;
const IS_PROD = process.env.NODE_ENV === "production";

function clearPlatformCookies(response: NextResponse) {
  response.cookies.set(PLATFORM_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "strict",
    secure: IS_PROD,
    path: "/",
    maxAge: 0,
  });
  response.cookies.set(PLATFORM_CHALLENGE_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "strict",
    secure: IS_PROD,
    path: "/",
    maxAge: 0,
  });
}

function setSessionCookie(
  response: NextResponse,
  admin: {
    id: string;
    username: string;
    fullName: string;
    role: typeof platformUsers.$inferSelect.role;
    tokenVersion: number;
  }
) {
  const { token } = signPlatformJwt({
    sub: admin.id,
    username: admin.username,
    fullName: admin.fullName,
    role: admin.role,
    tv: admin.tokenVersion,
  });
  response.cookies.set(PLATFORM_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: IS_PROD,
    path: "/",
    maxAge: PLATFORM_SESSION_MAX_AGE_SEC,
  });
  // Clear challenge cookie once full session is issued.
  response.cookies.set(PLATFORM_CHALLENGE_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "strict",
    secure: IS_PROD,
    path: "/",
    maxAge: 0,
  });
}

function setChallengeCookie(
  response: NextResponse,
  payload: { aid: string; tv: number; stage: "TOTP" | "ENROLL"; sec?: string }
) {
  const token = signChallengePayload({
    cid: crypto.randomUUID(),
    ...payload,
    exp: Date.now() + PLATFORM_CHALLENGE_TTL_SEC * 1000,
  });
  response.cookies.set(PLATFORM_CHALLENGE_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: IS_PROD,
    path: "/",
    maxAge: PLATFORM_CHALLENGE_TTL_SEC,
  });
}

export async function GET() {
  try {
    const admin = await tryResolvePlatformSession();
    return NextResponse.json({ admin });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ip = clientIp(req);
    await enforceRateLimit(
      `login:platform:ip:${ip}`,
      20,
      LOGIN_LIMITS.perIp.windowSec,
      "authentication requests from your network"
    );
    const rawBody = await readJson(req, 16 * 1024);
    const action =
      rawBody && typeof rawBody === "object" && "action" in rawBody
        ? String((rawBody as { action?: unknown }).action || "LOGIN")
        : "LOGIN";

    const db = getDb();

    // -------------------------------------------------------------------------
    // Signed-in maintenance: LOGOUT_ALL / REGENERATE_RECOVERY_CODES / CHANGE_PASSWORD
    // -------------------------------------------------------------------------
    if (action === "LOGOUT_ALL") {
      LogoutAllSchema.parse(rawBody);
      const actor = await requirePlatformSession();
      const token = req.cookies.get(PLATFORM_COOKIE_NAME)?.value;
      if (token) {
        const decoded = verifyPlatformJwt(token);
        if (decoded) {
          await revokeSessionSid(decoded.sid, decoded.exp).catch(() => undefined);
        }
      }
      await db
        .update(platformUsers)
        .set({ tokenVersion: sql`${platformUsers.tokenVersion} + 1` })
        .where(eq(platformUsers.id, actor.id));
      await db.insert(platformAuditLogs).values({
        actorPlatformUserId: actor.id,
        action: "PLATFORM_LOGOUT_ALL",
        entityType: "PlatformUser",
        entityId: actor.id,
        ipAddress: ip,
        metadata: { username: actor.username },
      });
      const response = NextResponse.json({ ok: true });
      clearPlatformCookies(response);
      return response;
    }

    if (action === "REGENERATE_RECOVERY_CODES") {
      const parsed = RegenCodesSchema.parse(rawBody);
      const actor = await requirePlatformSession();
      const accountKey = `login:platform:2fa:${actor.id}`;
      await assertNotLockedOut(accountKey, 5, LOGIN_LIMITS.perAccountFailures.windowSec);

      const outcome = await db.transaction(async (tx) => {
        const [admin] = await tx
          .select()
          .from(platformUsers)
          .where(eq(platformUsers.id, actor.id))
          .limit(1)
          .for("update");
        if (!admin || !admin.isActive || !admin.totpEnabled || !admin.totpSecretEnc) {
          throw new DomainError(
            "TOTP_NOT_ENABLED",
            409,
            "Two-factor authentication is not enabled on this account."
          );
        }
        const secret = decryptTotpSecret(admin.totpSecretEnc, admin.id);
        const step = verifyTotp(secret, parsed.code, admin.totpLastStep);
        if (step === null) {
          return { ok: false as const, adminId: admin.id };
        }
        const nextCodes = generateRecoveryCodes(10);
        await tx
          .update(platformUsers)
          .set({
            totpLastStep: step,
            recoveryCodes: nextCodes.map((c) => hashRecoveryCode(c, admin.id)),
          })
          .where(eq(platformUsers.id, admin.id));
        await tx.insert(platformAuditLogs).values({
          actorPlatformUserId: admin.id,
          action: "PLATFORM_RECOVERY_CODES_REGENERATED",
          entityType: "PlatformUser",
          entityId: admin.id,
          ipAddress: ip,
          metadata: { username: admin.username },
        });
        return { ok: true as const, codes: nextCodes };
      });
      if (!outcome.ok) {
        await recordFailure(accountKey, LOGIN_LIMITS.perAccountFailures.windowSec);
        await db.insert(platformAuditLogs).values({
          actorPlatformUserId: outcome.adminId,
          action: "PLATFORM_2FA_FAILED",
          entityType: "PlatformUser",
          entityId: outcome.adminId,
          ipAddress: ip,
          metadata: { stage: "REGENERATE_RECOVERY_CODES" },
        });
        throw new DomainError(
          "INVALID_TOTP",
          401,
          "Enter a valid current 6-digit code from your authenticator app."
        );
      }
      await clearBucket(accountKey);
      return NextResponse.json({ recoveryCodes: outcome.codes });
    }

    if (action === "CHANGE_PASSWORD") {
      const parsed = ChangePasswordSchema.parse(rawBody);
      const actor = await requirePlatformSession();
      const accountKey = `login:platform:2fa:${actor.id}`;
      await assertNotLockedOut(accountKey, 5, LOGIN_LIMITS.perAccountFailures.windowSec);

      // Hash new password before opening the DB transaction so scrypt doesn't hold a connection.
      const [existing] = await db
        .select({ passwordHash: platformUsers.passwordHash })
        .from(platformUsers)
        .where(eq(platformUsers.id, actor.id))
        .limit(1);
      if (!existing || !(await verifyPassword(parsed.currentPassword, existing.passwordHash))) {
        await recordFailure(accountKey, LOGIN_LIMITS.perAccountFailures.windowSec);
        await db.insert(platformAuditLogs).values({
          actorPlatformUserId: actor.id,
          action: "PLATFORM_2FA_FAILED",
          entityType: "PlatformUser",
          entityId: actor.id,
          ipAddress: ip,
          metadata: { stage: "CHANGE_PASSWORD_CURRENT" },
        });
        throw new DomainError("INVALID_PASSWORD", 401, "Your current password is not correct.");
      }
      const nextHash = await hashPassword(parsed.newPassword);

      const outcome = await db.transaction(async (tx) => {
        const [admin] = await tx
          .select()
          .from(platformUsers)
          .where(eq(platformUsers.id, actor.id))
          .limit(1)
          .for("update");
        if (!admin || !admin.isActive || !admin.totpEnabled || !admin.totpSecretEnc) {
          throw new DomainError(
            "TOTP_NOT_ENABLED",
            409,
            "Two-factor authentication must be enabled before changing password."
          );
        }
        const secret = decryptTotpSecret(admin.totpSecretEnc, admin.id);
        const step = verifyTotp(secret, parsed.code, admin.totpLastStep);
        if (step === null) {
          return { ok: false as const, adminId: admin.id };
        }
        const [updated] = await tx
          .update(platformUsers)
          .set({
            passwordHash: nextHash,
            totpLastStep: step,
            tokenVersion: admin.tokenVersion + 1,
          })
          .where(eq(platformUsers.id, admin.id))
          .returning();
        await tx.insert(platformAuditLogs).values({
          actorPlatformUserId: admin.id,
          action: "PLATFORM_PASSWORD_CHANGED",
          entityType: "PlatformUser",
          entityId: admin.id,
          ipAddress: ip,
          metadata: { username: admin.username, revokedOtherSessions: true },
        });
        return { ok: true as const, updated };
      });
      if (!outcome.ok) {
        await recordFailure(accountKey, LOGIN_LIMITS.perAccountFailures.windowSec);
        await db.insert(platformAuditLogs).values({
          actorPlatformUserId: outcome.adminId,
          action: "PLATFORM_2FA_FAILED",
          entityType: "PlatformUser",
          entityId: outcome.adminId,
          ipAddress: ip,
          metadata: { stage: "CHANGE_PASSWORD_TOTP" },
        });
        throw new DomainError(
          "INVALID_TOTP",
          401,
          "Enter a valid current 6-digit code from your authenticator app."
        );
      }
      await clearBucket(accountKey);
      const response = NextResponse.json({ ok: true });
      setSessionCookie(response, outcome.updated);
      return response;
    }

    // -------------------------------------------------------------------------
    // Step 1: Username + Password -> issue 2FA Challenge (TOTP or ENROLL)
    // -------------------------------------------------------------------------
    if (action === "LOGIN") {
      const parsed = LoginActionSchema.parse(rawBody);
      const username = parsed.username.trim().toLowerCase();
      const accountKey = `login:platform:acct:${username}`;

      const [previousFailures, [admin]] = await Promise.all([
        assertNotLockedOut(accountKey, 5, LOGIN_LIMITS.perAccountFailures.windowSec),
        db.select().from(platformUsers).where(eq(platformUsers.username, username)).limit(1),
      ]);

      const passwordOk = admin
        ? await verifyPassword(parsed.password, admin.passwordHash)
        : (await burnPasswordCheck(parsed.password), false);

      if (!admin || !admin.isActive || !passwordOk) {
        await recordFailure(accountKey, LOGIN_LIMITS.perAccountFailures.windowSec);
        await db.insert(platformAuditLogs).values({
          actorPlatformUserId: admin?.id ?? null,
          action: "PLATFORM_LOGIN_FAILED",
          entityType: "PlatformUser",
          entityId: admin?.id ?? username,
          ipAddress: ip,
          metadata: { username },
        });
        throw new AuthError("UNAUTHENTICATED", 401, "Invalid Platform Control Plane credentials.");
      }
      if (previousFailures > 0) await clearBucket(accountKey);

      // Transparently upgrade legacy scrypt$ hashes to scrypt2 on valid login.
      if (needsPasswordRehash(admin.passwordHash)) {
        const upgraded = await hashPassword(parsed.password);
        await db
          .update(platformUsers)
          .set({ passwordHash: upgraded })
          .where(eq(platformUsers.id, admin.id));
      }

      if (admin.totpEnabled && admin.totpSecretEnc) {
        const response = NextResponse.json({ next: "TOTP" as const });
        setChallengeCookie(response, { aid: admin.id, tv: admin.tokenVersion, stage: "TOTP" });
        return response;
      }

      // First-time mandatory 2FA enrollment
      const secret = generateTotpSecret();
      const encrypted = encryptTotpSecret(secret, admin.id);
      const response = NextResponse.json({
        next: "ENROLL" as const,
        secret,
        otpauthUri: totpUri(secret, admin.username),
      });
      setChallengeCookie(response, {
        aid: admin.id,
        tv: admin.tokenVersion,
        stage: "ENROLL",
        sec: encrypted,
      });
      return response;
    }

    // -------------------------------------------------------------------------
    // Step 2A: Complete 2FA Enrollment (first sign-in)
    // -------------------------------------------------------------------------
    if (action === "ENROLL") {
      const parsed = EnrollActionSchema.parse(rawBody);
      const challenge = verifyChallengePayload(
        req.cookies.get(PLATFORM_CHALLENGE_COOKIE_NAME)?.value
      );
      if (!challenge || challenge.stage !== "ENROLL" || !challenge.sec) {
        return NextResponse.json(
          { error: "Your sign-in expired. Enter your username and password again.", restart: true },
          { status: 401 }
        );
      }

      const accountKey = `login:platform:2fa:${challenge.aid}`;
      await assertNotLockedOut(accountKey, 5, LOGIN_LIMITS.perAccountFailures.windowSec);

      const enrolled = await db.transaction(async (tx) => {
        const [consumed] = await tx
          .select({ sid: revokedSessions.sid })
          .from(revokedSessions)
          .where(eq(revokedSessions.sid, challenge.cid))
          .limit(1);
        if (consumed) {
          return { ok: false as const, expired: true as const };
        }
        const [admin] = await tx
          .select()
          .from(platformUsers)
          .where(eq(platformUsers.id, challenge.aid))
          .limit(1)
          .for("update");
        if (!admin || !admin.isActive || admin.tokenVersion !== challenge.tv) {
          return { ok: false as const, expired: true as const };
        }
        if (admin.totpEnabled) {
          throw new DomainError(
            "ALREADY_ENROLLED",
            409,
            "Two-factor authentication is already set up. Sign in again."
          );
        }
        const secret = decryptTotpSecret(challenge.sec!, admin.id);
        const step = verifyTotp(secret, parsed.code);
        if (step === null) {
          return { ok: false as const, expired: false as const, adminId: admin.id };
        }
        const recoveryCodes = generateRecoveryCodes(10);
        const [updated] = await tx
          .update(platformUsers)
          .set({
            totpEnabled: true,
            totpSecretEnc: challenge.sec!,
            totpLastStep: step,
            recoveryCodes: recoveryCodes.map((c) => hashRecoveryCode(c, admin.id)),
            lastLoginAt: new Date(),
          })
          .where(eq(platformUsers.id, admin.id))
          .returning();
        await tx
          .insert(revokedSessions)
          .values({ sid: challenge.cid, expiresAt: new Date(challenge.exp + 60_000) })
          .onConflictDoNothing();
        await tx.insert(platformAuditLogs).values({
          actorPlatformUserId: admin.id,
          action: "PLATFORM_2FA_ENROLLED",
          entityType: "PlatformUser",
          entityId: admin.id,
          ipAddress: ip,
          metadata: { username: admin.username },
        });
        await tx.insert(platformAuditLogs).values({
          actorPlatformUserId: admin.id,
          action: "PLATFORM_ADMIN_SIGN_IN",
          entityType: "PlatformUser",
          entityId: admin.id,
          ipAddress: ip,
          metadata: { username: admin.username, method: "TOTP_ENROLL" },
        });
        return { ok: true as const, admin: updated, recoveryCodes };
      });

      if (!enrolled.ok) {
        if (enrolled.expired) {
          return NextResponse.json(
            { error: "Your sign-in expired. Enter your username and password again.", restart: true },
            { status: 401 }
          );
        }
        await recordFailure(accountKey, LOGIN_LIMITS.perAccountFailures.windowSec);
        await db.insert(platformAuditLogs).values({
          actorPlatformUserId: enrolled.adminId,
          action: "PLATFORM_2FA_FAILED",
          entityType: "PlatformUser",
          entityId: enrolled.adminId,
          ipAddress: ip,
          metadata: { stage: "ENROLL" },
        });
        throw new DomainError(
          "INVALID_TOTP",
          401,
          "That 6-digit code is not valid. Check your authenticator app and try again."
        );
      }

      await clearBucket(accountKey);
      const response = NextResponse.json({
        admin: {
          id: enrolled.admin.id,
          username: enrolled.admin.username,
          fullName: enrolled.admin.fullName,
          email: enrolled.admin.email,
          role: enrolled.admin.role,
        },
        recoveryCodes: enrolled.recoveryCodes,
      });
      setSessionCookie(response, enrolled.admin);
      return response;
    }

    // -------------------------------------------------------------------------
    // Step 2B: Verify 6-digit Authenticator Code or One-Time Recovery Code
    // -------------------------------------------------------------------------
    if (action === "VERIFY") {
      const parsed = VerifyActionSchema.parse(rawBody);
      const challenge = verifyChallengePayload(
        req.cookies.get(PLATFORM_CHALLENGE_COOKIE_NAME)?.value
      );
      if (!challenge || challenge.stage !== "TOTP") {
        return NextResponse.json(
          { error: "Your sign-in expired. Enter your username and password again.", restart: true },
          { status: 401 }
        );
      }

      const accountKey = `login:platform:2fa:${challenge.aid}`;
      await assertNotLockedOut(accountKey, 5, LOGIN_LIMITS.perAccountFailures.windowSec);

      const verified = await db.transaction(async (tx) => {
        const [consumed] = await tx
          .select({ sid: revokedSessions.sid })
          .from(revokedSessions)
          .where(eq(revokedSessions.sid, challenge.cid))
          .limit(1);
        if (consumed) {
          return { ok: false as const, expired: true as const };
        }
        const [admin] = await tx
          .select()
          .from(platformUsers)
          .where(eq(platformUsers.id, challenge.aid))
          .limit(1)
          .for("update");
        if (!admin || !admin.isActive || admin.tokenVersion !== challenge.tv) {
          return { ok: false as const, expired: true as const };
        }
        if (!admin.totpEnabled || !admin.totpSecretEnc) {
          throw new DomainError(
            "TOTP_REQUIRED",
            409,
            "Sign in again to set up two-factor authentication."
          );
        }

        const recoveryInput = parsed.recoveryCode?.trim() || "";
        if (recoveryInput) {
          const idx = matchRecoveryCodeIndex(recoveryInput, admin.recoveryCodes ?? [], admin.id);
          if (idx === -1) {
            return {
              ok: false as const,
              expired: false as const,
              stage: "RECOVERY" as const,
              adminId: admin.id,
            };
          }
          const remaining = [...(admin.recoveryCodes ?? [])];
          remaining.splice(idx, 1);
          const [updated] = await tx
            .update(platformUsers)
            .set({ recoveryCodes: remaining, lastLoginAt: new Date() })
            .where(eq(platformUsers.id, admin.id))
            .returning();
          await tx
            .insert(revokedSessions)
            .values({ sid: challenge.cid, expiresAt: new Date(challenge.exp + 60_000) })
            .onConflictDoNothing();
          await tx.insert(platformAuditLogs).values({
            actorPlatformUserId: admin.id,
            action: "PLATFORM_ADMIN_SIGN_IN",
            entityType: "PlatformUser",
            entityId: admin.id,
            ipAddress: ip,
            metadata: {
              username: admin.username,
              method: "RECOVERY_CODE",
              recoveryCodesLeft: remaining.length,
            },
          });
          return { ok: true as const, admin: updated, recoveryCodesLeft: remaining.length };
        }

        const secret = decryptTotpSecret(admin.totpSecretEnc, admin.id);
        const step = verifyTotp(secret, parsed.code || "", admin.totpLastStep);
        if (step === null) {
          return {
            ok: false as const,
            expired: false as const,
            stage: "TOTP" as const,
            adminId: admin.id,
          };
        }

        const [updated] = await tx
          .update(platformUsers)
          .set({ totpLastStep: step, lastLoginAt: new Date() })
          .where(eq(platformUsers.id, admin.id))
          .returning();
        await tx
          .insert(revokedSessions)
          .values({ sid: challenge.cid, expiresAt: new Date(challenge.exp + 60_000) })
          .onConflictDoNothing();
        await tx.insert(platformAuditLogs).values({
          actorPlatformUserId: admin.id,
          action: "PLATFORM_ADMIN_SIGN_IN",
          entityType: "PlatformUser",
          entityId: admin.id,
          ipAddress: ip,
          metadata: { username: admin.username, method: "TOTP" },
        });
        return { ok: true as const, admin: updated, recoveryCodesLeft: null as number | null };
      });

      if (!verified.ok) {
        if (verified.expired) {
          return NextResponse.json(
            { error: "Your sign-in expired. Enter your username and password again.", restart: true },
            { status: 401 }
          );
        }
        await recordFailure(accountKey, LOGIN_LIMITS.perAccountFailures.windowSec);
        await db.insert(platformAuditLogs).values({
          actorPlatformUserId: verified.adminId,
          action: "PLATFORM_2FA_FAILED",
          entityType: "PlatformUser",
          entityId: verified.adminId,
          ipAddress: ip,
          metadata: { stage: verified.stage },
        });
        if (verified.stage === "RECOVERY") {
          throw new DomainError("INVALID_RECOVERY_CODE", 401, "That recovery code is not valid.");
        }
        throw new DomainError(
          "INVALID_TOTP",
          401,
          "That code is invalid or already used. Check your authenticator app and try again."
        );
      }

      await clearBucket(accountKey);
      const response = NextResponse.json({
        admin: {
          id: verified.admin.id,
          username: verified.admin.username,
          fullName: verified.admin.fullName,
          email: verified.admin.email,
          role: verified.admin.role,
        },
        ...(verified.recoveryCodesLeft !== null
          ? { recoveryCodesLeft: verified.recoveryCodesLeft }
          : {}),
      });
      setSessionCookie(response, verified.admin);
      return response;
    }

    return NextResponse.json({ error: "Unknown authentication action." }, { status: 400 });
  } catch (err) {
    if (err instanceof SecretKeyMismatchError) {
      console.error(
        "[platform] 2FA secret unreadable: PLATFORM_SECRET or JWT_SECRET changed since 2FA was enrolled."
      );
      return NextResponse.json(
        {
          error:
            "Two-factor authentication cannot be verified because the server secret key changed after 2FA was set up. Restore the previous secret key or reset 2FA for this operator in the database.",
          restart: true,
        },
        { status: 409 }
      );
    }
    return toApiErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  const token = req.cookies.get(PLATFORM_COOKIE_NAME)?.value;
  if (token) {
    const decoded = verifyPlatformJwt(token);
    if (decoded) {
      await revokeSessionSid(decoded.sid, decoded.exp).catch(() => undefined);
    }
  }
  const response = NextResponse.json({ ok: true });
  clearPlatformCookies(response);
  return response;
}
