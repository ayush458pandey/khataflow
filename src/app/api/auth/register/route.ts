import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashPassword, setAuthCookies } from "@/lib/auth";
import { logAudit, seedCompanyChartOfAccounts } from "@/lib/accounting";
import { getStateName } from "@/lib/states";
import { handleApiError } from "@/lib/api-response";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      name?: string;
      email?: string;
      password?: string;
      companyName?: string;
      stateCode?: string;
      gstin?: string;
    };

    const name = body.name?.trim();
    const email = body.email?.trim().toLowerCase();
    const password = body.password ?? "";
    const companyName = body.companyName?.trim() || `${name}'s Business`;
    const stateCode = body.stateCode || "27";

    if (!name || !email || password.length < 6) {
      return NextResponse.json(
        { error: "Name, valid email, and password (min 6 chars) are required." },
        { status: 400 }
      );
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json({ error: "An account with this email already exists." }, { status: 409 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name,
          email,
          passwordHash: hashPassword(password),
        },
      });

      const company = await tx.company.create({
        data: {
          name: companyName,
          legalName: companyName,
          gstin: body.gstin?.trim().toUpperCase() || null,
          stateCode,
          state: getStateName(stateCode),
        },
      });

      await tx.membership.create({
        data: {
          userId: user.id,
          companyId: company.id,
          role: "OWNER",
        },
      });

      await seedCompanyChartOfAccounts(tx, company.id);
      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "CREATE",
        entityType: "COMPANY",
        entityId: company.id,
        summary: `Registered account and created company ${company.name}`,
      });

      return { user, company };
    });

    await setAuthCookies(result.user.id, result.company.id);
    return NextResponse.json({
      user: { id: result.user.id, name: result.user.name, email: result.user.email },
      company: result.company,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
