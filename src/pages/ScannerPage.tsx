import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Printer,
  ScanBarcode,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useInventory } from '../contexts/InventoryContext';
import { formatNZDateTime, formatNZD } from '../lib/format';
import { logBarcodeScan } from '../lib/inventoryService';
import { CameraBarcodeScanner } from '../components/CameraBarcodeScanner';
import { BarcodeSvg, LabelPrintModal, type PrintableLabelItem } from '../components/BarcodeDisplay';
import type { BarcodeScan, Location, Product } from '../types/inventory';

export const ScannerPage: React.FC = () => {
  const { profile, canOperate } = useAuth();
  const { products, locations, scans, selectedWarehouseId, navigate } = useInventory();

  const [mode, setMode] = useState<BarcodeScan['context']>('lookup');
  const [lastResult, setLastResult] = useState<{
    success: boolean;
    code: string;
    product?: Product;
    location?: Location;
  } | null>(null);
  const [labelCode, setLabelCode] = useState('9421001001014');
  const [labelTitle, setLabelTitle] = useState('Custom StockFlow Barcode Label');
  const [printLabels, setPrintLabels] = useState<PrintableLabelItem[] | null>(null);

  const visibleScans = useMemo(
    () =>
      scans.filter(
        (s) => selectedWarehouseId === 'all' || !s.warehouseId || s.warehouseId === selectedWarehouseId
      ),
    [scans, selectedWarehouseId]
  );

  const handleScan = async (
    code: string,
    source: 'usb_scanner' | 'camera' | 'manual'
  ) => {
    const clean = code.trim();
    const matchedProduct = products.find(
      (p) => p.barcode === clean || p.internalSku.toLowerCase() === clean.toLowerCase()
    );
    const matchedLocation = !matchedProduct
      ? locations.find(
          (l) =>
            l.barcode.toLowerCase() === clean.toLowerCase() ||
            l.locationCode.toLowerCase() === clean.toLowerCase()
        )
      : undefined;

    const success = Boolean(matchedProduct || matchedLocation);
    setLastResult({
      success,
      code: clean,
      product: matchedProduct,
      location: matchedLocation,
    });

    if (profile && canOperate) {
      await logBarcodeScan(profile, {
        barcode: clean,
        context: mode,
        source,
        success,
        matchedType: matchedProduct ? 'product' : matchedLocation ? 'location' : 'none',
        matchedId: matchedProduct?.id || matchedLocation?.id,
        matchedLabel: matchedProduct
          ? `${matchedProduct.internalSku} — ${matchedProduct.name}`
          : matchedLocation
          ? matchedLocation.locationCode
          : undefined,
        warehouseId:
          matchedProduct?.warehouseId ||
          matchedLocation?.warehouseId ||
          (selectedWarehouseId !== 'all' ? selectedWarehouseId : undefined),
      });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Barcode Scanning & Label Station
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          USB hardware scanners and mobile camera scanning with audit logging, duplicate prevention, and Code 128 label generation.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Live Scan Terminal */}
        <div className="lg:col-span-7 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-display text-base font-semibold text-slate-900 dark:text-white">
              <ScanBarcode className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              Live Scan Terminal
            </div>
            <div className="inline-flex p-1 bg-slate-100 dark:bg-[#0B1220] rounded-lg">
              {(
                [
                  ['lookup', 'Product Lookup'],
                  ['location', 'Location Verify'],
                  ['receiving', 'Receiving'],
                  ['dispatch', 'Dispatch'],
                  ['stocktake', 'Stocktake'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setMode(k)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                    mode === k
                      ? 'bg-white dark:bg-[#065F46] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <CameraBarcodeScanner
            onScan={(code, src) => void handleScan(code, src)}
            placeholder="Scan barcode with USB scanner or mobile camera..."
          />

          {/* Scan Result Card */}
          {lastResult && (
            <div
              className={`rounded-xl border p-4 space-y-2 ${
                lastResult.success
                  ? 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900'
                  : 'bg-red-50/60 dark:bg-red-950/30 border-red-200 dark:border-red-900'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  {lastResult.success ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                  ) : (
                    <XCircle className="w-5 h-5 text-red-600 dark:text-red-400" />
                  )}
                  <span className="font-mono">{lastResult.code}</span>
                </div>
                <span className="text-xs font-medium uppercase">
                  {lastResult.success ? 'Verified Match' : 'Unrecognized Barcode'}
                </span>
              </div>

              {lastResult.product && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-xs">
                  <div className="col-span-2 sm:col-span-4 font-semibold text-slate-900 dark:text-white">
                    {lastResult.product.internalSku} — {lastResult.product.name}
                  </div>
                  <div>
                    <span className="text-slate-500">System:</span>{' '}
                    <strong className="font-mono">{lastResult.product.systemStock}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Available:</span>{' '}
                    <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                      {lastResult.product.availableStock}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Location:</span>{' '}
                    <strong className="font-mono">
                      {lastResult.product.locationCode || 'Unassigned'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Landed:</span>{' '}
                    <strong className="font-mono">
                      {formatNZD(lastResult.product.landedCostNzd)}
                    </strong>
                  </div>
                  <div className="col-span-2 sm:col-span-4 flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        navigate({ section: 'products', recordId: lastResult.product!.id })
                      }
                      className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-[#111A2E] border border-slate-300 dark:border-slate-700 rounded-md"
                    >
                      Open in Catalogue
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPrintLabels([
                          {
                            code: lastResult.product!.barcode,
                            title: lastResult.product!.name,
                            subtitle: `${lastResult.product!.internalSku} · ${lastResult.product!.locationCode || ''}`,
                          },
                        ])
                      }
                      className="px-3 py-1.5 text-xs font-medium bg-[#065F46] text-white rounded-md"
                    >
                      Print Label
                    </button>
                  </div>
                </div>
              )}

              {lastResult.location && (
                <div className="pt-1 text-xs space-y-1">
                  <div className="font-mono font-semibold text-slate-900 dark:text-white">
                    Location: {lastResult.location.locationCode}
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">
                    Zone {lastResult.location.zone} · Aisle {lastResult.location.aisle} ·{' '}
                    {lastResult.location.rack}/{lastResult.location.shelf}/{lastResult.location.bin}{' '}
                    · Capacity {lastResult.location.occupiedCapacity}/
                    {lastResult.location.totalCapacity}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Barcode Generator & Label Printer */}
        <div className="lg:col-span-5 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Barcode Generator & Label Printer
          </div>
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-medium mb-1">Quick Pick Existing Product / Bin</label>
              <select
                onChange={(e) => {
                  const val = e.target.value;
                  const p = products.find((x) => x.barcode === val);
                  if (p) {
                    setLabelCode(p.barcode);
                    setLabelTitle(`${p.internalSku} — ${p.name}`);
                    return;
                  }
                  const l = locations.find((x) => x.barcode === val);
                  if (l) {
                    setLabelCode(l.barcode);
                    setLabelTitle(`Bin ${l.locationCode}`);
                  }
                }}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="">Select product or location...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.barcode}>
                    [SKU] {p.internalSku} · {p.barcode}
                  </option>
                ))}
                {locations.map((l) => (
                  <option key={l.id} value={l.barcode}>
                    [BIN] {l.locationCode}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Barcode Value (Code 128)</label>
              <input
                value={labelCode}
                onChange={(e) => setLabelCode(e.target.value)}
                className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Label Title</label>
              <input
                value={labelTitle}
                onChange={(e) => setLabelTitle(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-slate-800 flex flex-col items-center gap-2">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {labelTitle}
              </div>
              {labelCode && <BarcodeSvg value={labelCode} height={48} width={1.6} />}
            </div>

            <button
              type="button"
              onClick={() =>
                setPrintLabels([{ code: labelCode, title: labelTitle, subtitle: 'StockFlow WMS' }])
              }
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 font-semibold text-white bg-[#065F46] hover:bg-[#047857] rounded-lg"
            >
              <Printer className="w-4 h-4" />
              Open Printable Label Sheet
            </button>
          </div>
        </div>
      </div>

      {/* Barcode Scan Audit Log */}
      <div className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">
          Scan Activity Log ({visibleScans.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-[#0D1628] border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                <th className="p-3 font-medium">Timestamp (NZT)</th>
                <th className="p-3 font-medium">Barcode</th>
                <th className="p-3 font-medium">Context / Source</th>
                <th className="p-3 font-medium">Result</th>
                <th className="p-3 font-medium">Matched Record</th>
                <th className="p-3 font-medium">User</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleScans.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center text-slate-500">
                    No barcode scans recorded yet.
                  </td>
                </tr>
              ) : (
                visibleScans.slice(0, 60).map((s) => (
                  <tr key={s.id}>
                    <td className="p-3 font-mono text-slate-500 tabular-nums">
                      {formatNZDateTime(s.createdAt)}
                    </td>
                    <td className="p-3 font-mono font-semibold text-slate-900 dark:text-white">
                      {s.barcode}
                    </td>
                    <td className="p-3 capitalize text-slate-600 dark:text-slate-300">
                      {s.context} · {s.source.replace(/_/g, ' ')}
                    </td>
                    <td className="p-3 font-semibold">
                      {s.success ? (
                        <span className="text-emerald-700 dark:text-emerald-400">Success</span>
                      ) : (
                        <span className="text-red-600 dark:text-red-400">Failed</span>
                      )}
                    </td>
                    <td className="p-3 text-slate-700 dark:text-slate-300">
                      {s.matchedLabel || '—'}
                    </td>
                    <td className="p-3 text-slate-500">{s.scannedByName}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {printLabels && (
        <LabelPrintModal items={printLabels} onClose={() => setPrintLabels(null)} />
      )}
    </div>
  );
};
