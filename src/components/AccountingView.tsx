"use client";

import { useMemo, useState } from "react";
import { BookOpen, Layers, Plus, Scale, X } from "lucide-react";
import { formatINR, fromPaise, toPaise } from "@/lib/money";
import type { AccountGroup, LedgerBalance, Role, Voucher } from "@/components/types";

interface StatementPayload {
  ledger: {
    id: string;
    name: string;
    group: { name: string; nature: string };
  };
  openingBalance: number;
  openingType: "DR" | "CR";
  closingBalance: number;
  closingType: "DR" | "CR";
  entries: Array<{
    id: string;
    voucherNo: string;
    voucherType: string;
    date: string;
    narration: string | null;
    counterparts: string;
    createdBy: string;
    debit: number;
    credit: number;
    runningBalance: number;
    runningType: "DR" | "CR";
  }>;
}

export function AccountingView({
  mode,
  role,
  vouchers,
  groups,
  ledgers,
  statementLedgerId,
  onClearStatement,
  onSelectStatement,
  onRefresh,
}: {
  mode: "VOUCHERS" | "LEDGERS";
  role: Role;
  vouchers: Voucher[];
  groups: AccountGroup[];
  ledgers: LedgerBalance[];
  statementLedgerId: string | null;
  onClearStatement: () => void;
  onSelectStatement: (ledgerId: string) => void;
  onRefresh: () => Promise<void>;
}) {
  const canAccount = role === "OWNER" || role === "ACCOUNTANT";

  const [typeFilter, setTypeFilter] = useState("ALL");
  const [showVoucherModal, setShowVoucherModal] = useState(false);
  const [showLedgerModal, setShowLedgerModal] = useState(false);
  const [statement, setStatement] = useState<StatementPayload | null>(null);
  const [loadingStmt, setLoadingStmt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Manual Voucher form
  const [vType, setVType] = useState<"JOURNAL" | "CONTRA" | "EXPENSE" | "RECEIPT" | "PAYMENT">("JOURNAL");
  const [vDate, setVDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [vNarration, setVNarration] = useState("");
  const [vLines, setVLines] = useState<Array<{ ledgerId: string; debit: string; credit: string }>>([
    { ledgerId: "", debit: "", credit: "" },
    { ledgerId: "", debit: "", credit: "" },
  ]);

  // New Ledger form
  const [lName, setLName] = useState("");
  const [lGroupId, setLGroupId] = useState("");
  const [lOpening, setLOpening] = useState("0");
  const [lOpeningType, setLOpeningType] = useState<"DR" | "CR">("DR");

  const filteredVouchers = useMemo(() => {
    if (typeFilter === "ALL") return vouchers;
    return vouchers.filter((v) => v.voucherType === typeFilter);
  }, [vouchers, typeFilter]);

  const voucherTotals = useMemo(() => {
    const drPaise = vLines.reduce((s, l) => s + toPaise(l.debit), 0);
    const crPaise = vLines.reduce((s, l) => s + toPaise(l.credit), 0);
    return {
      dr: fromPaise(drPaise),
      cr: fromPaise(crPaise),
      balanced: drPaise > 0 && drPaise === crPaise,
    };
  }, [vLines]);

  async function loadStatement(ledgerId: string) {
    setLoadingStmt(true);
    onSelectStatement(ledgerId);
    try {
      const res = await fetch(`/api/ledgers/${ledgerId}/statement`);
      if (res.ok) {
        setStatement(await res.json());
      }
    } finally {
      setLoadingStmt(false);
    }
  }

  // Trigger load if parent passed statementLedgerId (e.g. from Parties "Khata" button)
  useMemo(() => {
    if (statementLedgerId && statement?.ledger.id !== statementLedgerId && !loadingStmt) {
      void loadStatement(statementLedgerId);
    }
  }, [statementLedgerId]);

  async function handlePostVoucher(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/vouchers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          voucherType: vType,
          date: vDate,
          narration: vNarration,
          lines: vLines.map((l) => ({
            ledgerId: l.ledgerId,
            debit: Number(l.debit) || 0,
            credit: Number(l.credit) || 0,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to post voucher");
      setShowVoucherModal(false);
      setVNarration("");
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to post voucher");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateLedger(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/ledgers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: lName,
          groupId: lGroupId || groups[0]?.id,
          openingBalance: Number(lOpening) || 0,
          openingType: lOpeningType,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create ledger");
      setShowLedgerModal(false);
      setLName("");
      setLOpening("0");
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create ledger");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {mode === "VOUCHERS" ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                <Scale className="w-5 h-5 text-indigo-600" />
                Day Book & Accounting Vouchers (Tally View)
              </h2>
              <p className="text-xs text-slate-500">
                Every invoice, payment, expense, and journal entry is recorded as a balanced Dr/Cr voucher.
              </p>
            </div>
            {canAccount && (
              <button
                onClick={() => {
                  setError(null);
                  setVLines([
                    { ledgerId: ledgers[0]?.ledgerId || "", debit: "", credit: "" },
                    { ledgerId: ledgers[1]?.ledgerId || "", debit: "", credit: "" },
                  ]);
                  setShowVoucherModal(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold"
              >
                <Plus className="w-4 h-4" />
                Post Journal / Expense / Contra
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5 bg-white p-3 rounded-xl border border-slate-200">
            {["ALL", "SALES", "PURCHASE", "RECEIPT", "PAYMENT", "EXPENSE", "JOURNAL", "CONTRA"].map(
              (t) => (
                <button
                  key={t}
                  onClick={() => setTypeFilter(t)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                    typeFilter === t
                      ? "bg-indigo-600 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {t}
                </button>
              )
            )}
          </div>

          <div className="space-y-3">
            {filteredVouchers.map((v) => (
              <div
                key={v.id}
                className={`bg-white rounded-xl border p-4 ${
                  v.status === "VOID" ? "border-slate-200 opacity-60" : "border-slate-200"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                      {v.voucherType}
                    </span>
                    <span className="font-bold text-sm text-slate-900">{v.voucherNo}</span>
                    {v.status === "VOID" && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-600">
                        VOID
                      </span>
                    )}
                    <span className="text-xs text-slate-500">
                      {new Date(v.date).toLocaleDateString("en-IN")}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">Posted by {v.createdBy.name}</div>
                </div>
                {v.narration && <p className="text-xs text-slate-600 mt-2 mb-2">{v.narration}</p>}
                <table className="w-full text-xs">
                  <tbody>
                    {v.lines.map((line) => (
                      <tr key={line.id} className="border-t border-slate-50">
                        <td className="py-1.5 font-medium text-slate-800">{line.ledger.name}</td>
                        <td className="py-1.5 text-right tabular-nums w-32 text-emerald-700">
                          {Number(line.debit) > 0 ? `Dr ${formatINR(line.debit)}` : ""}
                        </td>
                        <td className="py-1.5 text-right tabular-nums w-32 text-indigo-700">
                          {Number(line.credit) > 0 ? `Cr ${formatINR(line.credit)}` : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                <Layers className="w-5 h-5 text-indigo-600" />
                Chart of Accounts & Ledgers
              </h2>
              <p className="text-xs text-slate-500">
                Click any ledger to inspect its chronological Debit/Credit running statement.
              </p>
            </div>
            {canAccount && (
              <button
                onClick={() => {
                  setError(null);
                  setLGroupId(groups[0]?.id || "");
                  setShowLedgerModal(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold"
              >
                <Plus className="w-4 h-4" />
                New Ledger
              </button>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="text-left py-3 px-4">Ledger Name</th>
                  <th className="text-left py-3 px-4">Account Group</th>
                  <th className="text-left py-3 px-4">Nature</th>
                  <th className="text-right py-3 px-4">Period Dr</th>
                  <th className="text-right py-3 px-4">Period Cr</th>
                  <th className="text-right py-3 px-4">Closing Balance</th>
                  <th className="text-right py-3 px-4">Statement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ledgers.map((l) => (
                  <tr key={l.ledgerId} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{l.ledgerName}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">{l.groupName}</td>
                    <td className="py-2.5 px-4">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                        {l.nature}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-xs text-slate-600">
                      {formatINR(l.periodDebit)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-xs text-slate-600">
                      {formatINR(l.periodCredit)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-semibold tabular-nums">
                      {l.closingDr > 0
                        ? `${formatINR(l.closingDr)} Dr`
                        : l.closingCr > 0
                          ? `${formatINR(l.closingCr)} Cr`
                          : formatINR(0)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        onClick={() => void loadStatement(l.ledgerId)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        Statement
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Manual Voucher Modal */}
      {showVoucherModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-2xl p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Post Double-Entry Voucher</h3>
              <button onClick={() => setShowVoucherModal(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handlePostVoucher} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Voucher Type</label>
                  <select
                    value={vType}
                    onChange={(e) =>
                      setVType(
                        e.target.value as "JOURNAL" | "CONTRA" | "EXPENSE" | "RECEIPT" | "PAYMENT"
                      )
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="JOURNAL">Journal (F7)</option>
                    <option value="CONTRA">Contra — Cash/Bank Transfer (F4)</option>
                    <option value="EXPENSE">Expense Voucher</option>
                    <option value="PAYMENT">Payment (F5)</option>
                    <option value="RECEIPT">Receipt (F6)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Date</label>
                  <input
                    type="date"
                    value={vDate}
                    onChange={(e) => setVDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="text-left p-2">Ledger</th>
                      <th className="text-right p-2 w-28">Debit (₹)</th>
                      <th className="text-right p-2 w-28">Credit (₹)</th>
                      <th className="w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vLines.map((line, idx) => (
                      <tr key={idx}>
                        <td className="p-2">
                          <select
                            required
                            value={line.ledgerId}
                            onChange={(e) =>
                              setVLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx ? { ...l, ledgerId: e.target.value } : l
                                )
                              )
                            }
                            className="w-full px-2 py-1.5 border border-slate-300 rounded-md"
                          >
                            <option value="">Select Ledger...</option>
                            {ledgers.map((ld) => (
                              <option key={ld.ledgerId} value={ld.ledgerId}>
                                {ld.ledgerName} ({ld.groupName})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={line.debit}
                            onChange={(e) =>
                              setVLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx ? { ...l, debit: e.target.value, credit: "" } : l
                                )
                              )
                            }
                            className="w-full px-2 py-1.5 border border-slate-300 rounded-md text-right"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={line.credit}
                            onChange={(e) =>
                              setVLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx ? { ...l, credit: e.target.value, debit: "" } : l
                                )
                              )
                            }
                            className="w-full px-2 py-1.5 border border-slate-300 rounded-md text-right"
                          />
                        </td>
                        <td className="p-2 text-center">
                          {vLines.length > 2 && (
                            <button
                              type="button"
                              onClick={() => setVLines((prev) => prev.filter((_, i) => i !== idx))}
                              className="text-rose-500"
                            >
                              ×
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="p-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      setVLines((prev) => [...prev, { ledgerId: "", debit: "", credit: "" }])
                    }
                    className="font-semibold text-indigo-600"
                  >
                    + Add Line
                  </button>
                  <div className="flex items-center gap-4 font-semibold tabular-nums">
                    <span>Dr: {formatINR(voucherTotals.dr)}</span>
                    <span>Cr: {formatINR(voucherTotals.cr)}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] ${
                        voucherTotals.balanced
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {voucherTotals.balanced ? "Balanced" : "Unbalanced"}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Narration</label>
                <input
                  type="text"
                  value={vNarration}
                  onChange={(e) => setVNarration(e.target.value)}
                  placeholder="Being office rent / cash deposit / adjustment entry..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              {error && <div className="text-xs text-rose-600">{error}</div>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowVoucherModal(false)}
                  className="px-4 py-2 text-sm border rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || !voucherTotals.balanced}
                  className="px-4 py-2 text-sm bg-indigo-600 text-white rounded-lg font-semibold disabled:opacity-50"
                >
                  {busy ? "Posting..." : "Post Voucher"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Ledger Modal */}
      {showLedgerModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Create Ledger Account</h3>
              <button onClick={() => setShowLedgerModal(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateLedger} className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Ledger Name</label>
                <input
                  type="text"
                  required
                  value={lName}
                  onChange={(e) => setLName(e.target.value)}
                  placeholder="e.g. ICICI Bank Current A/c"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Under Group</label>
                <select
                  value={lGroupId}
                  onChange={(e) => setLGroupId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.nature})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Opening Balance (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={lOpening}
                    onChange={(e) => setLOpening(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Dr / Cr</label>
                  <select
                    value={lOpeningType}
                    onChange={(e) => setLOpeningType(e.target.value as "DR" | "CR")}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="DR">Debit (Dr)</option>
                    <option value="CR">Credit (Cr)</option>
                  </select>
                </div>
              </div>
              {error && <div className="text-xs text-rose-600">{error}</div>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowLedgerModal(false)}
                  className="px-4 py-2 text-sm border rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm bg-indigo-600 text-white rounded-lg font-semibold"
                >
                  Save Ledger
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Ledger Statement Modal */}
      {(statement || loadingStmt) && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-4xl max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {statement ? `Ledger Statement: ${statement.ledger.name}` : "Loading statement..."}
                </h3>
                {statement && (
                  <p className="text-xs text-slate-500">
                    Group: {statement.ledger.group.name} | Closing Balance:{" "}
                    <strong>
                      {formatINR(statement.closingBalance)} {statement.closingType}
                    </strong>
                  </p>
                )}
              </div>
              <button
                onClick={() => {
                  setStatement(null);
                  onClearStatement();
                }}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {statement && (
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                  <tr>
                    <th className="text-left p-2.5">Date</th>
                    <th className="text-left p-2.5">Voucher</th>
                    <th className="text-left p-2.5">Particulars</th>
                    <th className="text-right p-2.5">Debit</th>
                    <th className="text-right p-2.5">Credit</th>
                    <th className="text-right p-2.5">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr className="bg-slate-50/70 font-medium">
                    <td className="p-2.5" colSpan={5}>
                      Opening Balance
                    </td>
                    <td className="p-2.5 text-right tabular-nums">
                      {formatINR(statement.openingBalance)} {statement.openingType}
                    </td>
                  </tr>
                  {statement.entries.map((entry) => (
                    <tr key={entry.id}>
                      <td className="p-2.5 whitespace-nowrap">
                        {new Date(entry.date).toLocaleDateString("en-IN")}
                      </td>
                      <td className="p-2.5 whitespace-nowrap font-medium">
                        {entry.voucherNo}{" "}
                        <span className="text-[10px] text-slate-400">({entry.voucherType})</span>
                      </td>
                      <td className="p-2.5">
                        <div className="font-medium text-slate-800">{entry.counterparts}</div>
                        {entry.narration && (
                          <div className="text-[11px] text-slate-500">{entry.narration}</div>
                        )}
                      </td>
                      <td className="p-2.5 text-right tabular-nums text-emerald-700">
                        {entry.debit > 0 ? formatINR(entry.debit) : "—"}
                      </td>
                      <td className="p-2.5 text-right tabular-nums text-indigo-700">
                        {entry.credit > 0 ? formatINR(entry.credit) : "—"}
                      </td>
                      <td className="p-2.5 text-right font-semibold tabular-nums">
                        {formatINR(entry.runningBalance)} {entry.runningType}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
