import { NextResponse } from "next/server";
import type { PartyType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { computeLedgerBalances, createPartyWithLedger, logAudit } from "@/lib/accounting";
import { getStateName } from "@/lib/states";
import { handleApiError } from "@/lib/api-response";

export async function GET() {
  try {
    const { company } = await requireCompanyContext("VIEW");
    const [parties, balances] = await Promise.all([
      prisma.party.findMany({
        where: { companyId: company.id },
        include: { ledger: { select: { id: true, name: true } } },
        orderBy: { name: "asc" },
      }),
      computeLedgerBalances(company.id),
    ]);

    const balByParty = new Map(
      balances.filter((b) => b.partyId).map((b) => [b.partyId!, b.closingSigned])
    );

    return NextResponse.json({
      parties: parties.map((p) => {
        const netSigned = balByParty.get(p.id) ?? 0; // +ve = Receivable (DR), -ve = Payable (CR)
        return {
          ...p,
          balance: Math.abs(netSigned),
          balanceType: netSigned >= 0 ? "DR" : "CR",
          netSigned,
        };
      }),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { user, company } = await requireCompanyContext("BILLING");
    const body = (await req.json()) as {
      name?: string;
      type?: PartyType;
      phone?: string;
      email?: string;
      gstin?: string;
      stateCode?: string;
      address?: string;
      creditLimit?: number;
    };

    const name = body.name?.trim();
    if (!name) {
      return NextResponse.json({ error: "Party name is required." }, { status: 400 });
    }

    const type: PartyType = body.type ?? "CUSTOMER";
    const stateCode = body.stateCode || company.stateCode;

    const created = await prisma.$transaction(async (tx) => {
      const { party, ledger } = await createPartyWithLedger(tx, {
        companyId: company.id,
        name,
        type,
        phone: body.phone,
        email: body.email,
        gstin: body.gstin,
        stateCode,
        state: getStateName(stateCode),
        address: body.address,
        creditLimit: Number(body.creditLimit) || 0,
      });

      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "CREATE",
        entityType: "PARTY",
        entityId: party.id,
        summary: `Added ${type.toLowerCase()} ${party.name} with linked accounting ledger`,
      });

      return { party, ledger };
    });

    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
