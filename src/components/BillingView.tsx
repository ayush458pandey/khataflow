"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  FileText,
  IndianRupee,
  Package,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
  BookOpenCheck,
} from "lucide-react";
import { calculateInvoiceLine, formatINR, fromPaise, toPaise } from "@/lib/money";
import { getStateName, INDIAN_STATES } from "@/lib/states";
import type { Company, Invoice, Item, Party, Role } from "@/components/types";

interface DraftLine {
  itemId: string;
  itemName: string;
  hsnCode: string;
  quantity: number;
  unit: string;
  rate: number;
  discountPct: number;
  gstRate: number;
}

export function BillingView({
  kind,
  defaultOpen = false,
  defaultPartyId = null,
  company,
  role,
  invoices,
  parties,
  items,
  onOpenOtherKind,
  onRefresh,
}: {
  kind: "SALE" | "PURCHASE";
  defaultOpen?: boolean;
  defaultPartyId?: string | null;
  company: Company;
  role: Role;
  invoices: Invoice[];
  parties: Party[];
  items: Item[];
  onOpenOtherKind?: () => void;
  onRefresh: () => Promise<void>;
}) {
  const canBill = role !== "VIEWER";
  const canVoid = role === "OWNER" || role === "ACCOUNTANT";
  const partyRoleLabel = kind === "SALE" ? "Debtor / Customer" : "Creditor / Supplier";

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [showCreate, setShowCreate] = useState(() => Boolean(defaultOpen && canBill));
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [payTarget, setPayTarget] = useState<Invoice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create form state
  const eligibleParties = useMemo(
    () =>
      parties.filter((p) =>
        kind === "SALE"
          ? p.type === "CUSTOMER" || p.type === "BOTH"
          : p.type === "SUPPLIER" || p.type === "BOTH"
      ),
    [parties, kind]
  );

  const [invoiceNoInput, setInvoiceNoInput] = useState("");
  const [partyId, setPartyId] = useState(() => defaultPartyId || "");
  const [showAllParties, setShowAllParties] = useState(false);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [applyRoundOff, setApplyRoundOff] = useState(true);
  const [initPayAmount, setInitPayAmount] = useState("");
  const [initPayMode, setInitPayMode] = useState<"BANK" | "CASH" | "UPI" | "CARD" | "CHEQUE">("UPI");
  const [initPayRef, setInitPayRef] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([
    {
      itemId: "",
      itemName: "",
      hsnCode: "",
      quantity: 1,
      unit: "PCS",
      rate: 0,
      discountPct: 0,
      gstRate: 18,
    },
  ]);

  // Payment modal state
  const [payAmount, setPayAmount] = useState("");
  const [payMode, setPayMode] = useState<"BANK" | "CASH" | "UPI" | "CARD" | "CHEQUE">("BANK");
  const [payRef, setPayRef] = useState("");

  // Inline Quick-Add Inventory Item + Stock table inside Purchase/Sales modal
  const [showQuickItem, setShowQuickItem] = useState(false);
  const [quickItemBusy, setQuickItemBusy] = useState(false);
  const [quickItemError, setQuickItemError] = useState<string | null>(null);
  const [qiName, setQiName] = useState("");
  const [qiType, setQiType] = useState<"GOODS" | "SERVICE">("GOODS");
  const [qiHsn, setQiHsn] = useState("");
  const [qiUnit, setQiUnit] = useState("PCS");
  const [qiPurchasePrice, setQiPurchasePrice] = useState("");
  const [qiSalePrice, setQiSalePrice] = useState("");
  const [qiGstRate, setQiGstRate] = useState("18");
  const [qiLowStockAt, setQiLowStockAt] = useState("5");
  const [stockSearch, setStockSearch] = useState("");

  // Inline Quick-Add Debtor/Customer or Creditor/Supplier
  const [showQuickParty, setShowQuickParty] = useState(false);
  const [quickPartyBusy, setQuickPartyBusy] = useState(false);
  const [quickPartyError, setQuickPartyError] = useState<string | null>(null);
  const [qpName, setQpName] = useState("");
  const [qpPhone, setQpPhone] = useState("");
  const [qpGstin, setQpGstin] = useState("");
  const [qpStateCode, setQpStateCode] = useState(company.stateCode || "27");
  const [qpAddress, setQpAddress] = useState("");

  const billQtyByItemId = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of lines) {
      if (!l.itemId || !(Number(l.quantity) > 0)) continue;
      map.set(l.itemId, (map.get(l.itemId) ?? 0) + Number(l.quantity));
    }
    return map;
  }, [lines]);

  const prevEditQtyByItemId = useMemo(() => {
    const map = new Map<string, number>();
    if (!editingInvoice) return map;
    for (const l of editingInvoice.lines) {
      if (!l.itemId) continue;
      map.set(l.itemId, (map.get(l.itemId) ?? 0) + Number(l.quantity));
    }
    return map;
  }, [editingInvoice]);

  const filteredStockItems = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.name.toLowerCase().includes(q) ||
        (it.hsnCode || "").toLowerCase().includes(q)
    );
  }, [items, stockSearch]);

  const selectableParties = useMemo(() => {
    if (showAllParties) return parties;
    const selectedOutside = parties.find(
      (p) => p.id === partyId && !eligibleParties.some((ep) => ep.id === p.id)
    );
    return selectedOutside ? [selectedOutside, ...eligibleParties] : eligibleParties;
  }, [showAllParties, parties, eligibleParties, partyId]);

  const activeParty = parties.find((p) => p.id === (partyId || selectableParties[0]?.id));
  const isInterState = activeParty ? activeParty.stateCode !== company.stateCode : false;

  const computedPreview = useMemo(() => {
    const calc = lines
      .filter((l) => l.itemName.trim() && l.quantity > 0)
      .map((l) => calculateInvoiceLine(l, isInterState));
    const subPaise = calc.reduce((s, l) => s + toPaise(l.taxableAmount), 0);
    const cgstPaise = calc.reduce((s, l) => s + toPaise(l.cgstAmount), 0);
    const sgstPaise = calc.reduce((s, l) => s + toPaise(l.sgstAmount), 0);
    const igstPaise = calc.reduce((s, l) => s + toPaise(l.igstAmount), 0);
    const rawPaise = calc.reduce((s, l) => s + toPaise(l.lineTotal), 0);
    const grandPaise = applyRoundOff ? Math.round(rawPaise / 100) * 100 : rawPaise;
    return {
      lines: calc,
      subtotal: fromPaise(subPaise),
      cgst: fromPaise(cgstPaise),
      sgst: fromPaise(sgstPaise),
      igst: fromPaise(igstPaise),
      roundOff: fromPaise(grandPaise - rawPaise),
      grandTotal: fromPaise(grandPaise),
    };
  }, [lines, isInterState, applyRoundOff]);

  const filteredInvoices = useMemo(() => {
    const q = query.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (inv.kind !== kind) return false;
      if (statusFilter !== "ALL" && inv.status !== statusFilter) return false;
      if (!q) return true;
      return (
        inv.invoiceNo.toLowerCase().includes(q) ||
        inv.party.name.toLowerCase().includes(q)
      );
    });
  }, [invoices, kind, query, statusFilter]);

  function openNewModal() {
    setEditingInvoice(null);
    setInvoiceNoInput("");
    setPartyId(eligibleParties[0]?.id ?? "");
    setDate(new Date().toISOString().slice(0, 10));
    setDueDate("");
    setNotes("");
    setApplyRoundOff(true);
    setInitPayAmount("");
    setInitPayRef("");
    setError(null);
    setShowQuickItem(false);
    setQuickItemError(null);
    setShowQuickParty(false);
    setQuickPartyError(null);
    setStockSearch("");
    const firstItem = items[0];
    setLines([
      firstItem
        ? {
            itemId: firstItem.id,
            itemName: firstItem.name,
            hsnCode: firstItem.hsnCode || "",
            quantity: 1,
            unit: firstItem.unit,
            rate: Number(kind === "SALE" ? firstItem.salePrice : firstItem.purchasePrice),
            discountPct: 0,
            gstRate: Number(firstItem.gstRate),
          }
        : {
            itemId: "",
            itemName: "",
            hsnCode: "",
            quantity: 1,
            unit: "PCS",
            rate: 0,
            discountPct: 0,
            gstRate: 18,
          },
    ]);
    setShowCreate(true);
  }

  function openEditModal(inv: Invoice) {
    setEditingInvoice(inv);
    setInvoiceNoInput(inv.invoiceNo);
    setPartyId(inv.partyId);
    setDate(new Date(inv.date).toISOString().slice(0, 10));
    setDueDate(inv.dueDate ? new Date(inv.dueDate).toISOString().slice(0, 10) : "");
    setNotes(inv.notes || "");
    setApplyRoundOff(Number(inv.roundOff) !== 0);
    setInitPayAmount("");
    setInitPayRef("");
    setError(null);
    setShowQuickItem(false);
    setQuickItemError(null);
    setShowQuickParty(false);
    setQuickPartyError(null);
    setStockSearch("");
    setLines(
      inv.lines.map((l) => ({
        itemId: l.itemId || "",
        itemName: l.itemName,
        hsnCode: l.hsnCode || "",
        quantity: Number(l.quantity),
        unit: l.unit,
        rate: Number(l.rate),
        discountPct: Number(l.discountPct),
        gstRate: Number(l.gstRate),
      }))
    );
    setShowCreate(true);
  }

  async function handleQuickCreateParty() {
    if (!qpName.trim()) {
      setQuickPartyError(`${partyRoleLabel} name is required.`);
      return;
    }
    setQuickPartyBusy(true);
    setQuickPartyError(null);
    try {
      const res = await fetch("/api/parties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: qpName.trim(),
          type: kind === "SALE" ? "CUSTOMER" : "SUPPLIER",
          phone: qpPhone.trim(),
          gstin: qpGstin.trim(),
          stateCode: qpStateCode || company.stateCode,
          address: qpAddress.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to create ${partyRoleLabel}`);
      await onRefresh();
      setPartyId(data.party.id);
      setQpName("");
      setQpPhone("");
      setQpGstin("");
      setQpAddress("");
      setShowQuickParty(false);
    } catch (err) {
      setQuickPartyError(err instanceof Error ? err.message : `Could not create ${partyRoleLabel}`);
    } finally {
      setQuickPartyBusy(false);
    }
  }

  function addCatalogItemToLines(it: Item) {
    const nextLine: DraftLine = {
      itemId: it.id,
      itemName: it.name,
      hsnCode: it.hsnCode || "",
      quantity: 1,
      unit: it.unit,
      rate: Number(kind === "SALE" ? it.salePrice : it.purchasePrice),
      discountPct: 0,
      gstRate: Number(it.gstRate),
    };
    setLines((prev) => {
      if (prev.length === 1 && !prev[0].itemName.trim() && !prev[0].itemId) {
        return [nextLine];
      }
      return [...prev, nextLine];
    });
  }

  async function handleQuickCreateItem() {
    if (!qiName.trim()) {
      setQuickItemError("Item name is required.");
      return;
    }
    setQuickItemBusy(true);
    setQuickItemError(null);
    try {
      const res = await fetch("/api/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: qiName.trim(),
          itemType: qiType,
          hsnCode: qiHsn.trim(),
          unit: qiUnit.trim() || "PCS",
          purchasePrice: Number(qiPurchasePrice) || 0,
          salePrice: Number(qiSalePrice) || 0,
          gstRate: Number(qiGstRate) || 0,
          stockQty: 0,
          lowStockAt: Number(qiLowStockAt) || 5,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to add item");
      addCatalogItemToLines(data.item as Item);
      setQiName("");
      setQiHsn("");
      setQiPurchasePrice("");
      setQiSalePrice("");
      setShowQuickItem(false);
      await onRefresh();
    } catch (err) {
      setQuickItemError(err instanceof Error ? err.message : "Could not add item");
    } finally {
      setQuickItemBusy(false);
    }
  }

  function pickCatalogItem(idx: number, itemId: string) {
    const found = items.find((i) => i.id === itemId);
    setLines((prev) =>
      prev.map((line, i) =>
        i !== idx
          ? line
          : found
            ? {
                ...line,
                itemId: found.id,
                itemName: found.name,
                hsnCode: found.hsnCode || "",
                unit: found.unit,
                rate: Number(kind === "SALE" ? found.salePrice : found.purchasePrice),
                gstRate: Number(found.gstRate),
              }
            : { ...line, itemId: "" }
      )
    );
  }

  async function handleSaveInvoice(e: React.FormEvent) {
    e.preventDefault();
    const chosenPartyId = partyId || selectableParties[0]?.id;
    if (!chosenPartyId) {
      setError(`Please create a ${partyRoleLabel} first.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const url = editingInvoice ? `/api/invoices/${editingInvoice.id}` : "/api/invoices";
      const res = await fetch(url, {
        method: editingInvoice ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          invoiceNo: invoiceNoInput.trim() || undefined,
          partyId: chosenPartyId,
          date,
          dueDate: dueDate || undefined,
          notes,
          applyRoundOff,
          ...(editingInvoice
            ? {}
            : {
                initialPaymentAmount: Number(initPayAmount) || 0,
                initialPaymentMode: initPayMode,
                initialPaymentRef: initPayRef,
              }),
          lines,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save invoice");
      setShowCreate(false);
      setEditingInvoice(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save invoice");
    } finally {
      setBusy(false);
    }
  }

  async function handleInspect(id: string) {
    const res = await fetch(`/api/invoices/${id}`);
    if (res.ok) {
      const data = await res.json();
      setSelectedInvoice(data.invoice);
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payTarget) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/invoices/${payTarget.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: Number(payAmount),
          mode: payMode,
          reference: payRef,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to record payment");
      setPayTarget(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record payment");
    } finally {
      setBusy(false);
    }
  }

  async function handleVoid(inv: Invoice) {
    const msg =
      inv.status === "VOID"
        ? `Permanently delete voided ${inv.invoiceNo}?`
        : inv.payments.length > 0
          ? `Void ${inv.invoiceNo}? This will also reverse its recorded payments, ledger entries, and stock.`
          : `Void ${inv.invoiceNo}? This reverses its ledger and stock entries.`;
    if (!confirm(msg)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/invoices/${inv.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to void");
      await onRefresh();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not void invoice");
    } finally {
      setBusy(false);
    }
  }

  const title =
    kind === "SALE" ? "Sales Vouchers & Tax Invoices" : "Purchase Vouchers & Bills";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">{title}</h2>
          <p className="text-xs text-slate-500">
            Vyapar-style GST billing that automatically posts balanced double-entry vouchers and updates inventory.
          </p>
        </div>
        {canBill && (
          <div className="flex flex-wrap gap-2">
            <button
              onClick={openNewModal}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition"
            >
              <Plus className="w-4 h-4" />
              {kind === "SALE" ? "New Sales Voucher" : "New Purchase Voucher"}
            </button>
            {onOpenOtherKind && (
              <button
                onClick={onOpenOtherKind}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold shadow-sm transition"
              >
                <Plus className="w-4 h-4" />
                {kind === "SALE" ? "New Purchase Voucher" : "New Sales Voucher"}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 bg-white p-3 rounded-xl border border-slate-200">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search invoice # or party name..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>
        <div className="flex gap-1.5">
          {["ALL", "UNPAID", "PARTIAL", "PAID", "VOID"].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                statusFilter === st
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="text-left py-3 px-3">Date</th>
              <th className="text-left py-3 px-3">Number</th>
              <th className="text-left py-3 px-3">{partyRoleLabel}</th>
              <th className="hidden xl:table-cell text-left py-3 px-3">GST Type</th>
              <th className="text-right py-3 px-3">Total</th>
              <th className="text-right py-3 px-3">Balance Due</th>
              <th className="text-center py-3 px-3">Status</th>
              <th className="hidden xl:table-cell text-left py-3 px-3">Created By</th>
              <th className="text-right py-3 px-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredInvoices.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-10 text-center text-slate-400 text-sm">
                  No {kind === "SALE" ? "sales invoices" : "purchase bills"} found.
                </td>
              </tr>
            ) : (
              filteredInvoices.map((inv) => {
                const due = Number(inv.grandTotal) - Number(inv.paidAmount);
                const badgeClass =
                  inv.status === "PAID"
                    ? "bg-emerald-100 text-emerald-800"
                    : inv.status === "PARTIAL"
                      ? "bg-amber-100 text-amber-800"
                      : inv.status === "VOID"
                        ? "bg-slate-200 text-slate-500 line-through"
                        : "bg-rose-100 text-rose-800";
                return (
                  <tr key={inv.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                      {new Date(inv.date).toLocaleDateString("en-IN")}
                    </td>
                    <td className="py-3 px-3 font-semibold text-slate-900">
                      <button
                        type="button"
                        onClick={() => handleInspect(inv.id)}
                        className="hover:text-emerald-700 underline decoration-slate-300 underline-offset-2"
                      >
                        {inv.invoiceNo}
                      </button>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-medium text-slate-900">{inv.party.name}</div>
                      {inv.party.gstin && (
                        <div className="text-[11px] text-slate-400 font-mono">{inv.party.gstin}</div>
                      )}
                    </td>
                    <td className="hidden xl:table-cell py-3 px-3 text-xs text-slate-600">
                      {inv.isInterState ? "IGST (Inter-state)" : "CGST + SGST"}
                    </td>
                    <td className="py-3 px-3 text-right font-semibold tabular-nums">
                      {formatINR(inv.grandTotal)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-700">
                      {inv.status === "VOID" ? "—" : formatINR(due)}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${badgeClass}`}>
                        {inv.status}
                      </span>
                    </td>
                    <td className="hidden xl:table-cell py-3 px-3 text-xs text-slate-500">
                      {inv.createdBy.name}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => handleInspect(inv.id)}
                          title="View / Print Tax Invoice & Double-Entry Voucher"
                          className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
                        >
                          <FileText className="w-4 h-4" />
                        </button>
                        {canBill && inv.status !== "VOID" && (
                          <button
                            disabled={busy}
                            onClick={() => openEditModal(inv)}
                            title={kind === "SALE" ? "Edit Invoice" : "Edit Purchase Bill"}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 text-xs font-medium disabled:opacity-40"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Edit
                          </button>
                        )}
                        {canBill && inv.status !== "PAID" && inv.status !== "VOID" && (
                          <button
                            onClick={() => {
                              setPayTarget(inv);
                              setPayAmount(due.toFixed(2));
                              setPayRef("");
                              setError(null);
                            }}
                            title={kind === "SALE" ? "Record Payment In" : "Record Payment Out"}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs font-medium"
                          >
                            <IndianRupee className="w-3.5 h-3.5" />
                            Pay
                          </button>
                        )}
                        {canVoid && (
                          <button
                            disabled={busy}
                            onClick={() => handleVoid(inv)}
                            title={
                              inv.status === "VOID"
                                ? "Delete Voided Invoice Permanently"
                                : "Void & Reverse Invoice"
                            }
                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 disabled:opacity-40"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Create Invoice Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-4xl max-h-[92vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 sticky top-0 bg-white z-10">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {editingInvoice
                    ? `Edit ${kind === "SALE" ? "Sales Invoice" : "Purchase Bill"} — ${editingInvoice.invoiceNo}`
                    : kind === "SALE"
                      ? "Create GST Sales Invoice"
                      : "Record Purchase Bill"}
                </h3>
                <p className="text-xs text-slate-500">
                  Place of supply:{" "}
                  {activeParty
                    ? `${activeParty.state} (${activeParty.stateCode}) — ${isInterState ? "IGST applies" : "CGST + SGST applies"}`
                    : "Select a party"}
                </p>
              </div>
              <button
                onClick={() => setShowCreate(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveInvoice} className="p-6 space-y-5">
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {kind === "SALE" ? "Invoice Number" : "Bill Number"}
                  </label>
                  <input
                    type="text"
                    required={Boolean(editingInvoice)}
                    value={invoiceNoInput}
                    onChange={(e) => setInvoiceNoInput(e.target.value)}
                    placeholder={
                      kind === "SALE" ? "Auto (e.g. INV-0001)" : "Auto (e.g. PUR-0001)"
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-slate-700">
                      {partyRoleLabel}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setQuickPartyError(null);
                        setShowQuickParty((v) => !v);
                      }}
                      className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800"
                    >
                      {showQuickParty ? "Close" : `+ New ${partyRoleLabel}`}
                    </button>
                  </div>
                  <select
                    required
                    value={partyId || selectableParties[0]?.id || ""}
                    onChange={(e) => setPartyId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    {selectableParties.length === 0 && (
                      <option value="">No {partyRoleLabel} available</option>
                    )}
                    {selectableParties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.stateCode})
                        {showAllParties ? ` · ${p.type === "SUPPLIER" ? "Creditor" : p.type === "CUSTOMER" ? "Debtor" : "Both"}` : ""}
                      </option>
                    ))}
                  </select>
                  <label className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-slate-500 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showAllParties}
                      onChange={(e) => setShowAllParties(e.target.checked)}
                    />
                    Show all parties (Suppliers & Customers)
                  </label>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Due Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {showQuickParty && (
                <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-3">
                  <div className="text-xs font-bold text-emerald-950">
                    Quick Add {partyRoleLabel} (Automatically creates its{" "}
                    {kind === "SALE" ? "Sundry Debtors" : "Sundry Creditors"} ledger)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      type="text"
                      placeholder={`${partyRoleLabel} Name *`}
                      value={qpName}
                      onChange={(e) => setQpName(e.target.value)}
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                    <select
                      value={qpStateCode}
                      onChange={(e) => setQpStateCode(e.target.value)}
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {INDIAN_STATES.map((s) => (
                        <option key={s.code} value={s.code}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      placeholder="GSTIN (Optional)"
                      value={qpGstin}
                      onChange={(e) => setQpGstin(e.target.value.toUpperCase())}
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Phone (Optional)"
                      value={qpPhone}
                      onChange={(e) => setQpPhone(e.target.value)}
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Address (Optional)"
                      value={qpAddress}
                      onChange={(e) => setQpAddress(e.target.value)}
                      className="sm:col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  {quickPartyError && (
                    <div className="text-xs text-rose-600">{quickPartyError}</div>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowQuickParty(false)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={quickPartyBusy}
                      onClick={() => void handleQuickCreateParty()}
                      className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
                    >
                      {quickPartyBusy ? "Saving..." : `Save & Select ${partyRoleLabel}`}
                    </button>
                  </div>
                </div>
              )}

              {/* Line Items */}
              <div className="border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="text-left py-2.5 px-3">Catalog Item</th>
                      <th className="text-left py-2.5 px-3">Description</th>
                      <th className="text-left py-2.5 px-2 w-20">HSN</th>
                      <th className="text-right py-2.5 px-2 w-20">Qty</th>
                      <th className="text-left py-2.5 px-2 w-20">Unit</th>
                      <th className="text-right py-2.5 px-2 w-28">Rate (₹)</th>
                      <th className="text-right py-2.5 px-2 w-16">Disc %</th>
                      <th className="text-right py-2.5 px-2 w-16">GST %</th>
                      <th className="text-right py-2.5 px-3 w-24">Amount</th>
                      <th className="w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {lines.map((line, idx) => {
                      const preview = calculateInvoiceLine(line, isInterState);
                      return (
                        <tr key={idx}>
                          <td className="p-2">
                            <select
                              value={line.itemId}
                              onChange={(e) => pickCatalogItem(idx, e.target.value)}
                              className="w-full px-2 py-1.5 border border-slate-300 rounded-md"
                            >
                              <option value="">Custom Item</option>
                              {items.map((it) => (
                                <option key={it.id} value={it.id}>
                                  {it.name} {it.itemType === "GOODS" ? `(Stk: ${it.stockQty})` : "(Svc)"}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              required
                              value={line.itemName}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((l, i) => (i === idx ? { ...l, itemName: e.target.value } : l))
                                )
                              }
                              placeholder="Item name"
                              className="w-full px-2 py-1.5 border border-slate-300 rounded-md"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={line.hsnCode}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((l, i) => (i === idx ? { ...l, hsnCode: e.target.value } : l))
                                )
                              }
                              className="w-full px-2 py-1.5 border border-slate-300 rounded-md"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={line.quantity}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx ? { ...l, quantity: Number(e.target.value) } : l
                                  )
                                )
                              }
                              className="w-full px-2 py-1.5 border border-slate-300 rounded-md text-right"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={line.unit}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx ? { ...l, unit: e.target.value.toUpperCase() } : l
                                  )
                                )
                              }
                              placeholder="PCS"
                              className="w-full px-2 py-1.5 border border-slate-300 rounded-md uppercase"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={line.rate}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx ? { ...l, rate: Number(e.target.value) } : l
                                  )
                                )
                              }
                              className="w-full px-2 py-1.5 border border-slate-300 rounded-md text-right"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={line.unit}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx ? { ...l, unit: e.target.value.toUpperCase() } : l
                                  )
                                )
                              }
                              placeholder="PCS"
                              className="w-full px-2 py-1.5 border border-slate-300 rounded-md uppercase"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.1"
                              value={line.discountPct}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx ? { ...l, discountPct: Number(e.target.value) } : l
                                  )
                                )
                              }
                              className="w-full px-2 py-1.5 border border-slate-300 rounded-md text-right"
                            />
                          </td>
                          <td className="p-2">
                            <select
                              value={line.gstRate}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx ? { ...l, gstRate: Number(e.target.value) } : l
                                  )
                                )
                              }
                              className="w-full px-1.5 py-1.5 border border-slate-300 rounded-md text-right"
                            >
                              {[0, 5, 12, 18, 28].map((r) => (
                                <option key={r} value={r}>
                                  {r}%
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2 text-right font-semibold tabular-nums">
                            {formatINR(preview.lineTotal)}
                          </td>
                          <td className="p-2 text-center">
                            {lines.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                                className="text-rose-500 hover:text-rose-700"
                              >
                                ×
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <div className="p-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setLines((prev) => [
                        ...prev,
                        {
                          itemId: "",
                          itemName: "",
                          hsnCode: "",
                          quantity: 1,
                          unit: "PCS",
                          rate: 0,
                          discountPct: 0,
                          gstRate: 18,
                        },
                      ])
                    }
                    className="text-xs font-semibold text-emerald-700 hover:text-emerald-800"
                  >
                    + Add Line Item
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickItemError(null);
                      setShowQuickItem((v) => !v);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {showQuickItem ? "Close New Item Form" : "New Inventory Item"}
                  </button>
                </div>

                {showQuickItem && (
                  <div className="p-4 bg-indigo-50/60 border-t border-indigo-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="text-xs font-bold text-indigo-950">
                        Quick Add Item to Inventory (Starts at 0 stock; this{" "}
                        {kind === "PURCHASE" ? "purchase bill adds" : "invoice deducts"} quantity)
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                      <input
                        type="text"
                        placeholder="Item Name *"
                        value={qiName}
                        onChange={(e) => setQiName(e.target.value)}
                        className="sm:col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      />
                      <select
                        value={qiType}
                        onChange={(e) => setQiType(e.target.value as "GOODS" | "SERVICE")}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="GOODS">Goods (Tracked Stock)</option>
                        <option value="SERVICE">Service</option>
                      </select>
                      <input
                        type="text"
                        placeholder="HSN / SAC"
                        value={qiHsn}
                        onChange={(e) => setQiHsn(e.target.value)}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      />
                      <input
                        type="text"
                        placeholder="Unit (PCS, DZ, KG)"
                        value={qiUnit}
                        onChange={(e) => setQiUnit(e.target.value.toUpperCase())}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      />
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="Purchase Price (₹)"
                        value={qiPurchasePrice}
                        onChange={(e) => setQiPurchasePrice(e.target.value)}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      />
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="Sale Price (₹)"
                        value={qiSalePrice}
                        onChange={(e) => setQiSalePrice(e.target.value)}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      />
                      <select
                        value={qiGstRate}
                        onChange={(e) => setQiGstRate(e.target.value)}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        {[0, 5, 12, 18, 28].map((r) => (
                          <option key={r} value={r}>
                            GST {r}%
                          </option>
                        ))}
                      </select>
                    </div>
                    {qiType === "GOODS" && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-[11px] text-slate-600 flex items-center gap-2">
                          Low Stock Alert At:
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={qiLowStockAt}
                            onChange={(e) => setQiLowStockAt(e.target.value)}
                            className="w-20 px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                          />
                        </label>
                        <button
                          type="button"
                          disabled={quickItemBusy}
                          onClick={() => void handleQuickCreateItem()}
                          className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold"
                        >
                          {quickItemBusy ? "Saving..." : "Save Item & Add to Bill"}
                        </button>
                      </div>
                    )}
                    {qiType === "SERVICE" && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={quickItemBusy}
                          onClick={() => void handleQuickCreateItem()}
                          className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold"
                        >
                          {quickItemBusy ? "Saving..." : "Save Service & Add to Bill"}
                        </button>
                      </div>
                    )}
                    {quickItemError && (
                      <div className="text-xs text-rose-600">{quickItemError}</div>
                    )}
                  </div>
                )}
              </div>

              {/* Totals + Optional Immediate Payment */}
              <div className="grid sm:grid-cols-2 gap-6 items-start">
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                  {!editingInvoice ? (
                    <>
                      <div className="text-xs font-semibold text-slate-700">
                        Optional Immediate {kind === "SALE" ? "Receipt" : "Payment"}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="Amount received/paid (₹)"
                          value={initPayAmount}
                          onChange={(e) => setInitPayAmount(e.target.value)}
                          className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                        />
                        <select
                          value={initPayMode}
                          onChange={(e) =>
                            setInitPayMode(e.target.value as "BANK" | "CASH" | "UPI" | "CARD" | "CHEQUE")
                          }
                          className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="UPI">UPI</option>
                          <option value="BANK">Bank Transfer / NEFT</option>
                          <option value="CASH">Cash</option>
                          <option value="CARD">Card</option>
                          <option value="CHEQUE">Cheque</option>
                        </select>
                      </div>
                      <input
                        type="text"
                        placeholder="Reference / UTR / Cheque # (optional)"
                        value={initPayRef}
                        onChange={(e) => setInitPayRef(e.target.value)}
                        className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                      />
                    </>
                  ) : (
                    <div className="text-xs text-slate-600">
                      Editing <strong>{editingInvoice.invoiceNo}</strong> automatically updates its
                      double-entry voucher and inventory stock. Payments are managed via the{" "}
                      <strong>Pay</strong> button.
                    </div>
                  )}
                  <textarea
                    rows={2}
                    placeholder="Notes / Terms (optional)"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                  />
                </div>

                <div className="bg-slate-900 text-slate-100 p-4 rounded-xl space-y-2 text-sm">
                  <div className="flex justify-between text-slate-300">
                    <span>Taxable Subtotal</span>
                    <span className="tabular-nums">{formatINR(computedPreview.subtotal)}</span>
                  </div>
                  {!isInterState ? (
                    <>
                      <div className="flex justify-between text-slate-300">
                        <span>CGST</span>
                        <span className="tabular-nums">{formatINR(computedPreview.cgst)}</span>
                      </div>
                      <div className="flex justify-between text-slate-300">
                        <span>SGST</span>
                        <span className="tabular-nums">{formatINR(computedPreview.sgst)}</span>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between text-slate-300">
                      <span>IGST</span>
                      <span className="tabular-nums">{formatINR(computedPreview.igst)}</span>
                    </div>
                  )}
                  <label className="flex items-center justify-between text-xs text-slate-400 pt-1">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={applyRoundOff}
                        onChange={(e) => setApplyRoundOff(e.target.checked)}
                      />
                      Auto Round-off
                    </span>
                    <span className="tabular-nums">{formatINR(computedPreview.roundOff)}</span>
                  </label>
                  <div className="flex justify-between text-lg font-bold text-white pt-2 border-t border-slate-700">
                    <span>Grand Total</span>
                    <span className="tabular-nums">{formatINR(computedPreview.grandTotal)}</span>
                  </div>
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {busy ? "Posting..." : editingInvoice ? "Update & Re-Post Voucher" : "Save & Post Double-Entry Voucher"}
                </button>
              </div>

              {/* Live Inventory & Stock List Below Entry */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <Package className="w-4 h-4 text-emerald-600" />
                    Current Inventory & Stock ({items.length})
                  </div>
                  <input
                    type="text"
                    value={stockSearch}
                    onChange={(e) => setStockSearch(e.target.value)}
                    placeholder="Filter stock items..."
                    className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white w-48"
                  />
                </div>
                <div className="max-h-52 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-white border-b border-slate-200 text-slate-500 sticky top-0">
                      <tr>
                        <th className="text-left py-2 px-3">Item</th>
                        <th className="text-left py-2 px-2">HSN</th>
                        <th className="text-right py-2 px-2">
                          {kind === "PURCHASE" ? "Pur. Rate" : "Sale Rate"}
                        </th>
                        <th className="text-right py-2 px-2">Current Stock</th>
                        <th className="text-right py-2 px-2">After Entry</th>
                        <th className="text-right py-2 px-3">Quick Add</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredStockItems.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-5 text-center text-slate-400">
                            No inventory items yet. Click <strong>+ New Inventory Item</strong> above to create one now.
                          </td>
                        </tr>
                      ) : (
                        filteredStockItems.map((it) => {
                          const curStock = Number(it.stockQty);
                          const isLow = it.itemType === "GOODS" && curStock <= Number(it.lowStockAt);
                          const deltaNew = billQtyByItemId.get(it.id) ?? 0;
                          const deltaOld = prevEditQtyByItemId.get(it.id) ?? 0;
                          const netDelta =
                            kind === "PURCHASE" ? deltaNew - deltaOld : -(deltaNew - deltaOld);
                          const afterStock = curStock + netDelta;
                          return (
                            <tr key={it.id} className="hover:bg-slate-50">
                              <td className="py-2 px-3 font-medium text-slate-900">{it.name}</td>
                              <td className="py-2 px-2 font-mono text-slate-500">
                                {it.hsnCode || "—"}
                              </td>
                              <td className="py-2 px-2 text-right tabular-nums">
                                {formatINR(kind === "PURCHASE" ? it.purchasePrice : it.salePrice)}
                              </td>
                              <td className="py-2 px-2 text-right tabular-nums">
                                {it.itemType === "SERVICE" ? (
                                  <span className="text-slate-400">Service</span>
                                ) : (
                                  <span
                                    className={`inline-flex items-center gap-1 font-medium ${
                                      isLow ? "text-rose-600" : "text-slate-700"
                                    }`}
                                  >
                                    {isLow && <AlertTriangle className="w-3 h-3" />}
                                    {curStock} {it.unit}
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-2 text-right tabular-nums font-semibold">
                                {it.itemType === "SERVICE" ? (
                                  "—"
                                ) : netDelta !== 0 ? (
                                  <span
                                    className={
                                      netDelta > 0 ? "text-emerald-700" : "text-amber-700"
                                    }
                                  >
                                    {afterStock} {it.unit} ({netDelta > 0 ? `+${netDelta}` : netDelta})
                                  </span>
                                ) : (
                                  <span className="text-slate-400">
                                    {curStock} {it.unit}
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => addCatalogItemToLines(it)}
                                  className="px-2 py-1 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold"
                                >
                                  + Add
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">
                {kind === "SALE" ? "Receive Payment" : "Make Payment"} — {payTarget.invoiceNo}
              </h3>
              <button onClick={() => setPayTarget(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Party: <strong>{payTarget.party.name}</strong> | Balance Due:{" "}
              <strong>{formatINR(Number(payTarget.grandTotal) - Number(payTarget.paidAmount))}</strong>
            </p>
            <form onSubmit={handleRecordPayment} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Amount (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Payment Mode</label>
                <select
                  value={payMode}
                  onChange={(e) =>
                    setPayMode(e.target.value as "BANK" | "CASH" | "UPI" | "CARD" | "CHEQUE")
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="BANK">Bank Transfer / NEFT</option>
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                  <option value="CARD">Card</option>
                  <option value="CHEQUE">Cheque</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Reference / UTR (Optional)
                </label>
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="UTR-123456"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              {error && <div className="text-xs text-rose-600">{error}</div>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold"
                >
                  {busy ? "Saving..." : "Confirm & Post Voucher"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Tax Invoice + Double-Entry Inspector Modal */}
      {selectedInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[94vh] overflow-y-auto shadow-2xl p-6 space-y-5">
            <div className="flex items-center justify-between no-print border-b border-slate-200 pb-3">
              <span className="text-sm font-semibold text-slate-600">
                Tax Invoice Preview & Accounting Voucher
              </span>
              <div className="flex items-center gap-2">
                {canBill && selectedInvoice.status !== "VOID" && (
                  <button
                    onClick={() => {
                      const invToEdit = selectedInvoice;
                      setSelectedInvoice(null);
                      openEditModal(invToEdit);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    {selectedInvoice.kind === "SALE" ? "Edit Invoice" : "Edit Bill"}
                  </button>
                )}
                <button
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print / Save PDF
                </button>
                <button
                  onClick={() => setSelectedInvoice(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Tax Invoice Sheet */}
            <div className="border border-slate-300 rounded-xl p-6 space-y-5">
              <div className="flex justify-between items-start border-b border-slate-200 pb-4">
                <div>
                  <h3 className="text-xl font-bold text-slate-900">{company.name}</h3>
                  {company.address && <p className="text-xs text-slate-600 mt-0.5">{company.address}</p>}
                  <p className="text-xs text-slate-600 mt-0.5">
                    State: {company.state} ({company.stateCode})
                    {company.gstin ? ` | GSTIN: ${company.gstin}` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-xs uppercase tracking-wider font-bold text-emerald-700">
                    {selectedInvoice.kind === "SALE" ? "TAX INVOICE" : "PURCHASE BILL"}
                  </div>
                  <div className="text-lg font-bold text-slate-900">{selectedInvoice.invoiceNo}</div>
                  <div className="text-xs text-slate-500">
                    Date: {new Date(selectedInvoice.date).toLocaleDateString("en-IN")}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 text-xs">
                <div className="bg-slate-50 p-3 rounded-lg">
                  <div className="text-slate-400 font-semibold uppercase mb-1">
                    {selectedInvoice.kind === "SALE" ? "Debtor / Customer" : "Creditor / Supplier"}
                  </div>
                  <div className="font-bold text-sm text-slate-900">{selectedInvoice.party.name}</div>
                  {selectedInvoice.party.address && (
                    <div className="text-slate-600">{selectedInvoice.party.address}</div>
                  )}
                  <div>
                    Place of Supply: {getStateName(selectedInvoice.placeOfSupplyStateCode)} (
                    {selectedInvoice.placeOfSupplyStateCode})
                  </div>
                  {selectedInvoice.party.gstin && (
                    <div className="font-mono mt-0.5">GSTIN: {selectedInvoice.party.gstin}</div>
                  )}
                </div>
                <div className="bg-slate-50 p-3 rounded-lg text-right">
                  <div className="text-slate-400 font-semibold uppercase mb-1">Payment Status</div>
                  <div className="font-bold text-sm text-slate-900">{selectedInvoice.status}</div>
                  <div>Paid: {formatINR(selectedInvoice.paidAmount)}</div>
                  <div>
                    Balance Due:{" "}
                    {formatINR(Number(selectedInvoice.grandTotal) - Number(selectedInvoice.paidAmount))}
                  </div>
                </div>
              </div>

              <table className="w-full text-xs border border-slate-200">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="text-left p-2">Item</th>
                    <th className="text-left p-2">HSN</th>
                    <th className="text-right p-2">Qty</th>
                    <th className="text-right p-2">Rate</th>
                    <th className="text-right p-2">Taxable</th>
                    <th className="text-right p-2">GST</th>
                    <th className="text-right p-2">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {selectedInvoice.lines.map((l) => {
                    const tax = Number(l.cgstAmount) + Number(l.sgstAmount) + Number(l.igstAmount);
                    return (
                      <tr key={l.id}>
                        <td className="p-2 font-medium">{l.itemName}</td>
                        <td className="p-2 font-mono text-slate-500">{l.hsnCode || "—"}</td>
                        <td className="p-2 text-right tabular-nums">
                          {l.quantity} {l.unit}
                        </td>
                        <td className="p-2 text-right tabular-nums">{formatINR(l.rate)}</td>
                        <td className="p-2 text-right tabular-nums">{formatINR(l.taxableAmount)}</td>
                        <td className="p-2 text-right tabular-nums">
                          {formatINR(tax)} ({l.gstRate}%)
                        </td>
                        <td className="p-2 text-right font-semibold tabular-nums">
                          {formatINR(l.lineTotal)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <div className="flex justify-end">
                <div className="w-64 space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span>Taxable Value</span>
                    <span className="tabular-nums">{formatINR(selectedInvoice.subtotal)}</span>
                  </div>
                  {!selectedInvoice.isInterState ? (
                    <>
                      <div className="flex justify-between">
                        <span>CGST</span>
                        <span className="tabular-nums">{formatINR(selectedInvoice.cgstTotal)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>SGST</span>
                        <span className="tabular-nums">{formatINR(selectedInvoice.sgstTotal)}</span>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between">
                      <span>IGST</span>
                      <span className="tabular-nums">{formatINR(selectedInvoice.igstTotal)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-sm border-t border-slate-300 pt-1.5">
                    <span>Grand Total</span>
                    <span className="tabular-nums">{formatINR(selectedInvoice.grandTotal)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Linked Tally Double-Entry Voucher */}
            {selectedInvoice.voucher && (
              <div className="no-print bg-indigo-50/70 border border-indigo-200 rounded-xl p-4">
                <div className="flex items-center gap-2 text-xs font-bold text-indigo-900 mb-2">
                  <BookOpenCheck className="w-4 h-4" />
                  Tally Double-Entry Voucher Posted: {selectedInvoice.voucher.voucherNo}
                </div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-indigo-700 border-b border-indigo-200">
                      <th className="text-left py-1">Ledger Account</th>
                      <th className="text-right py-1">Debit (Dr)</th>
                      <th className="text-right py-1">Credit (Cr)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-indigo-100">
                    {selectedInvoice.voucher.lines.map((vl) => (
                      <tr key={vl.id}>
                        <td className="py-1.5 font-medium text-slate-800">{vl.ledger.name}</td>
                        <td className="py-1.5 text-right tabular-nums">
                          {Number(vl.debit) > 0 ? formatINR(vl.debit) : "—"}
                        </td>
                        <td className="py-1.5 text-right tabular-nums">
                          {Number(vl.credit) > 0 ? formatINR(vl.credit) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
