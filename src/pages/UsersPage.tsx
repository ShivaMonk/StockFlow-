import React, { useState } from 'react';
import {
  CheckSquare,
  KeyRound,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useInventory } from '../contexts/InventoryContext';
import { formatNZDateTime } from '../lib/format';
import { inviteUser, updateUserAccess } from '../lib/inventoryService';
import type { UserRole } from '../types/inventory';

const ROLES: UserRole[] = ['Administrator', 'Warehouse Manager', 'Warehouse Staff', 'Accounts'];

const FUNCTIONAL_CHECKLIST = [
  'Initialize 10 Global Waves NZ sample products & Auckland Main warehouse (0 initial operational transactions).',
  'Verify Dashboard starts at 0 operational transactions and updates live after every action.',
  'Create Purchase Order -> verify Incoming Stock increases while Available Stock does NOT increase.',
  'Confirm Goods Receipt (partial & full, with damaged/missing qty) -> verify System Stock, Available Stock, Location Occupancy, and Ledger entries update atomically.',
  'Attempt duplicate Receipt confirmation -> verify idempotency key blocks double-counting.',
  'Create Dispatch Order with Stock Reservation -> verify Reserved Stock increases and Available Stock decreases.',
  'Attempt Dispatch exceeding Available Stock -> verify negative stock prevention blocks unauthorized deduction.',
  'Confirm Dispatch with courier & tracking -> verify atomic deduction, reservation fulfillment, and low/out-of-stock notification.',
  'Start Cycle Count (Blind Count enabled) -> enter physical counts & recount -> verify System Stock does NOT change until Manager/Admin approves.',
  'Request Stock Adjustment -> verify Manager/Admin approval gate updates ledger and previous/new balances.',
  'Execute Location-to-Location Stock Transfer -> verify zero net change to total company inventory.',
  'Test Customer Return (Sellable vs Damaged) -> verify approval workflow updates sellable vs damaged stock correctly.',
  'Test USB & Camera Barcode Scanner -> verify successful and failed scans log to Dashboard activity card & duplicate cooldown works.',
  'Verify Product Deletion Guard -> permanently deleting a product with transaction history is blocked (UI + Firestore Rules); archiving is allowed.',
  'Export Selected & All rows in CSV, Excel (.xlsx), and PDF across Product Catalogue and all 14 Inventory Reports.',
  'Test RBAC enforcement -> Accounts role cannot write stock; Warehouse Staff cannot approve adjustments/stocktakes.',
];

export const UsersPage: React.FC = () => {
  const { profile, isAdmin, triggerPasswordReset } = useAuth();
  const { users, invitations, auditLogs } = useInventory();

  const [tab, setTab] = useState<'users' | 'audit' | 'checklist'>('users');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('Warehouse Staff');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [checkedItems, setCheckedItems] = useState<Set<number>>(new Set());

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setBusy(true);
    setFeedback(null);
    try {
      await inviteUser(profile, {
        email: inviteEmail,
        displayName: inviteName,
        role: inviteRole,
      });
      setFeedback({
        type: 'ok',
        text: `Invitation recorded for ${inviteEmail} (${inviteRole}). Once they sign in with Google, assign or verify their active role below.`,
      });
      setInviteEmail('');
      setInviteName('');
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Invitation failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordReset = async (email: string) => {
    setFeedback(null);
    try {
      await triggerPasswordReset(email);
      setFeedback({
        type: 'ok',
        text: `Password reset email dispatched to ${email} (applies if Email/Password auth is enabled alongside Google Sign-In in Firebase Console).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to send password reset email.',
      });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            User Management, Audit Trail & QA
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Four-role RBAC enforced at Firestore Security Rules level, immutable user activity log, and functional testing checklist.
          </p>
        </div>

        <div className="inline-flex p-1 bg-slate-200/70 dark:bg-[#111A2E] rounded-lg">
          {(
            [
              ['users', `Users & Roles (${users.length})`],
              ['audit', `Activity History (${auditLogs.length})`],
              ['checklist', 'QA Checklist'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                tab === k
                  ? 'bg-white dark:bg-[#065F46] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          className={`text-xs font-medium px-4 py-3 rounded-lg border flex items-center justify-between ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
              : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-5">
          {/* Role Matrix Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            {[
              {
                role: 'Administrator',
                desc: 'Full system access, user roles, account activation, warehouse setup, approvals, and JSON backups.',
              },
              {
                role: 'Warehouse Manager',
                desc: 'Manage products, POs, locations, approve stocktakes/adjustments/returns, and view full audit logs.',
              },
              {
                role: 'Warehouse Staff',
                desc: 'Execute receiving, picking/dispatch, barcode scans, stocktakes, transfers, and submit adjustment requests.',
              },
              {
                role: 'Accounts',
                desc: 'Read-only access to dashboards, valuation, movement ledger, and all 14 exportable financial/stock reports.',
              },
            ].map((item) => (
              <div
                key={item.role}
                className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1"
              >
                <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                  <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  {item.role}
                </div>
                <p className="text-slate-500 dark:text-slate-400 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Users Table */}
            <div className="lg:col-span-8 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">
                Registered Accounts ({users.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-[#0D1628] border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                      <th className="p-3 font-medium">User</th>
                      <th className="p-3 font-medium">Role</th>
                      <th className="p-3 font-medium">Status</th>
                      <th className="p-3 font-medium">Last Login (NZT)</th>
                      <th className="p-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {users.map((u) => (
                      <tr key={u.uid}>
                        <td className="p-3">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {u.displayName}
                          </div>
                          <div className="text-[11px] text-slate-500">{u.email}</div>
                        </td>
                        <td className="p-3">
                          {isAdmin && u.uid !== profile?.uid ? (
                            <select
                              value={u.role}
                              onChange={(e) =>
                                profile &&
                                void updateUserAccess(profile, u, {
                                  role: e.target.value as UserRole,
                                }).then(() =>
                                  setFeedback({
                                    type: 'ok',
                                    text: `Updated role for ${u.email} to ${e.target.value}.`,
                                  })
                                )
                              }
                              className="px-2 py-1 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded"
                            >
                              {ROLES.map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="font-medium text-emerald-700 dark:text-emerald-400">
                              {u.role}
                            </span>
                          )}
                        </td>
                        <td className="p-3 capitalize font-semibold">
                          <span
                            className={
                              u.status === 'active'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }
                          >
                            {u.status}
                          </span>
                        </td>
                        <td className="p-3 font-mono text-slate-500 tabular-nums">
                          {formatNZDateTime(u.lastLoginAt || u.updatedAt)}
                        </td>
                        <td className="p-3 text-right whitespace-nowrap space-x-1.5">
                          {isAdmin && (
                            <button
                              type="button"
                              title="Send Password Reset Email"
                              onClick={() => void handlePasswordReset(u.email)}
                              className="inline-flex items-center gap-1 px-2 py-1 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              <KeyRound className="w-3 h-3" />
                              Reset
                            </button>
                          )}
                          {isAdmin && u.uid !== profile?.uid && (
                            <button
                              type="button"
                              onClick={() =>
                                profile &&
                                void updateUserAccess(profile, u, {
                                  status: u.status === 'active' ? 'inactive' : 'active',
                                }).then(() =>
                                  setFeedback({
                                    type: 'ok',
                                    text: `${u.status === 'active' ? 'Deactivated' : 'Activated'} ${u.email}.`,
                                  })
                                )
                              }
                              className={`px-2.5 py-1 rounded font-medium ${
                                u.status === 'active'
                                  ? 'text-red-700 border border-red-200 dark:border-red-900'
                                  : 'text-white bg-[#065F46]'
                              }`}
                            >
                              {u.status === 'active' ? 'Deactivate' : 'Activate'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Invite User Form (Admin Only) */}
            <div className="lg:col-span-4 space-y-4">
              {isAdmin ? (
                <form
                  onSubmit={(e) => void handleInvite(e)}
                  className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
                >
                  <div className="flex items-center gap-2 font-display text-base font-semibold">
                    <UserPlus className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    Invite Team Member
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Full Name *</label>
                    <input
                      required
                      value={inviteName}
                      onChange={(e) => setInviteName(e.target.value)}
                      placeholder="e.g. Sarah Mitchell"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Work Email *</label>
                    <input
                      required
                      type="email"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="sarah@globalwaves.co.nz"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Assigned Role *</label>
                    <select
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as UserRole)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-2.5 font-semibold text-white bg-[#065F46] hover:bg-[#047857] rounded-lg"
                  >
                    Record Invitation
                  </button>
                </form>
              ) : (
                <div className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 text-xs text-slate-500">
                  User invitations and role assignments are restricted to Administrators.
                </div>
              )}

              {invitations.length > 0 && (
                <div className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2 text-xs">
                  <div className="font-semibold">Recent Invitations ({invitations.length})</div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {invitations.slice(0, 8).map((inv) => (
                      <div key={inv.id} className="py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium truncate">{inv.email}</div>
                          <div className="text-[11px] text-slate-400">{inv.role}</div>
                        </div>
                        <span className="text-[11px] capitalize text-amber-700 dark:text-amber-400">
                          {inv.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#0D1628] border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                  <th className="p-3 font-medium">Timestamp (NZT)</th>
                  <th className="p-3 font-medium">User / Role</th>
                  <th className="p-3 font-medium">Module / Action</th>
                  <th className="p-3 font-medium">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-10 text-center text-slate-500">
                      No audit activity recorded yet.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="p-3 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                        {formatNZDateTime(log.createdAt)}
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {log.performedByName}
                        </div>
                        <div className="text-[11px] text-slate-400">{log.role || '—'}</div>
                      </td>
                      <td className="p-3 font-mono whitespace-nowrap">
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                          {log.action}
                        </span>
                        <div className="text-[11px] text-slate-400">{log.module}</div>
                      </td>
                      <td className="p-3 text-slate-700 dark:text-slate-300">{log.summary}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'checklist' && (
        <div className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-white">
              <CheckSquare className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              Functional Acceptance & QA Verification Checklist
            </div>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {checkedItems.size} / {FUNCTIONAL_CHECKLIST.length} verified
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {FUNCTIONAL_CHECKLIST.map((item, idx) => (
              <label
                key={idx}
                className="flex items-start gap-3 py-3 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={checkedItems.has(idx)}
                  onChange={() =>
                    setCheckedItems((prev) => {
                      const next = new Set(prev);
                      if (next.has(idx)) next.delete(idx);
                      else next.add(idx);
                      return next;
                    })
                  }
                  className="mt-0.5 rounded border-slate-300 text-emerald-700"
                />
                <span className={checkedItems.has(idx) ? 'line-through opacity-60' : ''}>
                  {item}
                </span>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
