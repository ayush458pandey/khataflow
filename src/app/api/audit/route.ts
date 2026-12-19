import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";

export async function GET(req: Request) {
  try {
    const { company } = await requireCompanyContext("AUDIT");
    const { searchParams } = new URL(req.url);
    const limit = Math.min(200, Math.max(10, Number(searchParams.get("limit")) || 100));

    const logs = await prisma.auditLog.findMany({
      where: { companyId: company.id },
      orderBy: { createdAt: "desc" },
      take: limit,
    });

    return NextResponse.json({ logs });
  } catch (err) {
    return handleApiError(err);
  }
}
