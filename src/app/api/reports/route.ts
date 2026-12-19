import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { computeLedgerBalances } from "@/lib/accounting";
import { fromPaise, toPaise } from "@/lib/money";
import { handleApiError } from "@/lib/api-response";

export async function GET(req: Request) {
  try {
    const { company, role } = await requireCompanyContext("VIEW");
    const { searchParams } = new URL(req.url);
    const fromStr = searchParams.get("from");
    const toStr = searchParams.get("to");

    const fromDate = fromStr ? new Date(fromStr) : undefined;
    const toDate = toStr ? new Date(`${toStr}T23:59:59.999Z`) : undefined;

    const [balances, lowStockItems, recentLogs, openInvoices] = await Promise.all([
      computeLedgerBalances(company.id, { fromDate, toDate }),
      prisma.item.findMany({
        where: { companyId: company.id, itemType: "GOODS" },
        orderBy: { stockQty: "asc" },
      }),
      prisma.auditLog.findMany({
        where: { companyId: company.id },
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
      prisma.invoice.findMany({
        where: {
          companyId: company.id,
          status: { in: ["UNPAID", "PARTIAL"] },
        },
        select: {
          id: true,
          invoiceNo: true,
          kind: true,
          grandTotal: true,
          paidAmount: true,
          party: { select: { name: true } },
        },
      }),
    ]);

    const cashBankPaise = balances
      .filter((b) => b.groupName === "Cash-in-Hand" || b.groupName === "Bank Accounts")
      .reduce((acc, b) => acc + toPaise(b.closingSigned), 0);

    const receivablesPaise = balances
      .filter((b) => b.groupName === "Sundry Debtors" && b.closingSigned > 0)
      .reduce((acc, b) => acc + toPaise(b.closingSigned), 0);

    const payablesPaise = balances
      .filter((b) => b.groupName === "Sundry Creditors" && b.closingSigned < 0)
      .reduce((acc, b) => acc + toPaise(-b.closingSigned), 0);

    const totalSalesPaise = balances
      .filter((b) => b.code === "SALES")
      .reduce((acc, b) => acc + toPaise(-b.closingSigned), 0);

    const totalPurchasesPaise = balances
      .filter((b) => b.code === "PURCHASE")
      .reduce((acc, b) => acc + toPaise(b.closingSigned), 0);

    const lowStock = lowStockItems
      .filter((i) => Number(i.stockQty) <= Number(i.lowStockAt))
      .map((i) => ({
        id: i.id,
        name: i.name,
        stockQty: Number(i.stockQty),
        lowStockAt: Number(i.lowStockAt),
        unit: i.unit,
      }));

    // Billing staff only sees operational KPIs, not full P&L / Balance Sheet
    const canViewFinancials = role !== "BILLING_STAFF";
    if (!canViewFinancials) {
      return NextResponse.json({
        restrictedFinancials: true,
        kpis: {
          cashAndBank: fromPaise(cashBankPaise),
          receivables: fromPaise(receivablesPaise),
          payables: fromPaise(payablesPaise),
          totalSales: fromPaise(totalSalesPaise),
          totalPurchases: fromPaise(totalPurchasesPaise),
        },
        lowStock,
        recentLogs,
        openInvoices,
      });
    }

    // Trial Balance
    const trialBalanceRows = balances.filter(
      (b) => b.closingDr > 0 || b.closingCr > 0 || b.periodDebit > 0 || b.periodCredit > 0
    );
    const totalTrialDrPaise = trialBalanceRows.reduce((s, r) => s + toPaise(r.closingDr), 0);
    const totalTrialCrPaise = trialBalanceRows.reduce((s, r) => s + toPaise(r.closingCr), 0);

    // Profit & Loss
    const incomeItems = balances
      .filter((b) => b.nature === "INCOME" && b.closingSigned !== 0)
      .map((b) => ({
        ledgerId: b.ledgerId,
        name: b.ledgerName,
        groupName: b.groupName,
        amount: fromPaise(-toPaise(b.closingSigned)),
      }));
    const expenseItems = balances
      .filter((b) => b.nature === "EXPENSE" && b.closingSigned !== 0)
      .map((b) => ({
        ledgerId: b.ledgerId,
        name: b.ledgerName,
        groupName: b.groupName,
        amount: b.closingSigned,
      }));

    const totalIncomePaise = incomeItems.reduce((s, i) => s + toPaise(i.amount), 0);
    const totalExpensePaise = expenseItems.reduce((s, e) => s + toPaise(e.amount), 0);
    const netProfitPaise = totalIncomePaise - totalExpensePaise;

    // Balance Sheet
    const assetItems = balances
      .filter((b) => b.nature === "ASSET" && b.closingSigned !== 0)
      .map((b) => ({
        ledgerId: b.ledgerId,
        name: b.ledgerName,
        groupName: b.groupName,
        amount: b.closingSigned,
      }));

    const liabilityItems = balances
      .filter((b) => (b.nature === "LIABILITY" || b.nature === "EQUITY") && b.closingSigned !== 0)
      .map((b) => ({
        ledgerId: b.ledgerId,
        name: b.ledgerName,
        groupName: b.groupName,
        amount: fromPaise(-toPaise(b.closingSigned)),
      }));

    const totalAssetsPaise = assetItems.reduce((s, a) => s + toPaise(a.amount), 0);
    const totalLiabilitiesEquityPaise =
      liabilityItems.reduce((s, l) => s + toPaise(l.amount), 0) + netProfitPaise;

    // GST Summary
    const getCodeSigned = (code: string) =>
      toPaise(balances.find((b) => b.code === code)?.closingSigned ?? 0);
    const outCgst = fromPaise(-getCodeSigned("CGST_OUT"));
    const outSgst = fromPaise(-getCodeSigned("SGST_OUT"));
    const outIgst = fromPaise(-getCodeSigned("IGST_OUT"));
    const inCgst = fromPaise(getCodeSigned("CGST_IN"));
    const inSgst = fromPaise(getCodeSigned("SGST_IN"));
    const inIgst = fromPaise(getCodeSigned("IGST_IN"));

    const totalOutputGstPaise = toPaise(outCgst) + toPaise(outSgst) + toPaise(outIgst);
    const totalInputGstPaise = toPaise(inCgst) + toPaise(inSgst) + toPaise(inIgst);

    return NextResponse.json({
      restrictedFinancials: false,
      kpis: {
        cashAndBank: fromPaise(cashBankPaise),
        receivables: fromPaise(receivablesPaise),
        payables: fromPaise(payablesPaise),
        totalSales: fromPaise(totalSalesPaise),
        totalPurchases: fromPaise(totalPurchasesPaise),
        netProfit: fromPaise(netProfitPaise),
      },
      lowStock,
      recentLogs,
      openInvoices,
      trialBalance: {
        rows: trialBalanceRows,
        totalDebit: fromPaise(totalTrialDrPaise),
        totalCredit: fromPaise(totalTrialCrPaise),
        isBalanced: totalTrialDrPaise === totalTrialCrPaise,
      },
      profitAndLoss: {
        income: incomeItems,
        expenses: expenseItems,
        totalIncome: fromPaise(totalIncomePaise),
        totalExpenses: fromPaise(totalExpensePaise),
        netProfit: fromPaise(netProfitPaise),
      },
      balanceSheet: {
        assets: assetItems,
        liabilitiesAndEquity: liabilityItems,
        currentPeriodNetProfit: fromPaise(netProfitPaise),
        totalAssets: fromPaise(totalAssetsPaise),
        totalLiabilitiesAndEquity: fromPaise(totalLiabilitiesEquityPaise),
        isBalanced: totalAssetsPaise === totalLiabilitiesEquityPaise,
      },
      gstSummary: {
        output: { cgst: outCgst, sgst: outSgst, igst: outIgst, total: fromPaise(totalOutputGstPaise) },
        input: { cgst: inCgst, sgst: inSgst, igst: inIgst, total: fromPaise(totalInputGstPaise) },
        netPayable: fromPaise(totalOutputGstPaise - totalInputGstPaise),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
