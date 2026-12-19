import { NextResponse } from "next/server";
import { getSessionContext, hashPassword, verifyPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/api-response";

export async function GET() {
  try {
    const [ctx, userCount] = await Promise.all([
      getSessionContext(),
      prisma.user.count(),
    ]);
    const setupRequired = userCount === 0;
    const allowSignup = setupRequired || process.env.ALLOW_PUBLIC_SIGNUP === "true";

    if (!ctx) {
      return NextResponse.json(
        { authenticated: false, setupRequired, allowSignup },
        { status: 200 }
      );
    }

    return NextResponse.json({
      authenticated: true,
      setupRequired: false,
      allowSignup,
      user: ctx.user,
      activeCompany: ctx.activeCompany,
      activeRole: ctx.activeRole,
      memberships: ctx.memberships,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Database connection failed";
    console.error("GET /api/auth/me error:", err);
    return NextResponse.json(
      { authenticated: false, error: message },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const ctx = await getSessionContext();
    if (!ctx) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const body = (await req.json()) as {
      name?: string;
      email?: string;
      currentPassword?: string;
      newPassword?: string;
    };

    const user = await prisma.user.findUnique({ where: { id: ctx.user.id } });
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const nextEmail = body.email?.trim().toLowerCase() || user.email;
    const isSensitiveChange = nextEmail !== user.email || Boolean(body.newPassword);

    if (
      isSensitiveChange &&
      (!body.currentPassword || !verifyPassword(body.currentPassword, user.passwordHash))
    ) {
      return NextResponse.json(
        { error: "Current password is required to change email or password." },
        { status: 400 }
      );
    }

    if (nextEmail !== user.email) {
      const taken = await prisma.user.findUnique({ where: { email: nextEmail } });
      if (taken) {
        return NextResponse.json({ error: "That email is already in use." }, { status: 409 });
      }
    }

    if (body.newPassword && body.newPassword.length < 6) {
      return NextResponse.json(
        { error: "New password must be at least 6 characters." },
        { status: 400 }
      );
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        name: body.name?.trim() || user.name,
        email: nextEmail,
        ...(body.newPassword ? { passwordHash: hashPassword(body.newPassword) } : {}),
      },
      select: { id: true, name: true, email: true },
    });

    return NextResponse.json({ user: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
