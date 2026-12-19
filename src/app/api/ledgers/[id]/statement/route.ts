import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { fromPaise, toPaise } from "@/lib/money";
import { handleApiError } from "@/lib/api-response";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { company } = await requireCompanyContext("VIEW");
    const { id } = await context.params;

    const ledger = await prisma.ledger.findFirst({
      where: { id, companyId: company.id },
      include: { group: true, party: true },
    });

    if (!ledger) {
      return NextResponse.json({ error: "Ledger not found." }, { status: 404 });
    }

    const lines = await prisma.voucherLine.findMany({
      where: {
        ledgerId: ledger.id,
        voucher: { companyId: company.id, status: "POSTED" },
      },
      include: {
        voucher: {
          include: {
            createdBy: { select: { name: true } },
            lines: { include: { ledger: { select: { id: true, name: true } } } },
          },
        },
      },
      orderBy: [{ voucher: { date: "asc" } }, { voucher: { createdAt: "asc" } }],
    });

    const openPaise = toPaise(ledger.openingBalance);
    let runningPaise = ledger.openingType === "DR" ? openPaise : -openPaise;

    const entries = lines.map((line) => {
      const drPaise = toPaise(line.debit);
      const crPaise = toPaise(line.credit);
      runningPaise += drPaise - crPaise;
      const counterLedgers = line.voucher.lines
        .filter((other) => other.ledgerId !== ledger.id)
        .map((other) => other.ledger.name);

      return {
        id: line.id,
        voucherId: line.voucher.id,
        voucherNo: line.voucher.voucherNo,
        voucherType: line.voucher.voucherType,
        date: line.voucher.date,
        narration: line.description || line.voucher.narration,
        counterparts: Array.from(new Set(counterLedgers)).join(", "),
        createdBy: line.voucher.createdBy.name,
        debit: fromPaise(drPaise),
        credit: fromPaise(crPaise),
        runningBalance: fromPaise(Math.abs(runningPaise)),
        runningType: runningPaise >= 0 ? "DR" : "CR",
      };
    });

    return NextResponse.json({
      ledger,
      openingBalance: Number(ledger.openingBalance),
      openingType: ledger.openingType,
      closingBalance: fromPaise(Math.abs(runningPaise)),
      closingType: runningPaise >= 0 ? "DR" : "CR",
      entries,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
