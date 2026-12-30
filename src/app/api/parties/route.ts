import { NextResponse } from "next/server";
import type { PartyType } from "@prisma/client";
import { prisma, runTx } from "@/lib/prisma";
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

    const created = await runTx(async (tx) => {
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

export async function PATCH(req: Request) {
  try {
    const { user, company } = await requireCompanyContext("BILLING");
    const body = (await req.json()) as {
      id?: string;
      name?: string;
      type?: PartyType;
      phone?: string | null;
      gstin?: string | null;
      stateCode?: string;
      address?: string | null;
    };

    if (!body.id) {
      return NextResponse.json({ error: "Party id is required." }, { status: 400 });
    }

    const updated = await runTx(async (tx) => {
      const existing = await tx.party.findFirst({
        where: { id: body.id, companyId: company.id },
        include: { ledger: true },
      });
      if (!existing) {
        throw new Error("Party not found.");
      }

      const nextName = body.name?.trim() || existing.name;
      const nextStateCode = body.stateCode || existing.stateCode;

      const party = await tx.party.update({
        where: { id: existing.id },
        data: {
          name: nextName,
          type: body.type ?? existing.type,
          phone: body.phone !== undefined ? body.phone?.trim() || null : existing.phone,
          gstin:
            body.gstin !== undefined
              ? body.gstin?.trim().toUpperCase() || null
              : existing.gstin,
          stateCode: nextStateCode,
          state: getStateName(nextStateCode),
          address: body.address !== undefined ? body.address?.trim() || null : existing.address,
        },
      });

      if (existing.ledger) {
        const ledgerUpdate: { name?: string; groupId?: string } = {};
        if (nextName !== existing.name) {
          ledgerUpdate.name = nextName;
        }
        if (body.type && body.type !== existing.type) {
          const targetGroupName =
            body.type === "SUPPLIER" ? "Sundry Creditors" : "Sundry Debtors";
          const targetGroup = await tx.accountGroup.findUnique({
            where: { companyId_name: { companyId: company.id, name: targetGroupName } },
          });
          if (targetGroup) {
            ledgerUpdate.groupId = targetGroup.id;
          }
        }
        if (Object.keys(ledgerUpdate).length > 0) {
          await tx.ledger.update({
            where: { id: existing.ledger.id },
            data: ledgerUpdate,
          });
        }
      }

      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "UPDATE",
        entityType: "PARTY",
        entityId: party.id,
        summary: `Updated party details for ${party.name}`,
      });

      return party;
    });

    return NextResponse.json({ party: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const { user, company } = await requireCompanyContext("VOID");
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Party id is required." }, { status: 400 });
    }

    await runTx(async (tx) => {
      const party = await tx.party.findFirst({
        where: { id, companyId: company.id },
        include: { ledger: true },
      });
      if (!party) {
        throw new Error("Party not found.");
      }

      const invoiceCount = await tx.invoice.count({
        where: { companyId: company.id, partyId: party.id },
      });
      if (invoiceCount > 0) {
        throw new Error(
          `Cannot delete "${party.name}" because it has ${invoiceCount} invoice(s)/bill(s).`
        );
      }

      if (party.ledger) {
        const lineCount = await tx.voucherLine.count({
          where: { ledgerId: party.ledger.id },
        });
        if (lineCount > 0) {
          throw new Error(
            `Cannot delete "${party.name}" because its ledger has ${lineCount} voucher entry/entries.`
          );
        }
      }

      await tx.party.delete({ where: { id: party.id } });
      if (party.ledger) {
        await tx.ledger.delete({ where: { id: party.ledger.id } });
      }

      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "DELETE",
        entityType: "PARTY",
        entityId: party.id,
        summary: `Deleted party ${party.name} and its unused ledger`,
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
