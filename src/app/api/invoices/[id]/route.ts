import { NextResponse } from "next/server";
import type { PaymentMode } from "@prisma/client";
import { prisma, runTx } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import {
  buildInvoiceVoucherLines,
  computeInvoiceTotals,
  createBalancedVoucher,
  ensurePartyLedger,
  getSystemLedgerMap,
  logAudit,
  validateBalancedVoucherLines,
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

    const result = await runTx(async (tx) => {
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

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user, company } = await requireCompanyContext("BILLING");
    const { id } = await context.params;
    const body = (await req.json()) as {
      invoiceNo?: string;
      partyId?: string;
      date?: string;
      dueDate?: string;
      notes?: string;
      applyRoundOff?: boolean;
      lines?: Array<{
        itemId?: string | null;
        itemName: string;
        hsnCode?: string | null;
        quantity: number;
        unit?: string;
        rate: number;
        discountPct?: number;
        gstRate: number;
      }>;
    };

    if (!body.partyId || !body.lines || body.lines.length === 0) {
      return NextResponse.json(
        { error: "Party and at least one line item are required." },
        { status: 400 }
      );
    }

    const [existing, party, sys] = await Promise.all([
      prisma.invoice.findFirst({
        where: { id, companyId: company.id },
        include: { lines: true },
      }),
      prisma.party.findFirst({
        where: { id: body.partyId, companyId: company.id },
        include: { ledger: true },
      }),
      getSystemLedgerMap(prisma, company.id),
    ]);

    if (!existing) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    }
    if (existing.status === "VOID") {
      return NextResponse.json({ error: "Cannot edit a voided invoice." }, { status: 400 });
    }
    if (!party) {
      return NextResponse.json(
        { error: "Selected party was not found." },
        { status: 404 }
      );
    }

    const resolvedPartyLedgerId =
      party.ledger?.id ?? (await ensurePartyLedger(prisma, company.id, party)).id;

    const isInterState = party.stateCode !== company.stateCode;
    const {
      computedLines,
      subtotalPaise,
      discountPaise,
      cgstPaise,
      sgstPaise,
      igstPaise,
      roundOffPaise,
      roundedPaise,
    } = computeInvoiceTotals(body.lines, isInterState, Boolean(body.applyRoundOff));

    const paidPaise = toPaise(existing.paidAmount);
    if (roundedPaise < paidPaise) {
      return NextResponse.json(
        {
          error: `New total (₹${fromPaise(roundedPaise).toFixed(2)}) cannot be less than already recorded payments (₹${fromPaise(paidPaise).toFixed(2)}).`,
        },
        { status: 400 }
      );
    }

    const allItemIds = Array.from(
      new Set(
        [
          ...existing.lines.map((l) => l.itemId),
          ...computedLines.map((l) => l.itemId),
        ].filter((itemId): itemId is string => Boolean(itemId))
      )
    );
    const catalogItems =
      allItemIds.length > 0
        ? await prisma.item.findMany({
            where: { id: { in: allItemIds }, companyId: company.id },
            select: { id: true, itemType: true },
          })
        : [];
    const validItemIdSet = new Set(catalogItems.map((i) => i.id));
    const goodsItemSet = new Set(
      catalogItems.filter((i) => i.itemType === "GOODS").map((i) => i.id)
    );
    const sanitizedLines = computedLines.map((l) => ({
      ...l,
      itemId: l.itemId && validItemIdSet.has(l.itemId) ? l.itemId : null,
    }));

    const invoiceDate = body.date ? new Date(body.date) : existing.date;
    const dueDate = body.dueDate ? new Date(body.dueDate) : null;
    const nextInvoiceNo = body.invoiceNo?.trim() || existing.invoiceNo;
    const newStatus =
      paidPaise >= roundedPaise ? "PAID" : paidPaise > 0 ? "PARTIAL" : "UNPAID";

    const voucherLines = validateBalancedVoucherLines(
      buildInvoiceVoucherLines({
        kind: existing.kind,
        invoiceNo: nextInvoiceNo,
        partyLedgerId: resolvedPartyLedgerId,
        sys,
        subtotalPaise,
        cgstPaise,
        sgstPaise,
        igstPaise,
        roundOffPaise,
        roundedPaise,
      })
    );

    const updated = await runTx(async (tx) => {
      // 1. Reverse old GOODS stock movement
      for (const oldLine of existing.lines) {
        if (!oldLine.itemId || !goodsItemSet.has(oldLine.itemId)) continue;
        await tx.item.update({
          where: { id: oldLine.itemId },
          data: {
            stockQty:
              existing.kind === "SALE"
                ? { increment: Number(oldLine.quantity) }
                : { decrement: Number(oldLine.quantity) },
          },
        });
      }

      // 2. Apply new GOODS stock movement
      for (const newLine of sanitizedLines) {
        if (!newLine.itemId || !goodsItemSet.has(newLine.itemId)) continue;
        await tx.item.update({
          where: { id: newLine.itemId },
          data: {
            stockQty:
              existing.kind === "SALE"
                ? { decrement: newLine.quantity }
                : { increment: newLine.quantity },
          },
        });
      }

      // 3. Update linked accounting voucher (or create if missing)
      let voucherId = existing.voucherId;
      const narration = `${existing.kind === "SALE" ? "Tax Invoice" : "Purchase Bill"} ${nextInvoiceNo} - ${party.name}`;
      if (voucherId) {
        await tx.voucherLine.deleteMany({ where: { voucherId } });
        await tx.voucher.update({
          where: { id: voucherId },
          data: {
            date: invoiceDate,
            narration,
            referenceNo: nextInvoiceNo,
            version: { increment: 1 },
            lines: { create: voucherLines },
          },
        });
      } else {
        const createdVoucher = await createBalancedVoucher(tx, {
          companyId: company.id,
          voucherType: existing.kind === "SALE" ? "SALES" : "PURCHASE",
          date: invoiceDate,
          narration,
          referenceNo: nextInvoiceNo,
          createdById: user.id,
          lines: voucherLines,
        });
        voucherId = createdVoucher.id;
      }

      // 4. Replace invoice lines & update invoice totals
      await tx.invoiceLine.deleteMany({ where: { invoiceId: existing.id } });
      const next = await tx.invoice.update({
        where: { id: existing.id },
        data: {
          invoiceNo: nextInvoiceNo,
          partyId: party.id,
          voucherId,
          date: invoiceDate,
          dueDate,
          placeOfSupplyStateCode: party.stateCode,
          isInterState,
          subtotal: fromPaise(subtotalPaise),
          discountTotal: fromPaise(discountPaise),
          cgstTotal: fromPaise(cgstPaise),
          sgstTotal: fromPaise(sgstPaise),
          igstTotal: fromPaise(igstPaise),
          roundOff: fromPaise(roundOffPaise),
          grandTotal: fromPaise(roundedPaise),
          status: newStatus,
          notes: body.notes?.trim() || null,
          version: { increment: 1 },
          lines: { create: sanitizedLines },
        },
        include: { party: true, lines: true },
      });

      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "UPDATE",
        entityType: "INVOICE",
        entityId: existing.id,
        summary: `Updated ${nextInvoiceNo} for ${party.name} (₹${fromPaise(roundedPaise).toFixed(2)})`,
      });

      return next;
    });

    return NextResponse.json({ invoice: updated });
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
