import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { platformAuditLogs, platformUsers } from "@/db/schema/platform";
import { PLATFORM_COOKIE_NAME, signPlatformJwt } from "@/core/auth/jwt";
import { verifyPassword } from "@/core/auth/password";
import { tryResolvePlatformSession } from "@/core/auth/session";
import { AuthError, toApiErrorResponse } from "@/core/db/http-errors";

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
    const body = await req.json();
    const parsed = PlatformLoginSchema.parse(body);

    const db = getDb();
    const [admin] = await db
      .select()
      .from(platformUsers)
      .where(eq(platformUsers.username, parsed.username.trim().toLowerCase()))
      .limit(1);

    if (
      !admin ||
      !admin.isActive ||
      !verifyPassword(parsed.password, admin.passwordHash)
    ) {
      throw new AuthError(
        "UNAUTHENTICATED",
        401,
        "Invalid Platform Control Plane credentials."
      );
    }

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

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.delete(PLATFORM_COOKIE_NAME);
  return response;
}
