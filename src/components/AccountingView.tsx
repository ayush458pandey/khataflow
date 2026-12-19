"use client";

import { useEffect, useMemo, useState } from "react";
import { BookOpen, Layers, Pencil, Plus, Scale, Trash2, X } from "lucide-react";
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
  onOpenQuickBilling,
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
  onOpenQuickBilling?: (kind: "SALE" | "PURCHASE") => void;
  onRefresh: () => Promise<void>;
}) {
  const canAccount = role === "OWNER" || role === "ACCOUNTANT";
  const canVoid = role === "OWNER" || role === "ACCOUNTANT";
  const canBill = role !== "VIEWER";

  const [typeFilter, setTypeFilter] = useState("ALL");
  const [showVoucherModal, setShowVoucherModal] = useState(false);
  const [editingVoucherId, setEditingVoucherId] = useState<string | null>(null);
  const [showLedgerModal, setShowLedgerModal] = useState(false);
  const [editingLedger, setEditingLedger] = useState<LedgerBalance | null>(null);
  const [statement, setStatement] = useState<StatementPayload | null>(null);
  const loadingStmt = Boolean(statementLedgerId && statement?.ledger.id !== statementLedgerId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Manual Voucher form
  const [vType, setVType] = useState<
    "JOURNAL" | "CONTRA" | "EXPENSE" | "RECEIPT" | "PAYMENT" | "SALES" | "PURCHASE"
  >("JOURNAL");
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

  function openStatement(ledgerId: string) {
    onSelectStatement(ledgerId);
  }

  useEffect(() => {
    if (!statementLedgerId) return;
    let cancelled = false;
    async function fetchStatement() {
      const res = await fetch(`/api/ledgers/${statementLedgerId}/statement`);
      if (!cancelled && res.ok) {
        const payload = (await res.json()) as StatementPayload;
        setStatement(payload);
      }
    }
    void fetchStatement();
    return () => {
      cancelled = true;
    };
  }, [statementLedgerId]);

  function openNewVoucher() {
    setEditingVoucherId(null);
    setVType("JOURNAL");
    setVDate(new Date().toISOString().slice(0, 10));
    setVNarration("");
    setError(null);
    setVLines([
      { ledgerId: ledgers[0]?.ledgerId || "", debit: "", credit: "" },
      { ledgerId: ledgers[1]?.ledgerId || "", debit: "", credit: "" },
    ]);
    setShowVoucherModal(true);
  }

  function openEditVoucher(v: Voucher) {
    setEditingVoucherId(v.id);
    setVType(
      (["JOURNAL", "CONTRA", "EXPENSE", "RECEIPT", "PAYMENT", "SALES", "PURCHASE"].includes(
        v.voucherType
      )
        ? v.voucherType
        : "JOURNAL") as
        | "JOURNAL"
        | "CONTRA"
        | "EXPENSE"
        | "RECEIPT"
        | "PAYMENT"
        | "SALES"
        | "PURCHASE"
    );
    setVDate(new Date(v.date).toISOString().slice(0, 10));
    setVNarration(v.narration || "");
    setError(null);
    setVLines(
      v.lines.map((l) => ({
        ledgerId: l.ledger.id,
        debit: Number(l.debit) > 0 ? String(l.debit) : "",
        credit: Number(l.credit) > 0 ? String(l.credit) : "",
      }))
    );
    setShowVoucherModal(true);
  }

  async function handleSaveVoucher(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const url = editingVoucherId ? `/api/vouchers/${editingVoucherId}` : "/api/vouchers";
      const res = await fetch(url, {
        method: editingVoucherId ? "PATCH" : "POST",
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
      if (!res.ok) throw new Error(data.error || "Failed to save voucher");
      setShowVoucherModal(false);
      setEditingVoucherId(null);
      setVNarration("");
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save voucher");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteVoucher(v: Voucher) {
    const msg =
      v.status === "VOID"
        ? `Permanently delete voided voucher ${v.voucherNo}?`
        : `Void voucher ${v.voucherNo}?`;
    if (!confirm(msg)) return;
    setActionError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/vouchers/${v.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to void/delete voucher");
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not void/delete voucher");
    } finally {
      setBusy(false);
    }
  }

  function openNewLedger() {
    setEditingLedger(null);
    setLName("");
    setLGroupId(groups[0]?.id || "");
    setLOpening("0");
    setLOpeningType("DR");
    setError(null);
    setShowLedgerModal(true);
  }

  function openEditLedger(l: LedgerBalance) {
    setEditingLedger(l);
    setLName(l.ledgerName);
    setLGroupId(l.groupId);
    setLOpening(String(l.openingBalance ?? 0));
    setLOpeningType(l.openingType ?? "DR");
    setError(null);
    setShowLedgerModal(true);
  }

  async function handleSaveLedger(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/ledgers", {
        method: editingLedger ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingLedger ? { id: editingLedger.ledgerId } : {}),
          name: lName,
          groupId: lGroupId || groups[0]?.id,
          openingBalance: Number(lOpening) || 0,
          openingType: lOpeningType,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save ledger");
      setShowLedgerModal(false);
      setEditingLedger(null);
      setLName("");
      setLOpening("0");
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save ledger");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteLedger(l: LedgerBalance) {
    if (!confirm(`Delete ledger "${l.ledgerName}"?`)) return;
    setActionError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/ledgers?id=${encodeURIComponent(l.ledgerId)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete ledger");
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not delete ledger");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {actionError && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between">
          <span>{actionError}</span>
          <button onClick={() => setActionError(null)} className="font-bold px-2">
            ×
          </button>
        </div>
      )}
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
            <div className="flex flex-wrap gap-2">
              {canBill && onOpenQuickBilling && (
                <>
                  <button
                    onClick={() => onOpenQuickBilling("SALE")}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    <Plus className="w-4 h-4" />
                    Sales Voucher
                  </button>
                  <button
                    onClick={() => onOpenQuickBilling("PURCHASE")}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                  >
                    <Plus className="w-4 h-4" />
                    Purchase Voucher
                  </button>
                </>
              )}
              {canAccount && (
                <button
                  onClick={openNewVoucher}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                >
                  <Plus className="w-4 h-4" />
                  Post Double-Entry Voucher
                </button>
              )}
            </div>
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
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span>Posted by {v.createdBy.name}</span>
                    {canAccount && v.status !== "VOID" && !v.invoice && (
                      <button
                        disabled={busy}
                        onClick={() => openEditVoucher(v)}
                        title="Edit voucher"
                        className="p-1 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {canVoid && !v.invoice && (
                      <button
                        disabled={busy}
                        onClick={() => void handleDeleteVoucher(v)}
                        title={v.status === "VOID" ? "Delete permanently" : "Void voucher"}
                        className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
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
                onClick={openNewLedger}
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
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          onClick={() => openStatement(l.ledgerId)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          Statement
                        </button>
                        {canAccount && (
                          <button
                            disabled={busy}
                            onClick={() => openEditLedger(l)}
                            title="Edit ledger"
                            className="p-1 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canVoid && !l.isSystem && !l.partyId && (
                          <button
                            disabled={busy}
                            onClick={() => void handleDeleteLedger(l)}
                            title="Delete unused ledger"
                            className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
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
              <h3 className="text-lg font-bold">
                {editingVoucherId ? "Edit Double-Entry Voucher" : "Post Double-Entry Voucher"}
              </h3>
              <button onClick={() => setShowVoucherModal(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveVoucher} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Voucher Type</label>
                  <select
                    value={vType}
                    onChange={(e) =>
                      setVType(
                        e.target.value as
                          | "JOURNAL"
                          | "CONTRA"
                          | "EXPENSE"
                          | "RECEIPT"
                          | "PAYMENT"
                          | "SALES"
                          | "PURCHASE"
                      )
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="JOURNAL">Journal (F7)</option>
                    <option value="CONTRA">Contra — Cash/Bank Transfer (F4)</option>
                    <option value="EXPENSE">Expense Voucher</option>
                    <option value="PAYMENT">Payment (F5)</option>
                    <option value="RECEIPT">Receipt (F6)</option>
                    <option value="SALES">Sales Voucher (F8)</option>
                    <option value="PURCHASE">Purchase Voucher (F9)</option>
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
                  {busy ? "Saving..." : editingVoucherId ? "Update Voucher" : "Post Voucher"}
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
              <h3 className="text-lg font-bold">
                {editingLedger ? "Edit Ledger Account" : "Create Ledger Account"}
              </h3>
              <button onClick={() => setShowLedgerModal(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveLedger} className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Ledger Name</label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editingLedger?.isSystem)}
                  value={lName}
                  onChange={(e) => setLName(e.target.value)}
                  placeholder="e.g. ICICI Bank Current A/c"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Under Group</label>
                <select
                  disabled={Boolean(editingLedger?.isSystem)}
                  value={lGroupId}
                  onChange={(e) => setLGroupId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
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
