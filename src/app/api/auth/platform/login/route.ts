import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { platformAuditLogs, platformUsers } from "@/db/schema/platform";
import { PLATFORM_COOKIE_NAME, signPlatformJwt, verifyPlatformJwt } from "@/core/auth/jwt";
import { burnPasswordCheck, verifyPassword } from "@/core/auth/password";
import {
  assertNotLockedOut,
  clearBucket,
  clientIp,
  enforceRateLimit,
  LOGIN_LIMITS,
  recordFailure,
} from "@/core/security/rate-limit";
import { revokeSessionSid, tryResolvePlatformSession } from "@/core/auth/session";
import { AuthError, toApiErrorResponse } from "@/core/db/http-errors";
import { readJson } from "@/core/http/tenant-route";

const PlatformLoginSchema = z.object({
  username: z.string().min(1).max(60),
  password: z.string().min(1).max(128),
});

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
    await enforceRateLimit(
      `login:platform:ip:${clientIp(req)}`,
      // Stricter than tenant login: this is the whole platform's control plane.
      10,
      LOGIN_LIMITS.perIp.windowSec,
      "sign-in attempts from your network"
    );

    const body = await readJson(req);
    const parsed = PlatformLoginSchema.parse(body);
    const username = parsed.username.trim().toLowerCase();
    const accountKey = `login:platform:acct:${username}`;
    const db = getDb();
    const [previousFailures, [admin]] = await Promise.all([
      assertNotLockedOut(accountKey, 5, LOGIN_LIMITS.perAccountFailures.windowSec),
      db.select().from(platformUsers).where(eq(platformUsers.username, username)).limit(1),
    ]);

    const passwordOk = admin
      ? await verifyPassword(parsed.password, admin.passwordHash)
      : (await burnPasswordCheck(parsed.password), false);

    if (!admin || !admin.isActive || !passwordOk) {
      await recordFailure(accountKey, LOGIN_LIMITS.perAccountFailures.windowSec);
      throw new AuthError(
        "UNAUTHENTICATED",
        401,
        "Invalid Platform Control Plane credentials."
      );
    }
    if (previousFailures > 0) await clearBucket(accountKey);

    await db
      .update(platformUsers)
      .set({ lastLoginAt: new Date() })
      .where(eq(platformUsers.id, admin.id));

    await db.insert(platformAuditLogs).values({
      actorPlatformUserId: admin.id,
      action: "PLATFORM_ADMIN_SIGN_IN",
      entityType: "PlatformUser",
      entityId: admin.id,
      metadata: { username: admin.username },
    });

    const { token } = signPlatformJwt({
      sub: admin.id,
      username: admin.username,
      fullName: admin.fullName,
      role: admin.role,
      tv: admin.tokenVersion,
    });

    const response = NextResponse.json({
      admin: {
        id: admin.id,
        username: admin.username,
        fullName: admin.fullName,
        email: admin.email,
        role: admin.role,
      },
    });

    response.cookies.set(PLATFORM_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 8 * 60 * 60,
    });

    return response;
  } catch (err) {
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
  response.cookies.delete(PLATFORM_COOKIE_NAME);
  return response;
}
