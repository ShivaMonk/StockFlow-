import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileUp,
  PackageCheck,
  Plus,
  ScanBarcode,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useInventory } from '../contexts/InventoryContext';
import { formatNZDate, formatNZDateTime, makeDocCode, makeId } from '../lib/format';
import {
  confirmStockReceipt,
  createPurchaseOrder,
  logBarcodeScan,
} from '../lib/inventoryService';
import { uploadValidatedAttachment } from '../lib/firebase';
import { CameraBarcodeScanner } from '../components/CameraBarcodeScanner';
import type { AttachmentRecord, PurchaseOrder, PurchaseOrderLine, ReceiptLine } from '../types/inventory';

export const ReceivingPage: React.FC = () => {
  const { profile, canManage, canOperate } = useAuth();
  const {
    warehouses,
    locations,
    products,
    purchaseOrders,
    receipts,
    selectedWarehouseId,
  } = useInventory();

  const [tab, setTab] = useState<'receive' | 'purchase_orders' | 'history'>('receive');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create Purchase Order form state
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [poNumber, setPoNumber] = useState(() => makeDocCode('PO'));
  const [poSource, setPoSource] = useState<PurchaseOrder['source']>('manual');
  const [poSupplier, setPoSupplier] = useState('');
  const [poContainer, setPoContainer] = useState('');
  const [poWarehouseId, setPoWarehouseId] = useState('');
  const [poExpectedDate, setPoExpectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [poLines, setPoLines] = useState<PurchaseOrderLine[]>([]);
  const [poSelectedProdId, setPoSelectedProdId] = useState('');
  const [poLineQty, setPoLineQty] = useState(10);
  const [creatingPo, setCreatingPo] = useState(false);

  // Goods Receiving workspace state
  const [receiptType, setReceiptType] = useState<'purchase_order' | 'container' | 'manual'>('purchase_order');
  const [selectedPoId, setSelectedPoId] = useState('');
  const [rcvSupplier, setRcvSupplier] = useState('');
  const [rcvWarehouseId, setRcvWarehouseId] = useState('');
  const [rcvNotes, setRcvNotes] = useState('');
  const [rcvLines, setRcvLines] = useState<ReceiptLine[]>([]);
  const [rcvAttachments, setRcvAttachments] = useState<AttachmentRecord[]>([]);
  const [rcvIdempotencyKey, setRcvIdempotencyKey] = useState(() => makeId('idem_rcpt'));
  const [manualProdId, setManualProdId] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);

  const activeWhId = rcvWarehouseId || (selectedWarehouseId !== 'all' ? selectedWarehouseId : warehouses[0]?.id || '');

  const openPOs = useMemo(
    () =>
      purchaseOrders.filter(
        (po) =>
          (selectedWarehouseId === 'all' || po.warehouseId === selectedWarehouseId) &&
          (po.status === 'open' || po.status === 'partially_received')
      ),
    [purchaseOrders, selectedWarehouseId]
  );

  const whLocations = useMemo(
    () => locations.filter((l) => !activeWhId || l.warehouseId === activeWhId),
    [locations, activeWhId]
  );

  const loadPoIntoReceipt = (poId: string) => {
    setSelectedPoId(poId);
    const po = purchaseOrders.find((p) => p.id === poId);
    if (!po) {
      setRcvLines([]);
      return;
    }
    setRcvSupplier(po.supplier);
    setRcvWarehouseId(po.warehouseId);
    setReceiptType(po.source === 'container' ? 'container' : 'purchase_order');
    setRcvIdempotencyKey(makeId('idem_rcpt'));
    setRcvLines(
      po.lines
        .map((l) => {
          const remaining = Math.max(0, l.expectedQty - (l.receivedQty || 0));
          const prod = products.find((p) => p.id === l.productId);
          return {
            productId: l.productId,
            internalSku: l.internalSku,
            productName: l.productName,
            barcode: l.barcode,
            expectedQty: remaining,
            receivedQty: remaining,
            damagedQty: 0,
            missingQty: 0,
            cartonQty: prod ? Math.ceil(remaining / Math.max(1, prod.unitsPerCarton)) : 1,
            locationCode: l.targetLocationCode || prod?.locationCode || whLocations[0]?.locationCode || '',
          };
        })
        .filter((l) => l.expectedQty > 0)
    );
  };

  const addManualLine = (productId: string) => {
    const prod = products.find((p) => p.id === productId);
    if (!prod) return;
    if (rcvLines.some((l) => l.productId === prod.id)) {
      setRcvLines((prev) =>
        prev.map((l) =>
          l.productId === prod.id
            ? {
                ...l,
                receivedQty: l.receivedQty + 1,
                cartonQty: Math.ceil((l.receivedQty + 1) / Math.max(1, prod.unitsPerCarton)),
              }
            : l
        )
      );
      return;
    }
    if (!rcvSupplier) setRcvSupplier(prod.supplier);
    if (!rcvWarehouseId) setRcvWarehouseId(prod.warehouseId);
    setRcvLines((prev) => [
      ...prev,
      {
        productId: prod.id,
        internalSku: prod.internalSku,
        productName: prod.name,
        barcode: prod.barcode,
        expectedQty: 1,
        receivedQty: 1,
        damagedQty: 0,
        missingQty: 0,
        cartonQty: 1,
        locationCode: prod.locationCode || whLocations[0]?.locationCode || '',
      },
    ]);
  };

  const handleReceivingScan = async (
    code: string,
    source: 'usb_scanner' | 'camera' | 'manual'
  ) => {
    if (!profile) return;
    const match = products.find(
      (p) => p.barcode === code || p.internalSku.toLowerCase() === code.toLowerCase()
    );
    await logBarcodeScan(profile, {
      barcode: code,
      context: 'receiving',
      source,
      success: Boolean(match),
      matchedType: match ? 'product' : 'none',
      matchedId: match?.id,
      matchedLabel: match ? `${match.internalSku} — ${match.name}` : undefined,
      warehouseId: activeWhId,
    });

    if (!match) {
      setFeedback({ type: 'err', text: `No product matched barcode "${code}".` });
      return;
    }

    const existsInLines = rcvLines.some((l) => l.productId === match.id);
    if (existsInLines) {
      setRcvLines((prev) =>
        prev.map((l) => {
          if (l.productId !== match.id) return l;
          const nextRcv = l.receivedQty + 1;
          return {
            ...l,
            receivedQty: nextRcv,
            missingQty: Math.max(0, l.expectedQty - nextRcv - l.damagedQty),
            cartonQty: Math.ceil(nextRcv / Math.max(1, match.unitsPerCarton)),
          };
        })
      );
    } else {
      addManualLine(match.id);
    }
    setFeedback({ type: 'ok', text: `Scanned ${match.internalSku} (${match.name}) +1 unit.` });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFile(true);
    try {
      const att = await uploadValidatedAttachment('receipts', file);
      setRcvAttachments((prev) => [...prev, att]);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Upload failed.' });
    } finally {
      setUploadingFile(false);
    }
  };

  const handleConfirmReceipt = async () => {
    if (!profile) return;
    if (!activeWhId) {
      setFeedback({ type: 'err', text: 'Select a destination warehouse.' });
      return;
    }
    if (rcvLines.length === 0) {
      setFeedback({ type: 'err', text: 'Add or scan at least one product line before confirming.' });
      return;
    }
    setConfirming(true);
    setFeedback(null);
    try {
      const po = purchaseOrders.find((p) => p.id === selectedPoId);
      await confirmStockReceipt(profile, {
        idempotencyKey: rcvIdempotencyKey,
        receiptType,
        purchaseOrderId: po?.id,
        poNumber: po?.poNumber,
        supplier: rcvSupplier || po?.supplier || 'Direct Delivery',
        warehouseId: activeWhId,
        lines: rcvLines,
        attachments: rcvAttachments,
        notes: rcvNotes,
        locations,
      });
      setFeedback({
        type: 'ok',
        text: 'Goods receipt confirmed atomically. Ledger entries and stock balances updated.',
      });
      setRcvLines([]);
      setRcvAttachments([]);
      setRcvNotes('');
      setSelectedPoId('');
      setRcvIdempotencyKey(makeId('idem_rcpt'));
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Receipt confirmation failed.' });
    } finally {
      setConfirming(false);
    }
  };

  const handleAddPoLine = () => {
    const prod = products.find((p) => p.id === poSelectedProdId);
    if (!prod || poLineQty <= 0) return;
    setPoLines((prev) => {
      if (prev.some((l) => l.productId === prod.id)) {
        return prev.map((l) =>
          l.productId === prod.id ? { ...l, expectedQty: l.expectedQty + poLineQty } : l
        );
      }
      return [
        ...prev,
        {
          productId: prod.id,
          internalSku: prod.internalSku,
          productName: prod.name,
          barcode: prod.barcode,
          expectedQty: poLineQty,
          receivedQty: 0,
          unitCostNzd: prod.landedCostNzd,
          targetLocationCode: prod.locationCode || '',
        },
      ];
    });
    if (!poSupplier) setPoSupplier(prod.supplier);
    if (!poWarehouseId) setPoWarehouseId(prod.warehouseId);
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || poLines.length === 0) return;
    setCreatingPo(true);
    try {
      await createPurchaseOrder(profile, {
        poNumber,
        source: poSource,
        supplier: poSupplier.trim() || 'Supplier',
        containerNumber: poContainer.trim() || undefined,
        warehouseId: poWarehouseId || warehouses[0]?.id || '',
        expectedDate: poExpectedDate,
        lines: poLines,
      });
      setFeedback({
        type: 'ok',
        text: `Purchase Order ${poNumber} created. Incoming stock updated (excluded from available stock until receipt confirmation).`,
      });
      setPoModalOpen(false);
      setPoLines([]);
      setPoNumber(makeDocCode('PO'));
      setPoContainer('');
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create PO.' });
    } finally {
      setCreatingPo(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Stock Receiving
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Receive against purchase orders, sea/air containers, or manual deliveries with idempotent ledger posting.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex p-1 bg-slate-200/70 dark:bg-[#111A2E] rounded-lg">
            {(
              [
                ['receive', 'Receive Goods'],
                ['purchase_orders', `Open POs (${openPOs.length})`],
                ['history', `Receipts (${receipts.length})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  tab === k
                    ? 'bg-white dark:bg-[#065F46] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {canManage && (
            <button
              type="button"
              onClick={() => {
                setPoWarehouseId(activeWhId);
                setPoModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#047857] rounded-lg whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              New Purchase Order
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

      {tab === 'receive' && (
        <div className="space-y-5">
          {!canOperate && (
            <div className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg p-4">
              Your role ({profile?.role}) has read-only access and cannot confirm goods receipts.
            </div>
          )}

          {/* Receipt Source & Scanner Panel */}
          <div className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Receipt Mode
                </label>
                <select
                  value={receiptType}
                  onChange={(e) => setReceiptType(e.target.value as typeof receiptType)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="purchase_order">Purchase Order</option>
                  <option value="container">Container Shipment</option>
                  <option value="manual">Manual Receipt</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Link Open PO (supports partial receipt)
                </label>
                <select
                  value={selectedPoId}
                  onChange={(e) => loadPoIntoReceipt(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="">None / Manual receipt</option>
                  {openPOs.map((po) => (
                    <option key={po.id} value={po.id}>
                      {po.poNumber} · {po.supplier} ({po.totalReceivedQty}/{po.totalExpectedQty})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Supplier
                </label>
                <input
                  value={rcvSupplier}
                  onChange={(e) => setRcvSupplier(e.target.value)}
                  placeholder="Supplier name"
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Destination Warehouse
                </label>
                <select
                  value={activeWhId}
                  onChange={(e) => setRcvWarehouseId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} · {w.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Barcode Scan Input + Quick Product Add */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <ScanBarcode className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                Scan Barcode to Add / Increment Received Quantity
              </div>
              <CameraBarcodeScanner
                onScan={(code, src) => void handleReceivingScan(code, src)}
                placeholder="Scan incoming product barcode or enter SKU..."
              />
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <select
                  value={manualProdId}
                  onChange={(e) => setManualProdId(e.target.value)}
                  className="px-3 py-2 text-xs bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg min-w-[260px]"
                >
                  <option value="">Or select product manually...</option>
                  {products
                    .filter((p) => p.status === 'active')
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.internalSku} — {p.name}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    if (manualProdId) addManualLine(manualProdId);
                  }}
                  className="px-3 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white rounded-lg"
                >
                  Add Line
                </button>
              </div>
            </div>
          </div>

          {/* Receipt Line Items Table */}
          <div className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-[#0D1628] border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                    <th className="p-3 font-medium">SKU / Product</th>
                    <th className="p-3 font-medium text-right">Expected</th>
                    <th className="p-3 font-medium text-right">Good Received</th>
                    <th className="p-3 font-medium text-right">Damaged</th>
                    <th className="p-3 font-medium text-right">Missing</th>
                    <th className="p-3 font-medium text-right">Cartons</th>
                    <th className="p-3 font-medium">Bin Allocation</th>
                    <th className="p-3 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rcvLines.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-500 dark:text-slate-400">
                        Select an open Purchase Order or scan products above to begin receiving.
                      </td>
                    </tr>
                  ) : (
                    rcvLines.map((line, idx) => (
                      <tr key={line.productId}>
                        <td className="p-3">
                          <div className="font-mono font-semibold text-slate-900 dark:text-white">
                            {line.internalSku}
                          </div>
                          <div className="text-slate-600 dark:text-slate-300">{line.productName}</div>
                        </td>
                        <td className="p-3 text-right">
                          <input
                            type="number"
                            min={0}
                            value={line.expectedQty}
                            onChange={(e) => {
                              const expected = Math.max(0, Number(e.target.value));
                              setRcvLines((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? {
                                        ...r,
                                        expectedQty: expected,
                                        missingQty: Math.max(0, expected - r.receivedQty - r.damagedQty),
                                      }
                                    : r
                                )
                              );
                            }}
                            className="w-20 text-right font-mono px-2 py-1 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded"
                          />
                        </td>
                        <td className="p-3 text-right">
                          <input
                            type="number"
                            min={0}
                            value={line.receivedQty}
                            onChange={(e) => {
                              const received = Math.max(0, Number(e.target.value));
                              setRcvLines((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? {
                                        ...r,
                                        receivedQty: received,
                                        missingQty: Math.max(0, r.expectedQty - received - r.damagedQty),
                                      }
                                    : r
                                )
                              );
                            }}
                            className="w-20 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400 px-2 py-1 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded"
                          />
                        </td>
                        <td className="p-3 text-right">
                          <input
                            type="number"
                            min={0}
                            value={line.damagedQty}
                            onChange={(e) => {
                              const damaged = Math.max(0, Number(e.target.value));
                              setRcvLines((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? {
                                        ...r,
                                        damagedQty: damaged,
                                        missingQty: Math.max(0, r.expectedQty - r.receivedQty - damaged),
                                      }
                                    : r
                                )
                              );
                            }}
                            className="w-20 text-right font-mono text-red-600 dark:text-red-400 px-2 py-1 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded"
                          />
                        </td>
                        <td className="p-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                          {line.missingQty}
                        </td>
                        <td className="p-3 text-right">
                          <input
                            type="number"
                            min={0}
                            value={line.cartonQty}
                            onChange={(e) =>
                              setRcvLines((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, cartonQty: Math.max(0, Number(e.target.value)) } : r
                                )
                              )
                            }
                            className="w-16 text-right font-mono px-2 py-1 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded"
                          />
                        </td>
                        <td className="p-3">
                          <select
                            value={line.locationCode}
                            onChange={(e) =>
                              setRcvLines((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, locationCode: e.target.value } : r
                                )
                              )
                            }
                            className="font-mono px-2 py-1 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded"
                          >
                            <option value="">Unassigned</option>
                            {whLocations.map((l) => (
                              <option key={l.id} value={l.locationCode}>
                                {l.locationCode} ({l.occupiedCapacity}/{l.totalCapacity})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-3 text-right">
                          <button
                            type="button"
                            onClick={() => setRcvLines((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Attachments & Confirm Footer */}
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D1628] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-white dark:bg-[#111A2E] border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer hover:bg-slate-50">
                  <FileUp className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  <span>{uploadingFile ? 'Uploading...' : 'Attach Photo / Delivery Doc'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={(e) => void handleFileUpload(e)}
                    disabled={uploadingFile}
                    className="hidden"
                  />
                </label>
                {rcvAttachments.map((a) => (
                  <span key={a.url} className="text-slate-600 dark:text-slate-300 font-mono">
                    {a.name}
                  </span>
                ))}
                <input
                  type="text"
                  value={rcvNotes}
                  onChange={(e) => setRcvNotes(e.target.value)}
                  placeholder="Delivery docket / seal notes..."
                  className="px-3 py-2 bg-white dark:bg-[#111A2E] border border-slate-300 dark:border-slate-700 rounded-lg min-w-[220px]"
                />
              </div>

              <button
                type="button"
                disabled={!canOperate || confirming || rcvLines.length === 0}
                onClick={() => void handleConfirmReceipt()}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#047857] disabled:opacity-50 rounded-lg whitespace-nowrap"
              >
                <CheckCircle2 className="w-4 h-4" />
                {confirming ? 'Posting to Ledger...' : 'Confirm Goods Receipt'}
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'purchase_orders' && (
        <div className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#0D1628] border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                  <th className="p-3 font-medium">PO Number</th>
                  <th className="p-3 font-medium">Source / Container</th>
                  <th className="p-3 font-medium">Supplier</th>
                  <th className="p-3 font-medium">Expected Date</th>
                  <th className="p-3 font-medium text-right">Received / Expected</th>
                  <th className="p-3 font-medium">Status</th>
                  <th className="p-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {purchaseOrders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-10 text-center text-slate-500 dark:text-slate-400">
                      No purchase orders created yet.
                    </td>
                  </tr>
                ) : (
                  purchaseOrders.map((po) => (
                    <tr key={po.id}>
                      <td className="p-3 font-mono font-semibold text-slate-900 dark:text-white">
                        {po.poNumber}
                      </td>
                      <td className="p-3 text-slate-600 dark:text-slate-300">
                        {po.source.replace(/_/g, ' ')}
                        {po.containerNumber ? ` · ${po.containerNumber}` : ''}
                      </td>
                      <td className="p-3 text-slate-700 dark:text-slate-200">{po.supplier}</td>
                      <td className="p-3 font-mono text-slate-600 dark:text-slate-400">
                        {po.expectedDate ? formatNZDate(po.expectedDate) : '—'}
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums">
                        {po.totalReceivedQty} / {po.totalExpectedQty}
                      </td>
                      <td className="p-3 capitalize font-medium text-slate-800 dark:text-slate-200">
                        {po.status.replace(/_/g, ' ')}
                      </td>
                      <td className="p-3 text-right">
                        {(po.status === 'open' || po.status === 'partially_received') && canOperate && (
                          <button
                            type="button"
                            onClick={() => {
                              loadPoIntoReceipt(po.id);
                              setTab('receive');
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-[#065F46] hover:bg-[#047857] rounded-md"
                          >
                            <PackageCheck className="w-3.5 h-3.5" />
                            Receive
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

      {tab === 'history' && (
        <div className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#0D1628] border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                  <th className="p-3 font-medium">Receipt #</th>
                  <th className="p-3 font-medium">PO / Type</th>
                  <th className="p-3 font-medium">Supplier</th>
                  <th className="p-3 font-medium text-right">Good Qty</th>
                  <th className="p-3 font-medium text-right">Damaged</th>
                  <th className="p-3 font-medium">Received By</th>
                  <th className="p-3 font-medium">Confirmed (NZT)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {receipts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-10 text-center text-slate-500 dark:text-slate-400">
                      No confirmed goods receipts yet.
                    </td>
                  </tr>
                ) : (
                  receipts.map((r) => (
                    <tr key={r.id}>
                      <td className="p-3 font-mono font-semibold text-slate-900 dark:text-white">
                        {r.receiptNumber}
                      </td>
                      <td className="p-3 text-slate-600 dark:text-slate-300">
                        {r.poNumber || r.receiptType}
                      </td>
                      <td className="p-3 text-slate-700 dark:text-slate-200">{r.supplier}</td>
                      <td className="p-3 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        +{r.lines.reduce((s, l) => s + l.receivedQty, 0)}
                      </td>
                      <td className="p-3 text-right font-mono text-red-600 dark:text-red-400 tabular-nums">
                        {r.lines.reduce((s, l) => s + l.damagedQty, 0)}
                      </td>
                      <td className="p-3 text-slate-600 dark:text-slate-300">{r.receivedByName}</td>
                      <td className="p-3 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatNZDateTime(r.confirmedAt || r.createdAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* New Purchase Order Modal */}
      {poModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={(e) => void handleCreatePo(e)}
            className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Create Incoming Purchase Order / Container
              </h2>
              <button type="button" onClick={() => setPoModalOpen(false)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">PO Number *</label>
                  <input
                    required
                    value={poNumber}
                    onChange={(e) => setPoNumber(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Source</label>
                  <select
                    value={poSource}
                    onChange={(e) => setPoSource(e.target.value as PurchaseOrder['source'])}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="manual">Manual PO</option>
                    <option value="container">Sea / Air Container</option>
                    <option value="supplyflow_csv">SupplyFlow PO</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Supplier *</label>
                  <input
                    required
                    value={poSupplier}
                    onChange={(e) => setPoSupplier(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Container # (Optional)</label>
                  <input
                    value={poContainer}
                    onChange={(e) => setPoContainer(e.target.value)}
                    placeholder="e.g. MSCU4829104"
                    className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Warehouse *</label>
                  <select
                    required
                    value={poWarehouseId}
                    onChange={(e) => setPoWarehouseId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} · {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Expected Arrival</label>
                  <input
                    type="date"
                    value={poExpectedDate}
                    onChange={(e) => setPoExpectedDate(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="font-semibold">Add Expected Products</div>
                <div className="flex flex-wrap gap-2">
                  <select
                    value={poSelectedProdId}
                    onChange={(e) => setPoSelectedProdId(e.target.value)}
                    className="flex-1 min-w-[220px] px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">Choose SKU...</option>
                    {products
                      .filter((p) => p.status === 'active')
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.internalSku} — {p.name}
                        </option>
                      ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={poLineQty}
                    onChange={(e) => setPoLineQty(Math.max(1, Number(e.target.value)))}
                    className="w-24 px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={handleAddPoLine}
                    className="px-3 py-2 font-medium bg-slate-900 dark:bg-slate-700 text-white rounded-lg"
                  >
                    Add Line
                  </button>
                </div>

                {poLines.length > 0 && (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
                    {poLines.map((l) => (
                      <div key={l.productId} className="px-3 py-2 flex items-center justify-between">
                        <div>
                          <span className="font-mono font-semibold">{l.internalSku}</span> · {l.productName}
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono font-semibold">{l.expectedQty} units</span>
                          <button
                            type="button"
                            onClick={() =>
                              setPoLines((prev) => prev.filter((x) => x.productId !== l.productId))
                            }
                            className="text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPoModalOpen(false)}
                className="px-4 py-2 text-xs text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingPo || poLines.length === 0}
                className="px-5 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#047857] disabled:opacity-50 rounded-lg"
              >
                {creatingPo ? 'Creating...' : 'Create Purchase Order'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
