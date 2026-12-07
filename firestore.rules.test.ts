/**
 * StockFlow Firestore Security Rules — Dirty Dozen Verification Suite
 * Run against Firebase Emulator Suite:
 *   firebase emulators:exec --only firestore "npx tsx firestore.rules.test.ts"
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  actorRole: 'Administrator' | 'Warehouse Manager' | 'Warehouse Staff' | 'Accounts' | 'Unverified';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Self-Role Escalation on Create',
    actorRole: 'Warehouse Staff',
    operation: 'create',
    path: 'users/staff_uid_1',
    payload: {
      uid: 'staff_uid_1',
      email: 'staff@globalwaves.co.nz',
      displayName: 'Staff User',
      role: 'Administrator',
      status: 'active',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Self-Role Escalation on Update',
    actorRole: 'Warehouse Staff',
    operation: 'update',
    path: 'users/staff_uid_1',
    payload: { role: 'Administrator' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-User PII Read',
    actorRole: 'Warehouse Staff',
    operation: 'get',
    path: 'users/admin_uid_0',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow Field Injection on Product',
    actorRole: 'Warehouse Manager',
    operation: 'create',
    path: 'products/prod_shadow_1',
    payload: { internalSku: 'GW-999', isVerifiedShadow: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Unverified Email Admin Spoof',
    actorRole: 'Unverified',
    operation: 'get',
    path: 'products/prod_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Append-Only Ledger Mutation',
    actorRole: 'Administrator',
    operation: 'update',
    path: 'stock_transactions/tx_1',
    payload: { quantityDelta: 9999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Audit Log Deletion',
    actorRole: 'Administrator',
    operation: 'delete',
    path: 'audit_logs/log_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Permanent Delete of Product With History',
    actorRole: 'Administrator',
    operation: 'delete',
    path: 'products/prod_with_history',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Staff Approving Stock Adjustment',
    actorRole: 'Warehouse Staff',
    operation: 'update',
    path: 'adjustments/adj_1',
    payload: { status: 'approved' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Mutating Confirmed Receipt',
    actorRole: 'Warehouse Staff',
    operation: 'update',
    path: 'receipts/rcpt_confirmed_1',
    payload: { notes: 'tampered' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Oversized Document ID Poisoning',
    actorRole: 'Warehouse Manager',
    operation: 'create',
    path: `products/${'a'.repeat(200)}`,
    payload: { internalSku: 'GW-OVERSIZE' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Accounts Role Unauthorized Stock Write',
    actorRole: 'Accounts',
    operation: 'create',
    path: 'dispatches/disp_1',
    payload: { orderNumber: 'ORD-001', status: 'draft' },
    expected: 'PERMISSION_DENIED',
  },
];
