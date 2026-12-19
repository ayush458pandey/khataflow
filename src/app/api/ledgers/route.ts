import { NextResponse } from "next/server";
import type { DrCr } from "@prisma/client";
import { prisma, runTx } from "@/lib/prisma";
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

    const ledger = await runTx(async (tx) => {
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

export async function PATCH(req: Request) {
  try {
    const { user, company } = await requireCompanyContext("ACCOUNTING");
    const body = (await req.json()) as {
      id?: string;
      name?: string;
      groupId?: string;
      openingBalance?: number;
      openingType?: DrCr;
    };

    if (!body.id) {
      return NextResponse.json({ error: "Ledger id is required." }, { status: 400 });
    }

    const updated = await runTx(async (tx) => {
      const existing = await tx.ledger.findFirst({
        where: { id: body.id, companyId: company.id },
      });
      if (!existing) {
        throw new Error("Ledger not found.");
      }

      let nextGroupId = existing.groupId;
      if (body.groupId && body.groupId !== existing.groupId && !existing.isSystem) {
        const group = await tx.accountGroup.findFirst({
          where: { id: body.groupId, companyId: company.id },
        });
        if (!group) throw new Error("Account group not found.");
        nextGroupId = group.id;
      }

      const nextName = existing.isSystem
        ? existing.name
        : body.name?.trim() || existing.name;

      const ledger = await tx.ledger.update({
        where: { id: existing.id },
        data: {
          name: nextName,
          groupId: nextGroupId,
          openingBalance:
            body.openingBalance !== undefined
              ? Math.max(0, Number(body.openingBalance) || 0)
              : existing.openingBalance,
          openingType: body.openingType ?? existing.openingType,
        },
        include: { group: true },
      });

      if (existing.partyId && nextName !== existing.name) {
        await tx.party.update({
          where: { id: existing.partyId },
          data: { name: nextName },
        });
      }

      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "UPDATE",
        entityType: "LEDGER",
        entityId: ledger.id,
        summary: `Updated ledger ${ledger.name}`,
      });

      return ledger;
    });

    return NextResponse.json({ ledger: updated });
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
      return NextResponse.json({ error: "Ledger id is required." }, { status: 400 });
    }

    await runTx(async (tx) => {
      const existing = await tx.ledger.findFirst({
        where: { id, companyId: company.id },
      });
      if (!existing) {
        throw new Error("Ledger not found.");
      }
      if (existing.isSystem) {
        throw new Error("System ledgers cannot be deleted.");
      }
      if (existing.partyId) {
        throw new Error("This ledger belongs to a Party. Delete it from the Parties tab.");
      }

      const lineCount = await tx.voucherLine.count({ where: { ledgerId: existing.id } });
      if (lineCount > 0) {
        throw new Error(
          `Cannot delete "${existing.name}" because it has ${lineCount} voucher entry/entries.`
        );
      }

      await tx.ledger.delete({ where: { id: existing.id } });
      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "DELETE",
        entityType: "LEDGER",
        entityId: existing.id,
        summary: `Deleted unused ledger ${existing.name}`,
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
