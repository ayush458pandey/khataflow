import { NextResponse } from "next/server";
import type { InvoiceKind, PaymentMode } from "@prisma/client";
import { prisma, runTx } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import {
  buildInvoiceVoucherLines,
  computeInvoiceTotals,
  createBalancedVoucher,
  ensurePartyLedger,
  getSystemLedgerMap,
  logAudit,
} from "@/lib/accounting";
import { fromPaise, toPaise } from "@/lib/money";
import { handleApiError } from "@/lib/api-response";

export async function GET(req: Request) {
  try {
    const { company } = await requireCompanyContext("VIEW");
    const { searchParams } = new URL(req.url);
    const kindParam = searchParams.get("kind");
    const kind: InvoiceKind | undefined =
      kindParam === "SALE" || kindParam === "PURCHASE" ? kindParam : undefined;

    const invoices = await prisma.invoice.findMany({
      where: {
        companyId: company.id,
        ...(kind ? { kind } : {}),
      },
      include: {
        party: { select: { id: true, name: true, gstin: true, stateCode: true, phone: true } },
        createdBy: { select: { id: true, name: true } },
        lines: true,
        payments: { orderBy: { date: "desc" } },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    });

    return NextResponse.json({ invoices });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { user, company } = await requireCompanyContext("BILLING");
    const body = (await req.json()) as {
      kind?: InvoiceKind;
      invoiceNo?: string;
      partyId?: string;
      date?: string;
      dueDate?: string;
      notes?: string;
      applyRoundOff?: boolean;
      initialPaymentAmount?: number;
      initialPaymentMode?: PaymentMode;
      initialPaymentRef?: string;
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

    const kind: InvoiceKind = body.kind === "PURCHASE" ? "PURCHASE" : "SALE";
    if (!body.partyId || !body.lines || body.lines.length === 0) {
      return NextResponse.json(
        { error: "Party and at least one line item are required." },
        { status: 400 }
      );
    }

    const invoiceDate = body.date ? new Date(body.date) : new Date();
    const dueDate = body.dueDate ? new Date(body.dueDate) : null;

    // Read-only lookups outside the interactive transaction to minimize Neon lock/round-trip time
    const [party, sys] = await Promise.all([
      prisma.party.findFirst({
        where: { id: body.partyId, companyId: company.id },
        include: { ledger: true },
      }),
      getSystemLedgerMap(prisma, company.id),
    ]);

    if (!party) {
      return NextResponse.json(
        { error: "Selected party was not found." },
        { status: 404 }
      );
    }

    const existingPartyLedgerId = party.ledger?.id ?? null;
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
    } = computeInvoiceTotals(body.lines!, isInterState, Boolean(body.applyRoundOff));

    const lineItemIds = Array.from(
      new Set(computedLines.map((l) => l.itemId).filter((id): id is string => Boolean(id)))
    );
    const catalogItems =
      lineItemIds.length > 0
        ? await prisma.item.findMany({
            where: { id: { in: lineItemIds }, companyId: company.id },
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

    const customInvoiceNo = body.invoiceNo?.trim();

    const created = await runTx(async (tx) => {
      const partyLedgerId =
        existingPartyLedgerId ?? (await ensurePartyLedger(tx, company.id, party)).id;
      let invoiceNo = customInvoiceNo;
      if (!invoiceNo) {
        // Increment invoice/purchase sequence atomically
        const seqCompany = await tx.company.update({
          where: { id: company.id },
          data:
            kind === "SALE"
              ? { nextInvoiceNo: { increment: 1 } }
              : { nextPurchaseNo: { increment: 1 } },
        });

        const seqNum =
          kind === "SALE" ? seqCompany.nextInvoiceNo - 1 : seqCompany.nextPurchaseNo - 1;
        const prefix = kind === "SALE" ? seqCompany.invoicePrefix : seqCompany.purchasePrefix;
        invoiceNo = `${prefix}-${String(seqNum).padStart(4, "0")}`;
      }
      const voucherLines = buildInvoiceVoucherLines({
        kind,
        invoiceNo,
        partyLedgerId,
        sys,
        subtotalPaise,
        cgstPaise,
        sgstPaise,
        igstPaise,
        roundOffPaise,
        roundedPaise,
      });

      const voucher = await createBalancedVoucher(tx, {
        companyId: company.id,
        voucherType: kind === "SALE" ? "SALES" : "PURCHASE",
        date: invoiceDate,
        narration: `${kind === "SALE" ? "Tax Invoice" : "Purchase Bill"} ${invoiceNo} - ${party.name}`,
        referenceNo: invoiceNo,
        createdById: user.id,
        lines: voucherLines,
      });

      // Adjust inventory for GOODS items
      for (const line of sanitizedLines) {
        if (!line.itemId || !goodsItemSet.has(line.itemId)) continue;
        await tx.item.update({
          where: { id: line.itemId },
          data: {
            stockQty:
              kind === "SALE"
                ? { decrement: line.quantity }
                : { increment: line.quantity },
          },
        });
      }

      const initPayPaise = Math.min(
        roundedPaise,
        Math.max(0, toPaise(body.initialPaymentAmount))
      );
      const status =
        initPayPaise >= roundedPaise ? "PAID" : initPayPaise > 0 ? "PARTIAL" : "UNPAID";

      const invoice = await tx.invoice.create({
        data: {
          companyId: company.id,
          invoiceNo,
          kind,
          partyId: party.id,
          voucherId: voucher.id,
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
          paidAmount: fromPaise(initPayPaise),
          status,
          notes: body.notes?.trim() || null,
          createdById: user.id,
          lines: { create: sanitizedLines },
        },
        include: {
          party: true,
          lines: true,
        },
      });

      if (initPayPaise > 0) {
        const mode: PaymentMode = body.initialPaymentMode ?? "BANK";
        const cashOrBankId =
          mode === "CASH" ? sys.get("CASH")! : sys.get("BANK")!;
        const payAmount = fromPaise(initPayPaise);

        const payVoucher = await createBalancedVoucher(tx, {
          companyId: company.id,
          voucherType: kind === "SALE" ? "RECEIPT" : "PAYMENT",
          date: invoiceDate,
          narration: `${kind === "SALE" ? "Receipt" : "Payment"} for ${invoiceNo} (${mode})`,
          referenceNo: body.initialPaymentRef || invoiceNo,
          createdById: user.id,
          lines:
            kind === "SALE"
              ? [
                  { ledgerId: cashOrBankId, debit: payAmount, credit: 0 },
                  { ledgerId: partyLedgerId, debit: 0, credit: payAmount },
                ]
              : [
                  { ledgerId: partyLedgerId, debit: payAmount, credit: 0 },
                  { ledgerId: cashOrBankId, debit: 0, credit: payAmount },
                ],
        });

        await tx.paymentAllocation.create({
          data: {
            companyId: company.id,
            invoiceId: invoice.id,
            voucherId: payVoucher.id,
            amount: payAmount,
            date: invoiceDate,
            mode,
            reference: body.initialPaymentRef?.trim() || null,
            createdById: user.id,
          },
        });
      }

      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "CREATE",
        entityType: "INVOICE",
        entityId: invoice.id,
        summary: `Created ${kind === "SALE" ? "Sales Invoice" : "Purchase Bill"} ${invoiceNo} for ${party.name} (₹${fromPaise(roundedPaise).toFixed(2)})`,
      });

      return invoice;
    });

    return NextResponse.json({ invoice: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
