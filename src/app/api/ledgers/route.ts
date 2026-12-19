import { NextResponse } from "next/server";
import type { DrCr } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { computeLedgerBalances, logAudit } from "@/lib/accounting";
import { handleApiError } from "@/lib/api-response";

export async function GET() {
  try {
    const { company } = await requireCompanyContext("VIEW");
    const [groups, balances] = await Promise.all([
      prisma.accountGroup.findMany({
        where: { companyId: company.id },
        orderBy: [{ nature: "asc" }, { name: "asc" }],
      }),
      computeLedgerBalances(company.id),
    ]);

    return NextResponse.json({ groups, ledgers: balances });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { user, company } = await requireCompanyContext("ACCOUNTING");
    const body = (await req.json()) as {
      name?: string;
      groupId?: string;
      openingBalance?: number;
      openingType?: DrCr;
    };

    const name = body.name?.trim();
    if (!name || !body.groupId) {
      return NextResponse.json({ error: "Ledger name and account group are required." }, { status: 400 });
    }

    const ledger = await prisma.$transaction(async (tx) => {
      const group = await tx.accountGroup.findFirst({
        where: { id: body.groupId, companyId: company.id },
      });
      if (!group) {
        throw new Error("Account group not found.");
      }

      const created = await tx.ledger.create({
        data: {
          companyId: company.id,
          groupId: group.id,
          name,
          openingBalance: Math.max(0, Number(body.openingBalance) || 0),
          openingType: body.openingType === "CR" ? "CR" : "DR",
        },
        include: { group: true },
      });

      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "CREATE",
        entityType: "LEDGER",
        entityId: created.id,
        summary: `Created ledger ${created.name} under ${group.name}`,
      });

      return created;
    });

    return NextResponse.json({ ledger }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
