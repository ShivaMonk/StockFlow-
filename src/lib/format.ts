import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  Adjustment,
  BarcodeScan,
  DashboardTask,
  DateRangePreset,
  Dispatch,
  Location,
  Product,
  PurchaseOrder,
  Stocktake,
  StockTransaction,
} from '../types/inventory';

export const NZ_TIMEZONE = 'Pacific/Auckland';

export function nowUtcIso(): string {
  return new Date().toISOString();
}

export function formatNZDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-NZ', {
    timeZone: NZ_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function formatNZDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-NZ', {
    timeZone: NZ_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatNZShortDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-NZ', {
    timeZone: NZ_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
  }).format(d);
}

export function formatNZD(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('en-NZ', {
    style: 'currency',
    currency: 'NZD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatNumber(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('en-NZ').format(Math.round(safe));
}

export function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function makeDocCode(prefix: string): string {
  const now = new Date();
  const y = now.getFullYear().toString().slice(-2);
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${y}${m}${d}-${rand}`;
}

export function getDateRangeBounds(
  preset: DateRangePreset,
  customStart?: string,
  customEnd?: string
): { start: Date; end: Date } {
  const now = new Date();
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);

  if (preset === 'custom' && customStart && customEnd) {
    const s = new Date(`${customStart}T00:00:00`);
    const e = new Date(`${customEnd}T23:59:59.999`);
    if (!Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime())) {
      return { start: s, end: e };
    }
  }

  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (preset === 'weekly') {
    start.setDate(start.getDate() - 6);
  } else if (preset === 'monthly') {
    start.setDate(start.getDate() - 29);
  } else if (preset === 'yearly') {
    start.setDate(start.getDate() - 364);
  }
  return { start, end };
}

export function isWithinRange(iso: string | undefined, start: Date, end: Date): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return !Number.isNaN(t) && t >= start.getTime() && t <= end.getTime();
}

export function calcCartonQty(units: number, unitsPerCarton: number): number {
  const safePerCarton = unitsPerCarton >= 1 ? unitsPerCarton : 1;
  return Math.max(0, Math.floor(Math.max(0, units) / safePerCarton));
}

export interface DashboardMetrics {
  physicalStock: number;
  systemStock: number;
  stockVariance: number;
  stockVariancePct: number | null;
  inventoryAccuracyPct: number | null;
  stocktakeCoveragePct: number;
  countedSkuCount: number;
  negativeStockSkus: number;
  totalActiveSkus: number;
  cycleCountsCompleted: number;
  pendingCycleCounts: number;
  stockAdjustmentsCount: number;
  lowStockProducts: number;
  outOfStockProducts: number;
  totalInventoryValueNzd: number;
  incomingStock: number;
  reservedStock: number;
  availableStock: number;
  damagedStock: number;
  cartonsOnHand: number;
  warehouseOccupancyPct: number;
  occupiedCapacity: number;
  totalDefinedCapacity: number;
  zoneCount: number;
  locationCount: number;
  scansTotal: number;
  scansSuccessful: number;
  scansFailed: number;
  scanSuccessRatePct: number;
  lastCycleCountDate: string | null;
  lastCycleCountMatchPct: number | null;
  movementSeries: {
    date: string;
    systemStock: number;
    physicalStock: number;
    inbound: number;
    outbound: number;
  }[];
  tasks: DashboardTask[];
}

export function computeDashboardMetrics(params: {
  products: Product[];
  locations: Location[];
  transactions: StockTransaction[];
  stocktakes: Stocktake[];
  adjustments: Adjustment[];
  purchaseOrders: PurchaseOrder[];
  dispatches: Dispatch[];
  scans: BarcodeScan[];
  warehouseId: string;
  start: Date;
  end: Date;
}): DashboardMetrics {
  const {
    products,
    locations,
    transactions,
    stocktakes,
    adjustments,
    purchaseOrders,
    dispatches,
    scans,
    warehouseId,
    start,
    end,
  } = params;

  const byWh = <T extends { warehouseId?: string }>(items: T[]) =>
    warehouseId === 'all' ? items : items.filter((i) => i.warehouseId === warehouseId);

  const activeProducts = byWh(products).filter((p) => p.status === 'active');
  const whLocations = byWh(locations);
  const rangeTransactions = byWh(transactions).filter((t) => isWithinRange(t.createdAt, start, end));
  const whStocktakes = byWh(stocktakes);
  const rangeStocktakes = whStocktakes.filter((s) => isWithinRange(s.createdAt, start, end));
  const whAdjustments = byWh(adjustments);
  const rangeAdjustments = whAdjustments.filter((a) => isWithinRange(a.createdAt, start, end));
  const whPOs = byWh(purchaseOrders);
  const whDispatches = byWh(dispatches);
  const rangeScans = byWh(scans).filter((s) => isWithinRange(s.createdAt, start, end));

  let systemStock = 0;
  let physicalStock = 0;
  let countedSystemSum = 0;
  let countedPhysicalSum = 0;
  let absDiscrepancySum = 0;
  let countedSkuCount = 0;
  let negativeStockSkus = 0;
  let lowStockProducts = 0;
  let outOfStockProducts = 0;
  let totalInventoryValueNzd = 0;
  let incomingStock = 0;
  let reservedStock = 0;
  let availableStock = 0;
  let damagedStock = 0;
  let cartonsOnHand = 0;

  for (const p of activeProducts) {
    systemStock += p.systemStock;
    const hasPhysical = typeof p.latestPhysicalStock === 'number' && Boolean(p.lastStocktakeDate);
    if (hasPhysical) {
      countedSkuCount += 1;
      physicalStock += p.latestPhysicalStock!;
      countedSystemSum += p.systemStock;
      countedPhysicalSum += p.latestPhysicalStock!;
      absDiscrepancySum += Math.abs(p.latestPhysicalStock! - p.systemStock);
    }

    if (p.systemStock < 0 || p.availableStock < 0) negativeStockSkus += 1;
    if (p.availableStock <= 0) outOfStockProducts += 1;
    else if (p.availableStock <= p.reorderLevel) lowStockProducts += 1;

    // Inventory Value = On-Hand Quantity * Applicable Unit Landed Cost (NZD)
    totalInventoryValueNzd += Math.max(0, p.systemStock) * p.landedCostNzd;
    incomingStock += p.incomingStock;
    reservedStock += p.reservedStock;
    availableStock += p.availableStock;
    damagedStock += p.damagedStock;
    cartonsOnHand += p.cartonQuantity;
  }

  // Variance strictly compares verified physical vs system for counted SKUs
  const stockVariance = countedSkuCount > 0 ? countedPhysicalSum - countedSystemSum : 0;
  const stockVariancePct =
    countedSkuCount > 0 && countedSystemSum !== 0
      ? (stockVariance / countedSystemSum) * 100
      : null;

  // Inventory accuracy using absolute SKU-level discrepancies so shortages & excesses do not cancel out
  const inventoryAccuracyPct =
    countedSkuCount > 0 && countedSystemSum > 0
      ? Math.max(0, (1 - absDiscrepancySum / countedSystemSum) * 100)
      : null;

  const stocktakeCoveragePct =
    activeProducts.length > 0 ? (countedSkuCount / activeProducts.length) * 100 : 0;

  const cycleCountsCompleted = rangeStocktakes.filter((s) => s.status === 'approved').length;
  const pendingCycleCounts = whStocktakes.filter(
    (s) => s.status === 'in_progress' || s.status === 'pending_approval'
  ).length;

  const occupiedCapacity = whLocations.reduce((acc, l) => acc + l.occupiedCapacity, 0);
  const totalDefinedCapacity = whLocations.reduce((acc, l) => acc + l.totalCapacity, 0);
  const warehouseOccupancyPct =
    totalDefinedCapacity > 0 ? Math.min(100, (occupiedCapacity / totalDefinedCapacity) * 100) : 0;
  const zoneCount = new Set(whLocations.map((l) => `${l.warehouseId}:${l.zone}`)).size;

  const scansTotal = rangeScans.length;
  const scansSuccessful = rangeScans.filter((s) => s.success).length;
  const scansFailed = scansTotal - scansSuccessful;
  const scanSuccessRatePct = scansTotal > 0 ? (scansSuccessful / scansTotal) * 100 : 0;

  const approvedStocktakes = whStocktakes
    .filter((s) => s.status === 'approved')
    .sort((a, b) => (b.approvedAt || b.updatedAt).localeCompare(a.approvedAt || a.updatedAt));
  const latestApproved = approvedStocktakes[0];

  // Build daily stock movement series over the selected date window (up to 14 buckets)
  const dayMs = 24 * 60 * 60 * 1000;
  const spanDays = Math.max(1, Math.min(14, Math.ceil((end.getTime() - start.getTime()) / dayMs)));
  const buckets: {
    key: string;
    date: string;
    inbound: number;
    outbound: number;
    netDelta: number;
  }[] = [];

  for (let i = spanDays - 1; i >= 0; i--) {
    const d = new Date(end.getTime() - i * dayMs);
    const key = d.toISOString().slice(0, 10);
    buckets.push({
      key,
      date: formatNZShortDay(d.toISOString()),
      inbound: 0,
      outbound: 0,
      netDelta: 0,
    });
  }

  for (const tx of rangeTransactions) {
    const dayKey = tx.createdAt.slice(0, 10);
    const bucket = buckets.find((b) => b.key === dayKey);
    if (bucket) {
      if (tx.quantityDelta > 0) bucket.inbound += tx.quantityDelta;
      if (tx.quantityDelta < 0) bucket.outbound += Math.abs(tx.quantityDelta);
      bucket.netDelta += tx.quantityDelta;
    }
  }

  // Reconstruct end-of-day running system stock backwards from current live systemStock
  let runningSystem = systemStock;
  const movementSeries = new Array(buckets.length);
  for (let i = buckets.length - 1; i >= 0; i--) {
    movementSeries[i] = {
      date: buckets[i].date,
      systemStock: runningSystem,
      physicalStock: countedSkuCount > 0 ? Math.max(0, runningSystem + stockVariance) : 0,
      inbound: buckets[i].inbound,
      outbound: buckets[i].outbound,
    };
    runningSystem -= buckets[i].netDelta;
  }

  // Build prioritized live operational tasks
  const tasks: DashboardTask[] = [];
  if (negativeStockSkus > 0) {
    tasks.push({
      id: 'task-negative',
      priority: 'Critical',
      title: `Resolve ${negativeStockSkus} negative stock SKU${negativeStockSkus > 1 ? 's' : ''}`,
      detail: 'Immediate reconciliation required to restore ledger integrity.',
      target: { section: 'products', filter: 'negative' },
    });
  }

  const pendingAdjCount = whAdjustments.filter((a) => a.status === 'pending').length;
  if (pendingAdjCount > 0) {
    tasks.push({
      id: 'task-adj',
      priority: 'High',
      title: `Approve ${pendingAdjCount} pending stock adjustment${pendingAdjCount > 1 ? 's' : ''}`,
      detail: 'Awaiting Warehouse Manager or Administrator sign-off.',
      target: { section: 'adjustments', filter: 'pending' },
    });
  }

  const pendingStApproval = whStocktakes.filter((s) => s.status === 'pending_approval').length;
  if (pendingStApproval > 0) {
    tasks.push({
      id: 'task-st-approval',
      priority: 'High',
      title: `Review ${pendingStApproval} stocktake${pendingStApproval > 1 ? 's' : ''} awaiting approval`,
      detail: 'Discrepancies must be approved before system stock is updated.',
      target: { section: 'stocktake', filter: 'pending_approval' },
    });
  }

  const openPOs = whPOs.filter((p) => p.status === 'open' || p.status === 'partially_received');
  if (openPOs.length > 0) {
    tasks.push({
      id: 'task-po',
      priority: 'Medium',
      title: `Receive ${openPOs.length} open purchase order${openPOs.length > 1 ? 's' : ''}`,
      detail: `${formatNumber(incomingStock)} incoming units awaiting goods receipt.`,
      target: { section: 'receiving', filter: 'open' },
    });
  }

  const pendingDispatches = whDispatches.filter(
    (d) => d.status === 'reserved' || d.status === 'picking' || d.status === 'packed'
  );
  if (pendingDispatches.length > 0) {
    tasks.push({
      id: 'task-dispatch',
      priority: 'High',
      title: `Complete ${pendingDispatches.length} pending outbound dispatch${pendingDispatches.length > 1 ? 'es' : ''}`,
      detail: `${formatNumber(reservedStock)} units reserved for picking and packing.`,
      target: { section: 'dispatch', filter: 'active' },
    });
  }

  if (lowStockProducts > 0 || outOfStockProducts > 0) {
    tasks.push({
      id: 'task-reorder',
      priority: outOfStockProducts > 0 ? 'High' : 'Medium',
      title: `Reorder review: ${outOfStockProducts} out-of-stock, ${lowStockProducts} low stock`,
      detail: 'Review suggested reorder quantities in Inventory Reports.',
      target: { section: 'reports', reportType: 'reorder' },
    });
  }

  const overdueStocktakeCount = activeProducts.filter((p) => {
    if (!p.lastStocktakeDate) return true;
    const daysSince = (Date.now() - new Date(p.lastStocktakeDate).getTime()) / dayMs;
    return daysSince > 30;
  }).length;
  if (activeProducts.length > 0 && overdueStocktakeCount > 0) {
    tasks.push({
      id: 'task-overdue-st',
      priority: 'Medium',
      title: `${overdueStocktakeCount} active SKU${overdueStocktakeCount > 1 ? 's' : ''} due for cycle count`,
      detail: 'No verified physical stocktake recorded in the past 30 days.',
      target: { section: 'stocktake' },
    });
  }

  const priorityOrder = { Critical: 0, High: 1, Medium: 2 };
  tasks.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);

  return {
    physicalStock,
    systemStock,
    stockVariance,
    stockVariancePct,
    inventoryAccuracyPct,
    stocktakeCoveragePct,
    countedSkuCount,
    negativeStockSkus,
    totalActiveSkus: activeProducts.length,
    cycleCountsCompleted,
    pendingCycleCounts,
    stockAdjustmentsCount: rangeAdjustments.length,
    lowStockProducts,
    outOfStockProducts,
    totalInventoryValueNzd,
    incomingStock,
    reservedStock,
    availableStock,
    damagedStock,
    cartonsOnHand,
    warehouseOccupancyPct,
    occupiedCapacity,
    totalDefinedCapacity,
    zoneCount,
    locationCount: whLocations.length,
    scansTotal,
    scansSuccessful,
    scansFailed,
    scanSuccessRatePct,
    lastCycleCountDate: latestApproved?.approvedAt || latestApproved?.updatedAt || null,
    lastCycleCountMatchPct:
      typeof latestApproved?.accuracyPercent === 'number' ? latestApproved.accuracyPercent : null,
    movementSeries,
    tasks,
  };
}

// ============================================================================
// Export Helpers (CSV, Excel .xlsx, PDF)
// ============================================================================

export function exportToCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportToExcel(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: (string | number)[][]
): void {
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportToPdf(
  filename: string,
  title: string,
  subtitle: string,
  headers: string[],
  rows: (string | number)[][]
): void {
  const doc = new jsPDF({ orientation: headers.length > 6 ? 'landscape' : 'portrait' });
  doc.setFillColor(6, 78, 59); // Dark emerald header
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.text(`StockFlow WMS — ${title}`, 14, 11);
  doc.setFontSize(9);
  doc.text(
    `Global Waves Limited (New Zealand)  |  ${subtitle}  |  Generated: ${formatNZDateTime(nowUtcIso())} NZT`,
    14,
    18
  );

  autoTable(doc, {
    startY: 30,
    head: [headers],
    body: rows.map((r) => r.map((c) => String(c ?? ''))),
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: [6, 95, 70], textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: [243, 246, 245] },
  });

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

// Robust RFC-4180 style CSV parser for Bulk Import & Integrations
export function parseCsvText(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const lines: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i++;
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        lines.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      lines.push(currentRow);
    }
  }

  if (lines.length === 0) return { headers: [], rows: [] };
  const headers = lines[0].map((h) => h.replace(/^\uFEFF/, '').trim());
  const rows = lines.slice(1).map((cols) => {
    const record: Record<string, string> = {};
    headers.forEach((h, idx) => {
      record[h] = cols[idx] ?? '';
    });
    return record;
  });
  return { headers, rows };
}
