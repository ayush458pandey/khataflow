"use client";

import { useState } from "react";
import { AlertTriangle, BookOpen, Package, Pencil, Plus, Trash2, Users, X } from "lucide-react";
import { formatINR } from "@/lib/money";
import { INDIAN_STATES } from "@/lib/states";
import type { Item, Party, Role } from "@/components/types";

export function PartiesItemsView({
  mode,
  role,
  parties,
  items,
  onRefresh,
  onOpenLedger,
  onCreateVoucherForParty,
}: {
  mode: "PARTIES" | "ITEMS";
  role: Role;
  parties: Party[];
  items: Item[];
  onRefresh: () => Promise<void>;
  onOpenLedger: (ledgerId: string) => void;
  onCreateVoucherForParty?: (party: Party) => void;
}) {
  const canEdit = role !== "VIEWER";
  const canDelete = role === "OWNER" || role === "ACCOUNTANT";
  const [showModal, setShowModal] = useState(false);
  const [editingPartyId, setEditingPartyId] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Party form
  const [pName, setPName] = useState("");
  const [pType, setPType] = useState<"CUSTOMER" | "SUPPLIER" | "BOTH">("CUSTOMER");
  const [pPhone, setPPhone] = useState("");
  const [pGstin, setPGstin] = useState("");
  const [pStateCode, setPStateCode] = useState("27");
  const [pAddress, setPAddress] = useState("");

  // Item form
  const [iName, setIName] = useState("");
  const [iType, setIType] = useState<"GOODS" | "SERVICE">("GOODS");
  const [iHsn, setIHsn] = useState("");
  const [iUnit, setIUnit] = useState("PCS");
  const [iSalePrice, setISalePrice] = useState("0");
  const [iPurPrice, setIPurPrice] = useState("0");
  const [iGst, setIGst] = useState("18");
  const [iStock, setIStock] = useState("0");
  const [iLowAt, setILowAt] = useState("5");

  function openAddParty() {
    setEditingPartyId(null);
    setPName("");
    setPType("CUSTOMER");
    setPPhone("");
    setPGstin("");
    setPStateCode("27");
    setPAddress("");
    setError(null);
    setShowModal(true);
  }

  function openEditParty(p: Party) {
    setEditingPartyId(p.id);
    setPName(p.name);
    setPType(p.type);
    setPPhone(p.phone || "");
    setPGstin(p.gstin || "");
    setPStateCode(p.stateCode || "27");
    setPAddress(p.address || "");
    setError(null);
    setShowModal(true);
  }

  function openAddItem() {
    setEditingItemId(null);
    setIName("");
    setIType("GOODS");
    setIHsn("");
    setIUnit("PCS");
    setISalePrice("0");
    setIPurPrice("0");
    setIGst("18");
    setIStock("0");
    setILowAt("5");
    setError(null);
    setShowModal(true);
  }

  function openEditItem(it: Item) {
    setEditingItemId(it.id);
    setIName(it.name);
    setIType(it.itemType);
    setIHsn(it.hsnCode || "");
    setIUnit(it.unit);
    setISalePrice(String(it.salePrice));
    setIPurPrice(String(it.purchasePrice));
    setIGst(String(it.gstRate));
    setIStock(String(it.stockQty));
    setILowAt(String(it.lowStockAt));
    setError(null);
    setShowModal(true);
  }

  async function handleSaveParty(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/parties", {
        method: editingPartyId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingPartyId ? { id: editingPartyId } : {}),
          name: pName,
          type: pType,
          phone: pPhone,
          gstin: pGstin,
          stateCode: pStateCode,
          address: pAddress,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save party");
      setShowModal(false);
      setEditingPartyId(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save party");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveItem(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/items", {
        method: editingItemId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingItemId ? { id: editingItemId } : {}),
          name: iName,
          itemType: iType,
          hsnCode: iHsn,
          unit: iUnit,
          salePrice: Number(iSalePrice),
          purchasePrice: Number(iPurPrice),
          gstRate: Number(iGst),
          stockQty: Number(iStock),
          lowStockAt: Number(iLowAt),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save item");
      setShowModal(false);
      setEditingItemId(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save item");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteParty(party: Party) {
    if (!confirm(`Delete party "${party.name}"? This also deletes its unused ledger.`)) return;
    setActionError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/parties?id=${encodeURIComponent(party.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete party");
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not delete party");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteItem(item: Item) {
    if (!confirm(`Delete item "${item.name}"? Past invoices will keep their item text.`)) return;
    setActionError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/items?id=${encodeURIComponent(item.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete item");
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not delete item");
    } finally {
      setBusy(false);
    }
  }

  if (mode === "PARTIES") {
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
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <Users className="w-5 h-5 text-emerald-600" />
              Parties (Debtors / Customers & Creditors / Suppliers)
            </h2>
            <p className="text-xs text-slate-500">
              Debtors / Customers map to Sundry Debtors and Creditors / Suppliers map to Sundry Creditors.
            </p>
          </div>
          {canEdit && (
            <button
              onClick={openAddParty}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
            >
              <Plus className="w-4 h-4" />
              Add Party
            </button>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="text-left py-3 px-4">Party Name</th>
                <th className="text-left py-3 px-4">Type</th>
                <th className="text-left py-3 px-4">State</th>
                <th className="text-left py-3 px-4">GSTIN</th>
                <th className="text-left py-3 px-4">Phone</th>
                <th className="text-right py-3 px-4">Closing Balance</th>
                <th className="text-right py-3 px-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {parties.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-semibold text-slate-900">{p.name}</td>
                  <td className="py-3 px-4">
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                      {p.type === "CUSTOMER"
                        ? "Debtor / Customer"
                        : p.type === "SUPPLIER"
                          ? "Creditor / Supplier"
                          : "Debtor & Creditor"}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600">
                    {p.state} ({p.stateCode})
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-600">{p.gstin || "—"}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">{p.phone || "—"}</td>
                  <td className="py-3 px-4 text-right font-semibold tabular-nums">
                    {formatINR(p.balance)}{" "}
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        p.balanceType === "DR"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-rose-50 text-rose-700"
                      }`}
                    >
                      {p.balanceType === "DR" ? "To Collect (Dr)" : "To Pay (Cr)"}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      {canEdit && onCreateVoucherForParty && (
                        <button
                          onClick={() => onCreateVoucherForParty(p)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs font-semibold"
                        >
                          <Plus className="w-3 h-3" />
                          {p.type === "SUPPLIER" ? "Purchase" : "Sale"}
                        </button>
                      )}
                      {p.ledger && (
                        <button
                          onClick={() => onOpenLedger(p.ledger!.id)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          Khata
                        </button>
                      )}
                      {canEdit && (
                        <button
                          disabled={busy}
                          onClick={() => openEditParty(p)}
                          title="Edit party"
                          className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          disabled={busy}
                          onClick={() => void handleDeleteParty(p)}
                          title="Delete unused party"
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 disabled:opacity-40"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {showModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl w-full max-w-lg p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">
                  {editingPartyId ? "Edit Debtor / Creditor" : "Add Debtor / Creditor"}
                </h3>
                <button onClick={() => setShowModal(false)}>
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleSaveParty} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Party Name</label>
                    <input
                      type="text"
                      required
                      value={pName}
                      onChange={(e) => setPName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Party Type</label>
                    <select
                      value={pType}
                      onChange={(e) => setPType(e.target.value as "CUSTOMER" | "SUPPLIER" | "BOTH")}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    >
                      <option value="CUSTOMER">Debtor / Customer</option>
                      <option value="SUPPLIER">Creditor / Supplier</option>
                      <option value="BOTH">Both (Debtor & Creditor)</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">State (GST Place of Supply)</label>
                    <select
                      value={pStateCode}
                      onChange={(e) => setPStateCode(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    >
                      {INDIAN_STATES.map((s) => (
                        <option key={s.code} value={s.code}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">GSTIN (Optional)</label>
                    <input
                      type="text"
                      value={pGstin}
                      onChange={(e) => setPGstin(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Phone</label>
                    <input
                      type="text"
                      value={pPhone}
                      onChange={(e) => setPPhone(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Address</label>
                    <input
                      type="text"
                      value={pAddress}
                      onChange={(e) => setPAddress(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                {error && <div className="text-xs text-rose-600">{error}</div>}
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowModal(false)}
                    className="px-4 py-2 text-sm border rounded-lg"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 text-sm bg-emerald-600 text-white rounded-lg font-semibold"
                  >
                    {busy ? "Saving..." : "Save Party & Ledger"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Package className="w-5 h-5 text-emerald-600" />
            Inventory & Services Catalog
          </h2>
          <p className="text-xs text-slate-500">
            Stock automatically increases on Purchase Bills and decreases on Sales Invoices.
          </p>
        </div>
        {canEdit && (
          <button
            onClick={openAddItem}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
          >
            <Plus className="w-4 h-4" />
            Add Item / Service
          </button>
        )}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="text-left py-3 px-4">Item Name</th>
              <th className="text-left py-3 px-4">Type</th>
              <th className="text-left py-3 px-4">HSN/SAC</th>
              <th className="text-right py-3 px-4">Sale Price</th>
              <th className="text-right py-3 px-4">Purchase Price</th>
              <th className="text-right py-3 px-4">GST %</th>
              <th className="text-right py-3 px-4">Current Stock</th>
              {(canEdit || canDelete) && <th className="text-right py-3 px-4">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((it) => {
              const isLow = it.itemType === "GOODS" && Number(it.stockQty) <= Number(it.lowStockAt);
              return (
                <tr key={it.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-semibold text-slate-900">{it.name}</td>
                  <td className="py-3 px-4">
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                      {it.itemType}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-600">{it.hsnCode || "—"}</td>
                  <td className="py-3 px-4 text-right tabular-nums">{formatINR(it.salePrice)}</td>
                  <td className="py-3 px-4 text-right tabular-nums text-slate-600">
                    {formatINR(it.purchasePrice)}
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums">{it.gstRate}%</td>
                  <td className="py-3 px-4 text-right tabular-nums">
                    {it.itemType === "SERVICE" ? (
                      <span className="text-xs text-slate-400">Service</span>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          isLow ? "text-rose-600" : "text-slate-900"
                        }`}
                      >
                        {isLow && <AlertTriangle className="w-3.5 h-3.5" />}
                        {it.stockQty} {it.unit}
                      </span>
                    )}
                  </td>
                  {(canEdit || canDelete) && (
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {canEdit && (
                          <button
                            disabled={busy}
                            onClick={() => openEditItem(it)}
                            title="Edit item"
                            className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            disabled={busy}
                            onClick={() => void handleDeleteItem(it)}
                            title="Delete item"
                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 disabled:opacity-40"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">
                {editingItemId ? "Edit Inventory Item / Service" : "Add Inventory Item / Service"}
              </h3>
              <button onClick={() => setShowModal(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveItem} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Item Name</label>
                  <input
                    type="text"
                    required
                    value={iName}
                    onChange={(e) => setIName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Type</label>
                  <select
                    value={iType}
                    onChange={(e) => setIType(e.target.value as "GOODS" | "SERVICE")}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="GOODS">Goods (Tracked Stock)</option>
                    <option value="SERVICE">Service</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">HSN / SAC</label>
                  <input
                    type="text"
                    value={iHsn}
                    onChange={(e) => setIHsn(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Unit</label>
                  <input
                    type="text"
                    value={iUnit}
                    onChange={(e) => setIUnit(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">GST Rate %</label>
                  <select
                    value={iGst}
                    onChange={(e) => setIGst(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    {[0, 5, 12, 18, 28].map((r) => (
                      <option key={r} value={r}>
                        {r}%
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Sale Price (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={iSalePrice}
                    onChange={(e) => setISalePrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Purchase Price (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={iPurPrice}
                    onChange={(e) => setIPurPrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              {iType === "GOODS" && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Opening Stock Qty</label>
                    <input
                      type="number"
                      step="0.01"
                      value={iStock}
                      onChange={(e) => setIStock(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Low Stock Alert At</label>
                    <input
                      type="number"
                      step="0.01"
                      value={iLowAt}
                      onChange={(e) => setILowAt(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              )}
              {error && <div className="text-xs text-rose-600">{error}</div>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-sm border rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm bg-emerald-600 text-white rounded-lg font-semibold"
                >
                  {busy ? "Saving..." : "Save Item"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
