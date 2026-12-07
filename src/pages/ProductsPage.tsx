import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Barcode,
  Download,
  Edit3,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useInventory } from '../contexts/InventoryContext';
import {
  exportToCsv,
  exportToExcel,
  exportToPdf,
  formatNZDate,
  formatNZD,
  parseCsvText,
} from '../lib/format';
import {
  createProduct,
  deleteProductGuarded,
  setProductStatus,
  updateProductDetails,
} from '../lib/inventoryService';
import { uploadValidatedAttachment } from '../lib/firebase';
import { BarcodeSvg, LabelPrintModal, type PrintableLabelItem } from '../components/BarcodeDisplay';
import type { Product } from '../types/inventory';

type ProductFilterMode =
  | 'all'
  | 'active'
  | 'archived'
  | 'low_stock'
  | 'out_of_stock'
  | 'negative'
  | 'damaged';

const EMPTY_FORM = {
  internalSku: '',
  supplierSku: '',
  name: '',
  description: '',
  barcode: '',
  category: '',
  supplier: '',
  warehouseId: '',
  locationCode: '',
  unitCost: 0,
  landedCostNzd: 0,
  sellingPrice: 0,
  openingStock: 0,
  reorderLevel: 10,
  unitsPerCarton: 1,
  weightKg: 0,
  dimensionsCm: '',
  images: [] as string[],
};

export const ProductsPage: React.FC = () => {
  const { profile, canManage, isAdmin } = useAuth();
  const { products, warehouses, locations, selectedWarehouseId, nav } = useInventory();

  const [filterMode, setFilterMode] = useState<ProductFilterMode>('active');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [printLabels, setPrintLabels] = useState<PrintableLabelItem[] | null>(null);

  // CSV Bulk Import Modal state
  const [importOpen, setImportOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<{
    valid: typeof EMPTY_FORM[];
    duplicates: string[];
    errors: string[];
  } | null>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (nav.section === 'products' && nav.filter) {
      const f = nav.filter as ProductFilterMode;
      if (['all', 'active', 'archived', 'low_stock', 'out_of_stock', 'negative', 'damaged'].includes(f)) {
        setFilterMode(f);
      }
    }
    if (nav.section === 'products' && nav.recordId) {
      const match = products.find((p) => p.id === nav.recordId);
      if (match) setSearch(match.internalSku);
    }
  }, [nav, products]);

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category).filter(Boolean))).sort(),
    [products]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => (selectedWarehouseId === 'all' ? true : p.warehouseId === selectedWarehouseId))
      .filter((p) => (categoryFilter === 'all' ? true : p.category === categoryFilter))
      .filter((p) => {
        if (filterMode === 'active') return p.status === 'active';
        if (filterMode === 'archived') return p.status === 'archived';
        if (filterMode === 'low_stock')
          return p.status === 'active' && p.availableStock > 0 && p.availableStock <= p.reorderLevel;
        if (filterMode === 'out_of_stock') return p.status === 'active' && p.availableStock <= 0;
        if (filterMode === 'negative') return p.systemStock < 0 || p.availableStock < 0;
        if (filterMode === 'damaged') return p.damagedStock > 0;
        return true;
      })
      .filter((p) => {
        if (!q) return true;
        return (
          p.internalSku.toLowerCase().includes(q) ||
          (p.supplierSku || '').toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          p.supplier.toLowerCase().includes(q) ||
          (p.locationCode || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.internalSku.localeCompare(b.internalSku));
  }, [products, selectedWarehouseId, categoryFilter, filterMode, search]);

  const whMap = useMemo(() => new Map(warehouses.map((w) => [w.id, w])), [warehouses]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filteredProducts.length && filteredProducts.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredProducts.map((p) => p.id)));
    }
  };

  const openCreateModal = () => {
    setEditingProduct(null);
    setForm({
      ...EMPTY_FORM,
      warehouseId:
        selectedWarehouseId !== 'all' ? selectedWarehouseId : warehouses[0]?.id || '',
      barcode: `9421${Math.floor(100000000 + Math.random() * 899999999)}`,
    });
    setModalOpen(true);
  };

  const openEditModal = (p: Product) => {
    setEditingProduct(p);
    setForm({
      internalSku: p.internalSku,
      supplierSku: p.supplierSku || '',
      name: p.name,
      description: p.description || '',
      barcode: p.barcode,
      category: p.category,
      supplier: p.supplier,
      warehouseId: p.warehouseId,
      locationCode: p.locationCode || '',
      unitCost: p.unitCost,
      landedCostNzd: p.landedCostNzd,
      sellingPrice: p.sellingPrice,
      openingStock: p.openingStock || 0,
      reorderLevel: p.reorderLevel,
      unitsPerCarton: p.unitsPerCarton,
      weightKg: p.weightKg || 0,
      dimensionsCm: p.dimensionsCm || '',
      images: p.images || [],
    });
    setModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setFeedback(null);

    const skuClean = form.internalSku.trim().toUpperCase();
    const barcodeClean = form.barcode.trim();

    // Duplicate SKU / Barcode detection
    const dup = products.find(
      (p) =>
        p.id !== editingProduct?.id &&
        (p.internalSku.toUpperCase() === skuClean || p.barcode === barcodeClean)
    );
    if (dup) {
      setFeedback({
        type: 'err',
        text: `Duplicate detected: SKU "${dup.internalSku}" or Barcode "${dup.barcode}" already exists.`,
      });
      return;
    }

    if (!form.warehouseId) {
      setFeedback({ type: 'err', text: 'Select a warehouse before saving.' });
      return;
    }

    setSaving(true);
    try {
      if (editingProduct) {
        await updateProductDetails(profile, editingProduct.id, {
          internalSku: skuClean,
          supplierSku: form.supplierSku.trim() || undefined,
          name: form.name.trim(),
          description: form.description.trim() || undefined,
          barcode: barcodeClean,
          category: form.category.trim(),
          supplier: form.supplier.trim(),
          warehouseId: form.warehouseId,
          locationCode: form.locationCode.trim() || undefined,
          unitCost: Number(form.unitCost),
          landedCostNzd: Number(form.landedCostNzd),
          sellingPrice: Number(form.sellingPrice),
          reorderLevel: Number(form.reorderLevel),
          unitsPerCarton: Math.max(1, Number(form.unitsPerCarton)),
          weightKg: Number(form.weightKg) || undefined,
          dimensionsCm: form.dimensionsCm.trim() || undefined,
          images: form.images,
        });
        setFeedback({ type: 'ok', text: `Updated SKU ${skuClean}.` });
      } else {
        await createProduct(profile, {
          internalSku: skuClean,
          supplierSku: form.supplierSku.trim() || undefined,
          name: form.name.trim(),
          description: form.description.trim() || undefined,
          barcode: barcodeClean,
          category: form.category.trim(),
          supplier: form.supplier.trim(),
          warehouseId: form.warehouseId,
          locationCode: form.locationCode.trim() || undefined,
          unitCost: Number(form.unitCost),
          landedCostNzd: Number(form.landedCostNzd),
          sellingPrice: Number(form.sellingPrice),
          openingStock: Number(form.openingStock || 0),
          reorderLevel: Number(form.reorderLevel),
          unitsPerCarton: Math.max(1, Number(form.unitsPerCarton)),
          weightKg: Number(form.weightKg) || undefined,
          dimensionsCm: form.dimensionsCm.trim() || undefined,
          images: form.images,
          status: 'active',
        });
        setFeedback({ type: 'ok', text: `Created SKU ${skuClean}.` });
      }
      setModalOpen(false);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    try {
      const uploaded = await uploadValidatedAttachment('products', file);
      setForm((prev) => ({ ...prev, images: [...prev.images.slice(0, 4), uploaded.url] }));
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Image upload failed.',
      });
    } finally {
      setUploadingImg(false);
    }
  };

  const handleBulkArchive = async (targetStatus: 'active' | 'archived') => {
    if (!profile || selectedIds.size === 0) return;
    try {
      for (const id of selectedIds) {
        await setProductStatus(profile, id, targetStatus);
      }
      setFeedback({
        type: 'ok',
        text: `Updated ${selectedIds.size} product(s) to ${targetStatus}.`,
      });
      setSelectedIds(new Set());
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Bulk action failed.' });
    }
  };

  const handleDelete = async (p: Product) => {
    if (!profile) return;
    try {
      await deleteProductGuarded(profile, p);
      setFeedback({ type: 'ok', text: `Permanently deleted SKU ${p.internalSku}.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Delete blocked.' });
    }
  };

  const exportRows = (format: 'csv' | 'xlsx' | 'pdf') => {
    const list =
      selectedIds.size > 0
        ? filteredProducts.filter((p) => selectedIds.has(p.id))
        : filteredProducts;
    const headers = [
      'Internal SKU',
      'Supplier SKU',
      'Product Name',
      'Barcode',
      'Category',
      'Supplier',
      'Warehouse',
      'Location',
      'Unit Cost',
      'Landed Cost (NZD)',
      'Selling Price',
      'System Stock',
      'Verified Physical',
      'Reserved',
      'Available',
      'Damaged',
      'Incoming',
      'Reorder Level',
      'Units/Carton',
      'Cartons',
      'Weight (kg)',
      'Dimensions (cm)',
      'Last Stocktake',
      'Status',
    ];
    const rows = list.map((p) => [
      p.internalSku,
      p.supplierSku || '',
      p.name,
      p.barcode,
      p.category,
      p.supplier,
      whMap.get(p.warehouseId)?.code || p.warehouseId,
      p.locationCode || '',
      p.unitCost.toFixed(2),
      p.landedCostNzd.toFixed(2),
      p.sellingPrice.toFixed(2),
      p.systemStock,
      p.latestPhysicalStock ?? '',
      p.reservedStock,
      p.availableStock,
      p.damagedStock,
      p.incomingStock,
      p.reorderLevel,
      p.unitsPerCarton,
      p.cartonQuantity,
      p.weightKg ?? '',
      p.dimensionsCm || '',
      p.lastStocktakeDate ? formatNZDate(p.lastStocktakeDate) : '',
      p.status,
    ]);

    if (format === 'csv') exportToCsv('stockflow-product-catalogue', headers, rows);
    if (format === 'xlsx') exportToExcel('stockflow-product-catalogue', 'Products', headers, rows);
    if (format === 'pdf') {
      exportToPdf(
        'stockflow-product-catalogue',
        'Master Product Catalogue',
        `${list.length} SKU record(s)`,
        ['SKU', 'Name', 'Barcode', 'Location', 'Landed NZD', 'System', 'Avail', 'Res', 'Status'],
        list.map((p) => [
          p.internalSku,
          p.name.slice(0, 32),
          p.barcode,
          p.locationCode || '—',
          formatNZD(p.landedCostNzd),
          p.systemStock,
          p.availableStock,
          p.reservedStock,
          p.status,
        ])
      );
    }
  };

  const handleCsvFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseCsvText(text);
    const existingSkus = new Set(products.map((p) => p.internalSku.toUpperCase()));
    const existingBarcodes = new Set(products.map((p) => p.barcode));
    const seenInFile = new Set<string>();

    const valid: typeof EMPTY_FORM[] = [];
    const duplicates: string[] = [];
    const errors: string[] = [];
    const defaultWh = warehouses[0]?.id || '';

    parsed.rows.forEach((r, idx) => {
      const sku = (r.internalSku || r.SKU || r['Internal SKU'] || '').trim().toUpperCase();
      const name = (r.name || r['Product Name'] || '').trim();
      const barcode = (r.barcode || r.Barcode || '').trim();
      if (!sku || !name || !barcode) {
        errors.push(`Row ${idx + 2}: missing required internalSku, name, or barcode.`);
        return;
      }
      if (existingSkus.has(sku) || existingBarcodes.has(barcode) || seenInFile.has(sku)) {
        duplicates.push(`Row ${idx + 2}: duplicate SKU "${sku}" or barcode "${barcode}".`);
        return;
      }
      seenInFile.add(sku);
      valid.push({
        internalSku: sku,
        supplierSku: r.supplierSku || r['Supplier SKU'] || '',
        name,
        description: r.description || '',
        barcode,
        category: r.category || r.Category || 'General',
        supplier: r.supplier || r.Supplier || 'Global Waves Supplier',
        warehouseId: defaultWh,
        locationCode: r.locationCode || r.Location || '',
        unitCost: Number(r.unitCost || r['Unit Cost'] || 0) || 0,
        landedCostNzd: Number(r.landedCostNzd || r['Landed Cost'] || 0) || 0,
        sellingPrice: Number(r.sellingPrice || r['Selling Price'] || 0) || 0,
        openingStock: 0,
        reorderLevel: Number(r.reorderLevel || r['Reorder Level'] || 10) || 10,
        unitsPerCarton: Math.max(1, Number(r.unitsPerCarton || r['Units Per Carton'] || 1) || 1),
        weightKg: Number(r.weightKg || 0) || 0,
        dimensionsCm: r.dimensionsCm || '',
        images: [],
      });
    });

    setImportPreview({ valid, duplicates, errors });
  };

  const confirmCsvImport = async () => {
    if (!profile || !importPreview || importPreview.valid.length === 0) return;
    setImporting(true);
    try {
      for (const item of importPreview.valid) {
        await createProduct(profile, { ...item, status: 'active' });
      }
      setFeedback({
        type: 'ok',
        text: `Imported ${importPreview.valid.length} product(s). Skipped ${importPreview.duplicates.length} duplicate(s).`,
      });
      setImportOpen(false);
      setImportPreview(null);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Import failed.' });
    } finally {
      setImporting(false);
    }
  };

  const downloadCsvTemplate = () => {
    exportToCsv(
      'stockflow-product-import-template',
      [
        'internalSku',
        'supplierSku',
        'name',
        'barcode',
        'category',
        'supplier',
        'locationCode',
        'unitCost',
        'landedCostNzd',
        'sellingPrice',
        'reorderLevel',
        'unitsPerCarton',
        'weightKg',
        'dimensionsCm',
      ],
      [
        [
          'GW-NEW-601',
          'SUP-601',
          'Marine Deck Hatch 460x510mm',
          '9421001006019',
          'Marine Hardware',
          'Pacific Marine Imports Ltd',
          'AKL-A-01-R1-S1-B1',
          '62.00',
          '79.50',
          '169.00',
          '10',
          '4',
          '2.4',
          '46 x 51 x 5',
        ],
      ]
    );
  };

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Master Product Catalogue
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {filteredProducts.length} SKU record(s) · Real-time ledger balances & landed NZD costing
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-[#111A2E] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Bulk CSV Import
              </button>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#047857] rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Add Product
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => exportRows('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-[#111A2E] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={() => exportRows('xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-[#111A2E] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg whitespace-nowrap"
          >
            Excel
          </button>
          <button
            type="button"
            onClick={() => exportRows('pdf')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-[#111A2E] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg whitespace-nowrap"
          >
            PDF
          </button>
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
          <button type="button" onClick={() => setFeedback(null)} aria-label="Dismiss">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-[#0B1220] rounded-lg">
            {(
              [
                ['active', 'Active'],
                ['low_stock', 'Low Stock'],
                ['out_of_stock', 'Out of Stock'],
                ['negative', 'Negative'],
                ['damaged', 'Damaged'],
                ['archived', 'Archived'],
                ['all', 'All'],
              ] as [ProductFilterMode, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterMode(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filterMode === key
                    ? 'bg-white dark:bg-[#111A2E] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <div className="relative min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter SKU, barcode, supplier..."
                className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
        </div>

        {/* Bulk Selection Actions */}
        {selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {selectedIds.size} product(s) selected
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const items = filteredProducts
                    .filter((p) => selectedIds.has(p.id))
                    .map((p) => ({
                      code: p.barcode,
                      title: p.name,
                      subtitle: `${p.internalSku} · ${p.locationCode || 'No Bin'}`,
                    }));
                  setPrintLabels(items);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 rounded-md font-medium"
              >
                <Barcode className="w-3.5 h-3.5" />
                Print Labels
              </button>
              {canManage && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleBulkArchive('archived')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 rounded-md font-medium"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    Archive Selected
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleBulkArchive('active')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 rounded-md font-medium"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Activate Selected
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Catalogue Table */}
      <div className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-[#0D1628] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-left">
                <th className="p-3 w-8">
                  <input
                    type="checkbox"
                    checked={
                      filteredProducts.length > 0 && selectedIds.size === filteredProducts.length
                    }
                    onChange={toggleSelectAll}
                    aria-label="Select all products"
                  />
                </th>
                <th className="p-3 font-medium">SKU / Product</th>
                <th className="p-3 font-medium">Barcode & Location</th>
                <th className="p-3 font-medium">Category / Supplier</th>
                <th className="p-3 font-medium text-right">Landed / Sell (NZD)</th>
                <th className="p-3 font-medium text-right">System</th>
                <th className="p-3 font-medium text-right">Physical</th>
                <th className="p-3 font-medium text-right">Res / Avail</th>
                <th className="p-3 font-medium text-right">In / Dmg</th>
                <th className="p-3 font-medium text-right">Cartons</th>
                <th className="p-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={11} className="p-10 text-center text-slate-500 dark:text-slate-400">
                    No products match the current filter.
                  </td>
                </tr>
              ) : (
                filteredProducts.map((p) => {
                  const isNeg = p.systemStock < 0 || p.availableStock < 0;
                  const isOut = p.availableStock <= 0;
                  const isLow = p.availableStock > 0 && p.availableStock <= p.reorderLevel;
                  return (
                    <tr
                      key={p.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(p.id)}
                          onChange={() => toggleSelect(p.id)}
                          aria-label={`Select ${p.internalSku}`}
                        />
                      </td>
                      <td className="p-3 min-w-[200px]">
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">
                          {p.internalSku}
                          {p.supplierSku && (
                            <span className="font-normal text-slate-400"> · {p.supplierSku}</span>
                          )}
                        </div>
                        <div className="text-slate-700 dark:text-slate-300 font-medium mt-0.5">
                          {p.name}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {p.status === 'archived'
                            ? 'Archived'
                            : isNeg
                            ? 'Negative stock'
                            : isOut
                            ? 'Out of stock'
                            : isLow
                            ? `Low stock (reorder ≤ ${p.reorderLevel})`
                            : `Reorder ≤ ${p.reorderLevel}`}
                          {p.lastStocktakeDate ? ` · Counted ${formatNZDate(p.lastStocktakeDate)}` : ''}
                        </div>
                      </td>
                      <td className="p-3 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        <div>{p.barcode}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {whMap.get(p.warehouseId)?.code || p.warehouseId} · {p.locationCode || 'Unassigned'}
                        </div>
                      </td>
                      <td className="p-3 text-slate-600 dark:text-slate-300">
                        <div>{p.category}</div>
                        <div className="text-[11px] text-slate-400">{p.supplier}</div>
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {formatNZD(p.landedCostNzd)}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Sell {formatNZD(p.sellingPrice)}
                        </div>
                      </td>
                      <td
                        className={`p-3 text-right font-mono font-semibold tabular-nums ${
                          p.systemStock < 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {p.systemStock}
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {typeof p.latestPhysicalStock === 'number' && p.lastStocktakeDate
                          ? p.latestPhysicalStock
                          : '—'}
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div
                          className={`font-semibold ${
                            p.availableStock <= 0
                              ? 'text-red-600 dark:text-red-400'
                              : isLow
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {p.availableStock} avail
                        </div>
                        <div className="text-[11px] text-slate-400">{p.reservedStock} res</div>
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-slate-700 dark:text-slate-300">{p.incomingStock} in</div>
                        <div
                          className={`text-[11px] ${
                            p.damagedStock > 0 ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-slate-400'
                          }`}
                        >
                          {p.damagedStock} dmg
                        </div>
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                        <div>{p.cartonQuantity} ctn</div>
                        <div className="text-[11px] text-slate-400">{p.unitsPerCarton}/ctn</div>
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Print Barcode Label"
                            onClick={() =>
                              setPrintLabels([
                                {
                                  code: p.barcode,
                                  title: p.name,
                                  subtitle: `${p.internalSku} · ${p.locationCode || 'No Bin'}`,
                                },
                              ])
                            }
                            className="p-1.5 text-slate-500 hover:text-emerald-700 dark:hover:text-emerald-400 rounded"
                          >
                            <Barcode className="w-4 h-4" />
                          </button>
                          {canManage && (
                            <>
                              <button
                                type="button"
                                title="Edit Product"
                                onClick={() => openEditModal(p)}
                                className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                title={p.status === 'active' ? 'Archive Product' : 'Activate Product'}
                                onClick={() =>
                                  profile &&
                                  void setProductStatus(
                                    profile,
                                    p.id,
                                    p.status === 'active' ? 'archived' : 'active'
                                  )
                                }
                                className="p-1.5 text-slate-500 hover:text-amber-700 dark:hover:text-amber-400 rounded"
                              >
                                {p.status === 'active' ? (
                                  <Archive className="w-4 h-4" />
                                ) : (
                                  <RotateCcw className="w-4 h-4" />
                                )}
                              </button>
                            </>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              title={
                                p.hasTransactionHistory
                                  ? 'Locked: products with transaction history cannot be permanently deleted'
                                  : 'Delete unused SKU'
                              }
                              onClick={() => void handleDelete(p)}
                              className={`p-1.5 rounded ${
                                p.hasTransactionHistory
                                  ? 'text-slate-300 dark:text-slate-700 cursor-not-allowed'
                                  : 'text-slate-500 hover:text-red-600 dark:hover:text-red-400'
                              }`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Product Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={(e) => void handleSaveProduct(e)}
            className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                {editingProduct ? `Edit SKU ${editingProduct.internalSku}` : 'Create Master Product'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Internal SKU *
                </label>
                <input
                  required
                  value={form.internalSku}
                  onChange={(e) => setForm({ ...form, internalSku: e.target.value })}
                  className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Supplier SKU
                </label>
                <input
                  value={form.supplierSku}
                  onChange={(e) => setForm({ ...form, supplierSku: e.target.value })}
                  className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Product Name *
                </label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Barcode *
                </label>
                <input
                  required
                  value={form.barcode}
                  onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                  className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="flex items-end">
                {form.barcode && <BarcodeSvg value={form.barcode} height={32} width={1.2} />}
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Category *
                </label>
                <input
                  required
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Supplier *
                </label>
                <input
                  required
                  value={form.supplier}
                  onChange={(e) => setForm({ ...form, supplier: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Warehouse *
                </label>
                <select
                  required
                  value={form.warehouseId}
                  onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="">Select warehouse...</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} · {w.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Default Location Code
                </label>
                <select
                  value={form.locationCode}
                  onChange={(e) => setForm({ ...form, locationCode: e.target.value })}
                  className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="">Unassigned</option>
                  {locations
                    .filter((l) => !form.warehouseId || l.warehouseId === form.warehouseId)
                    .map((l) => (
                      <option key={l.id} value={l.locationCode}>
                        {l.locationCode}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Unit Cost
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={form.unitCost}
                  onChange={(e) => setForm({ ...form, unitCost: Number(e.target.value) })}
                  className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Landed Cost (NZD) *
                </label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min={0}
                  value={form.landedCostNzd}
                  onChange={(e) => setForm({ ...form, landedCostNzd: Number(e.target.value) })}
                  className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Selling Price (NZD)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={form.sellingPrice}
                  onChange={(e) => setForm({ ...form, sellingPrice: Number(e.target.value) })}
                  className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Reorder Level
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.reorderLevel}
                  onChange={(e) => setForm({ ...form, reorderLevel: Number(e.target.value) })}
                  className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Units Per Carton *
                </label>
                <input
                  required
                  type="number"
                  min={1}
                  value={form.unitsPerCarton}
                  onChange={(e) => setForm({ ...form, unitsPerCarton: Number(e.target.value) })}
                  className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              {!editingProduct && (
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Opening Stock (logs OPENING ledger tx if &gt; 0)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.openingStock}
                    onChange={(e) => setForm({ ...form, openingStock: Number(e.target.value) })}
                    className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              )}
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Weight (kg)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={form.weightKg}
                  onChange={(e) => setForm({ ...form, weightKg: Number(e.target.value) })}
                  className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Dimensions (L x W x H cm)
                </label>
                <input
                  value={form.dimensionsCm}
                  onChange={(e) => setForm({ ...form, dimensionsCm: e.target.value })}
                  placeholder="e.g. 30 x 20 x 15"
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#0B1220] border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Product Images (Firebase Cloud Storage, max 5 MB)
                </label>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleImageUpload(e)}
                  disabled={uploadingImg}
                  className="block w-full text-xs text-slate-600 dark:text-slate-400"
                />
                {form.images.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {form.images.map((url, idx) => (
                      <div key={url} className="relative">
                        <img
                          src={url}
                          alt={`Product ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 object-cover rounded border border-slate-200 dark:border-slate-700"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              images: prev.images.filter((_, i) => i !== idx),
                            }))
                          }
                          className="absolute -top-1.5 -right-1.5 bg-red-600 text-white rounded-full p-0.5"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#047857] disabled:opacity-60 rounded-lg"
              >
                {saving ? 'Saving...' : editingProduct ? 'Save Changes' : 'Create Product'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bulk CSV Import Modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Bulk CSV Product Import
              </h2>
              <button type="button" onClick={() => setImportOpen(false)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-400">
              Upload a CSV file containing SKU records. StockFlow automatically validates required columns and blocks duplicate Internal SKUs or Barcodes.
            </p>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={downloadCsvTemplate}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Download CSV Template
              </button>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void handleCsvFileSelect(e)}
                className="text-xs text-slate-600 dark:text-slate-300"
              />
            </div>

            {importPreview && (
              <div className="space-y-3 text-xs bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-slate-800 rounded-lg p-4 max-h-64 overflow-y-auto">
                <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                  Ready to import: {importPreview.valid.length} SKU(s)
                </div>
                {importPreview.duplicates.length > 0 && (
                  <div className="text-amber-700 dark:text-amber-400 space-y-1">
                    <div className="font-semibold">
                      Duplicates skipped ({importPreview.duplicates.length}):
                    </div>
                    {importPreview.duplicates.map((d) => (
                      <div key={d}>{d}</div>
                    ))}
                  </div>
                )}
                {importPreview.errors.length > 0 && (
                  <div className="text-red-600 dark:text-red-400 space-y-1">
                    <div className="font-semibold">Validation errors ({importPreview.errors.length}):</div>
                    {importPreview.errors.map((err) => (
                      <div key={err}>{err}</div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={importing || !importPreview || importPreview.valid.length === 0}
                onClick={() => void confirmCsvImport()}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#065F46] hover:bg-[#047857] disabled:opacity-50 rounded-lg"
              >
                {importing ? 'Importing...' : `Import ${importPreview?.valid.length || 0} Product(s)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {printLabels && (
        <LabelPrintModal items={printLabels} onClose={() => setPrintLabels(null)} />
      )}
    </div>
  );
};
