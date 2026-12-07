import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileBarChart2, Search } from 'lucide-react';
import { useInventory } from '../contexts/InventoryContext';
import {
  exportToCsv,
  exportToExcel,
  exportToPdf,
  formatNZDate,
  formatNZDateTime,
  formatNZD,
} from '../lib/format';

type ReportKey =
  | 'valuation'
  | 'movement'
  | 'variance'
  | 'accuracy'
  | 'negative'
  | 'low_stock'
  | 'out_of_stock'
  | 'damaged'
  | 'adjustments'
  | 'stocktake_history'
  | 'slow_moving'
  | 'dead_stock'
  | 'occupancy'
  | 'reorder';

const REPORT_LIST: { key: ReportKey; label: string }[] = [
  { key: 'valuation', label: 'Inventory Valuation' },
  { key: 'movement', label: 'Stock Movement' },
  { key: 'variance', label: 'Stock Variance' },
  { key: 'accuracy', label: 'Inventory Accuracy' },
  { key: 'negative', label: 'Negative Stock' },
  { key: 'low_stock', label: 'Low Stock' },
  { key: 'out_of_stock', label: 'Out-of-Stock Products' },
  { key: 'damaged', label: 'Damaged Stock' },
  { key: 'adjustments', label: 'Stock Adjustments' },
  { key: 'stocktake_history', label: 'Stocktake History' },
  { key: 'slow_moving', label: 'Slow-Moving Products' },
  { key: 'dead_stock', label: 'Dead Stock' },
  { key: 'occupancy', label: 'Warehouse Occupancy' },
  { key: 'reorder', label: 'Reorder Recommendations' },
];

interface ReportTableData {
  title: string;
  subtitle: string;
  headers: string[];
  rows: { id: string; cells: (string | number)[] }[];
}

export const ReportsPage: React.FC = () => {
  const {
    warehouses,
    locations,
    products,
    transactions,
    adjustments,
    stocktakes,
    selectedWarehouseId,
    nav,
  } = useInventory();

  const [activeReport, setActiveReport] = useState<ReportKey>('valuation');
  const [slowDays, setSlowDays] = useState<30 | 60 | 90 | 180>(60);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (nav.section === 'reports' && nav.reportType) {
      const k = nav.reportType as ReportKey;
      if (REPORT_LIST.some((r) => r.key === k)) {
        setActiveReport(k);
        setSelectedIds(new Set());
      }
    }
  }, [nav]);

  const whMap = useMemo(() => new Map(warehouses.map((w) => [w.id, w.code])), [warehouses]);

  const whProducts = useMemo(
    () =>
      products.filter(
        (p) =>
          p.status === 'active' &&
          (selectedWarehouseId === 'all' || p.warehouseId === selectedWarehouseId)
      ),
    [products, selectedWarehouseId]
  );

  const whLocations = useMemo(
    () =>
      locations.filter(
        (l) => selectedWarehouseId === 'all' || l.warehouseId === selectedWarehouseId
      ),
    [locations, selectedWarehouseId]
  );

  const whTx = useMemo(
    () =>
      transactions.filter(
        (t) => selectedWarehouseId === 'all' || t.warehouseId === selectedWarehouseId
      ),
    [transactions, selectedWarehouseId]
  );

  const whAdj = useMemo(
    () =>
      adjustments.filter(
        (a) => selectedWarehouseId === 'all' || a.warehouseId === selectedWarehouseId
      ),
    [adjustments, selectedWarehouseId]
  );

  const whStocktakes = useMemo(
    () =>
      stocktakes.filter(
        (s) => selectedWarehouseId === 'all' || s.warehouseId === selectedWarehouseId
      ),
    [stocktakes, selectedWarehouseId]
  );

  const reportData: ReportTableData = useMemo(() => {
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    if (activeReport === 'valuation') {
      const totalVal = whProducts.reduce(
        (s, p) => s + Math.max(0, p.systemStock) * p.landedCostNzd,
        0
      );
      return {
        title: 'Inventory Valuation Report (NZD)',
        subtitle: `Total Valuation: ${formatNZD(totalVal)} across ${whProducts.length} active SKUs`,
        headers: ['SKU', 'Product', 'Category', 'Warehouse', 'System Stock', 'Landed Cost (NZD)', 'Total Value (NZD)'],
        rows: whProducts.map((p) => ({
          id: p.id,
          cells: [
            p.internalSku,
            p.name,
            p.category,
            whMap.get(p.warehouseId) || p.warehouseId,
            p.systemStock,
            formatNZD(p.landedCostNzd),
            formatNZD(Math.max(0, p.systemStock) * p.landedCostNzd),
          ],
        })),
      };
    }

    if (activeReport === 'movement') {
      return {
        title: 'Stock Movement Ledger Report',
        subtitle: `${whTx.length} append-only ledger transaction(s)`,
        headers: ['Timestamp (NZT)', 'Type', 'Reference', 'SKU', 'Product', 'Delta', 'Prev', 'New', 'User'],
        rows: whTx.map((t) => ({
          id: t.id,
          cells: [
            formatNZDateTime(t.createdAt),
            t.type,
            t.referenceId,
            t.internalSku,
            t.productName,
            t.quantityDelta > 0 ? `+${t.quantityDelta}` : t.quantityDelta,
            t.previousBalance,
            t.newBalance,
            t.performedByName,
          ],
        })),
      };
    }

    if (activeReport === 'variance') {
      const counted = whProducts.filter(
        (p) => typeof p.latestPhysicalStock === 'number' && Boolean(p.lastStocktakeDate)
      );
      return {
        title: 'Stock Variance Report',
        subtitle: `${counted.length} counted SKU(s) compared against ledger system stock`,
        headers: ['SKU', 'Product', 'Last Counted', 'System Stock', 'Verified Physical', 'Variance', 'Variance %', 'Value Impact (NZD)'],
        rows: counted.map((p) => {
          const variance = (p.latestPhysicalStock || 0) - p.systemStock;
          const pct = p.systemStock !== 0 ? `${((variance / p.systemStock) * 100).toFixed(2)}%` : 'N/A';
          return {
            id: p.id,
            cells: [
              p.internalSku,
              p.name,
              formatNZDate(p.lastStocktakeDate),
              p.systemStock,
              p.latestPhysicalStock ?? 0,
              variance > 0 ? `+${variance}` : variance,
              pct,
              formatNZD(variance * p.landedCostNzd),
            ],
          };
        }),
      };
    }

    if (activeReport === 'accuracy') {
      const counted = whProducts.filter(
        (p) => typeof p.latestPhysicalStock === 'number' && Boolean(p.lastStocktakeDate)
      );
      const sysSum = counted.reduce((s, p) => s + p.systemStock, 0);
      const absDiff = counted.reduce(
        (s, p) => s + Math.abs((p.latestPhysicalStock || 0) - p.systemStock),
        0
      );
      const overallAcc = sysSum > 0 ? Math.max(0, (1 - absDiff / sysSum) * 100).toFixed(2) + '%' : 'N/A';
      const cov = whProducts.length > 0 ? ((counted.length / whProducts.length) * 100).toFixed(1) + '%' : '0%';
      return {
        title: 'Inventory Accuracy Report (Absolute Discrepancy Method)',
        subtitle: `Overall Accuracy: ${overallAcc} · Stocktake Coverage: ${cov} (${counted.length}/${whProducts.length} SKUs)`,
        headers: ['SKU', 'Product', 'System Qty', 'Physical Qty', 'Abs Discrepancy', 'SKU Accuracy %', 'Counted Date'],
        rows: counted.map((p) => {
          const abs = Math.abs((p.latestPhysicalStock || 0) - p.systemStock);
          const skuAcc =
            p.systemStock > 0
              ? `${Math.max(0, (1 - abs / p.systemStock) * 100).toFixed(2)}%`
              : abs === 0
              ? '100.00%'
              : '0.00%';
          return {
            id: p.id,
            cells: [
              p.internalSku,
              p.name,
              p.systemStock,
              p.latestPhysicalStock ?? 0,
              abs,
              skuAcc,
              formatNZDate(p.lastStocktakeDate),
            ],
          };
        }),
      };
    }

    if (activeReport === 'negative') {
      const neg = whProducts.filter((p) => p.systemStock < 0 || p.availableStock < 0);
      return {
        title: 'Negative Stock Exception Report',
        subtitle: `${neg.length} SKU(s) with negative system or available balance`,
        headers: ['SKU', 'Product', 'Location', 'System Stock', 'Reserved', 'Available Stock'],
        rows: neg.map((p) => ({
          id: p.id,
          cells: [p.internalSku, p.name, p.locationCode || '—', p.systemStock, p.reservedStock, p.availableStock],
        })),
      };
    }

    if (activeReport === 'low_stock') {
      const low = whProducts.filter((p) => p.availableStock > 0 && p.availableStock <= p.reorderLevel);
      return {
        title: 'Low Stock Report',
        subtitle: `${low.length} active SKU(s) at or below reorder threshold`,
        headers: ['SKU', 'Product', 'Supplier', 'Available', 'Reorder Level', 'Incoming'],
        rows: low.map((p) => ({
          id: p.id,
          cells: [p.internalSku, p.name, p.supplier, p.availableStock, p.reorderLevel, p.incomingStock],
        })),
      };
    }

    if (activeReport === 'out_of_stock') {
      const oos = whProducts.filter((p) => p.availableStock <= 0);
      return {
        title: 'Out-of-Stock Products Report',
        subtitle: `${oos.length} active SKU(s) with zero sellable available stock`,
        headers: ['SKU', 'Product', 'Supplier', 'System', 'Reserved', 'Available', 'Incoming'],
        rows: oos.map((p) => ({
          id: p.id,
          cells: [
            p.internalSku,
            p.name,
            p.supplier,
            p.systemStock,
            p.reservedStock,
            p.availableStock,
            p.incomingStock,
          ],
        })),
      };
    }

    if (activeReport === 'damaged') {
      const dmg = whProducts.filter((p) => p.damagedStock > 0);
      return {
        title: 'Damaged Stock Report',
        subtitle: `${dmg.length} SKU(s) carrying quarantined damaged units`,
        headers: ['SKU', 'Product', 'Location', 'Damaged Qty', 'Landed Cost (NZD)', 'Damaged Value (NZD)'],
        rows: dmg.map((p) => ({
          id: p.id,
          cells: [
            p.internalSku,
            p.name,
            p.locationCode || '—',
            p.damagedStock,
            formatNZD(p.landedCostNzd),
            formatNZD(p.damagedStock * p.landedCostNzd),
          ],
        })),
      };
    }

    if (activeReport === 'adjustments') {
      return {
        title: 'Stock Adjustments Audit Report',
        subtitle: `${whAdj.length} adjustment record(s)`,
        headers: ['Adj #', 'Date (NZT)', 'SKU', 'Reason', 'Prev', 'Delta', 'New', 'Status', 'Requested By', 'Approved By'],
        rows: whAdj.map((a) => ({
          id: a.id,
          cells: [
            a.adjustmentNumber,
            formatNZDateTime(a.createdAt),
            a.internalSku,
            a.reasonCode.replace(/_/g, ' '),
            a.previousBalance,
            a.adjustmentQty > 0 ? `+${a.adjustmentQty}` : a.adjustmentQty,
            a.newBalance,
            a.status,
            a.requestedByName,
            a.approvedByName || '—',
          ],
        })),
      };
    }

    if (activeReport === 'stocktake_history') {
      return {
        title: 'Stocktake & Cycle Count History',
        subtitle: `${whStocktakes.length} session(s)`,
        headers: ['Reference', 'Mode', 'Scope', 'Counted/Total', 'Net Variance', 'Abs Variance', 'Accuracy %', 'Status', 'Approved (NZT)'],
        rows: whStocktakes.map((s) => ({
          id: s.id,
          cells: [
            s.referenceNumber,
            s.mode === 'full_stocktake' ? 'Full Stocktake' : 'Cycle Count',
            s.scopeLabel || '—',
            `${s.countedSkus}/${s.totalSkus}`,
            s.totalVariance ?? 0,
            s.absoluteVariance ?? 0,
            typeof s.accuracyPercent === 'number' ? `${s.accuracyPercent.toFixed(2)}%` : '—',
            s.status,
            s.approvedAt ? formatNZDateTime(s.approvedAt) : '—',
          ],
        })),
      };
    }

    if (activeReport === 'slow_moving') {
      const cutoff = now - slowDays * dayMs;
      const outboundMap = new Map<string, number>();
      whTx.forEach((t) => {
        if (t.type === 'DISPATCH' && new Date(t.createdAt).getTime() >= cutoff) {
          outboundMap.set(t.productId, (outboundMap.get(t.productId) || 0) + Math.abs(t.quantityDelta));
        }
      });
      const slow = whProducts.filter((p) => p.systemStock > 0 && (outboundMap.get(p.id) || 0) < 5);
      return {
        title: `Slow-Moving Products (${slowDays} Days)`,
        subtitle: `Active SKUs with on-hand stock and fewer than 5 units dispatched in the past ${slowDays} days`,
        headers: ['SKU', 'Product', 'On Hand', `Dispatched (${slowDays}d)`, 'Last Movement', 'Holding Value (NZD)'],
        rows: slow.map((p) => ({
          id: p.id,
          cells: [
            p.internalSku,
            p.name,
            p.systemStock,
            outboundMap.get(p.id) || 0,
            p.lastMovementDate ? formatNZDate(p.lastMovementDate) : 'No movement',
            formatNZD(p.systemStock * p.landedCostNzd),
          ],
        })),
      };
    }

    if (activeReport === 'dead_stock') {
      const cutoff180 = now - 180 * dayMs;
      const movedRecently = new Set(
        whTx
          .filter((t) => t.type === 'DISPATCH' && new Date(t.createdAt).getTime() >= cutoff180)
          .map((t) => t.productId)
      );
      const dead = whProducts.filter((p) => p.systemStock > 0 && !movedRecently.has(p.id));
      return {
        title: 'Dead Stock Report (180+ Days No Outbound Dispatch)',
        subtitle: `${dead.length} SKU(s) with on-hand stock and zero dispatches in 180+ days`,
        headers: ['SKU', 'Product', 'Category', 'On Hand', 'Last Movement', 'Capital Tied Up (NZD)'],
        rows: dead.map((p) => ({
          id: p.id,
          cells: [
            p.internalSku,
            p.name,
            p.category,
            p.systemStock,
            p.lastMovementDate ? formatNZDate(p.lastMovementDate) : 'Never moved',
            formatNZD(p.systemStock * p.landedCostNzd),
          ],
        })),
      };
    }

    if (activeReport === 'occupancy') {
      return {
        title: 'Warehouse Occupancy Report',
        subtitle: `${whLocations.length} defined storage location(s)`,
        headers: ['Warehouse', 'Location Code', 'Zone/Aisle', 'Rack/Shelf/Bin', 'Occupied', 'Total Capacity', 'Occupancy %', 'Status'],
        rows: whLocations.map((l) => {
          const pct = l.totalCapacity > 0 ? (l.occupiedCapacity / l.totalCapacity) * 100 : 0;
          return {
            id: l.id,
            cells: [
              whMap.get(l.warehouseId) || l.warehouseId,
              l.locationCode,
              `${l.zone} / ${l.aisle}`,
              `${l.rack} / ${l.shelf} / ${l.bin}`,
              l.occupiedCapacity,
              l.totalCapacity,
              `${pct.toFixed(1)}%`,
              l.status,
            ],
          };
        }),
      };
    }

    // Reorder Recommendations
    const candidates = whProducts.filter(
      (p) => p.availableStock + p.incomingStock <= p.reorderLevel
    );
    return {
      title: 'Reorder Recommendations Report',
      subtitle: `${candidates.length} SKU(s) where Available + Incoming ≤ Reorder Level`,
      headers: ['SKU', 'Product', 'Supplier', 'Available', 'Incoming', 'Reorder Level', 'Suggested Order Qty', 'Est. Landed Cost (NZD)'],
      rows: candidates.map((p) => {
        const target = Math.max(p.reorderLevel * 2, p.unitsPerCarton);
        const deficit = Math.max(0, target - (p.availableStock + p.incomingStock));
        const cartons = Math.max(1, Math.ceil(deficit / Math.max(1, p.unitsPerCarton)));
        const suggestedQty = cartons * Math.max(1, p.unitsPerCarton);
        return {
          id: p.id,
          cells: [
            p.internalSku,
            p.name,
            p.supplier,
            p.availableStock,
            p.incomingStock,
            p.reorderLevel,
            `${suggestedQty} (${cartons} ctn)`,
            formatNZD(suggestedQty * p.landedCostNzd),
          ],
        };
      }),
    };
  }, [activeReport, whProducts, whLocations, whTx, whAdj, whStocktakes, slowDays, whMap]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return reportData.rows;
    return reportData.rows.filter((r) =>
      r.cells.some((c) => String(c).toLowerCase().includes(q))
    );
  }, [reportData.rows, search]);

  const handleExport = (format: 'csv' | 'xlsx' | 'pdf') => {
    const target =
      selectedIds.size > 0
        ? filteredRows.filter((r) => selectedIds.has(r.id))
        : filteredRows;
    const rawRows = target.map((r) => r.cells);
    const slug = `stockflow-report-${activeReport}`;
    if (format === 'csv') exportToCsv(slug, reportData.headers, rawRows);
    if (format === 'xlsx') exportToExcel(slug, activeReport, reportData.headers, rawRows);
    if (format === 'pdf') {
      exportToPdf(slug, reportData.title, reportData.subtitle, reportData.headers, rawRows);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Inventory Reports & Exports
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            14 live ledger-calculated reports with row filtering and CSV, Excel (.xlsx), and PDF exports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-[#111A2E] border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export {selectedIds.size > 0 ? `Selected (${selectedIds.size})` : 'All'} CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            className="px-3 py-2 text-xs font-medium bg-white dark:bg-[#111A2E] border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => handleExport('pdf')}
            className="px-3 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#047857] rounded-lg whitespace-nowrap"
          >
            PDF Report
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Report Selector Sidebar */}
        <div className="lg:col-span-3 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-2 space-y-0.5 h-fit">
          {REPORT_LIST.map((rep) => (
            <button
              key={rep.key}
              type="button"
              onClick={() => {
                setActiveReport(rep.key);
                setSelectedIds(new Set());
              }}
              className={`w-full text-left px-3 py-2 text-xs font-medium rounded-lg transition-colors flex items-center gap-2 ${
                activeReport === rep.key
                  ? 'bg-[#065F46] text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <FileBarChart2 className="w-3.5 h-3.5 shrink-0 opacity-80" />
              <span className="truncate">{rep.label}</span>
            </button>
          ))}
        </div>

        {/* Active Report Table */}
        <div className="lg:col-span-9 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {reportData.title}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{reportData.subtitle}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeReport === 'slow_moving' && (
                <div className="inline-flex p-1 bg-slate-100 dark:bg-[#0B1220] rounded-lg">
                  {([30, 60, 90, 180] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setSlowDays(d)}
                      className={`px-2.5 py-1 text-xs font-medium rounded ${
                        slowDays === d
                          ? 'bg-white dark:bg-[#065F46] text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500'
                      }`}
                    >
                      {d}d
                    </button>
                  ))}
                </div>
              )}

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter rows..."
                  className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#0D1628] border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                  <th className="p-3 w-8">
                    <input
                      type="checkbox"
                      checked={
                        filteredRows.length > 0 && selectedIds.size === filteredRows.length
                      }
                      onChange={() => {
                        if (selectedIds.size === filteredRows.length) setSelectedIds(new Set());
                        else setSelectedIds(new Set(filteredRows.map((r) => r.id)));
                      }}
                      aria-label="Select all rows"
                    />
                  </th>
                  {reportData.headers.map((h) => (
                    <th key={h} className="p-3 font-medium whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={reportData.headers.length + 1}
                      className="p-10 text-center text-slate-500 dark:text-slate-400"
                    >
                      No records match this report criteria yet.
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(row.id)}
                          onChange={() =>
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(row.id)) next.delete(row.id);
                              else next.add(row.id);
                              return next;
                            })
                          }
                        />
                      </td>
                      {row.cells.map((cell, idx) => (
                        <td
                          key={idx}
                          className="p-3 font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap"
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
