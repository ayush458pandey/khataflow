"use client";

import { useState } from "react";
import { CheckCircle2, FileSpreadsheet, Lock } from "lucide-react";
import { formatINR } from "@/lib/money";
import type { ReportsPayload } from "@/components/types";

export function ReportsView({ reports }: { reports: ReportsPayload | null }) {
  const [tab, setTab] = useState<"TB" | "PL" | "BS" | "GST">("TB");

  if (!reports) {
    return <div className="p-8 text-center text-slate-500 text-sm">Loading financial reports...</div>;
  }

  if (reports.restrictedFinancials) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
        <Lock className="w-8 h-8 text-amber-500 mx-auto" />
        <h3 className="text-lg font-bold text-slate-900">Financial Statements Restricted</h3>
        <p className="text-sm text-slate-500 max-w-md mx-auto">
          Your role is <strong>BILLING_STAFF</strong>. Trial Balance, Profit & Loss, Balance Sheet,
          and GST returns are restricted to Owner, Accountant, and Viewer roles.
        </p>
      </div>
    );
  }

  const { trialBalance, profitAndLoss, balanceSheet, gstSummary } = reports;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
            Tally Financial Statements & GST Reports
          </h2>
          <p className="text-xs text-slate-500">
            Real-time Trial Balance, Profit & Loss, Balance Sheet, and GSTR-3B tax summary.
          </p>
        </div>

        <div className="flex gap-1.5 bg-white p-1.5 rounded-xl border border-slate-200">
          {[
            { id: "TB", label: "Trial Balance" },
            { id: "PL", label: "Profit & Loss" },
            { id: "BS", label: "Balance Sheet" },
            { id: "GST", label: "GST Summary" },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id as "TB" | "PL" | "BS" | "GST")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                tab === item.id
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {tab === "TB" && trialBalance && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <span className="text-sm font-bold text-slate-900">Trial Balance</span>
            <span
              className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full ${
                trialBalance.isBalanced
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-rose-100 text-rose-800"
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {trialBalance.isBalanced ? "Books Tallied (Dr = Cr)" : "Out of Balance"}
            </span>
          </div>
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="text-left py-2.5 px-4">Ledger</th>
                <th className="text-left py-2.5 px-4">Group</th>
                <th className="text-right py-2.5 px-4">Debit Balance</th>
                <th className="text-right py-2.5 px-4">Credit Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {trialBalance.rows.map((r) => (
                <tr key={r.ledgerId}>
                  <td className="py-2.5 px-4 font-medium">{r.ledgerName}</td>
                  <td className="py-2.5 px-4 text-xs text-slate-500">{r.groupName}</td>
                  <td className="py-2.5 px-4 text-right tabular-nums">
                    {r.closingDr > 0 ? formatINR(r.closingDr) : "—"}
                  </td>
                  <td className="py-2.5 px-4 text-right tabular-nums">
                    {r.closingCr > 0 ? formatINR(r.closingCr) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-slate-900 text-white font-bold">
              <tr>
                <td className="py-3 px-4" colSpan={2}>
                  Grand Total
                </td>
                <td className="py-3 px-4 text-right tabular-nums">
                  {formatINR(trialBalance.totalDebit)}
                </td>
                <td className="py-3 px-4 text-right tabular-nums">
                  {formatINR(trialBalance.totalCredit)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {tab === "PL" && profitAndLoss && (
        <div className="grid md:grid-cols-2 gap-5">
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3 bg-rose-50 border-b border-rose-100 font-bold text-sm text-rose-900">
              Expenses & Purchases
            </div>
            <div className="divide-y divide-slate-100">
              {profitAndLoss.expenses.map((e) => (
                <div key={e.ledgerId} className="flex justify-between px-5 py-3 text-sm">
                  <span>
                    {e.name} <span className="text-xs text-slate-400">({e.groupName})</span>
                  </span>
                  <span className="font-medium tabular-nums">{formatINR(e.amount)}</span>
                </div>
              ))}
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-between font-bold text-sm">
              <span>Total Expenses</span>
              <span className="tabular-nums">{formatINR(profitAndLoss.totalExpenses)}</span>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col justify-between">
            <div>
              <div className="px-5 py-3 bg-emerald-50 border-b border-emerald-100 font-bold text-sm text-emerald-900">
                Income & Sales
              </div>
              <div className="divide-y divide-slate-100">
                {profitAndLoss.income.map((i) => (
                  <div key={i.ledgerId} className="flex justify-between px-5 py-3 text-sm">
                    <span>
                      {i.name} <span className="text-xs text-slate-400">({i.groupName})</span>
                    </span>
                    <span className="font-medium tabular-nums">{formatINR(i.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-between font-bold text-sm">
                <span>Total Income</span>
                <span className="tabular-nums">{formatINR(profitAndLoss.totalIncome)}</span>
              </div>
              <div
                className={`px-5 py-4 flex justify-between font-bold text-base ${
                  profitAndLoss.netProfit >= 0
                    ? "bg-emerald-700 text-white"
                    : "bg-rose-700 text-white"
                }`}
              >
                <span>{profitAndLoss.netProfit >= 0 ? "Net Profit" : "Net Loss"}</span>
                <span className="tabular-nums">{formatINR(Math.abs(profitAndLoss.netProfit))}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "BS" && balanceSheet && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full ${
                balanceSheet.isBalanced
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-rose-100 text-rose-800"
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {balanceSheet.isBalanced
                ? "Assets = Liabilities + Equity (Tallied)"
                : "Balance Sheet Mismatch"}
            </span>
          </div>
          <div className="grid md:grid-cols-2 gap-5">
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col justify-between">
              <div>
                <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 font-bold text-sm">
                  Liabilities & Capital (Equity)
                </div>
                <div className="divide-y divide-slate-100">
                  {balanceSheet.liabilitiesAndEquity.map((l) => (
                    <div key={l.ledgerId} className="flex justify-between px-5 py-3 text-sm">
                      <span>
                        {l.name} <span className="text-xs text-slate-400">({l.groupName})</span>
                      </span>
                      <span className="font-medium tabular-nums">{formatINR(l.amount)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between px-5 py-3 text-sm bg-emerald-50/60 font-semibold">
                    <span>Current Period Net Profit / (Loss)</span>
                    <span className="tabular-nums">
                      {formatINR(balanceSheet.currentPeriodNetProfit)}
                    </span>
                  </div>
                </div>
              </div>
              <div className="px-5 py-3 bg-slate-900 text-white flex justify-between font-bold text-sm">
                <span>Total Liabilities & Equity</span>
                <span className="tabular-nums">
                  {formatINR(balanceSheet.totalLiabilitiesAndEquity)}
                </span>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col justify-between">
              <div>
                <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 font-bold text-sm">
                  Assets
                </div>
                <div className="divide-y divide-slate-100">
                  {balanceSheet.assets.map((a) => (
                    <div key={a.ledgerId} className="flex justify-between px-5 py-3 text-sm">
                      <span>
                        {a.name} <span className="text-xs text-slate-400">({a.groupName})</span>
                      </span>
                      <span className="font-medium tabular-nums">{formatINR(a.amount)}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="px-5 py-3 bg-slate-900 text-white flex justify-between font-bold text-sm">
                <span>Total Assets</span>
                <span className="tabular-nums">{formatINR(balanceSheet.totalAssets)}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "GST" && gstSummary && (
        <div className="grid md:grid-cols-3 gap-5">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
            <div className="text-xs font-bold uppercase text-slate-400">Output GST (Sales)</div>
            <div className="flex justify-between text-sm">
              <span>CGST Output</span>
              <span className="tabular-nums">{formatINR(gstSummary.output.cgst)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span>SGST Output</span>
              <span className="tabular-nums">{formatINR(gstSummary.output.sgst)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span>IGST Output</span>
              <span className="tabular-nums">{formatINR(gstSummary.output.igst)}</span>
            </div>
            <div className="flex justify-between font-bold text-base border-t border-slate-200 pt-2">
              <span>Total Output Tax</span>
              <span className="tabular-nums">{formatINR(gstSummary.output.total)}</span>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
            <div className="text-xs font-bold uppercase text-slate-400">
              Input Tax Credit (Purchases)
            </div>
            <div className="flex justify-between text-sm">
              <span>CGST Input</span>
              <span className="tabular-nums">{formatINR(gstSummary.input.cgst)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span>SGST Input</span>
              <span className="tabular-nums">{formatINR(gstSummary.input.sgst)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span>IGST Input</span>
              <span className="tabular-nums">{formatINR(gstSummary.input.igst)}</span>
            </div>
            <div className="flex justify-between font-bold text-base border-t border-slate-200 pt-2">
              <span>Total ITC Available</span>
              <span className="tabular-nums">{formatINR(gstSummary.input.total)}</span>
            </div>
          </div>

          <div className="bg-slate-900 text-white rounded-xl p-5 flex flex-col justify-between">
            <div>
              <div className="text-xs font-bold uppercase text-slate-400">Net GST Liability</div>
              <div className="text-3xl font-bold mt-2 tabular-nums">
                {formatINR(Math.abs(gstSummary.netPayable))}
              </div>
              <p className="text-xs text-slate-300 mt-2">
                {gstSummary.netPayable >= 0
                  ? "Net GST Payable after claiming available Input Tax Credit."
                  : "Net Excess Input Tax Credit carried forward."}
              </p>
            </div>
            <div className="text-[11px] text-emerald-400 font-medium pt-4">
              Computed directly from posted CGST / SGST / IGST ledgers
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
