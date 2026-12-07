import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  DatabaseBackup,
  Download,
  Plug,
  RefreshCw,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useInventory } from '../contexts/InventoryContext';
import {
  exportToCsv,
  makeDocCode,
  nowUtcIso,
  parseCsvText,
} from '../lib/format';
import { createDispatchOrder, createPurchaseOrder } from '../lib/inventoryService';

type ProviderId = 'supplyflow' | 'tradevine' | 'shopify' | 'starshipit';

interface ProviderStatus {
  configured: boolean;
  mode: string;
}

const PROVIDERS: {
  id: ProviderId;
  name: string;
  purpose: string;
  envVars: string[];
  csvSupport: string;
}[] = [
  {
    id: 'supplyflow',
    name: 'SupplyFlow',
    purpose: 'Confirmed purchase orders, container manifests, and incoming shipment schedules.',
    envVars: ['SUPPLYFLOW_API_URL', 'SUPPLYFLOW_API_KEY'],
    csvSupport: 'Import SupplyFlow Confirmed PO CSV -> Creates incoming POs',
  },
  {
    id: 'tradevine',
    name: 'Tradevine',
    purpose: 'Multi-channel inventory level sync and Trade Me / wholesale order imports.',
    envVars: ['TRADEVINE_API_URL', 'TRADEVINE_API_KEY', 'TRADEVINE_API_SECRET'],
    csvSupport: 'Export Available Inventory CSV & Import Tradevine Order CSV',
  },
  {
    id: 'shopify',
    name: 'Shopify',
    purpose: 'Real-time storefront available stock sync and online order fulfillment.',
    envVars: ['SHOPIFY_STORE_DOMAIN', 'SHOPIFY_ACCESS_TOKEN'],
    csvSupport: 'Export Shopify Stock CSV & Import Shopify Order CSV',
  },
  {
    id: 'starshipit',
    name: 'Starshipit',
    purpose: 'NZ courier label generation, dispatch manifests, and tracking number write-back.',
    envVars: ['STARSHIPIT_API_KEY', 'STARSHIPIT_SUBSCRIPTION_KEY'],
    csvSupport: 'Export Starshipit Dispatch Manifest CSV',
  },
];

export const IntegrationsPage: React.FC = () => {
  const { profile, getIdToken, canManage, isAdmin } = useAuth();
  const {
    warehouses,
    locations,
    products,
    purchaseOrders,
    receipts,
    dispatches,
    stocktakes,
    adjustments,
    transactions,
  } = useInventory();

  const [statusMap, setStatusMap] = useState<Record<ProviderId, ProviderStatus> | null>(null);
  const [testResults, setTestResults] = useState<
    Partial<Record<ProviderId, { ok: boolean; message: string }>>
  >({});
  const [testingId, setTestingId] = useState<ProviderId | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const loadStatus = async () => {
      try {
        const token = await getIdToken();
        if (!token) return;
        const resp = await fetch('/api/integrations/status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (resp.ok) {
          setStatusMap((await resp.json()) as Record<ProviderId, ProviderStatus>);
        }
      } catch {
        // Ignore transient network errors
      }
    };
    void loadStatus();
  }, [getIdToken]);

  const handleTestLiveApi = async (provider: ProviderId) => {
    setTestingId(provider);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/integrations/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ provider }),
      });
      const data = (await resp.json()) as { ok?: boolean; message?: string };
      setTestResults((prev) => ({
        ...prev,
        [provider]: {
          ok: Boolean(data.ok),
          message: data.message || `HTTP ${resp.status}`,
        },
      }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [provider]: {
          ok: false,
          message: err instanceof Error ? err.message : 'Connectivity test failed.',
        },
      }));
    } finally {
      setTestingId(null);
    }
  };

  // Validated CSV Import for SupplyFlow Purchase Orders
  const handleImportSupplyFlowCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !profile) return;
    try {
      const parsed = parseCsvText(await file.text());
      const poGroups = new Map<
        string,
        { supplier: string; container: string; expectedDate: string; lines: { sku: string; qty: number }[] }
      >();
      for (const r of parsed.rows) {
        const poNum = (r.poNumber || r['PO Number'] || makeDocCode('SF-PO')).trim();
        const sku = (r.internalSku || r.sku || r.SKU || '').trim().toUpperCase();
        const qty = Math.max(1, Number(r.expectedQty || r.quantity || 0));
        if (!sku || qty <= 0) continue;
        const entry = poGroups.get(poNum) || {
          supplier: r.supplier || r.Supplier || 'SupplyFlow Supplier',
          container: r.containerNumber || r.Container || '',
          expectedDate: r.expectedDate || new Date().toISOString().slice(0, 10),
          lines: [],
        };
        entry.lines.push({ sku, qty });
        poGroups.set(poNum, entry);
      }

      let imported = 0;
      for (const [poNum, data] of poGroups.entries()) {
        const matchedLines = data.lines
          .map((l) => {
            const prod = products.find((p) => p.internalSku.toUpperCase() === l.sku);
            if (!prod) return null;
            return {
              productId: prod.id,
              internalSku: prod.internalSku,
              productName: prod.name,
              barcode: prod.barcode,
              expectedQty: l.qty,
              receivedQty: 0,
              unitCostNzd: prod.landedCostNzd,
              targetLocationCode: prod.locationCode || '',
            };
          })
          .filter((x): x is NonNullable<typeof x> => Boolean(x));

        if (matchedLines.length === 0) continue;
        await createPurchaseOrder(profile, {
          poNumber: poNum,
          source: 'supplyflow_csv',
          supplier: data.supplier,
          containerNumber: data.container || undefined,
          warehouseId: warehouses[0]?.id || '',
          expectedDate: data.expectedDate,
          lines: matchedLines,
        });
        imported += 1;
      }
      setFeedback({
        type: imported > 0 ? 'ok' : 'err',
        text:
          imported > 0
            ? `Imported ${imported} SupplyFlow PO(s) into Stock Receiving.`
            : 'No matching SKUs found. Expected CSV headers: poNumber, supplier, containerNumber, expectedDate, internalSku, expectedQty.',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'SupplyFlow CSV import failed.' });
    }
  };

  // Validated CSV Import for Shopify / Tradevine Orders
  const handleImportChannelOrdersCsv = async (
    channel: 'shopify_csv' | 'tradevine_csv',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file || !profile) return;
    try {
      const parsed = parseCsvText(await file.text());
      let created = 0;
      for (const r of parsed.rows) {
        const sku = (r.internalSku || r.sku || r.SKU || '').trim().toUpperCase();
        const qty = Math.max(1, Number(r.quantity || r.qty || 1));
        const prod = products.find((p) => p.internalSku.toUpperCase() === sku);
        if (!prod) continue;
        await createDispatchOrder(profile, {
          orderNumber: (r.orderNumber || r['Order Number'] || makeDocCode(channel === 'shopify_csv' ? 'SHP' : 'TRV')).trim(),
          channel,
          customerName: (r.customerName || r.Customer || 'Online Customer').trim(),
          shippingAddress: (r.shippingAddress || r.Address || '').trim(),
          warehouseId: prod.warehouseId,
          lines: [
            {
              productId: prod.id,
              internalSku: prod.internalSku,
              productName: prod.name,
              barcode: prod.barcode,
              locationCode: prod.locationCode || 'UNASSIGNED',
              orderedQty: qty,
              pickedQty: 0,
              verifiedByScan: false,
            },
          ],
          reserveImmediately: false,
        });
        created += 1;
      }
      setFeedback({
        type: created > 0 ? 'ok' : 'err',
        text:
          created > 0
            ? `Imported ${created} draft dispatch order(s) from ${channel.replace('_csv', '')}.`
            : 'No matching SKUs found. Expected headers: orderNumber, customerName, shippingAddress, internalSku, quantity.',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Order CSV import failed.' });
    }
  };

  const handleExportInventoryFeed = (platform: 'shopify' | 'tradevine') => {
    exportToCsv(
      `stockflow-${platform}-inventory-sync`,
      ['SKU', 'Barcode', 'Title', 'Available Quantity', 'Price NZD', 'Status'],
      products
        .filter((p) => p.status === 'active')
        .map((p) => [
          p.internalSku,
          p.barcode,
          p.name,
          Math.max(0, p.availableStock),
          p.sellingPrice.toFixed(2),
          p.status,
        ])
    );
  };

  const handleExportStarshipitCsv = () => {
    exportToCsv(
      'stockflow-starshipit-dispatch-manifest',
      ['OrderNumber', 'DestinationName', 'DestinationAddress', 'Courier', 'TrackingNumber', 'Cartons', 'Status'],
      dispatches
        .filter((d) => ['reserved', 'picking', 'packed', 'dispatched'].includes(d.status))
        .map((d) => [
          d.orderNumber,
          d.customerName,
          d.shippingAddress || '',
          d.courier || '',
          d.trackingNumber || '',
          d.packedCartons || 1,
          d.status,
        ])
    );
  };

  const handleExportJsonBackup = () => {
    const payload = {
      exportedAtUtc: nowUtcIso(),
      organization: 'Global Waves Limited (New Zealand)',
      warehouses,
      locations,
      products,
      purchaseOrders,
      receipts,
      dispatches,
      stocktakes,
      adjustments,
      stockTransactions: transactions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stockflow-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            External Integrations & Data Exchange
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Validated CSV import/export ready today. Live API connectors require real server-side credentials and verified handshake testing before activation.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={handleExportJsonBackup}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-white dark:bg-[#111A2E] border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg whitespace-nowrap"
          >
            <DatabaseBackup className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            Export Full JSON Backup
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

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {PROVIDERS.map((p) => {
          const st = statusMap?.[p.id];
          const res = testResults[p.id];
          return (
            <div
              key={p.id}
              className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-[#065F46] dark:text-emerald-400 flex items-center justify-center">
                      <Plug className="w-4 h-4" />
                    </div>
                    <div>
                      <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                        {p.name}
                      </h2>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Live API:{' '}
                        <span
                          className={
                            res?.ok
                              ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                              : st?.configured
                              ? 'text-amber-700 dark:text-amber-400 font-semibold'
                              : 'text-slate-500 font-medium'
                          }
                        >
                          {res?.ok
                            ? 'Verified Connected'
                            : st?.configured
                            ? 'Credentials Configured (Untested)'
                            : 'Not Configured (CSV Mode Active)'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {p.purpose}
                </p>

                <div className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1">
                  <div className="font-medium text-slate-700 dark:text-slate-300">
                    Required Server Environment Variables:
                  </div>
                  <div className="font-mono">{p.envVars.join(' · ')}</div>
                </div>

                {res && (
                  <div
                    className={`text-xs p-3 rounded-lg border flex items-start gap-2 ${
                      res.ok
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-900'
                        : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/30 dark:text-red-300 dark:border-red-900'
                    }`}
                  >
                    {res.ok ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{res.message}</span>
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  {p.id === 'supplyflow' && canManage && (
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      Import PO CSV
                      <input
                        type="file"
                        accept=".csv"
                        onChange={(e) => void handleImportSupplyFlowCsv(e)}
                        className="hidden"
                      />
                    </label>
                  )}

                  {(p.id === 'shopify' || p.id === 'tradevine') && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          handleExportInventoryFeed(p.id === 'shopify' ? 'shopify' : 'tradevine')
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Export Stock CSV
                      </button>
                      {canManage && (
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          Import Orders CSV
                          <input
                            type="file"
                            accept=".csv"
                            onChange={(e) =>
                              void handleImportChannelOrdersCsv(
                                p.id === 'shopify' ? 'shopify_csv' : 'tradevine_csv',
                                e
                              )
                            }
                            className="hidden"
                          />
                        </label>
                      )}
                    </>
                  )}

                  {p.id === 'starshipit' && (
                    <button
                      type="button"
                      onClick={handleExportStarshipitCsv}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export Manifest CSV
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={testingId === p.id}
                  onClick={() => void handleTestLiveApi(p.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-white bg-[#065F46] hover:bg-[#047857] disabled:opacity-50 rounded-lg whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${testingId === p.id ? 'animate-spin' : ''}`} />
                  Test Live API
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
