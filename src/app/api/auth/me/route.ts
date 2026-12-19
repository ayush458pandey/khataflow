import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { ensureDemoData } from "@/lib/seed-demo";

export async function GET() {
  await ensureDemoData();
  const ctx = await getSessionContext();
  if (!ctx) {
    return NextResponse.json({ authenticated: false }, { status: 200 });
  }
  return NextResponse.json({
    authenticated: true,
    user: ctx.user,
    activeCompany: ctx.activeCompany,
    activeRole: ctx.activeRole,
    memberships: ctx.memberships,
  });
}
