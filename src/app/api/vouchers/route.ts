import { NextResponse } from "next/server";
import type { VoucherType } from "@prisma/client";
import { prisma, runTx } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { createBalancedVoucher, logAudit, type VoucherLineInput } from "@/lib/accounting";
import { handleApiError } from "@/lib/api-response";

export async function GET(req: Request) {
  try {
    const { company } = await requireCompanyContext("VIEW");
    const { searchParams } = new URL(req.url);
    const typeParam = searchParams.get("type");

    const vouchers = await prisma.voucher.findMany({
      where: {
        companyId: company.id,
        ...(typeParam ? { voucherType: typeParam as VoucherType } : {}),
      },
      include: {
        createdBy: { select: { id: true, name: true } },
        invoice: { select: { id: true, invoiceNo: true } },
        lines: {
          include: {
            ledger: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 200,
    });

    return NextResponse.json({ vouchers });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { user, company } = await requireCompanyContext("ACCOUNTING");
    const body = (await req.json()) as {
      voucherType?: VoucherType;
      date?: string;
      narration?: string;
      referenceNo?: string;
      lines?: VoucherLineInput[];
    };

    const allowedTypes = new Set<VoucherType>([
      "JOURNAL",
      "CONTRA",
      "EXPENSE",
      "RECEIPT",
      "PAYMENT",
      "SALES",
      "PURCHASE",
    ]);
    const voucherType = body.voucherType ?? "JOURNAL";
    if (!allowedTypes.has(voucherType)) {
      return NextResponse.json(
        {
          error:
            "Manual vouchers support JOURNAL, CONTRA, EXPENSE, RECEIPT, PAYMENT, SALES, or PURCHASE.",
        },
        { status: 400 }
      );
    }

    if (!body.lines || body.lines.length < 2) {
      return NextResponse.json(
        { error: "At least two voucher lines (Debit and Credit) are required." },
        { status: 400 }
      );
    }

    const voucher = await runTx(async (tx) => {
      const ledgerIds = Array.from(new Set(body.lines!.map((l) => l.ledgerId)));
      const validLedgers = await tx.ledger.count({
        where: { companyId: company.id, id: { in: ledgerIds } },
      });
      if (validLedgers !== ledgerIds.length) {
        throw new Error("One or more selected ledgers do not belong to this company.");
      }

      const created = await createBalancedVoucher(tx, {
        companyId: company.id,
        voucherType,
        date: body.date ? new Date(body.date) : new Date(),
        narration: body.narration,
        referenceNo: body.referenceNo,
        createdById: user.id,
        lines: body.lines!,
      });

      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "CREATE",
        entityType: "VOUCHER",
        entityId: created.id,
        summary: `Posted ${voucherType} voucher ${created.voucherNo}${body.narration ? `: ${body.narration}` : ""}`,
      });

      return created;
    });

    return NextResponse.json({ voucher }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
