import { NextResponse } from "next/server";
import type { InvoiceKind, PaymentMode } from "@prisma/client";
import { prisma, runTx } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import {
  createBalancedVoucher,
  getSystemLedgerMap,
  logAudit,
  type VoucherLineInput,
} from "@/lib/accounting";
import { calculateInvoiceLine, fromPaise, toPaise } from "@/lib/money";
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

    if (!party || !party.ledger) {
      return NextResponse.json(
        { error: "Party or linked accounting ledger not found." },
        { status: 404 }
      );
    }

    const partyLedgerId = party.ledger.id;
    const isInterState = party.stateCode !== company.stateCode;
    const computedLines = body.lines!
      .filter((l) => l.itemName?.trim() && Number(l.quantity) > 0)
      .map((l) => calculateInvoiceLine(l, isInterState));

    if (computedLines.length === 0) {
      return NextResponse.json(
        { error: "At least one valid line item with quantity > 0 is required." },
        { status: 400 }
      );
    }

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
    const goodsItemSet = new Set(
      catalogItems.filter((i) => i.itemType === "GOODS").map((i) => i.id)
    );

    const created = await runTx(async (tx) => {
      let subtotalPaise = 0;
      let discountPaise = 0;
      let cgstPaise = 0;
      let sgstPaise = 0;
      let igstPaise = 0;
      let rawTotalPaise = 0;

      for (const line of computedLines) {
        const gross = Math.round(line.quantity * toPaise(line.rate));
        const disc = gross - toPaise(line.taxableAmount);
        subtotalPaise += toPaise(line.taxableAmount);
        discountPaise += Math.max(0, disc);
        cgstPaise += toPaise(line.cgstAmount);
        sgstPaise += toPaise(line.sgstAmount);
        igstPaise += toPaise(line.igstAmount);
        rawTotalPaise += toPaise(line.lineTotal);
      }

      const roundedPaise = body.applyRoundOff
        ? Math.round(rawTotalPaise / 100) * 100
        : rawTotalPaise;
      const roundOffPaise = roundedPaise - rawTotalPaise;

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
      const invoiceNo = `${prefix}-${String(seqNum).padStart(4, "0")}`;
      const voucherLines: VoucherLineInput[] = [];

      if (kind === "SALE") {
        voucherLines.push({
          ledgerId: partyLedgerId,
          debit: fromPaise(roundedPaise),
          credit: 0,
          description: `Invoice ${invoiceNo}`,
        });
        voucherLines.push({
          ledgerId: sys.get("SALES")!,
          debit: 0,
          credit: fromPaise(subtotalPaise),
          description: `Sales - ${invoiceNo}`,
        });
        if (cgstPaise > 0) {
          voucherLines.push({
            ledgerId: sys.get("CGST_OUT")!,
            debit: 0,
            credit: fromPaise(cgstPaise),
          });
        }
        if (sgstPaise > 0) {
          voucherLines.push({
            ledgerId: sys.get("SGST_OUT")!,
            debit: 0,
            credit: fromPaise(sgstPaise),
          });
        }
        if (igstPaise > 0) {
          voucherLines.push({
            ledgerId: sys.get("IGST_OUT")!,
            debit: 0,
            credit: fromPaise(igstPaise),
          });
        }
        if (roundOffPaise > 0) {
          voucherLines.push({
            ledgerId: sys.get("ROUND_OFF")!,
            debit: 0,
            credit: fromPaise(roundOffPaise),
          });
        } else if (roundOffPaise < 0) {
          voucherLines.push({
            ledgerId: sys.get("ROUND_OFF")!,
            debit: fromPaise(-roundOffPaise),
            credit: 0,
          });
        }
      } else {
        voucherLines.push({
          ledgerId: sys.get("PURCHASE")!,
          debit: fromPaise(subtotalPaise),
          credit: 0,
          description: `Purchase - ${invoiceNo}`,
        });
        if (cgstPaise > 0) {
          voucherLines.push({
            ledgerId: sys.get("CGST_IN")!,
            debit: fromPaise(cgstPaise),
            credit: 0,
          });
        }
        if (sgstPaise > 0) {
          voucherLines.push({
            ledgerId: sys.get("SGST_IN")!,
            debit: fromPaise(sgstPaise),
            credit: 0,
          });
        }
        if (igstPaise > 0) {
          voucherLines.push({
            ledgerId: sys.get("IGST_IN")!,
            debit: fromPaise(igstPaise),
            credit: 0,
          });
        }
        if (roundOffPaise > 0) {
          voucherLines.push({
            ledgerId: sys.get("ROUND_OFF")!,
            debit: fromPaise(roundOffPaise),
            credit: 0,
          });
        } else if (roundOffPaise < 0) {
          voucherLines.push({
            ledgerId: sys.get("ROUND_OFF")!,
            debit: 0,
            credit: fromPaise(-roundOffPaise),
          });
        }
        voucherLines.push({
          ledgerId: partyLedgerId,
          debit: 0,
          credit: fromPaise(roundedPaise),
          description: `Bill ${invoiceNo}`,
        });
      }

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
      for (const line of computedLines) {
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
          lines: { create: computedLines },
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
