import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { setAuthCookies, verifyPassword } from "@/lib/auth";
import { ensureDemoData } from "@/lib/seed-demo";
import { handleApiError } from "@/lib/api-response";

export async function POST(req: Request) {
  try {
    await ensureDemoData();
    const body = (await req.json()) as { email?: string; password?: string };
    const email = body.email?.trim().toLowerCase();
    const password = body.password ?? "";

    if (!email || !password) {
      return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
      where: { email },
      include: { memberships: { orderBy: { createdAt: "asc" } } },
    });

    if (!user || !verifyPassword(password, user.passwordHash)) {
      return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
    }

    await setAuthCookies(user.id, user.memberships[0]?.companyId);
    return NextResponse.json({
      user: { id: user.id, name: user.name, email: user.email },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
