import { NextResponse } from "next/server";
import type { PaymentMode } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import {
  createBalancedVoucher,
  getSystemLedgerMap,
  logAudit,
} from "@/lib/accounting";
import { fromPaise, toPaise } from "@/lib/money";
import { handleApiError } from "@/lib/api-response";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { company } = await requireCompanyContext("VIEW");
    const { id } = await context.params;

    const invoice = await prisma.invoice.findFirst({
      where: { id, companyId: company.id },
      include: {
        company: true,
        party: true,
        lines: true,
        createdBy: { select: { id: true, name: true, email: true } },
        voucher: {
          include: {
            lines: { include: { ledger: { select: { id: true, name: true } } } },
          },
        },
        payments: {
          include: { createdBy: { select: { id: true, name: true } } },
          orderBy: { date: "desc" },
        },
      },
    });

    if (!invoice) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    }

    return NextResponse.json({ invoice });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user, company } = await requireCompanyContext("BILLING");
    const { id } = await context.params;
    const body = (await req.json()) as {
      amount?: number;
      mode?: PaymentMode;
      date?: string;
      reference?: string;
    };

    const payPaise = toPaise(body.amount);
    if (payPaise <= 0) {
      return NextResponse.json({ error: "Payment amount must be greater than zero." }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findFirst({
        where: { id, companyId: company.id },
        include: { party: { include: { ledger: true } } },
      });
      if (!invoice || !invoice.party.ledger) {
        throw new Error("Invoice not found.");
      }
      if (invoice.status === "VOID") {
        throw new Error("Cannot record payment on a voided invoice.");
      }

      const balanceDuePaise = toPaise(invoice.grandTotal) - toPaise(invoice.paidAmount);
      if (balanceDuePaise <= 0) {
        throw new Error("Invoice is already fully paid.");
      }
      if (payPaise > balanceDuePaise) {
        throw new Error(
          `Payment ₹${fromPaise(payPaise).toFixed(2)} exceeds balance due ₹${fromPaise(balanceDuePaise).toFixed(2)}.`
        );
      }

      const mode: PaymentMode = body.mode ?? "BANK";
      const payDate = body.date ? new Date(body.date) : new Date();
      const sys = await getSystemLedgerMap(tx, company.id);
      const cashOrBankId = mode === "CASH" ? sys.get("CASH")! : sys.get("BANK")!;
      const payAmount = fromPaise(payPaise);

      const voucher = await createBalancedVoucher(tx, {
        companyId: company.id,
        voucherType: invoice.kind === "SALE" ? "RECEIPT" : "PAYMENT",
        date: payDate,
        narration: `${invoice.kind === "SALE" ? "Payment In" : "Payment Out"} for ${invoice.invoiceNo} (${mode})`,
        referenceNo: body.reference?.trim() || invoice.invoiceNo,
        createdById: user.id,
        lines:
          invoice.kind === "SALE"
            ? [
                { ledgerId: cashOrBankId, debit: payAmount, credit: 0 },
                { ledgerId: invoice.party.ledger.id, debit: 0, credit: payAmount },
              ]
            : [
                { ledgerId: invoice.party.ledger.id, debit: payAmount, credit: 0 },
                { ledgerId: cashOrBankId, debit: 0, credit: payAmount },
              ],
      });

      const allocation = await tx.paymentAllocation.create({
        data: {
          companyId: company.id,
          invoiceId: invoice.id,
          voucherId: voucher.id,
          amount: payAmount,
          date: payDate,
          mode,
          reference: body.reference?.trim() || null,
          createdById: user.id,
        },
      });

      const newPaidPaise = toPaise(invoice.paidAmount) + payPaise;
      const newStatus = newPaidPaise >= toPaise(invoice.grandTotal) ? "PAID" : "PARTIAL";

      const updated = await tx.invoice.updateMany({
        where: { id: invoice.id, version: invoice.version },
        data: {
          paidAmount: fromPaise(newPaidPaise),
          status: newStatus,
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) {
        throw new Error("Invoice was modified concurrently by another user. Please retry.");
      }

      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "CREATE",
        entityType: "VOUCHER",
        entityId: voucher.id,
        summary: `Recorded ₹${payAmount.toFixed(2)} ${mode} payment on ${invoice.invoiceNo}`,
      });

      return { allocation, voucher };
    });

    return NextResponse.json(result, { status: 201 });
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

    const outcome = await prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findFirst({
        where: { id, companyId: company.id },
        include: { lines: true, payments: true },
      });
      if (!invoice) {
        throw new Error("Invoice not found.");
      }

      // If already VOID, permanently delete the voided invoice and its voided voucher
      if (invoice.status === "VOID") {
        await tx.paymentAllocation.deleteMany({ where: { invoiceId: invoice.id } });
        await tx.invoice.delete({ where: { id: invoice.id } });
        if (invoice.voucherId) {
          await tx.voucher.delete({ where: { id: invoice.voucherId } }).catch(() => {});
        }
        await logAudit(tx, {
          companyId: company.id,
          userId: user.id,
          userName: user.name,
          action: "DELETE",
          entityType: "INVOICE",
          entityId: invoice.id,
          summary: `Permanently deleted voided invoice ${invoice.invoiceNo}`,
        });
        return "deleted";
      }

      // Reverse any payment allocations & their vouchers first
      if (invoice.payments.length > 0) {
        const payVoucherIds = invoice.payments.map((p) => p.voucherId);
        await tx.paymentAllocation.deleteMany({ where: { invoiceId: invoice.id } });
        await tx.voucher.updateMany({
          where: { id: { in: payVoucherIds }, companyId: company.id },
          data: { status: "VOID", version: { increment: 1 } },
        });
      }

      await tx.invoice.update({
        where: { id: invoice.id },
        data: { status: "VOID", paidAmount: 0, version: { increment: 1 } },
      });

      if (invoice.voucherId) {
        await tx.voucher.update({
          where: { id: invoice.voucherId },
          data: { status: "VOID", version: { increment: 1 } },
        });
      }

      // Reverse inventory movement for GOODS
      for (const line of invoice.lines) {
        if (!line.itemId) continue;
        const item = await tx.item.findFirst({
          where: { id: line.itemId, companyId: company.id },
        });
        if (item && item.itemType === "GOODS") {
          await tx.item.update({
            where: { id: item.id },
            data: {
              stockQty:
                invoice.kind === "SALE"
                  ? { increment: Number(line.quantity) }
                  : { decrement: Number(line.quantity) },
            },
          });
        }
      }

      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "VOID",
        entityType: "INVOICE",
        entityId: invoice.id,
        summary: `Voided ${invoice.invoiceNo} and reversed its accounting, payments & stock entries`,
      });
      return "voided";
    });

    return NextResponse.json({ ok: true, outcome });
  } catch (err) {
    return handleApiError(err);
  }
}
