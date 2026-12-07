import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Barcode,
  Building2,
  MapPin,
  Plus,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useInventory } from '../contexts/InventoryContext';
import { formatNZDateTime } from '../lib/format';
import {
  createLocation,
  createWarehouse,
  executeLocationTransfer,
} from '../lib/inventoryService';
import { LabelPrintModal, type PrintableLabelItem } from '../components/BarcodeDisplay';
import type { Location } from '../types/inventory';

function getOccupancyStatus(loc: Location): {
  label: string;
  pct: number;
  barClass: string;
  textClass: string;
  borderClass: string;
} {
  if (loc.status !== 'active' || loc.totalCapacity <= 0) {
    return {
      label: loc.status === 'maintenance' ? 'Maintenance' : 'Inactive / Grey',
      pct: 0,
      barClass: 'bg-slate-400',
      textClass: 'text-slate-500 dark:text-slate-400',
      borderClass: 'border-slate-300 dark:border-slate-700',
    };
  }
  const pct = Math.min(100, (loc.occupiedCapacity / loc.totalCapacity) * 100);
  if (loc.occupiedCapacity === 0) {
    return {
      label: 'Empty',
      pct: 0,
      barClass: 'bg-slate-300 dark:bg-slate-600',
      textClass: 'text-slate-500 dark:text-slate-400',
      borderClass: 'border-slate-200 dark:border-slate-800',
    };
  }
  if (pct >= 90) {
    return {
      label: 'Full / Critical',
      pct,
      barClass: 'bg-red-600',
      textClass: 'text-red-700 dark:text-red-400',
      borderClass: 'border-red-300 dark:border-red-900',
    };
  }
  if (pct >= 70) {
    return {
      label: 'High',
      pct,
      barClass: 'bg-amber-500',
      textClass: 'text-amber-700 dark:text-amber-400',
      borderClass: 'border-amber-300 dark:border-amber-900',
    };
  }
  return {
    label: 'Available',
    pct,
    barClass: 'bg-emerald-600',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    borderClass: 'border-emerald-300 dark:border-emerald-900',
  };
}

export const WarehousesPage: React.FC = () => {
  const { profile, canManage, canOperate } = useAuth();
  const { warehouses, locations, products, transfers, selectedWarehouseId } = useInventory();

  const [tab, setTab] = useState<'locations' | 'transfers' | 'warehouses'>('locations');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [printLabels, setPrintLabels] = useState<PrintableLabelItem[] | null>(null);

  // Add Warehouse modal
  const [whOpen, setWhOpen] = useState(false);
  const [whCode, setWhCode] = useState('WH-CHC-02');
  const [whName, setWhName] = useState('');
  const [whAddress, setWhAddress] = useState('');
  const [whCity, setWhCity] = useState('Christchurch');
  const [whManager, setWhManager] = useState('');

  // Add Location modal
  const [locOpen, setLocOpen] = useState(false);
  const [locWhId, setLocWhId] = useState('');
  const [zone, setZone] = useState('A');
  const [aisle, setAisle] = useState('01');
  const [rack, setRack] = useState('R1');
  const [shelf, setShelf] = useState('S1');
  const [bin, setBin] = useState('B2');
  const [capacity, setCapacity] = useState(150);

  // Stock Transfer form
  const [trfProdId, setTrfProdId] = useState('');
  const [fromLocId, setFromLocId] = useState('');
  const [toLocId, setToLocId] = useState('');
  const [trfQty, setTrfQty] = useState(1);
  const [trfNotes, setTrfNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const visibleLocations = useMemo(
    () =>
      locations
        .filter((l) => selectedWarehouseId === 'all' || l.warehouseId === selectedWarehouseId)
        .sort((a, b) => a.locationCode.localeCompare(b.locationCode)),
    [locations, selectedWarehouseId]
  );

  const whMap = useMemo(() => new Map(warehouses.map((w) => [w.id, w])), [warehouses]);

  const handleCreateWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setBusy(true);
    try {
      await createWarehouse(profile, {
        code: whCode,
        name: whName,
        address: whAddress,
        city: whCity,
        country: 'New Zealand',
        timezone: 'Pacific/Auckland',
        managerName: whManager,
        status: 'active',
      });
      setFeedback({ type: 'ok', text: `Created warehouse ${whCode} (${whName}).` });
      setWhOpen(false);
      setWhName('');
      setWhAddress('');
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create warehouse.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const targetWh = warehouses.find((w) => w.id === (locWhId || warehouses[0]?.id));
    if (!targetWh) return;
    setBusy(true);
    try {
      await createLocation(profile, {
        warehouseId: targetWh.id,
        warehouseCode: targetWh.code,
        zone,
        aisle,
        rack,
        shelf,
        bin,
        totalCapacity: capacity,
      });
      setFeedback({ type: 'ok', text: 'Created unique bin location with printable barcode.' });
      setLocOpen(false);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create location.' });
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const prod = products.find((p) => p.id === trfProdId);
    const fromLoc = locations.find((l) => l.id === fromLocId);
    const toLoc = locations.find((l) => l.id === toLocId);
    if (!prod || !fromLoc || !toLoc) return;
    setBusy(true);
    setFeedback(null);
    try {
      await executeLocationTransfer(profile, {
        product: prod,
        fromLocation: fromLoc,
        toLocation: toLoc,
        quantity: trfQty,
        notes: trfNotes,
      });
      setFeedback({
        type: 'ok',
        text: `Transferred ${trfQty}x ${prod.internalSku} from ${fromLoc.locationCode} to ${toLoc.locationCode} (total company inventory unchanged).`,
      });
      setTrfNotes('');
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Transfer failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Warehouses, Racks & Locations
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Visual bin occupancy indicators (Green &lt;70% · Amber 70–89% · Red ≥90% · Grey Empty/Inactive), printable bin barcodes, and zero-net-change transfers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 bg-slate-200/70 dark:bg-[#111A2E] rounded-lg">
            {(
              [
                ['locations', `Bin Map (${visibleLocations.length})`],
                ['transfers', `Stock Transfers (${transfers.length})`],
                ['warehouses', `Warehouses (${warehouses.length})`],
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

          {canManage && (
            <>
              <button
                type="button"
                onClick={() => {
                  setLocWhId(
                    selectedWarehouseId !== 'all' ? selectedWarehouseId : warehouses[0]?.id || ''
                  );
                  setLocOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#047857] rounded-lg whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Add Location
              </button>
              <button
                type="button"
                onClick={() => setWhOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-[#111A2E] border border-slate-300 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 whitespace-nowrap"
              >
                <Building2 className="w-3.5 h-3.5" />
                Add Warehouse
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

      {/* Visual Occupancy Location Grid */}
      {tab === 'locations' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-4 text-slate-600 dark:text-slate-300">
              <span className="font-medium text-emerald-700 dark:text-emerald-400">
                Green: &lt;70% Available
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-amber-700 dark:text-amber-400">
                Amber: 70–89% High
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-red-700 dark:text-red-400">
                Red: ≥90% Full
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-slate-500">Grey: 0% Empty / Inactive</span>
            </div>

            {visibleLocations.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setPrintLabels(
                    visibleLocations.map((l) => ({
                      code: l.barcode,
                      title: l.locationCode,
                      subtitle: `Zone ${l.zone} · Aisle ${l.aisle} · ${l.rack}/${l.shelf}/${l.bin}`,
                    }))
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Barcode className="w-3.5 h-3.5" />
                Print All Location Barcodes
              </button>
            )}
          </div>

          {visibleLocations.length === 0 ? (
            <div className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-xs text-slate-500">
              No storage locations defined yet. Initialize the starter warehouse on the Dashboard or add locations above.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {visibleLocations.map((loc) => {
                const occ = getOccupancyStatus(loc);
                const assignedSkus = products.filter(
                  (p) => p.locationCode === loc.locationCode && p.status === 'active'
                );
                return (
                  <div
                    key={loc.id}
                    className={`bg-white dark:bg-[#111A2E] border rounded-xl p-4 space-y-3 ${occ.borderClass}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                          {loc.locationCode}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {whMap.get(loc.warehouseId)?.code} · Zone {loc.zone} · Aisle {loc.aisle} ·{' '}
                          {loc.rack}/{loc.shelf}/{loc.bin}
                        </div>
                      </div>
                      <button
                        type="button"
                        title="Print Location Barcode"
                        onClick={() =>
                          setPrintLabels([
                            {
                              code: loc.barcode,
                              title: loc.locationCode,
                              subtitle: `${whMap.get(loc.warehouseId)?.name || ''} · Zone ${loc.zone}`,
                            },
                          ])
                        }
                        className="p-1.5 text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400"
                      >
                        <Barcode className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className={`font-semibold ${occ.textClass}`}>{occ.label}</span>
                        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {loc.occupiedCapacity} / {loc.totalCapacity} ({occ.pct.toFixed(0)}%)
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${occ.barClass}`}
                          style={{ width: `${Math.max(occ.pct, loc.occupiedCapacity > 0 ? 4 : 0)}%` }}
                        />
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                      {assignedSkus.length > 0
                        ? `Assigned SKUs: ${assignedSkus.map((s) => s.internalSku).join(', ')}`
                        : 'No SKUs currently assigned'}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Location Transfers Tab */}
      {tab === 'transfers' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {canOperate && (
            <form
              onSubmit={(e) => void handleExecuteTransfer(e)}
              className="lg:col-span-5 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs"
            >
              <div className="flex items-center gap-2 font-display text-base font-semibold text-slate-900 dark:text-white">
                <ArrowLeftRight className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                Transfer Stock Between Locations
              </div>
              <p className="text-slate-500 dark:text-slate-400">
                Moves inventory between bins or warehouses with paired TRANSFER_OUT and TRANSFER_IN ledger entries — total company stock remains unchanged.
              </p>

              <div>
                <label className="block font-medium mb-1">Product *</label>
                <select
                  required
                  value={trfProdId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setTrfProdId(pid);
                    const p = products.find((x) => x.id === pid);
                    const matched = locations.find((l) => l.locationCode === p?.locationCode);
                    if (matched) setFromLocId(matched.id);
                  }}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="">Select product...</option>
                  {products
                    .filter((p) => p.status === 'active')
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.internalSku} — {p.name} (Avail: {p.availableStock})
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">From Location *</label>
                  <select
                    required
                    value={fromLocId}
                    onChange={(e) => setFromLocId(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">Source bin...</option>
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.locationCode}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">To Location *</label>
                  <select
                    required
                    value={toLocId}
                    onChange={(e) => setToLocId(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">Destination bin...</option>
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.locationCode}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Quantity *</label>
                  <input
                    required
                    type="number"
                    min={1}
                    value={trfQty}
                    onChange={(e) => setTrfQty(Math.max(1, Number(e.target.value)))}
                    className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Notes</label>
                  <input
                    value={trfNotes}
                    onChange={(e) => setTrfNotes(e.target.value)}
                    placeholder="Reason / pallet ref"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 font-semibold text-white bg-[#065F46] hover:bg-[#047857] disabled:opacity-50 rounded-lg"
              >
                {busy ? 'Executing Transfer...' : 'Execute Stock Transfer'}
              </button>
            </form>
          )}

          <div className="lg:col-span-7 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">
              Transfer History ({transfers.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-[#0D1628] border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                    <th className="p-3 font-medium">Transfer #</th>
                    <th className="p-3 font-medium">SKU</th>
                    <th className="p-3 font-medium">From → To</th>
                    <th className="p-3 font-medium text-right">Qty</th>
                    <th className="p-3 font-medium">Date (NZT)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {transfers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-10 text-center text-slate-500">
                        No stock transfers recorded yet.
                      </td>
                    </tr>
                  ) : (
                    transfers.map((t) => (
                      <tr key={t.id}>
                        <td className="p-3 font-mono font-semibold">{t.transferNumber}</td>
                        <td className="p-3 font-mono">{t.internalSku}</td>
                        <td className="p-3 font-mono text-slate-600 dark:text-slate-300">
                          {t.fromLocationCode} → {t.toLocationCode}
                        </td>
                        <td className="p-3 text-right font-mono font-semibold tabular-nums">
                          {t.quantity}
                        </td>
                        <td className="p-3 font-mono text-slate-500 tabular-nums">
                          {formatNZDateTime(t.createdAt)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Warehouses Tab */}
      {tab === 'warehouses' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {warehouses.map((w) => {
            const wLocs = locations.filter((l) => l.warehouseId === w.id);
            const occ = wLocs.reduce((s, l) => s + l.occupiedCapacity, 0);
            const cap = wLocs.reduce((s, l) => s + l.totalCapacity, 0);
            const pct = cap > 0 ? (occ / cap) * 100 : 0;
            return (
              <div
                key={w.id}
                className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      {w.code}
                    </div>
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      {w.name}
                    </h3>
                  </div>
                  <MapPin className="w-4 h-4 text-slate-400" />
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  {w.address ? `${w.address}, ` : ''}
                  {w.city}, {w.country}
                </div>
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs font-mono tabular-nums">
                  <span>{wLocs.length} locations</span>
                  <span>
                    {occ}/{cap} ({pct.toFixed(1)}%)
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Warehouse Modal */}
      {whOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={(e) => void handleCreateWarehouse(e)}
            className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">Add Warehouse Facility</h2>
              <button type="button" onClick={() => setWhOpen(false)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <div>
              <label className="block font-medium mb-1">Warehouse Code *</label>
              <input
                required
                value={whCode}
                onChange={(e) => setWhCode(e.target.value)}
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Warehouse Name *</label>
              <input
                required
                value={whName}
                onChange={(e) => setWhName(e.target.value)}
                placeholder="e.g. Christchurch South Hub"
                className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Street Address</label>
              <input
                value={whAddress}
                onChange={(e) => setWhAddress(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">City *</label>
                <input
                  required
                  value={whCity}
                  onChange={(e) => setWhCity(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Manager Name</label>
                <input
                  value={whManager}
                  onChange={(e) => setWhManager(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setWhOpen(false)} className="px-4 py-2">
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2 font-semibold text-white bg-[#065F46] hover:bg-[#047857] rounded-lg"
              >
                Create Warehouse
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Location Modal */}
      {locOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={(e) => void handleCreateLocation(e)}
            className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">Create Storage Location</h2>
              <button type="button" onClick={() => setLocOpen(false)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <div>
              <label className="block font-medium mb-1">Warehouse *</label>
              <select
                value={locWhId}
                onChange={(e) => setLocWhId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} · {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block font-medium mb-1">Zone</label>
                <input
                  required
                  value={zone}
                  onChange={(e) => setZone(e.target.value)}
                  className="w-full px-2.5 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Aisle</label>
                <input
                  required
                  value={aisle}
                  onChange={(e) => setAisle(e.target.value)}
                  className="w-full px-2.5 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Rack</label>
                <input
                  required
                  value={rack}
                  onChange={(e) => setRack(e.target.value)}
                  className="w-full px-2.5 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Shelf</label>
                <input
                  required
                  value={shelf}
                  onChange={(e) => setShelf(e.target.value)}
                  className="w-full px-2.5 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Bin</label>
                <input
                  required
                  value={bin}
                  onChange={(e) => setBin(e.target.value)}
                  className="w-full px-2.5 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Capacity</label>
                <input
                  required
                  type="number"
                  min={1}
                  value={capacity}
                  onChange={(e) => setCapacity(Math.max(1, Number(e.target.value)))}
                  className="w-full px-2.5 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setLocOpen(false)} className="px-4 py-2">
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2 font-semibold text-white bg-[#065F46] hover:bg-[#047857] rounded-lg"
              >
                Create Location
              </button>
            </div>
          </form>
        </div>
      )}

      {printLabels && (
        <LabelPrintModal items={printLabels} onClose={() => setPrintLabels(null)} />
      )}
    </div>
  );
};
