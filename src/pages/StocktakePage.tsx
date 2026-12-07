import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  EyeOff,
  Plus,
  RotateCcw,
  ScanBarcode,
  Send,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useInventory } from '../contexts/InventoryContext';
import { formatNZDateTime } from '../lib/format';
import {
  createStocktakeSession,
  decideStocktakeApproval,
  logBarcodeScan,
  saveStocktakeLineCount,
  submitStocktakeForApproval,
} from '../lib/inventoryService';
import { CameraBarcodeScanner } from '../components/CameraBarcodeScanner';
import type { StocktakeLine } from '../types/inventory';

export const StocktakePage: React.FC = () => {
  const { profile, canManage, canOperate } = useAuth();
  const { warehouses, locations, products, stocktakes, stocktakeLines, selectedWarehouseId } =
    useInventory();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Create session modal
  const [createOpen, setCreateOpen] = useState(false);
  const [mode, setMode] = useState<'full_stocktake' | 'cycle_count'>('cycle_count');
  const [whId, setWhId] = useState('');
  const [blindCount, setBlindCount] = useState(true);
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterZone, setFilterZone] = useState('all');
  const [filterRack, setFilterRack] = useState('all');
  const [filterShelf, setFilterShelf] = useState('all');
  const [filterSkuQuery, setFilterSkuQuery] = useState('');

  // Local draft counts before saving line
  const [draftCounts, setDraftCounts] = useState<Record<string, string>>({});

  const activeSession = useMemo(
    () => stocktakes.find((s) => s.id === selectedId) || null,
    [stocktakes, selectedId]
  );

  const sessionLines = useMemo(
    () =>
      stocktakeLines
        .filter((l) => l.stocktakeId === selectedId)
        .sort((a, b) => a.internalSku.localeCompare(b.internalSku)),
    [stocktakeLines, selectedId]
  );

  const locMap = useMemo(
    () => new Map(locations.map((l) => [l.locationCode, l])),
    [locations]
  );

  const scopeProducts = useMemo(() => {
    const targetWh = whId || (selectedWarehouseId !== 'all' ? selectedWarehouseId : warehouses[0]?.id || '');
    const q = filterSkuQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (p.status !== 'active') return false;
      if (targetWh && p.warehouseId !== targetWh) return false;
      if (mode === 'full_stocktake') return true;
      if (filterCategory !== 'all' && p.category !== filterCategory) return false;
      const loc = p.locationCode ? locMap.get(p.locationCode) : undefined;
      if (filterZone !== 'all' && loc?.zone !== filterZone) return false;
      if (filterRack !== 'all' && loc?.rack !== filterRack) return false;
      if (filterShelf !== 'all' && loc?.shelf !== filterShelf) return false;
      if (q && !p.internalSku.toLowerCase().includes(q) && !p.name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [
    products,
    whId,
    selectedWarehouseId,
    warehouses,
    mode,
    filterCategory,
    filterZone,
    filterRack,
    filterShelf,
    filterSkuQuery,
    locMap,
  ]);

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category).filter(Boolean))).sort(),
    [products]
  );
  const zones = useMemo(
    () => Array.from(new Set(locations.map((l) => l.zone))).sort(),
    [locations]
  );
  const racks = useMemo(
    () => Array.from(new Set(locations.map((l) => l.rack))).sort(),
    [locations]
  );
  const shelves = useMemo(
    () => Array.from(new Set(locations.map((l) => l.shelf))).sort(),
    [locations]
  );

  const handleStartSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const targetWh = whId || (selectedWarehouseId !== 'all' ? selectedWarehouseId : warehouses[0]?.id || '');
    if (!targetWh) {
      setFeedback({ type: 'err', text: 'Select a warehouse.' });
      return;
    }
    setBusy(true);
    try {
      const scopeParts: string[] = [];
      if (mode === 'full_stocktake') scopeParts.push('All Active SKUs');
      else {
        if (filterCategory !== 'all') scopeParts.push(`Cat: ${filterCategory}`);
        if (filterZone !== 'all') scopeParts.push(`Zone: ${filterZone}`);
        if (filterRack !== 'all') scopeParts.push(`Rack: ${filterRack}`);
        if (filterShelf !== 'all') scopeParts.push(`Shelf: ${filterShelf}`);
        if (filterSkuQuery.trim()) scopeParts.push(`SKU: ${filterSkuQuery.trim()}`);
        if (scopeParts.length === 0) scopeParts.push('Custom Cycle Count');
      }
      const id = await createStocktakeSession(profile, {
        mode,
        warehouseId: targetWh,
        scopeLabel: scopeParts.join(' · '),
        blindCount,
        products: scopeProducts,
      });
      setSelectedId(id);
      setCreateOpen(false);
      setFeedback({
        type: 'ok',
        text: `Started ${mode === 'full_stocktake' ? 'Full Stocktake' : 'Cycle Count'} with ${scopeProducts.length} SKU(s).`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to start session.' });
    } finally {
      setBusy(false);
    }
  };

  const handleScanStocktake = async (
    code: string,
    source: 'usb_scanner' | 'camera' | 'manual'
  ) => {
    if (!profile || !activeSession) return;
    const matched = sessionLines.find(
      (l) => l.barcode === code || l.internalSku.toLowerCase() === code.toLowerCase()
    );
    await logBarcodeScan(profile, {
      barcode: code,
      context: 'stocktake',
      source,
      success: Boolean(matched),
      matchedType: matched ? 'product' : 'none',
      matchedId: matched?.productId,
      matchedLabel: matched ? `${matched.internalSku} (${activeSession.referenceNumber})` : undefined,
      warehouseId: activeSession.warehouseId,
    });
    if (!matched) {
      setFeedback({ type: 'err', text: `Barcode "${code}" is not included in ${activeSession.referenceNumber}.` });
      return;
    }
    const nextQty = (matched.physicalQty ?? 0) + 1;
    await saveStocktakeLineCount(profile, matched, nextQty, matched.notes, false);
    setDraftCounts((prev) => ({ ...prev, [matched.id]: String(nextQty) }));
    setFeedback({ type: 'ok', text: `Counted ${matched.internalSku} -> ${nextQty} unit(s).` });
  };

  const handleSaveLine = async (line: StocktakeLine, recountFlag = false) => {
    if (!profile) return;
    const raw = draftCounts[line.id] ?? (line.physicalQty !== undefined ? String(line.physicalQty) : '');
    const val = Number(raw);
    if (raw === '' || Number.isNaN(val) || val < 0) {
      setFeedback({ type: 'err', text: 'Enter a valid non-negative physical count.' });
      return;
    }
    await saveStocktakeLineCount(profile, line, val, line.notes, recountFlag);
    setFeedback({ type: 'ok', text: `Saved count for ${line.internalSku}: ${val} unit(s).` });
  };

  const hideSystemFromViewer =
    Boolean(activeSession?.blindCount) &&
    activeSession?.status === 'in_progress' &&
    !canManage;

  // Live session summary math
  const sessionStats = useMemo(() => {
    const counted = sessionLines.filter((l) => l.counted && typeof l.physicalQty === 'number');
    const sysSum = counted.reduce((s, l) => s + l.systemQtySnapshot, 0);
    const physSum = counted.reduce((s, l) => s + (l.physicalQty || 0), 0);
    const absVar = counted.reduce(
      (s, l) => s + Math.abs((l.physicalQty || 0) - l.systemQtySnapshot),
      0
    );
    const acc =
      sysSum > 0
        ? Math.max(0, (1 - absVar / sysSum) * 100)
        : counted.length > 0 && absVar === 0
        ? 100
        : null;
    return {
      countedCount: counted.length,
      totalCount: sessionLines.length,
      sysSum,
      physSum,
      netVar: physSum - sysSum,
      absVar,
      acc,
    };
  }, [sessionLines]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Stocktake & Cycle Count
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Full warehouse stocktakes & targeted cycle counts with blind counting, recounts, and manager approval before system stock changes.
          </p>
        </div>

        {canOperate && (
          <button
            type="button"
            onClick={() => {
              setWhId(selectedWarehouseId !== 'all' ? selectedWarehouseId : warehouses[0]?.id || '');
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#047857] rounded-lg whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            New Stocktake / Cycle Count
          </button>
        )}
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
        {/* Session List */}
        <div className="lg:col-span-4 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300">
            Count Sessions ({stocktakes.length})
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[620px] overflow-y-auto">
            {stocktakes.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No stocktakes or cycle counts started yet.
              </div>
            ) : (
              stocktakes.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setSelectedId(st.id)}
                  className={`w-full text-left px-4 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${
                    selectedId === st.id ? 'bg-emerald-50/70 dark:bg-emerald-950/30' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                      {st.referenceNumber}
                    </span>
                    <span
                      className={`text-[11px] font-semibold uppercase ${
                        st.status === 'approved'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : st.status === 'rejected'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {st.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="text-xs text-slate-700 dark:text-slate-300 mt-0.5">
                    {st.mode === 'full_stocktake' ? 'Full Stocktake' : 'Cycle Count'} · {st.scopeLabel}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 flex items-center justify-between">
                    <span>
                      {st.countedSkus}/{st.totalSkus} SKUs
                      {st.blindCount ? ' · Blind' : ''}
                    </span>
                    <span>{formatNZDateTime(st.createdAt)}</span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Active Count Workspace */}
        <div className="lg:col-span-8 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          {!activeSession ? (
            <div className="py-16 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
              <ClipboardCheck className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-700" />
              <p>Select a stocktake session or start a new cycle count.</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-lg font-bold text-slate-900 dark:text-white">
                      {activeSession.referenceNumber}
                    </span>
                    {activeSession.blindCount && (
                      <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                        <EyeOff className="w-3.5 h-3.5" />
                        Blind Count
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Scope: {activeSession.scopeLabel} · Created by {activeSession.createdByName}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {canOperate && activeSession.status === 'in_progress' && (
                    <button
                      type="button"
                      disabled={busy || sessionStats.countedCount === 0}
                      onClick={async () => {
                        if (!profile) return;
                        setBusy(true);
                        try {
                          await submitStocktakeForApproval(profile, activeSession, sessionLines);
                          setFeedback({
                            type: 'ok',
                            text: `Submitted ${activeSession.referenceNumber} for Manager approval. System stock remains unchanged until approved.`,
                          });
                        } catch (err) {
                          setFeedback({
                            type: 'err',
                            text: err instanceof Error ? err.message : 'Submit failed.',
                          });
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F172A] hover:bg-slate-800 disabled:opacity-50 rounded-lg"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Submit for Manager Approval
                    </button>
                  )}

                  {canManage && activeSession.status === 'pending_approval' && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          if (!profile) return;
                          setBusy(true);
                          try {
                            await decideStocktakeApproval(
                              profile,
                              activeSession,
                              sessionLines,
                              'approved'
                            );
                            setFeedback({
                              type: 'ok',
                              text: `Approved ${activeSession.referenceNumber}. Ledger adjustments & physical stock dates updated atomically.`,
                            });
                          } catch (err) {
                            setFeedback({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Approval failed.',
                            });
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#047857] rounded-lg"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Approve & Post Variances
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          if (!profile) return;
                          setBusy(true);
                          try {
                            await decideStocktakeApproval(
                              profile,
                              activeSession,
                              sessionLines,
                              'rejected'
                            );
                            setFeedback({
                              type: 'ok',
                              text: `Rejected ${activeSession.referenceNumber}. No system stock was modified.`,
                            });
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 border border-red-200 dark:border-red-900 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        <XCircle className="w-4 h-4" />
                        Reject
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Session Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Count Progress</div>
                  <div className="font-mono text-base font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {sessionStats.countedCount} / {sessionStats.totalCount} SKUs
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Verified Physical</div>
                  <div className="font-mono text-base font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {sessionStats.physSum}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Net / Abs Variance</div>
                  <div className="font-mono text-base font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {hideSystemFromViewer
                      ? 'Hidden (Blind)'
                      : `${sessionStats.netVar >= 0 ? '+' : ''}${sessionStats.netVar} (|${sessionStats.absVar}|)`}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Absolute Accuracy</div>
                  <div className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                    {hideSystemFromViewer
                      ? 'Hidden (Blind)'
                      : sessionStats.acc !== null
                      ? `${sessionStats.acc.toFixed(1)}%`
                      : '—'}
                  </div>
                </div>
              </div>

              {canOperate && activeSession.status === 'in_progress' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <ScanBarcode className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    Scan Barcode to Increment Physical Count
                  </div>
                  <CameraBarcodeScanner
                    onScan={(code, src) => void handleScanStocktake(code, src)}
                    preventDuplicatesMs={800}
                    placeholder="Scan item barcode to increment physical count..."
                  />
                </div>
              )}

              {/* Lines Table */}
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-[#0D1628] border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                      <th className="p-2.5 font-medium">SKU / Product</th>
                      <th className="p-2.5 font-medium">Bin</th>
                      {!hideSystemFromViewer && (
                        <th className="p-2.5 font-medium text-right">System</th>
                      )}
                      <th className="p-2.5 font-medium text-right">Physical Count</th>
                      {!hideSystemFromViewer && (
                        <th className="p-2.5 font-medium text-right">Variance</th>
                      )}
                      <th className="p-2.5 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {sessionLines.map((line) => {
                      const val =
                        draftCounts[line.id] ??
                        (line.physicalQty !== undefined ? String(line.physicalQty) : '');
                      const liveVar =
                        line.counted && typeof line.physicalQty === 'number'
                          ? line.physicalQty - line.systemQtySnapshot
                          : null;
                      return (
                        <tr key={line.id}>
                          <td className="p-2.5">
                            <div className="font-mono font-semibold text-slate-900 dark:text-white">
                              {line.internalSku}
                              {line.recountRequested && (
                                <span className="ml-2 text-amber-600 dark:text-amber-400 font-sans">
                                  · Recount
                                </span>
                              )}
                            </div>
                            <div className="text-slate-600 dark:text-slate-300">{line.productName}</div>
                          </td>
                          <td className="p-2.5 font-mono text-slate-500">{line.locationCode || '—'}</td>
                          {!hideSystemFromViewer && (
                            <td className="p-2.5 text-right font-mono tabular-nums">
                              {line.systemQtySnapshot}
                            </td>
                          )}
                          <td className="p-2.5 text-right">
                            {canOperate && activeSession.status === 'in_progress' ? (
                              <input
                                type="number"
                                min={0}
                                value={val}
                                onChange={(e) =>
                                  setDraftCounts((prev) => ({
                                    ...prev,
                                    [line.id]: e.target.value,
                                  }))
                                }
                                placeholder="Qty"
                                className="w-20 text-right font-mono px-2 py-1 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded"
                              />
                            ) : (
                              <span className="font-mono font-semibold tabular-nums">
                                {line.physicalQty ?? '—'}
                              </span>
                            )}
                          </td>
                          {!hideSystemFromViewer && (
                            <td
                              className={`p-2.5 text-right font-mono font-semibold tabular-nums ${
                                liveVar === null
                                  ? 'text-slate-400'
                                  : liveVar === 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {liveVar === null ? '—' : `${liveVar > 0 ? '+' : ''}${liveVar}`}
                            </td>
                          )}
                          <td className="p-2.5 text-right whitespace-nowrap">
                            {canOperate && activeSession.status === 'in_progress' ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleSaveLine(line, false)}
                                  className="px-2.5 py-1 text-xs font-medium text-white bg-[#065F46] hover:bg-[#047857] rounded"
                                >
                                  Save
                                </button>
                                {line.counted && (
                                  <button
                                    type="button"
                                    title="Flag for Recount"
                                    onClick={() => void handleSaveLine(line, true)}
                                    className="p-1 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 rounded"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">
                                {line.counted ? 'Counted' : 'Skipped'}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Create Stocktake / Cycle Count Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={(e) => void handleStartSession(e)}
            className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl max-w-xl w-full p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Start Stocktake / Cycle Count
              </h2>
              <button type="button" onClick={() => setCreateOpen(false)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">Count Type</label>
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as typeof mode)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="cycle_count">Targeted Cycle Count</option>
                  <option value="full_stocktake">Full Warehouse Stocktake</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Warehouse</label>
                <select
                  value={whId}
                  onChange={(e) => setWhId(e.target.value)}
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

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={blindCount}
                onChange={(e) => setBlindCount(e.target.checked)}
              />
              <span>Enable Blind Counting (hides expected system quantities from Warehouse Staff)</span>
            </label>

            {mode === 'cycle_count' && (
              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <label className="block font-medium mb-1">Category</label>
                  <select
                    value={filterCategory}
                    onChange={(e) => setFilterCategory(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="all">All Categories</option>
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Zone</label>
                  <select
                    value={filterZone}
                    onChange={(e) => setFilterZone(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="all">All Zones</option>
                    {zones.map((z) => (
                      <option key={z} value={z}>
                        Zone {z}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Rack</label>
                  <select
                    value={filterRack}
                    onChange={(e) => setFilterRack(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="all">All Racks</option>
                    {racks.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Shelf</label>
                  <select
                    value={filterShelf}
                    onChange={(e) => setFilterShelf(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="all">All Shelves</option>
                    {shelves.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="block font-medium mb-1">SKU / Product Filter</label>
                  <input
                    value={filterSkuQuery}
                    onChange={(e) => setFilterSkuQuery(e.target.value)}
                    placeholder="Optional SKU prefix or product name..."
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
            )}

            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300 font-medium">
              Matched SKUs in scope: {scopeProducts.length}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || scopeProducts.length === 0}
                className="px-5 py-2 font-semibold text-white bg-[#065F46] hover:bg-[#047857] disabled:opacity-50 rounded-lg"
              >
                {busy ? 'Starting...' : 'Start Session'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
