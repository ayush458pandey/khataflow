import { NextResponse } from "next/server";
import { getSessionContext, setActiveCompanyCookie } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";

export async function POST(req: Request) {
  try {
    const ctx = await getSessionContext();
    if (!ctx) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await req.json()) as { companyId?: string };
    const found = ctx.memberships.find((m) => m.company.id === body.companyId);
    if (!found) {
      return NextResponse.json({ error: "You are not a member of that company." }, { status: 403 });
    }

    await setActiveCompanyCookie(found.company.id);
    return NextResponse.json({ activeCompany: found.company, activeRole: found.role });
  } catch (err) {
    return handleApiError(err);
  }
}
