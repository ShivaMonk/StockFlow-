import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileUp,
  Plus,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useInventory } from '../contexts/InventoryContext';
import { formatNZDateTime } from '../lib/format';
import {
  decideCustomerReturn,
  decideStockAdjustment,
  requestCustomerReturn,
  requestStockAdjustment,
  reverseStockTransaction,
} from '../lib/inventoryService';
import { uploadValidatedAttachment } from '../lib/firebase';
import type { AdjustmentReasonCode } from '../types/inventory';

const REASON_OPTIONS: { value: AdjustmentReasonCode; label: string }[] = [
  { value: 'damage', label: 'Damaged Stock' },
  { value: 'missing_stock', label: 'Missing / Shrinkage' },
  { value: 'found_stock', label: 'Found Stock' },
  { value: 'customer_return', label: 'Customer Return Adjustment' },
  { value: 'supplier_shortage', label: 'Supplier Shortage' },
  { value: 'incorrect_receiving', label: 'Incorrect Receiving Correction' },
  { value: 'manual_correction', label: 'Manual Inventory Correction' },
];

export const AdjustmentsPage: React.FC = () => {
  const { profile, canManage, canOperate } = useAuth();
  const { products, adjustments, returns, transactions, selectedWarehouseId } = useInventory();

  const [tab, setTab] = useState<'adjustments' | 'returns' | 'ledger'>('adjustments');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Adjustment form state
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjProdId, setAdjProdId] = useState('');
  const [adjReason, setAdjReason] = useState<AdjustmentReasonCode>('damage');
  const [adjQty, setAdjQty] = useState(-1);
  const [adjDetail, setAdjDetail] = useState('');
  const [adjEvidenceNote, setAdjEvidenceNote] = useState('');
  const [adjEvidenceUrl, setAdjEvidenceUrl] = useState('');
  const [uploadingEv, setUploadingEv] = useState(false);

  // Return form state
  const [retOpen, setRetOpen] = useState(false);
  const [retCustomer, setRetCustomer] = useState('');
  const [retOrderNum, setRetOrderNum] = useState('');
  const [retProdId, setRetProdId] = useState('');
  const [retQty, setRetQty] = useState(1);
  const [retCondition, setRetCondition] = useState<'sellable' | 'damaged'>('sellable');
  const [retReason, setRetReason] = useState('');

  const filteredAdj = useMemo(
    () =>
      adjustments.filter(
        (a) => selectedWarehouseId === 'all' || a.warehouseId === selectedWarehouseId
      ),
    [adjustments, selectedWarehouseId]
  );

  const filteredReturns = useMemo(
    () =>
      returns.filter(
        (r) => selectedWarehouseId === 'all' || r.warehouseId === selectedWarehouseId
      ),
    [returns, selectedWarehouseId]
  );

  const filteredTx = useMemo(
    () =>
      transactions.filter(
        (t) => selectedWarehouseId === 'all' || t.warehouseId === selectedWarehouseId
      ),
    [transactions, selectedWarehouseId]
  );

  const selectedAdjProduct = useMemo(
    () => products.find((p) => p.id === adjProdId),
    [products, adjProdId]
  );

  const handleUploadEvidence = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingEv(true);
    try {
      const att = await uploadValidatedAttachment('adjustments', file);
      setAdjEvidenceUrl(att.url);
      setAdjEvidenceNote((prev) => prev || att.name);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Upload failed.' });
    } finally {
      setUploadingEv(false);
    }
  };

  const handleSubmitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !selectedAdjProduct) return;
    setBusy(true);
    setFeedback(null);
    try {
      await requestStockAdjustment(profile, {
        product: selectedAdjProduct,
        reasonCode: adjReason,
        reasonDetail: adjDetail,
        adjustmentQty: Number(adjQty),
        evidenceUrl: adjEvidenceUrl || undefined,
        evidenceNote: adjEvidenceNote || undefined,
      });
      setFeedback({
        type: 'ok',
        text: `Adjustment submitted for ${selectedAdjProduct.internalSku}. Manager approval required before stock balance updates.`,
      });
      setAdjOpen(false);
      setAdjDetail('');
      setAdjEvidenceNote('');
      setAdjEvidenceUrl('');
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Request failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const prod = products.find((p) => p.id === retProdId);
    if (!prod) return;
    setBusy(true);
    setFeedback(null);
    try {
      await requestCustomerReturn(profile, {
        orderNumber: retOrderNum || undefined,
        customerName: retCustomer,
        product: prod,
        quantity: retQty,
        condition: retCondition,
        reason: retReason,
      });
      setFeedback({
        type: 'ok',
        text: `Customer return logged for ${prod.internalSku}. Awaiting manager approval.`,
      });
      setRetOpen(false);
      setRetCustomer('');
      setRetOrderNum('');
      setRetReason('');
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Return failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Stock Adjustments, Returns & Ledger
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Manager-approved stock adjustments, customer returns, and the immutable append-only inventory transaction ledger.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 bg-slate-200/70 dark:bg-[#111A2E] rounded-lg">
            {(
              [
                ['adjustments', `Adjustments (${filteredAdj.length})`],
                ['returns', `Returns (${filteredReturns.length})`],
                ['ledger', `Ledger (${filteredTx.length})`],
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

          {canOperate && tab === 'adjustments' && (
            <button
              type="button"
              onClick={() => setAdjOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#047857] rounded-lg whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              New Adjustment
            </button>
          )}
          {canOperate && tab === 'returns' && (
            <button
              type="button"
              onClick={() => setRetOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#047857] rounded-lg whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Log Customer Return
            </button>
          )}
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

      {/* Adjustments Table */}
      {tab === 'adjustments' && (
        <div className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#0D1628] border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                  <th className="p-3 font-medium">Adj # / Date (NZT)</th>
                  <th className="p-3 font-medium">SKU / Product</th>
                  <th className="p-3 font-medium">Reason & Evidence</th>
                  <th className="p-3 font-medium text-right">Prev → Adj → New</th>
                  <th className="p-3 font-medium">Requested / Approved</th>
                  <th className="p-3 font-medium">Status</th>
                  <th className="p-3 font-medium text-right">Decision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredAdj.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-10 text-center text-slate-500 dark:text-slate-400">
                      No stock adjustments recorded yet.
                    </td>
                  </tr>
                ) : (
                  filteredAdj.map((adj) => (
                    <tr key={adj.id}>
                      <td className="p-3 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">
                          {adj.adjustmentNumber}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {formatNZDateTime(adj.createdAt)}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">
                          {adj.internalSku}
                        </div>
                        <div className="text-slate-600 dark:text-slate-300">{adj.productName}</div>
                      </td>
                      <td className="p-3 max-w-xs">
                        <div className="font-medium capitalize text-slate-800 dark:text-slate-200">
                          {adj.reasonCode.replace(/_/g, ' ')}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">{adj.reasonDetail}</div>
                        {adj.evidenceNote && (
                          <div className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-0.5">
                            Evidence: {adj.evidenceNote}
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <span>{adj.previousBalance}</span>
                        <span
                          className={`mx-1.5 font-bold ${
                            adj.adjustmentQty < 0
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          ({adj.adjustmentQty > 0 ? '+' : ''}
                          {adj.adjustmentQty})
                        </span>
                        <span>→ {adj.newBalance}</span>
                      </td>
                      <td className="p-3 text-slate-600 dark:text-slate-300">
                        <div>By: {adj.requestedByName}</div>
                        {adj.approvedByName && (
                          <div className="text-[11px] text-slate-400">
                            Reviewed: {adj.approvedByName}
                          </div>
                        )}
                      </td>
                      <td className="p-3 capitalize font-semibold">
                        <span
                          className={
                            adj.status === 'approved'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : adj.status === 'rejected'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }
                        >
                          {adj.status}
                        </span>
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        {canManage && adj.status === 'pending' ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                profile &&
                                void decideStockAdjustment(profile, adj, 'approved')
                                  .then(() =>
                                    setFeedback({
                                      type: 'ok',
                                      text: `Approved ${adj.adjustmentNumber} and posted to ledger.`,
                                    })
                                  )
                                  .catch((err) =>
                                    setFeedback({
                                      type: 'err',
                                      text: err instanceof Error ? err.message : 'Approval failed.',
                                    })
                                  )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-white bg-[#065F46] hover:bg-[#047857] rounded font-medium"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                profile &&
                                void decideStockAdjustment(profile, adj, 'rejected').then(() =>
                                  setFeedback({
                                    type: 'ok',
                                    text: `Rejected ${adj.adjustmentNumber}.`,
                                  })
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-red-700 border border-red-200 dark:border-red-900 rounded font-medium"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Customer Returns Table */}
      {tab === 'returns' && (
        <div className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#0D1628] border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                  <th className="p-3 font-medium">Return #</th>
                  <th className="p-3 font-medium">Customer / Order</th>
                  <th className="p-3 font-medium">SKU / Product</th>
                  <th className="p-3 font-medium text-right">Qty</th>
                  <th className="p-3 font-medium">Condition</th>
                  <th className="p-3 font-medium">Status</th>
                  <th className="p-3 font-medium text-right">Decision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredReturns.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-10 text-center text-slate-500 dark:text-slate-400">
                      No customer returns recorded yet.
                    </td>
                  </tr>
                ) : (
                  filteredReturns.map((r) => (
                    <tr key={r.id}>
                      <td className="p-3 font-mono font-semibold text-slate-900 dark:text-white">
                        {r.returnNumber}
                        <div className="text-[11px] font-normal text-slate-400">
                          {formatNZDateTime(r.createdAt)}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {r.customerName}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {r.orderNumber ? `Order ${r.orderNumber} · ` : ''}
                          {r.reason}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="font-mono font-semibold">{r.internalSku}</div>
                        <div className="text-slate-500">{r.productName}</div>
                      </td>
                      <td className="p-3 text-right font-mono font-semibold tabular-nums">
                        {r.quantity}
                      </td>
                      <td className="p-3 capitalize">{r.condition}</td>
                      <td className="p-3 capitalize font-semibold">{r.status}</td>
                      <td className="p-3 text-right">
                        {canManage && r.status === 'pending' ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                profile &&
                                void decideCustomerReturn(profile, r, 'approved').then(() =>
                                  setFeedback({
                                    type: 'ok',
                                    text: `Approved return ${r.returnNumber} (${r.condition}).`,
                                  })
                                )
                              }
                              className="px-2.5 py-1 text-white bg-[#065F46] hover:bg-[#047857] rounded font-medium"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                profile &&
                                void decideCustomerReturn(profile, r, 'rejected').then(() =>
                                  setFeedback({
                                    type: 'ok',
                                    text: `Rejected return ${r.returnNumber}.`,
                                  })
                                )
                              }
                              className="px-2.5 py-1 text-red-700 border border-red-200 dark:border-red-900 rounded font-medium"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Append-Only Inventory Transaction Ledger */}
      {tab === 'ledger' && (
        <div className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            Append-only source-of-truth ledger. Transactions cannot be edited or deleted — errors are corrected strictly via reversal entries.
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#0D1628] border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                  <th className="p-3 font-medium">Timestamp (NZT)</th>
                  <th className="p-3 font-medium">Type & Ref</th>
                  <th className="p-3 font-medium">SKU / Product</th>
                  <th className="p-3 font-medium text-right">Delta</th>
                  <th className="p-3 font-medium text-right">Prev → New</th>
                  <th className="p-3 font-medium">Performed By</th>
                  <th className="p-3 font-medium text-right">Reversal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredTx.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-10 text-center text-slate-500 dark:text-slate-400">
                      The inventory transaction ledger is empty. Operational transactions appear here as receipts, dispatches, stocktakes, transfers, and adjustments occur.
                    </td>
                  </tr>
                ) : (
                  filteredTx.map((tx) => (
                    <tr key={tx.id}>
                      <td className="p-3 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                        {formatNZDateTime(tx.createdAt)}
                      </td>
                      <td className="p-3">
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">
                          {tx.type}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {tx.referenceId}
                          {tx.reason ? ` · ${tx.reason}` : ''}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="font-mono font-semibold">{tx.internalSku}</div>
                        <div className="text-slate-500">{tx.productName}</div>
                      </td>
                      <td
                        className={`p-3 text-right font-mono font-bold tabular-nums ${
                          tx.quantityDelta < 0
                            ? 'text-red-600 dark:text-red-400'
                            : tx.quantityDelta > 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500'
                        }`}
                      >
                        {tx.quantityDelta > 0 ? '+' : ''}
                        {tx.quantityDelta}
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {tx.previousBalance} → {tx.newBalance}
                      </td>
                      <td className="p-3 text-slate-600 dark:text-slate-300">
                        {tx.performedByName}
                      </td>
                      <td className="p-3 text-right">
                        {canManage && tx.type !== 'REVERSAL' && tx.quantityDelta !== 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              profile &&
                              void reverseStockTransaction(
                                profile,
                                tx,
                                'Manager ledger reversal'
                              )
                                .then(() =>
                                  setFeedback({
                                    type: 'ok',
                                    text: `Posted reversal entry for ${tx.referenceId} (${tx.internalSku}).`,
                                  })
                                )
                                .catch((err) =>
                                  setFeedback({
                                    type: 'err',
                                    text: err instanceof Error ? err.message : 'Reversal failed.',
                                  })
                                )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded font-medium"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Reverse
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* New Adjustment Modal */}
      {adjOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={(e) => void handleSubmitAdjustment(e)}
            className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Request Stock Adjustment
              </h2>
              <button type="button" onClick={() => setAdjOpen(false)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            <div>
              <label className="block font-medium mb-1">Product *</label>
              <select
                required
                value={adjProdId}
                onChange={(e) => setAdjProdId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="">Select product...</option>
                {products
                  .filter((p) => p.status === 'active')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.internalSku} — {p.name} (System: {p.systemStock})
                    </option>
                  ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">Reason Category *</label>
                <select
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value as AdjustmentReasonCode)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {REASON_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Quantity Delta (signed +/-) *</label>
                <input
                  required
                  type="number"
                  value={adjQty}
                  onChange={(e) => setAdjQty(Number(e.target.value))}
                  className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            {selectedAdjProduct && (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-slate-800 flex items-center justify-between font-mono">
                <span>Previous: {selectedAdjProduct.systemStock}</span>
                <span>
                  Adjustment: {adjQty > 0 ? '+' : ''}
                  {adjQty}
                </span>
                <span className="font-bold">
                  Projected: {selectedAdjProduct.systemStock + adjQty}
                </span>
              </div>
            )}

            <div>
              <label className="block font-medium mb-1">Detailed Reason *</label>
              <textarea
                required
                rows={2}
                value={adjDetail}
                onChange={(e) => setAdjDetail(e.target.value)}
                placeholder="Explain cause, incident reference, or count discrepancy..."
                className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="space-y-2">
              <label className="block font-medium">Supporting Evidence</label>
              <input
                value={adjEvidenceNote}
                onChange={(e) => setAdjEvidenceNote(e.target.value)}
                placeholder="Docket #, incident report ID, or photo description..."
                className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer">
                <FileUp className="w-3.5 h-3.5 text-emerald-700" />
                <span>{uploadingEv ? 'Uploading...' : 'Attach Photo / PDF Evidence'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => void handleUploadEvidence(e)}
                  className="hidden"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjOpen(false)}
                className="px-4 py-2 text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !selectedAdjProduct || adjQty === 0}
                className="px-5 py-2 font-semibold text-white bg-[#065F46] hover:bg-[#047857] disabled:opacity-50 rounded-lg"
              >
                {busy ? 'Submitting...' : 'Submit for Approval'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* New Customer Return Modal */}
      {retOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={(e) => void handleSubmitReturn(e)}
            className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Log Customer Return
              </h2>
              <button type="button" onClick={() => setRetOpen(false)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">Customer Name *</label>
                <input
                  required
                  value={retCustomer}
                  onChange={(e) => setRetCustomer(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Original Order #</label>
                <input
                  value={retOrderNum}
                  onChange={(e) => setRetOrderNum(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium mb-1">Returned Product *</label>
              <select
                required
                value={retProdId}
                onChange={(e) => setRetProdId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="">Select SKU...</option>
                {products
                  .filter((p) => p.status === 'active')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.internalSku} — {p.name}
                    </option>
                  ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">Quantity *</label>
                <input
                  required
                  type="number"
                  min={1}
                  value={retQty}
                  onChange={(e) => setRetQty(Math.max(1, Number(e.target.value)))}
                  className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Inspection Condition *</label>
                <select
                  value={retCondition}
                  onChange={(e) => setRetCondition(e.target.value as 'sellable' | 'damaged')}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="sellable">Sellable (Returns to System Stock)</option>
                  <option value="damaged">Damaged (Logs to Damaged Stock)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-medium mb-1">Return Reason *</label>
              <textarea
                required
                rows={2}
                value={retReason}
                onChange={(e) => setRetReason(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRetOpen(false)} className="px-4 py-2">
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !retProdId}
                className="px-5 py-2 font-semibold text-white bg-[#065F46] hover:bg-[#047857] rounded-lg"
              >
                {busy ? 'Saving...' : 'Submit Return'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
