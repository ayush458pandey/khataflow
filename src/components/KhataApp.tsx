"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  Building2,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  Scale,
  Settings,
  ShoppingBag,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { formatINR } from "@/lib/money";
import { AuthScreen } from "@/components/AuthScreen";
import { BillingView } from "@/components/BillingView";
import { PartiesItemsView } from "@/components/PartiesItemsView";
import { AccountingView } from "@/components/AccountingView";
import { ReportsView } from "@/components/ReportsView";
import { TeamSettingsView } from "@/components/TeamSettingsView";
import type {
  AccountGroup,
  AuditLog,
  AuthSession,
  Invoice,
  Item,
  LedgerBalance,
  Party,
  ReportsPayload,
  TeamMember,
  Voucher,
} from "@/components/types";

type NavTab =
  | "DASHBOARD"
  | "SALES"
  | "PURCHASES"
  | "PARTIES"
  | "ITEMS"
  | "VOUCHERS"
  | "LEDGERS"
  | "REPORTS"
  | "TEAM";

export function KhataApp() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [tab, setTab] = useState<NavTab>("DASHBOARD");
  const [autoOpenKind, setAutoOpenKind] = useState<"SALE" | "PURCHASE" | null>(null);
  const [autoPartyId, setAutoPartyId] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [statementLedgerId, setStatementLedgerId] = useState<string | null>(null);

  const [reports, setReports] = useState<ReportsPayload | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [groups, setGroups] = useState<AccountGroup[]>([]);
  const [ledgers, setLedgers] = useState<LedgerBalance[]>([]);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const loadWorkspaceData = useCallback(async (role?: string | null) => {
    const requests = [
      fetch("/api/reports", { cache: "no-store" }),
      fetch("/api/invoices", { cache: "no-store" }),
      fetch("/api/parties", { cache: "no-store" }),
      fetch("/api/items", { cache: "no-store" }),
      fetch("/api/vouchers", { cache: "no-store" }),
      fetch("/api/ledgers", { cache: "no-store" }),
      fetch("/api/team", { cache: "no-store" }),
    ];
    if (role === "OWNER" || role === "ACCOUNTANT") {
      requests.push(fetch("/api/audit?limit=100", { cache: "no-store" }));
    }

    const responses = await Promise.all(requests);
    const [repRes, invRes, parRes, itmRes, vouRes, ledRes, teamRes, audRes] = responses;

    if (repRes.ok) setReports(await repRes.json());
    if (invRes.ok) setInvoices((await invRes.json()).invoices ?? []);
    if (parRes.ok) setParties((await parRes.json()).parties ?? []);
    if (itmRes.ok) setItems((await itmRes.json()).items ?? []);
    if (vouRes.ok) setVouchers((await vouRes.json()).vouchers ?? []);
    if (ledRes.ok) {
      const ld = await ledRes.json();
      setGroups(ld.groups ?? []);
      setLedgers(ld.ledgers ?? []);
    }
    if (teamRes.ok) setMembers((await teamRes.json()).members ?? []);
    if (audRes?.ok) setAuditLogs((await audRes.json()).logs ?? []);
  }, []);

  const refreshAll = useCallback(async () => {
    setAuthError(null);
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as (AuthSession & { error?: string }) | null;
      if (!res.ok || !data) {
        throw new Error(data?.error || `Server error (${res.status})`);
      }
      setSession(data);
      if (data.authenticated && data.activeCompany) {
        await loadWorkspaceData(data.activeRole);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Could not connect to server");
    } finally {
      setLoadingAuth(false);
    }
  }, [loadWorkspaceData]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        const data = (await res.json().catch(() => null)) as (AuthSession & { error?: string }) | null;
        if (cancelled) return;
        if (!res.ok || !data) {
          throw new Error(data?.error || `Server error (${res.status})`);
        }
        setSession(data);
        if (data.authenticated && data.activeCompany) {
          await loadWorkspaceData(data.activeRole);
        }
      } catch (err) {
        if (!cancelled) {
          setAuthError(err instanceof Error ? err.message : "Could not connect to server");
        }
      } finally {
        if (!cancelled) {
          setLoadingAuth(false);
        }
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [loadWorkspaceData]);

  // Keep multi-user tabs fresh when switching back to the browser window
  useEffect(() => {
    if (!session?.authenticated || !session.activeCompany) return;
    let lastSync = Date.now();
    function onFocus() {
      if (Date.now() - lastSync < 5000) return;
      lastSync = Date.now();
      void loadWorkspaceData(session?.activeRole);
    }
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [session?.authenticated, session?.activeCompany, session?.activeRole, loadWorkspaceData]);

  async function handleSwitchCompany(companyId: string) {
    await fetch("/api/companies/switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ companyId }),
    });
    await refreshAll();
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setSession({ authenticated: false });
  }

  if (loadingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-200 text-sm">
        Loading KhataFlow workspace...
      </div>
    );
  }

  if (authError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 p-4">
        <div className="max-w-md w-full bg-white rounded-2xl p-6 shadow-xl space-y-4">
          <h2 className="text-lg font-bold text-rose-700">Database / Server Connection Error</h2>
          <p className="text-xs text-slate-600 break-words bg-slate-50 p-3 rounded-lg border border-slate-200 font-mono">
            {authError}
          </p>
          <p className="text-xs text-slate-500">
            Make sure <code>DATABASE_URL</code> and <code>AUTH_SECRET</code> are set in Vercel
            Environment Variables and you redeployed after saving them.
          </p>
          <button
            type="button"
            onClick={() => {
              setLoadingAuth(true);
              void refreshAll();
            }}
            className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!session?.authenticated || !session.activeCompany || !session.activeRole || !session.user) {
    return (
      <AuthScreen
        onSuccess={refreshAll}
        setupRequired={Boolean(session?.setupRequired)}
        allowSignup={Boolean(session?.allowSignup)}
      />
    );
  }

  const company = session.activeCompany;
  const role = session.activeRole;

  const navItems: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "DASHBOARD", label: "Dashboard", icon: LayoutDashboard },
    { id: "SALES", label: "Sales Vouchers / Invoices", icon: Receipt },
    { id: "PURCHASES", label: "Purchase Vouchers / Bills", icon: ShoppingBag },
    { id: "PARTIES", label: "Debtors & Creditors", icon: Users },
    { id: "ITEMS", label: "Inventory & Items", icon: Package },
    { id: "VOUCHERS", label: "Day Book / Vouchers", icon: Scale },
    { id: "LEDGERS", label: "Ledgers & Accounts", icon: BookOpen },
    { id: "REPORTS", label: "Financial Reports", icon: FileSpreadsheet },
    { id: "TEAM", label: "Team & Settings", icon: Settings },
  ];

  function openQuickBilling(targetKind: "SALE" | "PURCHASE", targetPartyId?: string) {
    setAutoPartyId(targetPartyId ?? null);
    setAutoOpenKind(targetKind);
    setTab(targetKind === "SALE" ? "SALES" : "PURCHASES");
    setMobileNavOpen(false);
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50">
      {/* Mobile Header */}
      <header className="lg:hidden sticky top-0 z-30 bg-slate-900 text-white px-4 py-3 flex items-center justify-between border-b border-slate-800 no-print">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation menu"
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="text-sm font-bold truncate">{company.name}</div>
            <div className="text-[10px] text-emerald-400 truncate">
              KhataFlow · {role}
            </div>
          </div>
        </div>
        {role !== "VIEWER" && (
          <button
            type="button"
            onClick={() => setTab("SALES")}
            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold shrink-0"
          >
            + Sale
          </button>
        )}
      </header>

      {/* Mobile Drawer Backdrop */}
      {mobileNavOpen && (
        <div
          onClick={() => setMobileNavOpen(false)}
          className="fixed inset-0 z-40 bg-slate-950/60 lg:hidden no-print"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-slate-900 text-slate-200 flex flex-col shrink-0 no-print transform transition-transform duration-200 ease-out lg:static lg:translate-x-0 ${
          mobileNavOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="p-5 border-b border-slate-800">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-lg font-bold text-white tracking-tight">KhataFlow</div>
              <div className="text-[11px] text-emerald-400 font-medium">
                Multi-User Billing + Tally Books
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close navigation menu"
              className="lg:hidden p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="mt-4">
            <label className="text-[10px] uppercase tracking-wider text-slate-400 block mb-1">
              Active Company
            </label>
            <div className="relative">
              <Building2 className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <select
                value={company.id}
                onChange={(e) => void handleSwitchCompany(e.target.value)}
                className="w-full pl-8 pr-2 py-1.5 text-xs bg-slate-800 border border-slate-700 rounded-lg text-white font-medium"
              >
                {(session.memberships ?? []).map((m) => (
                  <option key={m.company.id} value={m.company.id}>
                    {m.company.name} ({m.role})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setAutoOpenKind(null);
                  setAutoPartyId(null);
                  setTab(item.id);
                  setMobileNavOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition ${
                  active
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-slate-300 hover:bg-slate-800 hover:text-white"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white truncate">{session.user.name}</div>
              <div className="text-[10px] text-slate-400 truncate">{session.user.email}</div>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 text-emerald-400">
              {role}
            </span>
          </div>
          <button
            onClick={() => void handleLogout()}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
          >
            <LogOut className="w-3.5 h-3.5" />
            Switch User / Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 overflow-y-auto">
        {tab === "DASHBOARD" && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">{company.name}</h1>
                <p className="text-xs text-slate-500">
                  {company.gstin ? `GSTIN: ${company.gstin} · ` : ""}
                  {company.state} ({company.stateCode}) · Logged in as{" "}
                  <strong>{session.user.name}</strong> ({role})
                </p>
              </div>
              {role !== "VIEWER" && (
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => openQuickBilling("SALE")}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    + New Sales Voucher
                  </button>
                  <button
                    onClick={() => openQuickBilling("PURCHASE")}
                    className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                  >
                    + New Purchase Voucher
                  </button>
                  {(role === "OWNER" || role === "ACCOUNTANT") && (
                    <button
                      onClick={() => {
                        setAutoOpenKind(null);
                        setTab("VOUCHERS");
                      }}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                    >
                      + Post Double-Entry Voucher
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* KPI Grid */}
            {reports && (
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white p-5 rounded-2xl border border-slate-200">
                  <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
                    <span>Total To Collect (Receivables)</span>
                    <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
                  </div>
                  <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
                    {formatINR(reports.kpis.receivables)}
                  </div>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200">
                  <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
                    <span>Total To Pay (Payables)</span>
                    <ArrowUpRight className="w-4 h-4 text-rose-600" />
                  </div>
                  <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
                    {formatINR(reports.kpis.payables)}
                  </div>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200">
                  <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
                    <span>Cash & Bank Balance</span>
                    <Wallet className="w-4 h-4 text-indigo-600" />
                  </div>
                  <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
                    {formatINR(reports.kpis.cashAndBank)}
                  </div>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200">
                  <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
                    <span>Total Sales</span>
                    <Receipt className="w-4 h-4 text-emerald-600" />
                  </div>
                  <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
                    {formatINR(reports.kpis.totalSales)}
                  </div>
                </div>
              </div>
            )}

            <div className="grid lg:grid-cols-3 gap-6">
              {/* Open Invoices */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <div className="font-bold text-sm text-slate-900">Pending Collections & Bills</div>
                {!reports || reports.openInvoices.length === 0 ? (
                  <p className="text-xs text-slate-400">All invoices are settled.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {reports.openInvoices.map((inv) => (
                      <div key={inv.id} className="py-2.5 flex items-center justify-between text-xs">
                        <div>
                          <div className="font-semibold text-slate-900">{inv.invoiceNo}</div>
                          <div className="text-slate-500">{inv.party.name}</div>
                        </div>
                        <div className="text-right font-semibold tabular-nums">
                          {formatINR(Number(inv.grandTotal) - Number(inv.paidAmount))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Low Stock Alerts */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-500" />
                  Inventory Alerts
                </div>
                {!reports || reports.lowStock.length === 0 ? (
                  <p className="text-xs text-slate-400">All stock levels are healthy.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {reports.lowStock.map((it) => (
                      <div key={it.id} className="py-2.5 flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800">{it.name}</span>
                        <span className="font-bold text-rose-600 tabular-nums">
                          {it.stockQty} {it.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Multi-User Team Feed */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
                  <Activity className="w-4 h-4 text-emerald-600" />
                  Recent Team Activity
                </div>
                <div className="divide-y divide-slate-100">
                  {(reports?.recentLogs ?? []).slice(0, 6).map((log) => (
                    <div key={log.id} className="py-2 text-xs">
                      <span className="font-semibold text-slate-900">{log.userName}</span>{" "}
                      <span className="text-slate-600">{log.summary}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === "SALES" && (
          <BillingView
            key={`SALE-${autoOpenKind === "SALE" ? autoPartyId || "open" : "list"}`}
            kind="SALE"
            defaultOpen={autoOpenKind === "SALE"}
            defaultPartyId={autoOpenKind === "SALE" ? autoPartyId : null}
            company={company}
            role={role}
            invoices={invoices}
            parties={parties}
            items={items}
            onOpenOtherKind={() => openQuickBilling("PURCHASE")}
            onRefresh={refreshAll}
          />
        )}

        {tab === "PURCHASES" && (
          <BillingView
            key={`PURCHASE-${autoOpenKind === "PURCHASE" ? autoPartyId || "open" : "list"}`}
            kind="PURCHASE"
            defaultOpen={autoOpenKind === "PURCHASE"}
            defaultPartyId={autoOpenKind === "PURCHASE" ? autoPartyId : null}
            company={company}
            role={role}
            invoices={invoices}
            parties={parties}
            items={items}
            onOpenOtherKind={() => openQuickBilling("SALE")}
            onRefresh={refreshAll}
          />
        )}

        {(tab === "PARTIES" || tab === "ITEMS") && (
          <PartiesItemsView
            mode={tab}
            role={role}
            parties={parties}
            items={items}
            onRefresh={refreshAll}
            onOpenLedger={(ledgerId) => {
              setStatementLedgerId(ledgerId);
              setTab("LEDGERS");
            }}
            onCreateVoucherForParty={(party) => {
              openQuickBilling(party.type === "SUPPLIER" ? "PURCHASE" : "SALE", party.id);
            }}
          />
        )}

        {(tab === "VOUCHERS" || tab === "LEDGERS") && (
          <AccountingView
            mode={tab}
            role={role}
            vouchers={vouchers}
            groups={groups}
            ledgers={ledgers}
            statementLedgerId={statementLedgerId}
            onSelectStatement={(id) => setStatementLedgerId(id)}
            onClearStatement={() => setStatementLedgerId(null)}
            onOpenQuickBilling={openQuickBilling}
            onRefresh={refreshAll}
          />
        )}

        {tab === "REPORTS" && <ReportsView reports={reports} />}

        {tab === "TEAM" && (
          <TeamSettingsView
            company={company}
            role={role}
            currentUser={session.user}
            members={members}
            auditLogs={auditLogs}
            onRefresh={refreshAll}
          />
        )}
      </main>
    </div>
  );
}
