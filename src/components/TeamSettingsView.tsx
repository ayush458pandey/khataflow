"use client";

import { useState } from "react";
import { Building2, History, KeyRound, Pencil, Plus, Shield, Trash2, UserPlus } from "lucide-react";
import { INDIAN_STATES } from "@/lib/states";
import type { AuditLog, Company, Role, TeamMember } from "@/components/types";

export function TeamSettingsView({
  company,
  role,
  currentUser,
  members,
  auditLogs,
  onRefresh,
}: {
  company: Company;
  role: Role;
  currentUser: { id: string; name: string; email: string };
  members: TeamMember[];
  auditLogs: AuditLog[];
  onRefresh: () => Promise<void>;
}) {
  const isOwner = role === "OWNER";
  const canAudit = role === "OWNER" || role === "ACCOUNTANT";

  // My Login & Security form
  const [myName, setMyName] = useState(currentUser.name);
  const [myEmail, setMyEmail] = useState(currentUser.email);
  const [currPass, setCurrPass] = useState("");
  const [newPass, setNewPass] = useState("");

  // Add member form
  const [mName, setMName] = useState("");
  const [mEmail, setMEmail] = useState("");
  const [mPassword, setMPassword] = useState("welcome123");
  const [mRole, setMRole] = useState<Role>("BILLING_STAFF");

  // Company edit form
  const [cName, setCName] = useState(company.name);
  const [cGstin, setCGstin] = useState(company.gstin || "");
  const [cStateCode, setCStateCode] = useState(company.stateCode);
  const [cAddress, setCAddress] = useState(company.address || "");
  const [cPrefix, setCPrefix] = useState(company.invoicePrefix);

  // New company modal state
  const [showNewCompany, setShowNewCompany] = useState(false);
  const [newCompName, setNewCompName] = useState("");
  const [newCompGstin, setNewCompGstin] = useState("");
  const [newCompState, setNewCompState] = useState("27");

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [resetConfirm, setResetConfirm] = useState("");

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch("/api/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: mName,
          email: mEmail,
          password: mPassword,
          role: mRole,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not add member");
      setMName("");
      setMEmail("");
      setMsg(
        data.createdNewUser
          ? "Created coworker account and added to company."
          : "Existing user added to company."
      );
      await onRefresh();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleRoleChange(membershipId: string, newRole: Role) {
    setErr(null);
    const res = await fetch("/api/team", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ membershipId, role: newRole }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErr(data.error || "Failed to update role");
      return;
    }
    await onRefresh();
  }

  async function handleRemoveMember(membershipId: string) {
    if (!confirm("Remove this team member from the company?")) return;
    setErr(null);
    const res = await fetch(`/api/team?membershipId=${membershipId}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      setErr(data.error || "Failed to remove member");
      return;
    }
    await onRefresh();
  }

  async function handleRenameMember(member: TeamMember) {
    const nextName = prompt(`Enter display name for ${member.user.email}:`, member.user.name);
    if (!nextName || !nextName.trim() || nextName.trim() === member.user.name) return;
    setErr(null);
    setMsg(null);
    const res = await fetch("/api/team", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ membershipId: member.id, name: nextName.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErr(data.error || "Failed to rename member");
      return;
    }
    if (member.user.id === currentUser.id) {
      setMyName(nextName.trim());
    }
    setMsg(`Updated name to ${nextName.trim()}.`);
    await onRefresh();
  }

  async function handleResetPassword(member: TeamMember) {
    const nextPassword = prompt(`Enter new password (min 6 chars) for ${member.user.name}:`);
    if (!nextPassword) return;
    setErr(null);
    setMsg(null);
    const res = await fetch("/api/team", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ membershipId: member.id, newPassword: nextPassword }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErr(data.error || "Failed to reset password");
      return;
    }
    setMsg(`Password updated for ${member.user.name}.`);
  }

  async function handleSaveMyAccount(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: myName,
          email: myEmail,
          currentPassword: currPass,
          newPassword: newPass || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update login");
      setCurrPass("");
      setNewPass("");
      setMsg("Your login email/password has been updated.");
      await onRefresh();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleResetBooks(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch("/api/companies/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmText: resetConfirm.trim(), removeDemoStaff: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to clear data");
      setResetConfirm("");
      setMsg("All pre-uploaded invoices, vouchers, parties, items, and demo staff have been deleted.");
      await onRefresh();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveCompany(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch("/api/companies", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: cName,
          gstin: cGstin,
          stateCode: cStateCode,
          address: cAddress,
          invoicePrefix: cPrefix,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update company");
      setMsg("Company GST profile updated.");
      await onRefresh();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateCompany(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/companies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newCompName,
          gstin: newCompGstin,
          stateCode: newCompState,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create company");
      setShowNewCompany(false);
      setNewCompName("");
      setNewCompGstin("");
      await onRefresh();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Shield className="w-5 h-5 text-emerald-600" />
            Team Collaboration, Permissions & Company Settings
          </h2>
          <p className="text-xs text-slate-500">
            Multiple people can work on {company.name} simultaneously with role-based permissions and audit tracking.
          </p>
        </div>
        <button
          onClick={() => setShowNewCompany((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
        >
          <Plus className="w-4 h-4" />
          New Company / Branch
        </button>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
          {err}
        </div>
      )}

      {showNewCompany && (
        <form
          onSubmit={handleCreateCompany}
          className="bg-white rounded-xl border border-emerald-300 p-5 space-y-3 shadow-sm"
        >
          <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-emerald-600" />
            Create Another Business / Branch (Multi-Company)
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              placeholder="Business Name"
              value={newCompName}
              onChange={(e) => setNewCompName(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              placeholder="GSTIN (optional)"
              value={newCompGstin}
              onChange={(e) => setNewCompGstin(e.target.value.toUpperCase())}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <select
              value={newCompState}
              onChange={(e) => setNewCompState(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              {INDIAN_STATES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewCompany(false)}
              className="px-3 py-1.5 text-xs border rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-1.5 text-xs bg-emerald-600 text-white rounded-lg font-semibold"
            >
              Create & Switch
            </button>
          </div>
        </form>
      )}

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Team Members */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="font-bold text-sm text-slate-900">Team Members ({members.length})</div>

          <div className="divide-y divide-slate-100">
            {members.map((m) => (
              <div key={m.id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-sm text-slate-900">
                    {m.user.name}{" "}
                    {m.user.id === currentUser.id && (
                      <span className="text-[10px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                        You
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500">{m.user.email}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  {isOwner ? (
                    <>
                      <select
                        value={m.role}
                        onChange={(e) => void handleRoleChange(m.id, e.target.value as Role)}
                        className="px-2 py-1 text-xs border border-slate-300 rounded-lg font-medium"
                      >
                        <option value="OWNER">OWNER</option>
                        <option value="ACCOUNTANT">ACCOUNTANT</option>
                        <option value="BILLING_STAFF">BILLING_STAFF</option>
                        <option value="VIEWER">VIEWER</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => void handleRenameMember(m)}
                        className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg"
                        title="Rename member"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleResetPassword(m)}
                        className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg"
                        title="Reset password"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => void handleRemoveMember(m.id)}
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                        title="Remove member"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  ) : (
                    <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
                      {m.role}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {isOwner && (
            <form
              onSubmit={handleAddMember}
              className="pt-4 border-t border-slate-200 space-y-3"
            >
              <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <UserPlus className="w-4 h-4 text-emerald-600" />
                Add / Provision Team Member
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  placeholder="Full Name"
                  value={mName}
                  onChange={(e) => setMName(e.target.value)}
                  className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="email"
                  required
                  placeholder="Email address"
                  value={mEmail}
                  onChange={(e) => setMEmail(e.target.value)}
                  className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  placeholder="Initial Password"
                  value={mPassword}
                  onChange={(e) => setMPassword(e.target.value)}
                  className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                />
                <select
                  value={mRole}
                  onChange={(e) => setMRole(e.target.value as Role)}
                  className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="BILLING_STAFF">BILLING_STAFF</option>
                  <option value="ACCOUNTANT">ACCOUNTANT</option>
                  <option value="VIEWER">VIEWER</option>
                  <option value="OWNER">OWNER</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                Add Member to {company.name}
              </button>
            </form>
          )}
        </div>

        {/* Business Profile & GST */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="font-bold text-sm text-slate-900">Business & GST Profile</div>
          <form onSubmit={handleSaveCompany} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Business Name</label>
              <input
                type="text"
                disabled={!isOwner}
                value={cName}
                onChange={(e) => setCName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">GSTIN</label>
                <input
                  type="text"
                  disabled={!isOwner}
                  value={cGstin}
                  onChange={(e) => setCGstin(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Home State (GST)
                </label>
                <select
                  disabled={!isOwner}
                  value={cStateCode}
                  onChange={(e) => setCStateCode(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
                >
                  {INDIAN_STATES.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Invoice Prefix
                </label>
                <input
                  type="text"
                  disabled={!isOwner}
                  value={cPrefix}
                  onChange={(e) => setCPrefix(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Address</label>
                <input
                  type="text"
                  disabled={!isOwner}
                  value={cAddress}
                  onChange={(e) => setCAddress(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
                />
              </div>
            </div>
            {isOwner && (
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold"
              >
                Save Company Settings
              </button>
            )}
          </form>
        </div>
      </div>

      {/* My Login & Security */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
        <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-emerald-600" />
          My Login & Security
        </div>
        <form onSubmit={handleSaveMyAccount} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Your Name</label>
            <input
              type="text"
              required
              value={myName}
              onChange={(e) => setMyName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Login Email</label>
            <input
              type="email"
              required
              value={myEmail}
              onChange={(e) => setMyEmail(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Current Password (only for email/password change)
            </label>
            <input
              type="password"
              placeholder="Needed if changing email/password"
              value={currPass}
              onChange={(e) => setCurrPass(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              New Password (Optional)
            </label>
            <input
              type="password"
              placeholder="Min 6 chars"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              Update My Credentials
            </button>
          </div>
        </form>
      </div>

      {/* Danger Zone: Clear All Pre-Uploaded / Demo Data */}
      {isOwner && (
        <div className="bg-rose-50/70 rounded-xl border border-rose-200 p-5 space-y-3">
          <div className="font-bold text-sm text-rose-900">
            Clear All Pre-Uploaded Data & Start Fresh
          </div>
          <p className="text-xs text-rose-700">
            Permanently deletes all invoices, purchase bills, payments, vouchers, parties, inventory
            items, and demo staff accounts for <strong>{company.name}</strong>, resetting invoice
            numbering to <code>0001</code> while keeping your Owner login and Chart of Accounts.
          </p>
          <form onSubmit={handleResetBooks} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={resetConfirm}
              onChange={(e) => setResetConfirm(e.target.value)}
              placeholder='Type "RESET" to confirm'
              className="px-3 py-2 text-xs border border-rose-300 rounded-lg bg-white w-48"
            />
            <button
              type="submit"
              disabled={busy || resetConfirm.trim() !== "RESET"}
              className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-xs font-semibold"
            >
              Delete All Invoices & Sample Data
            </button>
          </form>
        </div>
      )}

      {/* Audit Log */}
      {canAudit && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
            <History className="w-4 h-4 text-indigo-600" />
            Multi-User Audit Trail
          </div>
          <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
            {auditLogs.map((log) => (
              <div key={log.id} className="py-2.5 flex items-start justify-between gap-4 text-xs">
                <div>
                  <span className="font-semibold text-slate-900">{log.userName}</span>{" "}
                  <span className="text-slate-600">— {log.summary}</span>
                </div>
                <span className="text-slate-400 whitespace-nowrap">
                  {new Date(log.createdAt).toLocaleString("en-IN")}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
