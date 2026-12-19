"use client";

import { useState } from "react";
import { Building2, KeyRound, ShieldCheck, Users } from "lucide-react";
import { INDIAN_STATES } from "@/lib/states";

const DEMO_USERS = [
  {
    name: "Aarav Mehta",
    email: "owner@khataflow.in",
    role: "OWNER",
    desc: "Full access: Team, Settings, GST, Reports & Billing",
    badge: "bg-emerald-100 text-emerald-800",
  },
  {
    name: "Priya Sharma",
    email: "accountant@khataflow.in",
    role: "ACCOUNTANT",
    desc: "Vouchers, Ledgers, Trial Balance, P&L, Balance Sheet",
    badge: "bg-indigo-100 text-indigo-800",
  },
  {
    name: "Rohan Verma",
    email: "billing@khataflow.in",
    role: "BILLING_STAFF",
    desc: "Sales Invoices, Purchases, Parties & Inventory only",
    badge: "bg-amber-100 text-amber-800",
  },
  {
    name: "Neha Kapoor",
    email: "viewer@khataflow.in",
    role: "VIEWER",
    desc: "Read-only access to dashboards, invoices & reports",
    badge: "bg-slate-200 text-slate-800",
  },
];

export function AuthScreen({ onSuccess }: { onSuccess: () => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("owner@khataflow.in");
  const [password, setPassword] = useState("demo1234");
  const [name, setName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [gstin, setGstin] = useState("");
  const [stateCode, setStateCode] = useState("27");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitLogin(loginEmail: string, loginPass: string) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: loginEmail, password: loginPass }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Login failed");
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "login") {
      await submitLogin(email, password);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password, companyName, gstin, stateCode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Registration failed");
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-950 flex items-center justify-center p-4">
      <div className="w-full max-w-5xl grid md:grid-cols-2 gap-6 items-stretch">
        {/* Left: Product Overview & Multi-User Demo Switcher */}
        <div className="bg-slate-900/80 border border-slate-700/70 rounded-2xl p-7 text-slate-100 flex flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-medium mb-4">
              <ShieldCheck className="w-4 h-4" />
              Vyapar Simplicity + Tally Double-Entry
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-white">KhataFlow</h1>
            <p className="mt-2 text-sm text-slate-300 leading-relaxed">
              Multi-user GST billing, inventory, and double-entry accounting workspace where your
              owners, accountants, billing staff, and auditors collaborate on live company books.
            </p>

            <div className="mt-6">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                <Users className="w-4 h-4 text-emerald-400" />
                1-Click Demo Team Login (Password: demo1234)
              </div>
              <div className="space-y-2.5">
                {DEMO_USERS.map((u) => (
                  <button
                    key={u.email}
                    type="button"
                    disabled={loading}
                    onClick={() => submitLogin(u.email, "demo1234")}
                    className="w-full text-left p-3 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700/70 hover:border-emerald-500/50 transition flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-sm text-white">{u.name}</span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${u.badge}`}>
                          {u.role}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">{u.desc}</p>
                    </div>
                    <span className="text-xs text-emerald-400 font-medium shrink-0">Sign in →</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-800 text-xs text-slate-400 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-slate-500" />
            Demo Company: Apex Electronics & Traders (GSTIN: 27AABCA1234F1Z5)
          </div>
        </div>

        {/* Right: Login / Register Form */}
        <div className="bg-white rounded-2xl p-7 shadow-2xl flex flex-col justify-center">
          <div className="flex gap-2 p-1 bg-slate-100 rounded-xl mb-6">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className={`flex-1 py-2 text-sm font-medium rounded-lg transition ${
                mode === "login"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setError(null);
              }}
              className={`flex-1 py-2 text-sm font-medium rounded-lg transition ${
                mode === "register"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Create Business Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "register" && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Your Name
                    </label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Rajesh Patel"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Business Name
                    </label>
                    <input
                      type="text"
                      required
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="e.g. Patel Enterprises"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Home State (for GST)
                    </label>
                    <select
                      value={stateCode}
                      onChange={(e) => setStateCode(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      {INDIAN_STATES.map((s) => (
                        <option key={s.code} value={s.code}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      GSTIN (Optional)
                    </label>
                    <input
                      type="text"
                      value={gstin}
                      onChange={(e) => setGstin(e.target.value.toUpperCase())}
                      placeholder="27AABCA1234F1Z5"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.in"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 6 characters"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition"
            >
              <KeyRound className="w-4 h-4" />
              {loading
                ? "Please wait..."
                : mode === "login"
                  ? "Sign In to Workspace"
                  : "Create Account & Chart of Accounts"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
