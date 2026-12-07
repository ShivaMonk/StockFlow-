# StockFlow Security Specification & Threat Model

## 1. Core Data Invariants
1. **Authenticated & Verified Identity**: All operational collections require an authenticated user with `request.auth.token.email_verified == true` and an active profile in `/users/{uid}` (or the bootstrapped administrator account).
2. **RBAC Enforcement**: Four distinct roles (`Administrator`, `Warehouse Manager`, `Warehouse Staff`, `Accounts`) are enforced directly in Firestore rules via trusted server-side `users/{uid}` lookup — never via client-controlled payload fields.
3. **PII Isolation**: `/users/{uid}` contains email addresses and role metadata. Reads are strictly restricted to `isOwner(userId)` or `isAdmin()`.
4. **Append-Only Ledger & Audit Trail**: `/stock_transactions` and `/audit_logs` are strictly immutable (`allow update, delete: if false`). Corrections occur only via reversal transactions.
5. **Transaction-History Deletion Lock**: Products with `hasTransactionHistory == true` can never be permanently deleted — only archived.
6. **Manager Approval Gate**: Only `Administrator` or `Warehouse Manager` may approve or reject `adjustments`, `stocktakes`, and `returns`.
7. **Terminal State Locking**: Confirmed `receipts`, dispatched `dispatches`, and approved/rejected `stocktakes`, `adjustments`, and `returns` cannot be mutated after reaching terminal status.
8. **Temporal & Volumetric Integrity**: Every string and array enforces explicit `.size()` ceilings; document IDs match `^[a-zA-Z0-9_\-]+$`; `createdAt` / `updatedAt` are strictly validated.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Role Escalation (Create)**: New user creates `/users/{uid}` with `role: "Administrator"`. -> **DENIED**.
2. **Self-Role Escalation (Update)**: Active Warehouse Staff updates own `/users/{uid}` to `role: "Administrator"`. -> **DENIED**.
3. **PII Cross-Read**: Warehouse Staff attempts `get` on another user's `/users/{otherUid}`. -> **DENIED**.
4. **Shadow Field Injection**: Staff creates `/products/{id}` including ghost key `isSuperVerified: true`. -> **DENIED**.
5. **Unverified Email Spoof**: Request with admin email but `email_verified: false`. -> **DENIED**.
6. **Ledger Tampering**: Administrator attempts `update` or `delete` on `/stock_transactions/{txId}`. -> **DENIED**.
7. **Audit Trail Tampering**: Administrator attempts `delete` on `/audit_logs/{logId}`. -> **DENIED**.
8. **Delete Product With History**: Administrator attempts `delete` on `/products/{id}` where `hasTransactionHistory == true`. -> **DENIED**.
9. **Unauthorized Adjustment Approval**: Warehouse Staff updates `/adjustments/{id}` from `pending` to `approved`. -> **DENIED**.
10. **Terminal Receipt Mutation**: Warehouse Staff updates `/receipts/{id}` whose existing status is `confirmed`. -> **DENIED**.
11. **Resource Poisoning / Oversized ID**: Creating `/products/{2000_char_id}` or `name` > 180 chars. -> **DENIED**.
12. **Accounts Role Write Attempt**: Accounts user attempts to create a `receipt` or `dispatch`. -> **DENIED**.
