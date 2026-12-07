import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileText,
  Lock,
  Plus,
  Printer,
  ScanBarcode,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useInventory } from '../contexts/InventoryContext';
import {
  exportToPdf,
  formatNZDateTime,
  makeDocCode,
  parseCsvText,
} from '../lib/format';
import {
  cancelDispatchOrder,
  confirmDispatchShipment,
  createDispatchOrder,
  logBarcodeScan,
  reserveDispatchOrder,
  updateDispatchProgress,
} from '../lib/inventoryService';
import { CameraBarcodeScanner } from '../components/CameraBarcodeScanner';
import type { Dispatch, DispatchLine } from '../types/inventory';

const NZ_COURIERS = [
  'NZ Post / CourierPost',
  'Aramex New Zealand',
  'Mainfreight',
  'PBT Couriers',
  'DHL Express NZ',
  'Starshipit Dispatch',
  'Customer Pickup',
];

export const DispatchPage: React.FC = () => {
  const { profile, canOperate } = useAuth();
  const { warehouses, locations, products, dispatches, selectedWarehouseId } = useInventory();

  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'dispatched'>('active');
  const [selectedDispatchId, setSelectedDispatchId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create order modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [orderNumber, setOrderNumber] = useState(() => makeDocCode('ORD'));
  const [customerName, setCustomerName] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [channel, setChannel] = useState<Dispatch['channel']>('manual');
  const [warehouseId, setWarehouseId] = useState('');
  const [reserveOnCreate, setReserveOnCreate] = useState(true);
  const [draftLines, setDraftLines] = useState<DispatchLine[]>([]);
  const [pickProdId, setPickProdId] = useState('');
  const [pickQty, setPickQty] = useState(1);
  const [creating, setCreating] = useState(false);

  // Fulfillment / Packing / Dispatch state
  const [courier, setCourier] = useState(NZ_COURIERS[0]);
  const [trackingNumber, setTrackingNumber] = useState('');
  const [packedCartons, setPackedCartons] = useState(1);
  const [busyAction, setBusyAction] = useState(false);

  const filteredDispatches = useMemo(() => {
    return dispatches
      .filter((d) => selectedWarehouseId === 'all' || d.warehouseId === selectedWarehouseId)
      .filter((d) => {
        if (statusFilter === 'active')
          return ['draft', 'reserved', 'picking', 'packed'].includes(d.status);
        if (statusFilter === 'dispatched') return d.status === 'dispatched';
        return true;
      });
  }, [dispatches, selectedWarehouseId, statusFilter]);

  const activeDispatch = useMemo(
    () => dispatches.find((d) => d.id === selectedDispatchId) || null,
    [dispatches, selectedDispatchId]
  );

  const handleAddLine = () => {
    const prod = products.find((p) => p.id === pickProdId);
    if (!prod || pickQty <= 0) return;
    setDraftLines((prev) => {
      if (prev.some((l) => l.productId === prod.id)) {
        return prev.map((l) =>
          l.productId === prod.id ? { ...l, orderedQty: l.orderedQty + pickQty } : l
        );
      }
      return [
        ...prev,
        {
          productId: prod.id,
          internalSku: prod.internalSku,
          productName: prod.name,
          barcode: prod.barcode,
          locationCode: prod.locationCode || 'UNASSIGNED',
          orderedQty: pickQty,
          pickedQty: 0,
          verifiedByScan: false,
        },
      ];
    });
    if (!warehouseId) setWarehouseId(prod.warehouseId);
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || draftLines.length === 0) return;
    setCreating(true);
    setFeedback(null);
    try {
      const id = await createDispatchOrder(profile, {
        orderNumber,
        channel,
        customerName,
        shippingAddress,
        warehouseId: warehouseId || warehouses[0]?.id || '',
        lines: draftLines,
        reserveImmediately: reserveOnCreate,
      });
      setFeedback({
        type: 'ok',
        text: `Order ${orderNumber} created${reserveOnCreate ? ' and inventory reserved' : ''}.`,
      });
      setCreateOpen(false);
      setDraftLines([]);
      setCustomerName('');
      setShippingAddress('');
      setOrderNumber(makeDocCode('ORD'));
      setSelectedDispatchId(id);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create order.' });
    } finally {
      setCreating(false);
    }
  };

  const handleImportOrdersCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !profile) return;
    try {
      const parsed = parseCsvText(await file.text());
      const byOrder = new Map<
        string,
        { customerName: string; shippingAddress: string; lines: DispatchLine[]; whId: string }
      >();
      for (const row of parsed.rows) {
        const ord = (row.orderNumber || row['Order Number'] || makeDocCode('IMP')).trim();
        const sku = (row.sku || row.internalSku || row.SKU || '').trim().toUpperCase();
        const qty = Math.max(1, Number(row.quantity || row.qty || 1));
        const prod = products.find((p) => p.internalSku.toUpperCase() === sku);
        if (!prod) continue;
        const entry = byOrder.get(ord) || {
          customerName: row.customerName || row.Customer || 'Imported Customer',
          shippingAddress: row.shippingAddress || row.Address || '',
          lines: [],
          whId: prod.warehouseId,
        };
        entry.lines.push({
          productId: prod.id,
          internalSku: prod.internalSku,
          productName: prod.name,
          barcode: prod.barcode,
          locationCode: prod.locationCode || 'UNASSIGNED',
          orderedQty: qty,
          pickedQty: 0,
          verifiedByScan: false,
        });
        byOrder.set(ord, entry);
      }

      let count = 0;
      for (const [ordNum, data] of byOrder.entries()) {
        if (data.lines.length === 0) continue;
        await createDispatchOrder(profile, {
          orderNumber: ordNum,
          channel: 'shopify_csv',
          customerName: data.customerName,
          shippingAddress: data.shippingAddress,
          warehouseId: data.whId,
          lines: data.lines,
          reserveImmediately: false,
        });
        count += 1;
      }
      setFeedback({
        type: count > 0 ? 'ok' : 'err',
        text:
          count > 0
            ? `Imported ${count} draft dispatch order(s) from CSV.`
            : 'No matching SKUs found in CSV (expected columns: orderNumber, customerName, sku, quantity).',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'CSV import failed.' });
    }
  };

  const handlePickScan = async (code: string, source: 'usb_scanner' | 'camera' | 'manual') => {
    if (!profile || !activeDispatch) return;
    const matchedLineIdx = activeDispatch.lines.findIndex(
      (l) => l.barcode === code || l.internalSku.toLowerCase() === code.toLowerCase()
    );
    const matchedLine = matchedLineIdx >= 0 ? activeDispatch.lines[matchedLineIdx] : null;

    await logBarcodeScan(profile, {
      barcode: code,
      context: 'dispatch',
      source,
      success: Boolean(matchedLine),
      matchedType: matchedLine ? 'product' : 'none',
      matchedId: matchedLine?.productId,
      matchedLabel: matchedLine ? `${matchedLine.internalSku} (${activeDispatch.orderNumber})` : undefined,
      warehouseId: activeDispatch.warehouseId,
    });

    if (!matchedLine) {
      setFeedback({
        type: 'err',
        text: `Barcode "${code}" does not belong to picking list ${activeDispatch.orderNumber}.`,
      });
      return;
    }

    const updatedLines = activeDispatch.lines.map((l, idx) => {
      if (idx !== matchedLineIdx) return l;
      const nextPicked = Math.min(l.orderedQty, l.pickedQty + 1);
      return {
        ...l,
        pickedQty: nextPicked,
        verifiedByScan: nextPicked >= l.orderedQty,
      };
    });

    const allPicked = updatedLines.every((l) => l.pickedQty >= l.orderedQty);
    await updateDispatchProgress(profile, activeDispatch.id, {
      lines: updatedLines,
      status: allPicked ? 'packed' : 'picking',
    });
    setFeedback({
      type: 'ok',
      text: `Verified pick for ${matchedLine.internalSku} (${updatedLines[matchedLineIdx].pickedQty}/${matchedLine.orderedQty}).`,
    });
  };

  const handlePrintPickingList = (d: Dispatch) => {
    exportToPdf(
      `picking-list-${d.orderNumber}`,
      `Picking List — ${d.orderNumber}`,
      `Customer: ${d.customerName} · Status: ${d.status.toUpperCase()}`,
      ['Bin Location', 'SKU', 'Barcode', 'Product', 'Ordered', 'Picked', 'Verified'],
      d.lines.map((l) => [
        l.locationCode,
        l.internalSku,
        l.barcode,
        l.productName,
        l.orderedQty,
        l.pickedQty,
        l.verifiedByScan ? 'YES' : 'NO',
      ])
    );
  };

  const handleConfirmDispatch = async () => {
    if (!profile || !activeDispatch) return;
    if (!trackingNumber.trim()) {
      setFeedback({ type: 'err', text: 'Enter a courier tracking number before confirming dispatch.' });
      return;
    }
    setBusyAction(true);
    setFeedback(null);
    try {
      await confirmDispatchShipment(profile, activeDispatch, {
        courier,
        trackingNumber,
        packedCartons,
        locations,
      });
      setFeedback({
        type: 'ok',
        text: `Dispatch ${activeDispatch.orderNumber} confirmed. Inventory deducted atomically.`,
      });
      setTrackingNumber('');
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Dispatch failed.' });
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Stock Dispatch & Fulfillment
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Reserve stock, generate picking lists, verify picks by barcode, and confirm courier dispatches without negative stock.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 bg-slate-200/70 dark:bg-[#111A2E] rounded-lg">
            {(
              [
                ['active', 'Active Queue'],
                ['dispatched', 'Dispatched'],
                ['all', 'All Orders'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStatusFilter(k)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  statusFilter === k
                    ? 'bg-white dark:bg-[#065F46] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {canOperate && (
            <>
              <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-[#111A2E] border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                Import Orders CSV
                <input
                  type="file"
                  accept=".csv"
                  onChange={(e) => void handleImportOrdersCsv(e)}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setWarehouseId(
                    selectedWarehouseId !== 'all' ? selectedWarehouseId : warehouses[0]?.id || ''
                  );
                  setCreateOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#047857] rounded-lg whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Create Order
              </button>
            </>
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Orders List */}
        <div className="lg:col-span-5 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300">
            Outbound Orders ({filteredDispatches.length})
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[600px] overflow-y-auto">
            {filteredDispatches.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No dispatch orders in this queue yet.
              </div>
            ) : (
              filteredDispatches.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    setSelectedDispatchId(d.id);
                    setCourier(d.courier || NZ_COURIERS[0]);
                    setTrackingNumber(d.trackingNumber || '');
                    setPackedCartons(d.packedCartons || 1);
                  }}
                  className={`w-full text-left px-4 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${
                    selectedDispatchId === d.id
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30'
                      : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                      {d.orderNumber}
                    </span>
                    <span
                      className={`text-[11px] font-semibold uppercase ${
                        d.status === 'dispatched'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : d.status === 'cancelled'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {d.status}
                    </span>
                  </div>
                  <div className="text-xs text-slate-700 dark:text-slate-300 mt-0.5">
                    {d.customerName}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 flex items-center justify-between">
                    <span>
                      {d.lines.length} SKU(s) · {d.lines.reduce((s, l) => s + l.orderedQty, 0)} units
                    </span>
                    <span>{formatNZDateTime(d.createdAt)}</span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Selected Dispatch Workspace */}
        <div className="lg:col-span-7 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          {!activeDispatch ? (
            <div className="py-16 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
              <FileText className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-700" />
              <p>Select an outbound order on the left to reserve stock, pick, pack, or dispatch.</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <div className="font-mono text-lg font-bold text-slate-900 dark:text-white">
                    {activeDispatch.orderNumber}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300">
                    {activeDispatch.customerName}
                    {activeDispatch.shippingAddress ? ` · ${activeDispatch.shippingAddress}` : ''}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Stage: <strong className="uppercase">{activeDispatch.status}</strong> · Channel:{' '}
                    {activeDispatch.channel.replace(/_/g, ' ')}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handlePrintPickingList(activeDispatch)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Picking List PDF
                  </button>
                  {canOperate && activeDispatch.status === 'draft' && (
                    <button
                      type="button"
                      onClick={() =>
                        profile &&
                        void reserveDispatchOrder(profile, activeDispatch)
                          .then(() =>
                            setFeedback({
                              type: 'ok',
                              text: `Reserved stock for ${activeDispatch.orderNumber}.`,
                            })
                          )
                          .catch((err) =>
                            setFeedback({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Reservation failed.',
                            })
                          )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F172A] hover:bg-slate-800 rounded-lg"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      Reserve Stock
                    </button>
                  )}
                  {canOperate &&
                    !['dispatched', 'cancelled'].includes(activeDispatch.status) && (
                      <button
                        type="button"
                        onClick={() =>
                          profile &&
                          void cancelDispatchOrder(profile, activeDispatch).then(() =>
                            setFeedback({
                              type: 'ok',
                              text: `Cancelled ${activeDispatch.orderNumber} and released any reservations.`,
                            })
                          )
                        }
                        className="px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        Cancel Order
                      </button>
                    )}
                </div>
              </div>

              {/* Barcode Pick Verification */}
              {canOperate &&
                ['reserved', 'picking', 'packed'].includes(activeDispatch.status) && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                      <ScanBarcode className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                      Barcode Picking Verification
                    </div>
                    <CameraBarcodeScanner
                      onScan={(code, src) => void handlePickScan(code, src)}
                      placeholder="Scan item barcode during picking to verify..."
                    />
                  </div>
                )}

              {/* Picking Lines */}
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-[#0D1628] border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                      <th className="p-2.5 font-medium">Bin</th>
                      <th className="p-2.5 font-medium">SKU / Product</th>
                      <th className="p-2.5 font-medium text-right">Ordered</th>
                      <th className="p-2.5 font-medium text-right">Picked</th>
                      <th className="p-2.5 font-medium text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {activeDispatch.lines.map((line, idx) => (
                      <tr key={line.productId}>
                        <td className="p-2.5 font-mono text-slate-600 dark:text-slate-400">
                          {line.locationCode}
                        </td>
                        <td className="p-2.5">
                          <div className="font-mono font-semibold text-slate-900 dark:text-white">
                            {line.internalSku}
                          </div>
                          <div className="text-slate-600 dark:text-slate-300">{line.productName}</div>
                        </td>
                        <td className="p-2.5 text-right font-mono tabular-nums">{line.orderedQty}</td>
                        <td className="p-2.5 text-right">
                          {canOperate &&
                          !['dispatched', 'cancelled'].includes(activeDispatch.status) ? (
                            <input
                              type="number"
                              min={0}
                              max={line.orderedQty}
                              value={line.pickedQty}
                              onChange={(e) => {
                                if (!profile) return;
                                const qty = Math.max(
                                  0,
                                  Math.min(line.orderedQty, Number(e.target.value))
                                );
                                const nextLines = activeDispatch.lines.map((l, i) =>
                                  i === idx ? { ...l, pickedQty: qty } : l
                                );
                                void updateDispatchProgress(profile, activeDispatch.id, {
                                  lines: nextLines,
                                  status:
                                    activeDispatch.status === 'reserved'
                                      ? 'picking'
                                      : activeDispatch.status,
                                });
                              }}
                              className="w-16 text-right font-mono px-2 py-1 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded"
                            />
                          ) : (
                            <span className="font-mono tabular-nums">{line.pickedQty}</span>
                          )}
                        </td>
                        <td className="p-2.5 text-right font-medium">
                          {line.verifiedByScan ? (
                            <span className="text-emerald-700 dark:text-emerald-400">
                              Scan Verified
                            </span>
                          ) : line.pickedQty >= line.orderedQty ? (
                            <span className="text-slate-700 dark:text-slate-300">Picked</span>
                          ) : (
                            <span className="text-amber-600 dark:text-amber-400">Pending</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Packing & Dispatch Confirmation */}
              {activeDispatch.status === 'dispatched' ? (
                <div className="p-4 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs space-y-1">
                  <div className="font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    Dispatched · {formatNZDateTime(activeDispatch.dispatchedAt)}
                  </div>
                  <div className="text-emerald-900/80 dark:text-emerald-200/80 font-mono">
                    Courier: {activeDispatch.courier} · Tracking: {activeDispatch.trackingNumber} ·
                    Cartons: {activeDispatch.packedCartons || 1}
                  </div>
                </div>
              ) : (
                canOperate &&
                activeDispatch.status !== 'cancelled' && (
                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                    <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Truck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                      Packing & Dispatch Confirmation
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-slate-500 mb-1">Courier</label>
                        <select
                          value={courier}
                          onChange={(e) => setCourier(e.target.value)}
                          className="w-full px-3 py-2 bg-white dark:bg-[#111A2E] border border-slate-300 dark:border-slate-700 rounded-lg"
                        >
                          {NZ_COURIERS.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-slate-500 mb-1">Tracking Number *</label>
                        <input
                          value={trackingNumber}
                          onChange={(e) => setTrackingNumber(e.target.value)}
                          placeholder="e.g. NZP904812239"
                          className="w-full px-3 py-2 font-mono bg-white dark:bg-[#111A2E] border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-500 mb-1">Packed Cartons</label>
                        <input
                          type="number"
                          min={1}
                          value={packedCartons}
                          onChange={(e) => setPackedCartons(Math.max(1, Number(e.target.value)))}
                          className="w-full px-3 py-2 font-mono bg-white dark:bg-[#111A2E] border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleConfirmDispatch()}
                        className="inline-flex items-center gap-2 px-5 py-2.5 font-semibold text-white bg-[#065F46] hover:bg-[#047857] disabled:opacity-50 rounded-lg"
                      >
                        <Truck className="w-4 h-4" />
                        {busyAction ? 'Confirming...' : 'Confirm Dispatch & Deduct Stock'}
                      </button>
                    </div>
                  </div>
                )
              )}
            </>
          )}
        </div>
      </div>

      {/* Create Dispatch Order Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={(e) => void handleCreateOrder(e)}
            className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Create Outbound Dispatch Order
              </h2>
              <button type="button" onClick={() => setCreateOpen(false)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Order Number *</label>
                  <input
                    required
                    value={orderNumber}
                    onChange={(e) => setOrderNumber(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Channel</label>
                  <select
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as Dispatch['channel'])}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="manual">Manual Order</option>
                    <option value="wholesale">Wholesale / B2B</option>
                    <option value="shopify_csv">Shopify</option>
                    <option value="tradevine_csv">Tradevine</option>
                    <option value="starshipit_csv">Starshipit</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Customer Name *</label>
                  <input
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. Waitemata Marine Supply Ltd"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Fulfillment Warehouse *</label>
                  <select
                    required
                    value={warehouseId}
                    onChange={(e) => setWarehouseId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} · {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1">Shipping Address</label>
                  <input
                    value={shippingAddress}
                    onChange={(e) => setShippingAddress(e.target.value)}
                    placeholder="Street, Suburb, City, NZ Postcode"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={reserveOnCreate}
                  onChange={(e) => setReserveOnCreate(e.target.checked)}
                />
                <span>Reserve available stock immediately (prevents overselling)</span>
              </label>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="font-semibold">Order Line Items</div>
                <div className="flex flex-wrap gap-2">
                  <select
                    value={pickProdId}
                    onChange={(e) => setPickProdId(e.target.value)}
                    className="flex-1 min-w-[220px] px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">Select SKU...</option>
                    {products
                      .filter((p) => p.status === 'active')
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.internalSku} — {p.name} (Avail: {p.availableStock})
                        </option>
                      ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={pickQty}
                    onChange={(e) => setPickQty(Math.max(1, Number(e.target.value)))}
                    className="w-24 px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={handleAddLine}
                    className="px-3 py-2 font-medium bg-slate-900 dark:bg-slate-700 text-white rounded-lg"
                  >
                    Add Line
                  </button>
                </div>

                {draftLines.length > 0 && (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
                    {draftLines.map((l) => (
                      <div key={l.productId} className="px-3 py-2 flex items-center justify-between">
                        <div>
                          <span className="font-mono font-semibold">{l.internalSku}</span> · {l.productName}
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono font-semibold">{l.orderedQty} units</span>
                          <button
                            type="button"
                            onClick={() =>
                              setDraftLines((prev) =>
                                prev.filter((x) => x.productId !== l.productId)
                              )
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
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 text-xs text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating || draftLines.length === 0}
                className="px-5 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#047857] disabled:opacity-50 rounded-lg"
              >
                {creating ? 'Creating...' : 'Create Dispatch Order'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
