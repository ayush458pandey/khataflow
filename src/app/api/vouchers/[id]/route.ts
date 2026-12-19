import { NextResponse } from "next/server";
import type { VoucherType } from "@prisma/client";
import { prisma, runTx } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { logAudit, validateBalancedVoucherLines, type VoucherLineInput } from "@/lib/accounting";
import { handleApiError } from "@/lib/api-response";

const MANUAL_VOUCHER_TYPES = new Set<VoucherType>([
  "JOURNAL",
  "CONTRA",
  "EXPENSE",
  "RECEIPT",
  "PAYMENT",
]);

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user, company } = await requireCompanyContext("ACCOUNTING");
    const { id } = await context.params;
    const body = (await req.json()) as {
      voucherType?: VoucherType;
      date?: string;
      narration?: string;
      referenceNo?: string;
      lines?: VoucherLineInput[];
    };

    const existing = await prisma.voucher.findFirst({
      where: { id, companyId: company.id },
      include: { invoice: { select: { id: true, invoiceNo: true } } },
    });
    if (!existing) {
      return NextResponse.json({ error: "Voucher not found." }, { status: 404 });
    }
    if (existing.status === "VOID") {
      return NextResponse.json({ error: "Cannot edit a voided voucher." }, { status: 400 });
    }
    if (existing.invoice || existing.voucherType === "SALES" || existing.voucherType === "PURCHASE") {
      return NextResponse.json(
        { error: "Edit the linked Sales Invoice or Purchase Bill directly instead." },
        { status: 400 }
      );
    }

    const nextType = body.voucherType ?? existing.voucherType;
    if (!MANUAL_VOUCHER_TYPES.has(nextType)) {
      return NextResponse.json({ error: "Invalid voucher type." }, { status: 400 });
    }
    if (!body.lines || body.lines.length < 2) {
      return NextResponse.json({ error: "At least two voucher lines are required." }, { status: 400 });
    }

    const cleanLines = validateBalancedVoucherLines(body.lines);
    const ledgerIds = Array.from(new Set(cleanLines.map((l) => l.ledgerId)));
    const validLedgers = await prisma.ledger.count({
      where: { companyId: company.id, id: { in: ledgerIds } },
    });
    if (validLedgers !== ledgerIds.length) {
      return NextResponse.json(
        { error: "One or more selected ledgers do not belong to this company." },
        { status: 400 }
      );
    }

    const voucher = await runTx(async (tx) => {
      await tx.voucherLine.deleteMany({ where: { voucherId: existing.id } });
      const updated = await tx.voucher.update({
        where: { id: existing.id },
        data: {
          voucherType: nextType,
          date: body.date ? new Date(body.date) : existing.date,
          narration: body.narration !== undefined ? body.narration.trim() || null : existing.narration,
          referenceNo:
            body.referenceNo !== undefined ? body.referenceNo.trim() || null : existing.referenceNo,
          version: { increment: 1 },
          lines: { create: cleanLines },
        },
        include: {
          createdBy: { select: { id: true, name: true } },
          lines: { include: { ledger: { select: { id: true, name: true } } } },
        },
      });

      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "UPDATE",
        entityType: "VOUCHER",
        entityId: existing.id,
        summary: `Updated ${nextType} voucher ${existing.voucherNo}`,
      });

      return updated;
    });

    return NextResponse.json({ voucher });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user, company } = await requireCompanyContext("VOID");
    const { id } = await context.params;

    const outcome = await runTx(async (tx) => {
      const existing = await tx.voucher.findFirst({
        where: { id, companyId: company.id },
        include: { invoice: { select: { id: true } }, payments: { select: { id: true } } },
      });
      if (!existing) {
        throw new Error("Voucher not found.");
      }
      if (existing.invoice || existing.payments.length > 0) {
        throw new Error(
          "This voucher is linked to an invoice/payment. Void or edit the invoice instead."
        );
      }

      if (existing.status === "VOID") {
        await tx.voucher.delete({ where: { id: existing.id } });
        await logAudit(tx, {
          companyId: company.id,
          userId: user.id,
          userName: user.name,
          action: "DELETE",
          entityType: "VOUCHER",
          entityId: existing.id,
          summary: `Permanently deleted voided voucher ${existing.voucherNo}`,
        });
        return "deleted";
      }

      await tx.voucher.update({
        where: { id: existing.id },
        data: { status: "VOID", version: { increment: 1 } },
      });

      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "VOID",
        entityType: "VOUCHER",
        entityId: existing.id,
        summary: `Voided voucher ${existing.voucherNo}`,
      });
      return "voided";
    });

    return NextResponse.json({ ok: true, outcome });
  } catch (err) {
    return handleApiError(err);
  }
}
