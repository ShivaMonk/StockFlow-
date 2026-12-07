# StockFlow – Inventory & Warehouse Management System
**Global Waves Limited · New Zealand**

Production-ready, full-stack Inventory & Warehouse Management System built with React, TypeScript, Tailwind CSS, Express, Firebase Authentication, Firebase Firestore (real-time ledger), and Firebase Cloud Storage.

---

## 1. Architecture Overview

- **Frontend**: React 19, TypeScript, Tailwind CSS v4 (Light & Dark mode), Recharts, JsBarcode, Html5-QRCode, SheetJS (`xlsx`), jsPDF + AutoTable.
- **Backend (`server.ts`)**: Express server with Firebase ID token verification (RSA-SHA256 via Google public X.509 certificates), SSRF-protected live integration testing (`/api/integrations/test`), and environment status checks (`/api/integrations/status`).
- **Database**: Append-only inventory transaction ledger (`stock_transactions`) + 19 supporting Firestore collections with atomic `runTransaction` updates and idempotency keys.
- **Timezone Standard**: All timestamps are stored in UTC ISO-8601 and displayed in `Pacific/Auckland` (NZT/NZDT).

---

## 2. Firebase Setup & Security Rules

1. **Configuration**: `firebase-applet-config.json` contains your provisioned Firebase Web App config and `firestoreDatabaseId`.
2. **Firestore Security Rules (`firestore.rules`)**:
   - Enforces four RBAC roles (`Administrator`, `Warehouse Manager`, `Warehouse Staff`, `Accounts`) via trusted `/users/{uid}` lookup.
   - Isolates user PII (`users/{uid}` readable only by owner or Administrator).
   - Locks `stock_transactions` and `audit_logs` as strictly append-only (`allow update, delete: if false`).
   - Prevents permanent deletion of products with `hasTransactionHistory == true`.
   - Enforces Manager/Admin approval gates on `adjustments`, `stocktakes`, and `returns`.
   - Lint rules locally anytime with: `npm run lint:rules`
   - Deploy rules via Firebase CLI: `firebase deploy --only firestore:rules`
3. **Firestore Composite Indexes (`firestore.indexes.json`)**:
   - Deploy required indexes via Firebase CLI: `firebase deploy --only firestore:indexes`
4. **Firebase Storage Rules** (recommended for production attachments):
   ```
   rules_version = '2';
   service firebase.storage {
     match /b/{bucket}/o {
       match /stockflow/{folder}/{fileName} {
         allow read: if request.auth != null && request.auth.token.email_verified == true;
         allow write: if request.auth != null
           && request.auth.token.email_verified == true
           && request.resource.size <= 5 * 1024 * 1024
           && request.resource.contentType.matches('image/(jpeg|png|webp)|application/pdf|text/csv');
       }
     }
   }
   ```

---

## 3. Environment Configuration & Deployment

1. Copy `.env.example` to `.env` for local or production hosting.
2. Never place API secrets in `VITE_*` variables — keep SupplyFlow, Tradevine, Shopify, and Starshipit credentials strictly in server-side environment secrets.
3. **Development**:
   ```bash
   npm install
   npm run dev
   ```
4. **Production Build & Start**:
   ```bash
   npm run build
   NODE_ENV=production npm start
   ```
5. **Testing vs Production Separation**:
   - Use a separate Firebase project / Firestore database ID for staging/testing (`firebase use staging` vs `firebase use production`) and run the security verification suite (`firestore.rules.test.ts`) against the Firebase Emulator Suite prior to production releases.

---

## 4. Core Ledger Formulas (Source of Truth)

- **System Stock** = `Opening Stock + Confirmed Receipts + Approved Returns - Confirmed Dispatches + Net Approved Adjustments`
- **Available Stock** = `Sellable On-Hand Stock - Reserved Stock` (Incoming stock is never included until goods receipt is confirmed)
- **Stock Variance** = `Verified Physical Stock - System Stock`
- **Inventory Accuracy** = `1 - (sum(|Physical - System|) / sum(System)) × 100` (absolute SKU-level discrepancies; Stocktake Coverage % shown separately)
- **Inventory Value (NZD)** = `On-Hand Quantity × Applicable Unit Landed Cost (NZD)`
- **Warehouse Occupancy** = `Occupied Capacity / Total Defined Capacity × 100`
