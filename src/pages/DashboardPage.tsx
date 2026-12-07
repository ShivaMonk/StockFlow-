import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowRight,
  Box,
  Boxes,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Database,
  DollarSign,
  Lock,
  MapPin,
  Package,
  PackageMinus,
  PackageX,
  ScanBarcode,
  ShieldAlert,
  SlidersHorizontal,
  Target,
  TrendingUp,
  UserCheck,
  Warehouse,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useInventory } from '../contexts/InventoryContext';
import {
  computeDashboardMetrics,
  formatNumber,
  formatNZDate,
  formatNZDateTime,
  formatNZD,
  getDateRangeBounds,
  nowUtcIso,
} from '../lib/format';
import { seedInitialCatalog } from '../lib/inventoryService';
import type { DateRangePreset, NavigationContext } from '../types/inventory';

interface KpiCardProps {
  label: string;
  value: string;
  subtext: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: 'emerald' | 'navy' | 'amber' | 'crimson';
  onClick: () => void;
}

const KpiCard: React.FC<KpiCardProps> = ({
  label,
  value,
  subtext,
  icon: Icon,
  tone = 'emerald',
  onClick,
}) => {
  const iconTone =
    tone === 'crimson'
      ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400'
      : tone === 'amber'
      ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400'
      : tone === 'navy'
      ? 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200'
      : 'bg-emerald-50 text-[#065F46] dark:bg-emerald-950/40 dark:text-emerald-400';

  const valueTone =
    tone === 'crimson'
      ? 'text-red-700 dark:text-red-400'
      : tone === 'amber'
      ? 'text-amber-700 dark:text-amber-400'
      : 'text-slate-900 dark:text-white';

  return (
    <button
      type="button"
      onClick={onClick}
      className="group text-left bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 hover:border-emerald-600/60 dark:hover:border-emerald-500/60 rounded-xl p-4 transition-colors flex flex-col justify-between gap-3 cursor-pointer"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-400 leading-snug">
          {label}
        </span>
        <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${iconTone}`}>
          <Icon className="w-4 h-4" />
        </div>
      </div>
      <div>
        <div className={`font-display text-2xl font-bold tracking-tight tabular-nums ${valueTone}`}>
          {value}
        </div>
        <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="truncate">{subtext}</span>
          <ArrowRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-emerald-700 dark:text-emerald-400 transition-opacity shrink-0" />
        </div>
      </div>
    </button>
  );
};

export const DashboardPage: React.FC = () => {
  const { profile, isAdmin } = useAuth();
  const {
    seeded,
    warehouses,
    locations,
    products,
    transactions,
    stocktakes,
    adjustments,
    purchaseOrders,
    dispatches,
    scans,
    selectedWarehouseId,
    navigate,
  } = useInventory();

  const [preset, setPreset] = useState<DateRangePreset>('monthly');
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 14);
    return d.toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [seeding, setSeeding] = useState(false);
  const [seedMessage, setSeedMessage] = useState<string | null>(null);

  const bounds = useMemo(
    () => getDateRangeBounds(preset, customStart, customEnd),
    [preset, customStart, customEnd]
  );

  const metrics = useMemo(
    () =>
      computeDashboardMetrics({
        products,
        locations,
        transactions,
        stocktakes,
        adjustments,
        purchaseOrders,
        dispatches,
        scans,
        warehouseId: selectedWarehouseId,
        start: bounds.start,
        end: bounds.end,
      }),
    [
      products,
      locations,
      transactions,
      stocktakes,
      adjustments,
      purchaseOrders,
      dispatches,
      scans,
      selectedWarehouseId,
      bounds,
    ]
  );

  const selectedWarehouse = useMemo(
    () => warehouses.find((w) => w.id === selectedWarehouseId),
    [warehouses, selectedWarehouseId]
  );

  const recentAdjustments = useMemo(() => {
    const filtered =
      selectedWarehouseId === 'all'
        ? adjustments
        : adjustments.filter((a) => a.warehouseId === selectedWarehouseId);
    return filtered.slice(0, 6);
  }, [adjustments, selectedWarehouseId]);

  const handleSeedCatalog = async () => {
    if (!profile) return;
    setSeeding(true);
    setSeedMessage(null);
    try {
      const created = await seedInitialCatalog(profile);
      setSeedMessage(
        created
          ? 'Initialized Auckland Main Warehouse, 8 storage locations, and 10 Global Waves sample SKUs (0 operational transactions).'
          : 'Initial catalogue has already been initialized.'
      );
    } catch (err) {
      setSeedMessage(err instanceof Error ? err.message : 'Unable to initialize catalogue.');
    } finally {
      setSeeding(false);
    }
  };

  const accuracyRingValue = metrics.inventoryAccuracyPct ?? 0;
  const accuracyPieData = [
    { name: 'Accurate', value: accuracyRingValue },
    { name: 'Variance', value: Math.max(0, 100 - accuracyRingValue) },
  ];

  const go = (target: NavigationContext) => navigate(target);

  return (
    <div className="space-y-6">
      {/* Dark Emerald Enterprise Control Header (inspired by reference screenshot) */}
      <section className="rounded-xl overflow-hidden border border-emerald-900/20 dark:border-emerald-800/40 bg-white dark:bg-[#111A2E]">
        <div className="bg-gradient-to-r from-[#064E3B] via-[#065F46] to-[#0F172A] text-white px-6 py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-medium text-emerald-200">
              Global Waves Limited · New Zealand Operations
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              Inventory Control Dashboard
            </h1>
            <p className="text-xs sm:text-sm text-emerald-100/85">
              Live ledger-synchronised warehouse stock, accuracy, scanning activity, and operational tasks.
            </p>
          </div>

          {/* Date Range Segmented Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-1 bg-white/10 border border-white/15 rounded-lg">
              {(['today', 'weekly', 'monthly', 'yearly', 'custom'] as DateRangePreset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPreset(p)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                    preset === p
                      ? 'bg-white text-[#064E3B]'
                      : 'text-emerald-100 hover:bg-white/10'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
            {preset === 'custom' && (
              <div className="flex items-center gap-1.5 text-xs">
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="bg-white/15 border border-white/25 rounded-md px-2 py-1 text-white text-xs"
                />
                <span>to</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="bg-white/15 border border-white/25 rounded-md px-2 py-1 text-white text-xs"
                />
              </div>
            )}
          </div>
        </div>

        {/* Location · Updated · Role Info Strip */}
        <div className="px-6 py-3 bg-slate-50 dark:bg-[#0D1628] border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-[#065F46] dark:text-emerald-400 shrink-0" />
            <span className="text-slate-500 dark:text-slate-400">Location:</span>
            <span className="font-semibold text-slate-900 dark:text-white truncate">
              {selectedWarehouse
                ? `${selectedWarehouse.code} · ${selectedWarehouse.name}`
                : `All Warehouses (${warehouses.length})`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#065F46] dark:text-emerald-400 shrink-0" />
            <span className="text-slate-500 dark:text-slate-400">Updated (NZT):</span>
            <span className="font-mono font-medium text-slate-900 dark:text-white tabular-nums">
              {formatNZDateTime(nowUtcIso())}
            </span>
          </div>
          <div className="flex items-center gap-2 md:justify-end">
            <UserCheck className="w-4 h-4 text-[#065F46] dark:text-emerald-400 shrink-0" />
            <span className="text-slate-500 dark:text-slate-400">Active Role:</span>
            <span className="font-semibold text-slate-900 dark:text-white">
              {profile?.role || '—'}
            </span>
          </div>
        </div>
      </section>

      {/* First-Run 10 Sample Products Initialization Prompt (only shown if catalogue empty & not seeded) */}
      {!seeded && products.length === 0 && isAdmin && (
        <div className="bg-white dark:bg-[#111A2E] border border-emerald-300 dark:border-emerald-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Initialize Starter Catalogue (10 Sample Products · Zero Transactions)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Load Global Waves Limited&apos;s Auckland Main warehouse, 8 rack/shelf/bin locations, and 10
              sample SKUs with zero initial stock and zero operational transactions so all live metrics start cleanly from real records.
            </p>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeedCatalog()}
            className="px-4 py-2.5 text-sm font-semibold text-white bg-[#065F46] hover:bg-[#047857] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {seeding ? 'Initializing...' : 'Initialize 10 Sample Products'}
          </button>
        </div>
      )}

      {seedMessage && (
        <div className="text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg px-4 py-3">
          {seedMessage}
        </div>
      )}

      {/* Primary Row: Physical Stock, System Stock, Stock Variance (3-Column Signature Strip) */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <KpiCard
          label="Verified Physical Stock"
          value={metrics.countedSkuCount > 0 ? formatNumber(metrics.physicalStock) : '0'}
          subtext={
            metrics.countedSkuCount > 0
              ? `${metrics.countedSkuCount} of ${metrics.totalActiveSkus} active SKUs verified`
              : 'No physical stocktake verified yet'
          }
          icon={Box}
          tone="emerald"
          onClick={() => go({ section: 'stocktake' })}
        />
        <KpiCard
          label="System Stock (Ledger)"
          value={formatNumber(metrics.systemStock)}
          subtext={`${formatNumber(metrics.availableStock)} available · ${formatNumber(metrics.reservedStock)} reserved`}
          icon={Database}
          tone="navy"
          onClick={() => go({ section: 'products', filter: 'active' })}
        />
        <KpiCard
          label="Stock Variance"
          value={`${metrics.stockVariance > 0 ? '+' : ''}${formatNumber(metrics.stockVariance)}`}
          subtext={
            metrics.stockVariancePct !== null
              ? `${metrics.stockVariancePct >= 0 ? '+' : ''}${metrics.stockVariancePct.toFixed(2)}% variance on counted SKUs`
              : 'Requires verified stocktake for variance %'
          }
          icon={TrendingUp}
          tone={metrics.stockVariance !== 0 ? 'crimson' : 'emerald'}
          onClick={() => go({ section: 'reports', reportType: 'variance' })}
        />
      </section>

      {/* Secondary Operational KPI Grid (All Live & Clickable) */}
      <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
        <KpiCard
          label="Inventory Accuracy"
          value={metrics.inventoryAccuracyPct !== null ? `${metrics.inventoryAccuracyPct.toFixed(1)}%` : 'N/A'}
          subtext={`Coverage: ${metrics.stocktakeCoveragePct.toFixed(0)}% of active SKUs`}
          icon={Target}
          tone={
            metrics.inventoryAccuracyPct !== null && metrics.inventoryAccuracyPct < 97
              ? 'amber'
              : 'emerald'
          }
          onClick={() => go({ section: 'reports', reportType: 'accuracy' })}
        />
        <KpiCard
          label="Negative Stock SKUs"
          value={`${metrics.negativeStockSkus} SKUs`}
          subtext={metrics.negativeStockSkus > 0 ? 'Immediate audit required' : 'No negative balances'}
          icon={AlertTriangle}
          tone={metrics.negativeStockSkus > 0 ? 'crimson' : 'emerald'}
          onClick={() => go({ section: 'products', filter: 'negative' })}
        />
        <KpiCard
          label="Total Active SKUs"
          value={formatNumber(metrics.totalActiveSkus)}
          subtext="Click to open master catalogue"
          icon={Package}
          tone="navy"
          onClick={() => go({ section: 'products', filter: 'active' })}
        />
        <KpiCard
          label="Cycle Counts Completed"
          value={formatNumber(metrics.cycleCountsCompleted)}
          subtext={`${metrics.pendingCycleCounts} pending / in progress`}
          icon={ClipboardCheck}
          tone="emerald"
          onClick={() => go({ section: 'stocktake', filter: 'approved' })}
        />
        <KpiCard
          label="Pending Cycle Counts"
          value={formatNumber(metrics.pendingCycleCounts)}
          subtext="Open stocktake & approvals"
          icon={ClipboardCheck}
          tone={metrics.pendingCycleCounts > 0 ? 'amber' : 'navy'}
          onClick={() => go({ section: 'stocktake', filter: 'pending' })}
        />

        <KpiCard
          label="Stock Adjustments"
          value={formatNumber(metrics.stockAdjustmentsCount)}
          subtext="In selected date range"
          icon={SlidersHorizontal}
          tone="navy"
          onClick={() => go({ section: 'adjustments' })}
        />
        <KpiCard
          label="Low Stock Products"
          value={formatNumber(metrics.lowStockProducts)}
          subtext="At or below reorder level"
          icon={PackageMinus}
          tone={metrics.lowStockProducts > 0 ? 'amber' : 'emerald'}
          onClick={() => go({ section: 'products', filter: 'low_stock' })}
        />
        <KpiCard
          label="Out-of-Stock Products"
          value={formatNumber(metrics.outOfStockProducts)}
          subtext="Zero available sellable units"
          icon={PackageX}
          tone={metrics.outOfStockProducts > 0 ? 'crimson' : 'emerald'}
          onClick={() => go({ section: 'products', filter: 'out_of_stock' })}
        />
        <KpiCard
          label="Total Inventory Value"
          value={formatNZD(metrics.totalInventoryValueNzd)}
          subtext="On-hand × Landed Cost (NZD)"
          icon={DollarSign}
          tone="emerald"
          onClick={() => go({ section: 'reports', reportType: 'valuation' })}
        />
        <KpiCard
          label="Incoming Stock"
          value={formatNumber(metrics.incomingStock)}
          subtext="Excluded from available until received"
          icon={ArrowDownToLine}
          tone="navy"
          onClick={() => go({ section: 'receiving' })}
        />

        <KpiCard
          label="Reserved Stock"
          value={formatNumber(metrics.reservedStock)}
          subtext="Allocated to pending dispatches"
          icon={Lock}
          tone="navy"
          onClick={() => go({ section: 'dispatch' })}
        />
        <KpiCard
          label="Available Stock"
          value={formatNumber(metrics.availableStock)}
          subtext="Sellable on-hand minus reserved"
          icon={CheckCircle2}
          tone="emerald"
          onClick={() => go({ section: 'products', filter: 'active' })}
        />
        <KpiCard
          label="Damaged Stock"
          value={formatNumber(metrics.damagedStock)}
          subtext="Quarantined / non-sellable units"
          icon={ShieldAlert}
          tone={metrics.damagedStock > 0 ? 'crimson' : 'navy'}
          onClick={() => go({ section: 'reports', reportType: 'damaged' })}
        />
        <KpiCard
          label="Cartons On Hand"
          value={formatNumber(metrics.cartonsOnHand)}
          subtext="Calculated from units per carton"
          icon={Boxes}
          tone="navy"
          onClick={() => go({ section: 'warehouses' })}
        />
        <KpiCard
          label="Warehouse Occupancy"
          value={`${metrics.warehouseOccupancyPct.toFixed(1)}%`}
          subtext={`${formatNumber(metrics.occupiedCapacity)} / ${formatNumber(metrics.totalDefinedCapacity)} capacity`}
          icon={Warehouse}
          tone={
            metrics.warehouseOccupancyPct >= 90
              ? 'crimson'
              : metrics.warehouseOccupancyPct >= 70
              ? 'amber'
              : 'emerald'
          }
          onClick={() => go({ section: 'warehouses' })}
        />
      </section>

      {/* Charts & Scanning Activity Row */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Stock Movement Chart */}
        <div className="lg:col-span-7 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Stock Movement Trend
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Daily ledger system stock balance and inbound/outbound movement
              </p>
            </div>
            <button
              type="button"
              onClick={() => go({ section: 'reports', reportType: 'movement' })}
              className="text-xs font-medium text-[#065F46] dark:text-emerald-400 hover:underline whitespace-nowrap"
            >
              Open Movement Report
            </button>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={metrics.movementSeries}>
                <defs>
                  <linearGradient id="sfSystemGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#059669" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#059669" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" opacity={0.4} />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} stroke="#64748B" />
                <YAxis tick={{ fontSize: 11 }} stroke="#64748B" />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="systemStock"
                  name="System Stock"
                  stroke="#065F46"
                  strokeWidth={2.5}
                  fill="url(#sfSystemGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="inbound"
                  name="Inbound Units"
                  stroke="#10B981"
                  strokeWidth={1.8}
                  fill="none"
                />
                <Area
                  type="monotone"
                  dataKey="outbound"
                  name="Outbound Units"
                  stroke="#0F172A"
                  strokeWidth={1.8}
                  fill="none"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Barcode Scanning Activity Card */}
        <div className="lg:col-span-5 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Barcode Scanning Activity
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                USB & camera verification scans in selected period
              </p>
            </div>
            <button
              type="button"
              onClick={() => go({ section: 'scanner' })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#065F46] hover:bg-[#047857] rounded-lg transition-colors whitespace-nowrap"
            >
              <ScanBarcode className="w-3.5 h-3.5" />
              Open Scanner
            </button>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => go({ section: 'scanner' })}
              className="text-left p-4 rounded-lg bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-slate-800 hover:border-emerald-600/50 transition-colors"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400">Total Scans</div>
              <div className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                {formatNumber(metrics.scansTotal)}
              </div>
            </button>
            <button
              type="button"
              onClick={() => go({ section: 'scanner' })}
              className="text-left p-4 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 hover:border-emerald-600/50 transition-colors"
            >
              <div className="text-xs text-emerald-800 dark:text-emerald-300">Successful</div>
              <div className="font-display text-2xl font-bold text-[#065F46] dark:text-emerald-400 tabular-nums mt-1">
                {formatNumber(metrics.scansSuccessful)}
              </div>
              <div className="text-[11px] text-emerald-700 dark:text-emerald-300 tabular-nums">
                {metrics.scansTotal > 0 ? `${metrics.scanSuccessRatePct.toFixed(1)}%` : '0.0%'}
              </div>
            </button>
            <button
              type="button"
              onClick={() => go({ section: 'scanner' })}
              className="text-left p-4 rounded-lg bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900 hover:border-red-500/50 transition-colors"
            >
              <div className="text-xs text-red-700 dark:text-red-300">Failed</div>
              <div className="font-display text-2xl font-bold text-red-700 dark:text-red-400 tabular-nums mt-1">
                {formatNumber(metrics.scansFailed)}
              </div>
              <div className="text-[11px] text-red-600 dark:text-red-300 tabular-nums">
                {metrics.scansTotal > 0
                  ? `${(100 - metrics.scanSuccessRatePct).toFixed(1)}%`
                  : '0.0%'}
              </div>
            </button>
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-3 flex items-center justify-between">
            <span>Supports Product Lookup, Receiving, Dispatch, Stocktake & Bins</span>
            <button
              type="button"
              onClick={() => go({ section: 'scanner' })}
              className="text-emerald-700 dark:text-emerald-400 font-medium hover:underline whitespace-nowrap"
            >
              View Scan Log
            </button>
          </div>
        </div>
      </section>

      {/* Recent Adjustments, Accuracy Ring & Prioritized Remaining Tasks */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Recent Stock Adjustments */}
        <div className="lg:col-span-5 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Recent Stock Adjustments
            </h2>
            <button
              type="button"
              onClick={() => go({ section: 'adjustments' })}
              className="text-xs font-medium text-[#065F46] dark:text-emerald-400 hover:underline"
            >
              View All
            </button>
          </div>

          {recentAdjustments.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
              <p>No stock adjustments recorded yet.</p>
              <button
                type="button"
                onClick={() => go({ section: 'adjustments' })}
                className="text-emerald-700 dark:text-emerald-400 font-medium hover:underline"
              >
                Open Stock Adjustments
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-left">
                    <th className="py-2 pr-2 font-medium">SKU</th>
                    <th className="py-2 pr-2 font-medium">Reason</th>
                    <th className="py-2 pr-2 font-medium text-right">Qty</th>
                    <th className="py-2 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {recentAdjustments.map((adj) => (
                    <tr
                      key={adj.id}
                      onClick={() => go({ section: 'adjustments', recordId: adj.id })}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                    >
                      <td className="py-2.5 pr-2 font-mono font-medium text-slate-900 dark:text-white">
                        {adj.internalSku}
                      </td>
                      <td className="py-2.5 pr-2 text-slate-600 dark:text-slate-300 capitalize">
                        {adj.reasonCode.replace(/_/g, ' ')}
                      </td>
                      <td
                        className={`py-2.5 pr-2 text-right font-mono font-semibold tabular-nums ${
                          adj.adjustmentQty < 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {adj.adjustmentQty > 0 ? '+' : ''}
                        {adj.adjustmentQty}
                      </td>
                      <td className="py-2.5 text-right capitalize font-medium text-slate-700 dark:text-slate-300">
                        {adj.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Inventory Accuracy Donut & Coverage */}
        <div className="lg:col-span-3 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Inventory Accuracy
            </h2>
            <button
              type="button"
              onClick={() => go({ section: 'reports', reportType: 'accuracy' })}
              className="text-xs font-medium text-[#065F46] dark:text-emerald-400 hover:underline"
            >
              Details
            </button>
          </div>

          <div className="relative h-44 flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={
                    metrics.inventoryAccuracyPct !== null
                      ? accuracyPieData
                      : [{ name: 'Uncounted', value: 100 }]
                  }
                  cx="50%"
                  cy="50%"
                  innerRadius={54}
                  outerRadius={72}
                  startAngle={90}
                  endAngle={-270}
                  dataKey="value"
                  stroke="none"
                >
                  {metrics.inventoryAccuracyPct !== null ? (
                    <>
                      <Cell fill="#059669" />
                      <Cell fill="#E2E8F0" />
                    </>
                  ) : (
                    <Cell fill="#CBD5E1" />
                  )}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {metrics.inventoryAccuracyPct !== null
                  ? `${metrics.inventoryAccuracyPct.toFixed(1)}%`
                  : 'N/A'}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Target ≥ 97%</span>
            </div>
          </div>

          <div className="space-y-1.5 text-xs border-t border-slate-100 dark:border-slate-800 pt-3">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Stocktake Coverage</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                {metrics.stocktakeCoveragePct.toFixed(1)}% ({metrics.countedSkuCount}/{metrics.totalActiveSkus})
              </span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Computed from absolute SKU-level discrepancies so shortages & excesses never cancel out.
            </div>
          </div>
        </div>

        {/* Remaining Tasks Arranged by Priority */}
        <div className="lg:col-span-4 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Remaining Tasks by Priority
            </h2>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {metrics.tasks.length} open
            </span>
          </div>

          {metrics.tasks.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              All operational tasks are clear for the selected warehouse.
            </div>
          ) : (
            <div className="space-y-2 overflow-y-auto max-h-64 pr-1">
              {metrics.tasks.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => go(task.target)}
                  className="w-full text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-emerald-600/50 bg-slate-50/70 dark:bg-[#0B1220] transition-colors space-y-1 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      {task.title}
                    </span>
                    <span
                      className={`text-[11px] font-semibold shrink-0 ${
                        task.priority === 'Critical'
                          ? 'text-red-700 dark:text-red-400'
                          : task.priority === 'High'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {task.priority}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{task.detail}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Dark Emerald Bottom Operations Strip (inspired by screenshot footer band) */}
      <section className="rounded-xl bg-[#064E3B] text-white px-6 py-4 grid grid-cols-1 md:grid-cols-3 gap-4 divide-y md:divide-y-0 md:divide-x divide-emerald-700/60">
        <button
          type="button"
          onClick={() => go({ section: 'warehouses' })}
          className="text-left flex items-center gap-4 pt-1 md:pt-0 hover:opacity-90 transition-opacity cursor-pointer"
        >
          <Warehouse className="w-8 h-8 text-emerald-300 shrink-0" />
          <div>
            <div className="text-xs text-emerald-200">Warehouse Racks & Bins</div>
            <div className="font-display text-base font-bold tabular-nums">
              {metrics.zoneCount} Zones · {metrics.locationCount} Locations
            </div>
            <div className="text-xs text-emerald-200/90 tabular-nums">
              {metrics.warehouseOccupancyPct.toFixed(1)}% Occupancy
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => go({ section: 'products' })}
          className="text-left flex items-center gap-4 pt-3 md:pt-0 md:pl-6 hover:opacity-90 transition-opacity cursor-pointer"
        >
          <Boxes className="w-8 h-8 text-emerald-300 shrink-0" />
          <div>
            <div className="text-xs text-emerald-200">Cartons On Hand</div>
            <div className="font-display text-2xl font-bold tabular-nums">
              {formatNumber(metrics.cartonsOnHand)}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => go({ section: 'stocktake' })}
          className="text-left flex items-center gap-4 pt-3 md:pt-0 md:pl-6 hover:opacity-90 transition-opacity cursor-pointer"
        >
          <ClipboardCheck className="w-8 h-8 text-emerald-300 shrink-0" />
          <div>
            <div className="text-xs text-emerald-200">Last Approved Cycle Count</div>
            <div className="font-display text-base font-bold tabular-nums">
              {metrics.lastCycleCountDate
                ? `${formatNZDate(metrics.lastCycleCountDate)} · ${
                    metrics.lastCycleCountMatchPct !== null
                      ? `${metrics.lastCycleCountMatchPct.toFixed(1)}% Match`
                      : 'Completed'
                  }`
                : 'No completed counts yet'}
            </div>
          </div>
        </button>
      </section>
    </div>
  );
};
