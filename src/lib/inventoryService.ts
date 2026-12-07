import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  runTransaction,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { calcCartonQty, makeDocCode, makeId, nowUtcIso } from './format';
import type {
  Adjustment,
  AdjustmentReasonCode,
  AttachmentRecord,
  BarcodeScan,
  CustomerReturn,
  Dispatch,
  DispatchLine,
  Location,
  NavSection,
  NotificationItem,
  Product,
  PurchaseOrder,
  PurchaseOrderLine,
  ReceiptLine,
  Stocktake,
  StocktakeLine,
  StockTransaction,
  UserProfile,
  UserRole,
  Warehouse,
} from '../types/inventory';

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out as T;
}

export async function logAudit(
  actor: UserProfile,
  action: string,
  module: string,
  entityType: string,
  entityId: string,
  summary: string
): Promise<void> {
  const id = makeId('aud');
  try {
    await setDoc(
      doc(db, 'audit_logs', id),
      stripUndefined({
        action: action.slice(0, 100),
        module: module.slice(0, 64),
        entityType: entityType.slice(0, 64),
        entityId: entityId.slice(0, 128),
        summary: summary.slice(0, 400),
        performedByUid: actor.uid,
        performedByEmail: actor.email,
        performedByName: actor.displayName.slice(0, 120),
        role: actor.role,
        createdAt: nowUtcIso(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `audit_logs/${id}`);
  }
}

export async function createNotification(payload: {
  type: NotificationItem['type'];
  severity: NotificationItem['severity'];
  title: string;
  message: string;
  targetModule: NavSection;
  targetRecordId?: string;
  targetFilter?: string;
  warehouseId?: string;
}): Promise<void> {
  const id = makeId('ntf');
  try {
    await setDoc(
      doc(db, 'notifications', id),
      stripUndefined({
        type: payload.type,
        severity: payload.severity,
        title: payload.title.slice(0, 160),
        message: payload.message.slice(0, 400),
        targetModule: payload.targetModule,
        targetRecordId: payload.targetRecordId,
        targetFilter: payload.targetFilter,
        warehouseId: payload.warehouseId,
        read: false,
        createdAt: nowUtcIso(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `notifications/${id}`);
  }
}

export async function markNotificationRead(id: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', id), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
  }
}

// ============================================================================
// 1. Seed Initial 10 Sample Products & Default NZ Warehouse (Zero Transactions)
// ============================================================================

const SAMPLE_PRODUCTS_GW = [
  {
    id: 'prod_gw_001',
    internalSku: 'GW-MAR-101',
    supplierSku: 'SUP-BILGE-1100',
    name: '12V Automatic Bilge Pump 1100 GPH',
    description: 'Heavy-duty submersible marine bilge pump with integrated float switch for NZ coastal vessels.',
    barcode: '9421001001014',
    category: 'Marine Electrical',
    supplier: 'Pacific Marine Imports Ltd',
    locationCode: 'AKL-A-01-R1-S1-B1',
    unitCost: 42.5,
    landedCostNzd: 56.8,
    sellingPrice: 119.0,
    reorderLevel: 15,
    unitsPerCarton: 12,
    weightKg: 0.85,
    dimensionsCm: '15 x 11 x 10',
  },
  {
    id: 'prod_gw_002',
    internalSku: 'GW-MAR-102',
    supplierSku: 'SUP-ANCHOR-10KG',
    name: 'Galvanised Rocna-Style Anchor 10kg',
    description: 'Hot-dip galvanised high-holding-power marine anchor suited for Auckland harbour seabeds.',
    barcode: '9421001001021',
    category: 'Deck & Anchoring',
    supplier: 'Southern Forge Marine NZ',
    locationCode: 'AKL-A-01-R1-S2-B1',
    unitCost: 118.0,
    landedCostNzd: 149.5,
    sellingPrice: 289.0,
    reorderLevel: 8,
    unitsPerCarton: 2,
    weightKg: 10.2,
    dimensionsCm: '62 x 34 x 28',
  },
  {
    id: 'prod_gw_003',
    internalSku: 'GW-OUT-201',
    supplierSku: 'SUP-COOLER-55L',
    name: 'Global Waves Rotomoulded Ice Cooler 55L',
    description: '5-day ice retention insulated chilly bin with stainless latches and non-slip feet.',
    barcode: '9421001002011',
    category: 'Outdoor & Leisure',
    supplier: 'Tasman Plastics Group',
    locationCode: 'AKL-B-01-R1-S1-B1',
    unitCost: 132.0,
    landedCostNzd: 174.0,
    sellingPrice: 349.0,
    reorderLevel: 10,
    unitsPerCarton: 1,
    weightKg: 11.4,
    dimensionsCm: '71 x 44 x 43',
  },
  {
    id: 'prod_gw_004',
    internalSku: 'GW-OUT-202',
    supplierSku: 'SUP-DRYBAG-40L',
    name: 'Waterproof TPU Dry Bag 40L (Emerald)',
    description: 'IPX6 welded-seam dry duffel with removable backpack straps for kayaking and boating.',
    barcode: '9421001002028',
    category: 'Outdoor & Leisure',
    supplier: 'Aotea Gear Co.',
    locationCode: 'AKL-B-01-R1-S2-B1',
    unitCost: 24.0,
    landedCostNzd: 32.4,
    sellingPrice: 79.0,
    reorderLevel: 25,
    unitsPerCarton: 20,
    weightKg: 0.92,
    dimensionsCm: '56 x 30 x 30',
  },
  {
    id: 'prod_gw_005',
    internalSku: 'GW-SOL-301',
    supplierSku: 'SUP-SOLAR-200W',
    name: 'Monocrystalline Folding Solar Panel 200W',
    description: 'High-efficiency ETFE portable solar blanket with Anderson plug and MPPT controller.',
    barcode: '9421001003018',
    category: 'Solar & Power',
    supplier: 'Helios Power Asia',
    locationCode: 'AKL-B-02-R1-S1-B1',
    unitCost: 195.0,
    landedCostNzd: 248.0,
    sellingPrice: 499.0,
    reorderLevel: 10,
    unitsPerCarton: 2,
    weightKg: 7.8,
    dimensionsCm: '54 x 52 x 7',
  },
  {
    id: 'prod_gw_006',
    internalSku: 'GW-SOL-302',
    supplierSku: 'SUP-LIFEPO4-100AH',
    name: '12V 100Ah LiFePO4 Deep Cycle Battery',
    description: 'Bluetooth BMS lithium iron phosphate marine and RV house battery, 4000+ cycles.',
    barcode: '9421001003025',
    category: 'Solar & Power',
    supplier: 'Helios Power Asia',
    locationCode: 'AKL-C-01-R1-S1-B1',
    unitCost: 340.0,
    landedCostNzd: 428.0,
    sellingPrice: 849.0,
    reorderLevel: 6,
    unitsPerCarton: 1,
    weightKg: 11.6,
    dimensionsCm: '33 x 17 x 22',
  },
  {
    id: 'prod_gw_007',
    internalSku: 'GW-SAF-401',
    supplierSku: 'SUP-PFD-150N',
    name: 'Auto-Inflatable Life Jacket 150N (AS4758)',
    description: 'NZ-compliant 150N automatic PFD with harness D-ring and 33g CO2 cylinder.',
    barcode: '9421001004015',
    category: 'Marine Safety',
    supplier: 'SafeSea Equipment NZ',
    locationCode: 'AKL-C-01-R1-S2-B1',
    unitCost: 68.0,
    landedCostNzd: 86.5,
    sellingPrice: 179.0,
    reorderLevel: 20,
    unitsPerCarton: 10,
    weightKg: 1.15,
    dimensionsCm: '48 x 30 x 8',
  },
  {
    id: 'prod_gw_008',
    internalSku: 'GW-SAF-402',
    supplierSku: 'SUP-LED-NAVSET',
    name: 'Stainless LED Navigation Light Pair (Port/Stbd)',
    description: '316 stainless steel IP68 marine LED navigation lamps rated for 2NM visibility.',
    barcode: '9421001004022',
    category: 'Marine Electrical',
    supplier: 'Pacific Marine Imports Ltd',
    locationCode: 'AKL-A-01-R1-S1-B1',
    unitCost: 19.5,
    landedCostNzd: 26.2,
    sellingPrice: 64.9,
    reorderLevel: 30,
    unitsPerCarton: 24,
    weightKg: 0.32,
    dimensionsCm: '12 x 8 x 6',
  },
  {
    id: 'prod_gw_009',
    internalSku: 'GW-HDW-501',
    supplierSku: 'SUP-ROPE-12MM50',
    name: 'Double-Braid Nylon Anchor Rope 12mm x 50m',
    description: 'UV-stabilised marine-grade braided nylon line with stainless thimble splice.',
    barcode: '9421001005012',
    category: 'Deck & Anchoring',
    supplier: 'Southern Forge Marine NZ',
    locationCode: 'AKL-D-01-R1-S1-B1',
    unitCost: 51.0,
    landedCostNzd: 65.4,
    sellingPrice: 139.0,
    reorderLevel: 12,
    unitsPerCarton: 4,
    weightKg: 4.5,
    dimensionsCm: '34 x 34 x 16',
  },
  {
    id: 'prod_gw_010',
    internalSku: 'GW-HDW-502',
    supplierSku: 'SUP-SHACKLE-10SS',
    name: '316 Stainless Steel Bow Shackle 10mm (Pack of 5)',
    description: 'Drop-forged A4/316 marine stainless bow shackles with captive pin.',
    barcode: '9421001005029',
    category: 'Marine Hardware',
    supplier: 'Southern Forge Marine NZ',
    locationCode: 'AKL-D-01-R1-S1-B1',
    unitCost: 14.2,
    landedCostNzd: 18.9,
    sellingPrice: 44.5,
    reorderLevel: 40,
    unitsPerCarton: 25,
    weightKg: 0.65,
    dimensionsCm: '14 x 10 x 6',
  },
];

export async function seedInitialCatalog(actor: UserProfile): Promise<boolean> {
  const sentinelRef = doc(db, 'system_config', 'init');
  try {
    const sentinel = await getDoc(sentinelRef);
    if (sentinel.exists() && sentinel.data()?.seeded === true) {
      return false;
    }

    const ts = nowUtcIso();
    const batch = writeBatch(db);
    const whId = 'wh_akl_main';

    batch.set(doc(db, 'warehouses', whId), {
      code: 'WH-AKL-01',
      name: 'Auckland Main Distribution Centre',
      address: '48 Hugo Johnston Drive, Penrose',
      city: 'Auckland',
      country: 'New Zealand',
      timezone: 'Pacific/Auckland',
      managerName: actor.displayName,
      status: 'active',
      createdAt: ts,
      updatedAt: ts,
    });

    const locationsData = [
      { id: 'loc_akl_a1', code: 'AKL-A-01-R1-S1-B1', zone: 'A', aisle: '01', rack: 'R1', shelf: 'S1', bin: 'B1', cap: 200 },
      { id: 'loc_akl_a2', code: 'AKL-A-01-R1-S2-B1', zone: 'A', aisle: '01', rack: 'R1', shelf: 'S2', bin: 'B1', cap: 150 },
      { id: 'loc_akl_b1', code: 'AKL-B-01-R1-S1-B1', zone: 'B', aisle: '01', rack: 'R1', shelf: 'S1', bin: 'B1', cap: 120 },
      { id: 'loc_akl_b2', code: 'AKL-B-01-R1-S2-B1', zone: 'B', aisle: '01', rack: 'R1', shelf: 'S2', bin: 'B1', cap: 250 },
      { id: 'loc_akl_b3', code: 'AKL-B-02-R1-S1-B1', zone: 'B', aisle: '02', rack: 'R1', shelf: 'S1', bin: 'B1', cap: 150 },
      { id: 'loc_akl_c1', code: 'AKL-C-01-R1-S1-B1', zone: 'C', aisle: '01', rack: 'R1', shelf: 'S1', bin: 'B1', cap: 100 },
      { id: 'loc_akl_c2', code: 'AKL-C-01-R1-S2-B1', zone: 'C', aisle: '01', rack: 'R1', shelf: 'S2', bin: 'B1', cap: 180 },
      { id: 'loc_akl_d1', code: 'AKL-D-01-R1-S1-B1', zone: 'D', aisle: '01', rack: 'R1', shelf: 'S1', bin: 'B1', cap: 300 },
    ];

    for (const loc of locationsData) {
      batch.set(doc(db, 'locations', loc.id), {
        warehouseId: whId,
        locationCode: loc.code,
        barcode: `LOC-${loc.code}`,
        zone: loc.zone,
        aisle: loc.aisle,
        rack: loc.rack,
        shelf: loc.shelf,
        bin: loc.bin,
        totalCapacity: loc.cap,
        occupiedCapacity: 0,
        status: 'active',
        createdAt: ts,
        updatedAt: ts,
      });
    }

    for (const item of SAMPLE_PRODUCTS_GW) {
      batch.set(doc(db, 'products', item.id), {
        internalSku: item.internalSku,
        supplierSku: item.supplierSku,
        name: item.name,
        description: item.description,
        images: [],
        barcode: item.barcode,
        category: item.category,
        supplier: item.supplier,
        warehouseId: whId,
        locationCode: item.locationCode,
        unitCost: item.unitCost,
        landedCostNzd: item.landedCostNzd,
        sellingPrice: item.sellingPrice,
        openingStock: 0,
        systemStock: 0,
        reservedStock: 0,
        availableStock: 0,
        damagedStock: 0,
        incomingStock: 0,
        reorderLevel: item.reorderLevel,
        unitsPerCarton: item.unitsPerCarton,
        cartonQuantity: 0,
        weightKg: item.weightKg,
        dimensionsCm: item.dimensionsCm,
        status: 'active',
        hasTransactionHistory: false,
        createdByUid: actor.uid,
        createdAt: ts,
        updatedAt: ts,
      });
    }

    batch.set(sentinelRef, {
      seeded: true,
      seededAt: ts,
      seededByUid: actor.uid,
      updatedAt: ts,
    });

    await batch.commit();
    await logAudit(
      actor,
      'INITIALIZE_CATALOG',
      'system',
      'system_config',
      'init',
      'Initialized Auckland Main warehouse, 8 rack locations, and 10 Global Waves Limited sample SKUs (0 operational transactions).'
    );
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'system_config/init');
  }
}

// ============================================================================
// 2. Product Catalogue CRUD & Bulk Import
// ============================================================================

export async function createProduct(
  actor: UserProfile,
  input: Omit<
    Product,
    | 'id'
    | 'systemStock'
    | 'reservedStock'
    | 'availableStock'
    | 'damagedStock'
    | 'incomingStock'
    | 'cartonQuantity'
    | 'hasTransactionHistory'
    | 'createdAt'
    | 'updatedAt'
  > & { openingStock?: number }
): Promise<string> {
  const id = makeId('prod');
  const ts = nowUtcIso();
  const opening = Math.max(0, Number(input.openingStock || 0));
  const unitsPerCarton = Math.max(1, Number(input.unitsPerCarton || 1));

  try {
    await runTransaction(db, async (tx) => {
      const prodDoc = stripUndefined({
        internalSku: input.internalSku.trim().slice(0, 64),
        supplierSku: input.supplierSku?.trim().slice(0, 64) || undefined,
        name: input.name.trim().slice(0, 180),
        description: input.description?.trim().slice(0, 1000) || undefined,
        images: (input.images || []).slice(0, 5),
        barcode: input.barcode.trim().slice(0, 64),
        category: input.category.trim().slice(0, 80),
        supplier: input.supplier.trim().slice(0, 120),
        warehouseId: input.warehouseId,
        locationCode: input.locationCode?.trim().slice(0, 64) || undefined,
        unitCost: Math.max(0, Number(input.unitCost || 0)),
        landedCostNzd: Math.max(0, Number(input.landedCostNzd || 0)),
        sellingPrice: Math.max(0, Number(input.sellingPrice || 0)),
        openingStock: opening,
        systemStock: opening,
        reservedStock: 0,
        availableStock: opening,
        damagedStock: 0,
        incomingStock: 0,
        reorderLevel: Math.max(0, Number(input.reorderLevel || 0)),
        unitsPerCarton,
        cartonQuantity: calcCartonQty(opening, unitsPerCarton),
        weightKg: input.weightKg !== undefined ? Number(input.weightKg) : undefined,
        dimensionsCm: input.dimensionsCm?.trim().slice(0, 64) || undefined,
        status: input.status || 'active',
        hasTransactionHistory: opening > 0,
        createdByUid: actor.uid,
        createdAt: ts,
        updatedAt: ts,
      });
      tx.set(doc(db, 'products', id), prodDoc);

      if (opening > 0) {
        const txId = makeId('tx');
        tx.set(
          doc(db, 'stock_transactions', txId),
          stripUndefined({
            idempotencyKey: `opening_${id}`,
            productId: id,
            internalSku: prodDoc.internalSku,
            productName: prodDoc.name,
            warehouseId: prodDoc.warehouseId,
            locationCode: prodDoc.locationCode,
            type: 'OPENING',
            quantityDelta: opening,
            previousBalance: 0,
            newBalance: opening,
            unitLandedCostNzd: prodDoc.landedCostNzd,
            referenceType: 'product_creation',
            referenceId: id,
            reason: 'Initial opening stock balance',
            performedByUid: actor.uid,
            performedByName: actor.displayName,
            createdAt: ts,
          })
        );
      }
    });

    await logAudit(
      actor,
      'CREATE_PRODUCT',
      'products',
      'product',
      id,
      `Created SKU ${input.internalSku} (${input.name})${opening > 0 ? ` with opening stock ${opening}` : ''}.`
    );
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `products/${id}`);
  }
}

export async function updateProductDetails(
  actor: UserProfile,
  productId: string,
  updates: Partial<Product>
): Promise<void> {
  const ts = nowUtcIso();
  try {
    const prodRef = doc(db, 'products', productId);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(prodRef);
      if (!snap.exists()) throw new Error('Product not found.');
      const cur = snap.data() as Product;
      const unitsPerCarton = Math.max(1, Number(updates.unitsPerCarton ?? cur.unitsPerCarton));
      const merged = stripUndefined({
        ...cur,
        ...updates,
        unitsPerCarton,
        cartonQuantity: calcCartonQty(cur.systemStock, unitsPerCarton),
        createdAt: cur.createdAt,
        hasTransactionHistory: cur.hasTransactionHistory,
        updatedAt: ts,
      });
      // Remove runtime 'id' key if present
      delete (merged as Record<string, unknown>).id;
      tx.set(prodRef, merged);
    });
    await logAudit(actor, 'UPDATE_PRODUCT', 'products', 'product', productId, `Updated product ${updates.internalSku || productId}.`);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `products/${productId}`);
  }
}

export async function setProductStatus(
  actor: UserProfile,
  productId: string,
  status: 'active' | 'archived'
): Promise<void> {
  const ts = nowUtcIso();
  try {
    await updateDoc(doc(db, 'products', productId), { status, updatedAt: ts });
    await logAudit(actor, status === 'archived' ? 'ARCHIVE_PRODUCT' : 'ACTIVATE_PRODUCT', 'products', 'product', productId, `Set product status to ${status}.`);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `products/${productId}`);
  }
}

export async function deleteProductGuarded(actor: UserProfile, product: Product): Promise<void> {
  if (product.hasTransactionHistory) {
    throw new Error(
      `Cannot permanently delete SKU ${product.internalSku} because it has transaction history. Archive it instead.`
    );
  }
  try {
    await deleteDoc(doc(db, 'products', product.id));
    await logAudit(actor, 'DELETE_PRODUCT', 'products', 'product', product.id, `Permanently deleted unused SKU ${product.internalSku}.`);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `products/${product.id}`);
  }
}

// ============================================================================
// 3. Purchase Orders & Atomic Stock Receiving
// ============================================================================

export async function createPurchaseOrder(
  actor: UserProfile,
  payload: {
    poNumber: string;
    source: PurchaseOrder['source'];
    supplier: string;
    containerNumber?: string;
    warehouseId: string;
    expectedDate?: string;
    notes?: string;
    lines: PurchaseOrderLine[];
  }
): Promise<string> {
  const id = makeId('po');
  const ts = nowUtcIso();
  const totalExpectedQty = payload.lines.reduce((s, l) => s + l.expectedQty, 0);

  try {
    await runTransaction(db, async (tx) => {
      // Read all referenced products first (Firestore transaction rule: all reads before writes)
      const prodSnaps = await Promise.all(
        payload.lines.map((line) => tx.get(doc(db, 'products', line.productId)))
      );

      tx.set(
        doc(db, 'purchase_orders', id),
        stripUndefined({
          poNumber: payload.poNumber.trim().slice(0, 64),
          source: payload.source,
          supplier: payload.supplier.trim().slice(0, 120),
          containerNumber: payload.containerNumber?.trim().slice(0, 64) || undefined,
          warehouseId: payload.warehouseId,
          expectedDate: payload.expectedDate || undefined,
          status: 'open',
          lines: payload.lines,
          totalExpectedQty,
          totalReceivedQty: 0,
          notes: payload.notes?.trim().slice(0, 500) || undefined,
          createdByUid: actor.uid,
          createdAt: ts,
          updatedAt: ts,
        })
      );

      // Update incomingStock ONLY (NEVER add incomingStock to availableStock!)
      payload.lines.forEach((line, idx) => {
        const snap = prodSnaps[idx];
        if (!snap.exists()) return;
        const p = snap.data() as Product;
        tx.update(doc(db, 'products', line.productId), {
          incomingStock: (p.incomingStock || 0) + line.expectedQty,
          updatedAt: ts,
        });
      });
    });

    await createNotification({
      type: 'incoming_shipment',
      severity: 'info',
      title: `Incoming PO ${payload.poNumber} logged`,
      message: `${totalExpectedQty} units expected from ${payload.supplier}. Stock remains incoming until receipt confirmation.`,
      targetModule: 'receiving',
      targetRecordId: id,
      warehouseId: payload.warehouseId,
    });
    await logAudit(actor, 'CREATE_PO', 'receiving', 'purchase_order', id, `Created PO ${payload.poNumber} (${totalExpectedQty} units from ${payload.supplier}).`);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `purchase_orders/${id}`);
  }
}

export async function confirmStockReceipt(
  actor: UserProfile,
  payload: {
    idempotencyKey: string;
    receiptType: 'purchase_order' | 'container' | 'manual';
    purchaseOrderId?: string;
    poNumber?: string;
    supplier: string;
    warehouseId: string;
    lines: ReceiptLine[];
    attachments?: AttachmentRecord[];
    notes?: string;
    locations: Location[];
  }
): Promise<string> {
  const receiptId = `rcpt_${payload.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
  const receiptNumber = makeDocCode('RCV');
  const ts = nowUtcIso();

  try {
    let totalDamaged = 0;
    let totalMissing = 0;

    await runTransaction(db, async (tx) => {
      // Idempotency guard: prevent duplicate receipt confirmation
      const existingReceipt = await tx.get(doc(db, 'receipts', receiptId));
      if (existingReceipt.exists() && existingReceipt.data()?.status === 'confirmed') {
        throw new Error('Duplicate receipt blocked: this receipt has already been confirmed.');
      }

      const poRef = payload.purchaseOrderId
        ? doc(db, 'purchase_orders', payload.purchaseOrderId)
        : null;
      const poSnap = poRef ? await tx.get(poRef) : null;

      // Read all involved product docs and target location docs upfront
      const prodSnaps = await Promise.all(
        payload.lines.map((l) => tx.get(doc(db, 'products', l.productId)))
      );
      const locMap = new Map<string, Location>();
      payload.locations.forEach((loc) => {
        if (loc.warehouseId === payload.warehouseId) {
          locMap.set(loc.locationCode, loc);
        }
      });
      const uniqueLocIds = Array.from(
        new Set(
          payload.lines
            .map((l) => locMap.get(l.locationCode)?.id)
            .filter((x): x is string => Boolean(x))
        )
      );
      const locSnaps = await Promise.all(uniqueLocIds.map((lid) => tx.get(doc(db, 'locations', lid))));
      const locOccupancyAccum = new Map<string, number>();
      locSnaps.forEach((s) => {
        if (s.exists()) {
          locOccupancyAccum.set(s.id, Number(s.data().occupiedCapacity || 0));
        }
      });

      // Read existing inventory balances
      const balanceRefs = payload.lines.map((l) => {
        const lid = locMap.get(l.locationCode)?.id || 'unassigned';
        return doc(db, 'inventory_balances', `${l.productId}_${lid}`);
      });
      const balanceSnaps = await Promise.all(balanceRefs.map((ref) => tx.get(ref)));

      // Write confirmed receipt document
      tx.set(
        doc(db, 'receipts', receiptId),
        stripUndefined({
          receiptNumber,
          idempotencyKey: payload.idempotencyKey,
          purchaseOrderId: payload.purchaseOrderId || undefined,
          poNumber: payload.poNumber || undefined,
          receiptType: payload.receiptType,
          supplier: payload.supplier.trim().slice(0, 120),
          warehouseId: payload.warehouseId,
          status: 'confirmed',
          lines: payload.lines,
          attachments: (payload.attachments || []).slice(0, 10),
          notes: payload.notes?.trim().slice(0, 500) || undefined,
          receivedByUid: actor.uid,
          receivedByName: actor.displayName,
          confirmedAt: ts,
          createdAt: ts,
          updatedAt: ts,
        })
      );

      // Update each product, ledger, balance, and location occupancy
      payload.lines.forEach((line, idx) => {
        const pSnap = prodSnaps[idx];
        if (!pSnap.exists()) throw new Error(`Product ${line.internalSku} not found.`);
        const p = pSnap.data() as Product;

        const goodReceived = Math.max(0, Number(line.receivedQty || 0));
        const damagedQty = Math.max(0, Number(line.damagedQty || 0));
        const missingQty = Math.max(0, Number(line.missingQty || 0));
        totalDamaged += damagedQty;
        totalMissing += missingQty;

        const prevSystem = Number(p.systemStock || 0);
        const newSystem = prevSystem + goodReceived;
        const newReserved = Number(p.reservedStock || 0);
        const newAvailable = newSystem - newReserved;
        const newDamaged = Number(p.damagedStock || 0) + damagedQty;
        const poDeduction = payload.purchaseOrderId ? goodReceived + damagedQty : 0;
        const newIncoming = Math.max(0, Number(p.incomingStock || 0) - poDeduction);

        tx.update(doc(db, 'products', line.productId), {
          systemStock: newSystem,
          availableStock: newAvailable,
          damagedStock: newDamaged,
          incomingStock: newIncoming,
          cartonQuantity: calcCartonQty(newSystem, p.unitsPerCarton || 1),
          locationCode: line.locationCode || p.locationCode || '',
          lastMovementDate: ts,
          hasTransactionHistory: true,
          updatedAt: ts,
        });

        // Append-only ledger entry for sellable goods received
        if (goodReceived > 0) {
          const txDocId = makeId('tx');
          tx.set(
            doc(db, 'stock_transactions', txDocId),
            stripUndefined({
              idempotencyKey: `${payload.idempotencyKey}_rcv_${idx}`,
              productId: line.productId,
              internalSku: p.internalSku,
              productName: p.name,
              warehouseId: payload.warehouseId,
              locationCode: line.locationCode || p.locationCode,
              type: 'RECEIPT',
              quantityDelta: goodReceived,
              previousBalance: prevSystem,
              newBalance: newSystem,
              unitLandedCostNzd: p.landedCostNzd,
              referenceType: 'receipt',
              referenceId: receiptNumber,
              reason: payload.poNumber ? `Received against ${payload.poNumber}` : 'Goods received',
              performedByUid: actor.uid,
              performedByName: actor.displayName,
              createdAt: ts,
            })
          );
        }

        // Separate ledger trace for damaged goods on receipt (does not inflate sellable systemStock)
        if (damagedQty > 0) {
          const dmgTxId = makeId('tx');
          tx.set(
            doc(db, 'stock_transactions', dmgTxId),
            stripUndefined({
              idempotencyKey: `${payload.idempotencyKey}_dmg_${idx}`,
              productId: line.productId,
              internalSku: p.internalSku,
              productName: p.name,
              warehouseId: payload.warehouseId,
              locationCode: line.locationCode || p.locationCode,
              type: 'DAMAGE_RECEIPT',
              quantityDelta: 0,
              previousBalance: newSystem,
              newBalance: newSystem,
              unitLandedCostNzd: p.landedCostNzd,
              referenceType: 'receipt',
              referenceId: receiptNumber,
              reason: `${damagedQty} damaged units recorded on receipt`,
              performedByUid: actor.uid,
              performedByName: actor.displayName,
              createdAt: ts,
            })
          );
        }

        // Update per-location inventory balance
        const matchedLoc = locMap.get(line.locationCode);
        const lid = matchedLoc?.id || 'unassigned';
        const balSnap = balanceSnaps[idx];
        const prevLocOnHand = balSnap.exists() ? Number(balSnap.data().onHand || 0) : 0;
        const prevLocReserved = balSnap.exists() ? Number(balSnap.data().reserved || 0) : 0;
        const prevLocDamaged = balSnap.exists() ? Number(balSnap.data().damaged || 0) : 0;
        const nextLocOnHand = prevLocOnHand + goodReceived;
        tx.set(balanceRefs[idx], {
          productId: line.productId,
          internalSku: p.internalSku,
          warehouseId: payload.warehouseId,
          locationId: lid,
          locationCode: line.locationCode || p.locationCode || 'UNASSIGNED',
          onHand: nextLocOnHand,
          reserved: prevLocReserved,
          available: nextLocOnHand - prevLocReserved,
          damaged: prevLocDamaged + damagedQty,
          updatedAt: ts,
        });

        if (matchedLoc) {
          const curOcc = locOccupancyAccum.get(matchedLoc.id) || 0;
          locOccupancyAccum.set(matchedLoc.id, curOcc + goodReceived + damagedQty);
        }
      });

      // Commit location occupancy updates
      locOccupancyAccum.forEach((newOcc, locId) => {
        tx.update(doc(db, 'locations', locId), {
          occupiedCapacity: Math.max(0, newOcc),
          updatedAt: ts,
        });
      });

      // Update linked Purchase Order (supports partial receiving)
      if (poRef && poSnap && poSnap.exists()) {
        const po = poSnap.data() as PurchaseOrder;
        const updatedPoLines = po.lines.map((poLine) => {
          const matched = payload.lines.find((rl) => rl.productId === poLine.productId);
          if (!matched) return poLine;
          return {
            ...poLine,
            receivedQty: (poLine.receivedQty || 0) + (matched.receivedQty || 0) + (matched.damagedQty || 0),
          };
        });
        const totalReceivedQty = updatedPoLines.reduce((s, l) => s + (l.receivedQty || 0), 0);
        const nextStatus: PurchaseOrder['status'] =
          totalReceivedQty >= po.totalExpectedQty ? 'received' : 'partially_received';
        tx.update(poRef, {
          lines: updatedPoLines,
          totalReceivedQty,
          status: nextStatus,
          updatedAt: ts,
        });
      }
    });

    if (totalDamaged > 0) {
      await createNotification({
        type: 'damaged_stock',
        severity: 'high',
        title: `Damaged goods recorded on ${receiptNumber}`,
        message: `${totalDamaged} damaged unit(s) logged during receiving from ${payload.supplier}.`,
        targetModule: 'receiving',
        targetRecordId: receiptId,
        warehouseId: payload.warehouseId,
      });
    }
    if (totalMissing > 0) {
      await createNotification({
        type: 'discrepancy',
        severity: 'medium',
        title: `Short delivery on ${receiptNumber}`,
        message: `${totalMissing} unit(s) reported missing vs expected quantity from ${payload.supplier}.`,
        targetModule: 'receiving',
        targetRecordId: receiptId,
        warehouseId: payload.warehouseId,
      });
    }

    await logAudit(
      actor,
      'CONFIRM_RECEIPT',
      'receiving',
      'receipt',
      receiptId,
      `Confirmed goods receipt ${receiptNumber} (${payload.lines.length} line(s), supplier: ${payload.supplier}).`
    );
    return receiptId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `receipts/${receiptId}`);
  }
}

// ============================================================================
// 4. Stock Dispatch, Reservation & Atomic Deduction
// ============================================================================

export async function createDispatchOrder(
  actor: UserProfile,
  payload: {
    orderNumber: string;
    channel: Dispatch['channel'];
    customerName: string;
    shippingAddress?: string;
    warehouseId: string;
    courier?: string;
    notes?: string;
    lines: DispatchLine[];
    reserveImmediately?: boolean;
  }
): Promise<string> {
  const dispatchId = makeId('disp');
  const idempotencyKey = makeId('idem_disp');
  const ts = nowUtcIso();

  try {
    await runTransaction(db, async (tx) => {
      const prodSnaps = await Promise.all(
        payload.lines.map((l) => tx.get(doc(db, 'products', l.productId)))
      );

      if (payload.reserveImmediately) {
        payload.lines.forEach((line, idx) => {
          const snap = prodSnaps[idx];
          if (!snap.exists()) throw new Error(`Product ${line.internalSku} not found.`);
          const p = snap.data() as Product;
          if (p.availableStock < line.orderedQty) {
            throw new Error(
              `Insufficient available stock for ${p.internalSku}: requested ${line.orderedQty}, available ${p.availableStock}.`
            );
          }
        });
      }

      tx.set(
        doc(db, 'dispatches', dispatchId),
        stripUndefined({
          orderNumber: payload.orderNumber.trim().slice(0, 64),
          idempotencyKey,
          channel: payload.channel,
          customerName: payload.customerName.trim().slice(0, 140),
          shippingAddress: payload.shippingAddress?.trim().slice(0, 300) || undefined,
          warehouseId: payload.warehouseId,
          status: payload.reserveImmediately ? 'reserved' : 'draft',
          lines: payload.lines,
          courier: payload.courier?.trim().slice(0, 80) || undefined,
          notes: payload.notes?.trim().slice(0, 500) || undefined,
          createdByUid: actor.uid,
          createdAt: ts,
          updatedAt: ts,
        })
      );

      if (payload.reserveImmediately) {
        payload.lines.forEach((line, idx) => {
          const p = prodSnaps[idx].data() as Product;
          const nextReserved = (p.reservedStock || 0) + line.orderedQty;
          const nextAvailable = (p.systemStock || 0) - nextReserved;
          tx.update(doc(db, 'products', line.productId), {
            reservedStock: nextReserved,
            availableStock: nextAvailable,
            updatedAt: ts,
          });
          const resId = `res_${dispatchId}_${line.productId}`.slice(0, 120);
          tx.set(doc(db, 'reservations', resId), {
            dispatchId,
            orderNumber: payload.orderNumber.trim().slice(0, 64),
            productId: line.productId,
            internalSku: p.internalSku,
            warehouseId: payload.warehouseId,
            quantity: line.orderedQty,
            status: 'active',
            createdByUid: actor.uid,
            createdAt: ts,
            updatedAt: ts,
          });
        });
      }
    });

    await logAudit(
      actor,
      'CREATE_DISPATCH',
      'dispatch',
      'dispatch',
      dispatchId,
      `Created dispatch order ${payload.orderNumber} for ${payload.customerName} (${payload.reserveImmediately ? 'reserved' : 'draft'}).`
    );
    return dispatchId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `dispatches/${dispatchId}`);
  }
}

export async function reserveDispatchOrder(actor: UserProfile, dispatch: Dispatch): Promise<void> {
  const ts = nowUtcIso();
  try {
    await runTransaction(db, async (tx) => {
      const dRef = doc(db, 'dispatches', dispatch.id);
      const dSnap = await tx.get(dRef);
      if (!dSnap.exists()) throw new Error('Dispatch not found.');
      const cur = dSnap.data() as Dispatch;
      if (cur.status !== 'draft') throw new Error('Only draft dispatches can be reserved.');

      const prodSnaps = await Promise.all(
        cur.lines.map((l) => tx.get(doc(db, 'products', l.productId)))
      );
      cur.lines.forEach((line, idx) => {
        const p = prodSnaps[idx].data() as Product;
        if (p.availableStock < line.orderedQty) {
          throw new Error(
            `Insufficient available stock for ${p.internalSku}: requested ${line.orderedQty}, available ${p.availableStock}.`
          );
        }
      });

      cur.lines.forEach((line, idx) => {
        const p = prodSnaps[idx].data() as Product;
        const nextReserved = (p.reservedStock || 0) + line.orderedQty;
        tx.update(doc(db, 'products', line.productId), {
          reservedStock: nextReserved,
          availableStock: (p.systemStock || 0) - nextReserved,
          updatedAt: ts,
        });
        const resId = `res_${dispatch.id}_${line.productId}`.slice(0, 120);
        tx.set(doc(db, 'reservations', resId), {
          dispatchId: dispatch.id,
          orderNumber: cur.orderNumber,
          productId: line.productId,
          internalSku: p.internalSku,
          warehouseId: cur.warehouseId,
          quantity: line.orderedQty,
          status: 'active',
          createdByUid: actor.uid,
          createdAt: ts,
          updatedAt: ts,
        });
      });

      tx.update(dRef, { status: 'reserved', updatedAt: ts });
    });
    await logAudit(actor, 'RESERVE_DISPATCH', 'dispatch', 'dispatch', dispatch.id, `Reserved inventory for order ${dispatch.orderNumber}.`);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `dispatches/${dispatch.id}`);
  }
}

export async function updateDispatchProgress(
  actor: UserProfile,
  dispatchId: string,
  updates: Partial<Pick<Dispatch, 'status' | 'lines' | 'courier' | 'trackingNumber' | 'packedCartons' | 'notes'>>
): Promise<void> {
  const ts = nowUtcIso();
  try {
    await updateDoc(doc(db, 'dispatches', dispatchId), stripUndefined({ ...updates, updatedAt: ts }));
    await logAudit(actor, 'UPDATE_DISPATCH', 'dispatch', 'dispatch', dispatchId, `Updated dispatch ${dispatchId} (${updates.status || 'progress'}).`);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `dispatches/${dispatchId}`);
  }
}

export async function confirmDispatchShipment(
  actor: UserProfile,
  dispatch: Dispatch,
  details: { courier: string; trackingNumber: string; packedCartons: number; locations: Location[] }
): Promise<void> {
  const ts = nowUtcIso();
  const lowStockAlerts: { sku: string; name: string; avail: number; productId: string }[] = [];

  try {
    await runTransaction(db, async (tx) => {
      const dRef = doc(db, 'dispatches', dispatch.id);
      const dSnap = await tx.get(dRef);
      if (!dSnap.exists()) throw new Error('Dispatch not found.');
      const cur = dSnap.data() as Dispatch;
      if (cur.status === 'dispatched') {
        throw new Error('Duplicate dispatch blocked: order is already dispatched.');
      }
      if (cur.status === 'cancelled') {
        throw new Error('Cannot dispatch a cancelled order.');
      }

      const wasReserved = cur.status !== 'draft';
      const prodSnaps = await Promise.all(
        cur.lines.map((l) => tx.get(doc(db, 'products', l.productId)))
      );
      const resSnaps = await Promise.all(
        cur.lines.map((l) => tx.get(doc(db, 'reservations', `res_${dispatch.id}_${l.productId}`.slice(0, 120))))
      );

      // Location snaps for capacity deduction
      const locByCode = new Map<string, Location>();
      details.locations.forEach((loc) => {
        if (loc.warehouseId === cur.warehouseId) locByCode.set(loc.locationCode, loc);
      });
      const uniqueLocIds = Array.from(
        new Set(
          cur.lines.map((l) => locByCode.get(l.locationCode)?.id).filter((x): x is string => Boolean(x))
        )
      );
      const locSnaps = await Promise.all(uniqueLocIds.map((lid) => tx.get(doc(db, 'locations', lid))));
      const locOcc = new Map<string, number>();
      locSnaps.forEach((s) => {
        if (s.exists()) locOcc.set(s.id, Number(s.data().occupiedCapacity || 0));
      });

      // Validate no unauthorized negative stock before mutating
      cur.lines.forEach((line, idx) => {
        const pSnap = prodSnaps[idx];
        if (!pSnap.exists()) throw new Error(`Product ${line.internalSku} missing.`);
        const p = pSnap.data() as Product;
        const deductQty = line.pickedQty > 0 ? line.pickedQty : line.orderedQty;
        if (p.systemStock - deductQty < 0) {
          throw new Error(
            `Blocked negative stock for ${p.internalSku}: on-hand ${p.systemStock}, dispatch qty ${deductQty}.`
          );
        }
      });

      // Apply deductions atomically
      cur.lines.forEach((line, idx) => {
        const p = prodSnaps[idx].data() as Product;
        const deductQty = line.pickedQty > 0 ? line.pickedQty : line.orderedQty;
        const prevSystem = Number(p.systemStock || 0);
        const newSystem = prevSystem - deductQty;
        const releaseQty = wasReserved ? line.orderedQty : 0;
        const newReserved = Math.max(0, Number(p.reservedStock || 0) - releaseQty);
        const newAvailable = newSystem - newReserved;

        tx.update(doc(db, 'products', line.productId), {
          systemStock: newSystem,
          reservedStock: newReserved,
          availableStock: newAvailable,
          cartonQuantity: calcCartonQty(newSystem, p.unitsPerCarton || 1),
          lastMovementDate: ts,
          hasTransactionHistory: true,
          updatedAt: ts,
        });

        if (newAvailable <= p.reorderLevel) {
          lowStockAlerts.push({
            sku: p.internalSku,
            name: p.name,
            avail: newAvailable,
            productId: line.productId,
          });
        }

        // Fulfill reservation if it exists
        const rSnap = resSnaps[idx];
        if (rSnap.exists() && rSnap.data().status === 'active') {
          tx.update(rSnap.ref, { status: 'fulfilled', updatedAt: ts });
        }

        // Append-only ledger entry
        const txId = makeId('tx');
        tx.set(
          doc(db, 'stock_transactions', txId),
          stripUndefined({
            idempotencyKey: `${cur.idempotencyKey}_disp_${idx}`,
            productId: line.productId,
            internalSku: p.internalSku,
            productName: p.name,
            warehouseId: cur.warehouseId,
            locationCode: line.locationCode || p.locationCode,
            type: 'DISPATCH',
            quantityDelta: -deductQty,
            previousBalance: prevSystem,
            newBalance: newSystem,
            unitLandedCostNzd: p.landedCostNzd,
            referenceType: 'dispatch',
            referenceId: cur.orderNumber,
            reason: `Dispatched via ${details.courier} (${details.trackingNumber})`,
            performedByUid: actor.uid,
            performedByName: actor.displayName,
            createdAt: ts,
          })
        );

        const matchedLoc = locByCode.get(line.locationCode);
        if (matchedLoc) {
          locOcc.set(matchedLoc.id, Math.max(0, (locOcc.get(matchedLoc.id) || 0) - deductQty));
        }
      });

      locOcc.forEach((occ, lid) => {
        tx.update(doc(db, 'locations', lid), { occupiedCapacity: occ, updatedAt: ts });
      });

      tx.update(dRef, {
        status: 'dispatched',
        courier: details.courier.trim().slice(0, 80),
        trackingNumber: details.trackingNumber.trim().slice(0, 100),
        packedCartons: Math.max(1, details.packedCartons),
        dispatchedByUid: actor.uid,
        dispatchedAt: ts,
        updatedAt: ts,
      });
    });

    // Fire low-stock / out-of-stock notifications
    for (const alert of lowStockAlerts) {
      await createNotification({
        type: alert.avail < 0 ? 'negative_stock' : 'low_stock',
        severity: alert.avail <= 0 ? 'critical' : 'high',
        title: alert.avail <= 0 ? `Out of stock: ${alert.sku}` : `Low stock alert: ${alert.sku}`,
        message: `${alert.name} now has ${alert.avail} available unit(s) after dispatch ${dispatch.orderNumber}.`,
        targetModule: 'products',
        targetRecordId: alert.productId,
        targetFilter: alert.avail <= 0 ? 'out_of_stock' : 'low_stock',
        warehouseId: dispatch.warehouseId,
      });
    }

    await logAudit(
      actor,
      'CONFIRM_DISPATCH',
      'dispatch',
      'dispatch',
      dispatch.id,
      `Dispatched ${dispatch.orderNumber} via ${details.courier} (Tracking: ${details.trackingNumber}).`
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `dispatches/${dispatch.id}`);
  }
}

export async function cancelDispatchOrder(actor: UserProfile, dispatch: Dispatch): Promise<void> {
  const ts = nowUtcIso();
  try {
    await runTransaction(db, async (tx) => {
      const dRef = doc(db, 'dispatches', dispatch.id);
      const dSnap = await tx.get(dRef);
      if (!dSnap.exists()) throw new Error('Dispatch not found.');
      const cur = dSnap.data() as Dispatch;
      if (cur.status === 'dispatched' || cur.status === 'cancelled') {
        throw new Error('Cannot cancel a completed or already cancelled dispatch.');
      }

      if (cur.status !== 'draft') {
        const prodSnaps = await Promise.all(
          cur.lines.map((l) => tx.get(doc(db, 'products', l.productId)))
        );
        const resSnaps = await Promise.all(
          cur.lines.map((l) => tx.get(doc(db, 'reservations', `res_${dispatch.id}_${l.productId}`.slice(0, 120))))
        );
        cur.lines.forEach((line, idx) => {
          if (!prodSnaps[idx].exists()) return;
          const p = prodSnaps[idx].data() as Product;
          const nextReserved = Math.max(0, (p.reservedStock || 0) - line.orderedQty);
          tx.update(doc(db, 'products', line.productId), {
            reservedStock: nextReserved,
            availableStock: (p.systemStock || 0) - nextReserved,
            updatedAt: ts,
          });
          if (resSnaps[idx].exists() && resSnaps[idx].data().status === 'active') {
            tx.update(resSnaps[idx].ref, { status: 'released', updatedAt: ts });
          }
        });
      }

      tx.update(dRef, { status: 'cancelled', updatedAt: ts });
    });
    await logAudit(actor, 'CANCEL_DISPATCH', 'dispatch', 'dispatch', dispatch.id, `Cancelled dispatch order ${dispatch.orderNumber} and released reservations.`);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `dispatches/${dispatch.id}`);
  }
}

// ============================================================================
// 5. Stocktake & Cycle Count (Manager Approval Gate)
// ============================================================================

export async function createStocktakeSession(
  actor: UserProfile,
  payload: {
    mode: 'full_stocktake' | 'cycle_count';
    warehouseId: string;
    scopeLabel: string;
    blindCount: boolean;
    products: Product[];
  }
): Promise<string> {
  if (payload.products.length === 0) {
    throw new Error('Select at least one product for the stocktake session.');
  }
  const stId = makeId('st');
  const refNum = makeDocCode(payload.mode === 'full_stocktake' ? 'ST' : 'CC');
  const ts = nowUtcIso();

  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'stocktakes', stId),
      stripUndefined({
        referenceNumber: refNum,
        mode: payload.mode,
        warehouseId: payload.warehouseId,
        scopeLabel: payload.scopeLabel.slice(0, 180),
        blindCount: payload.blindCount,
        status: 'in_progress',
        totalSkus: payload.products.length,
        countedSkus: 0,
        totalSystemQty: payload.products.reduce((s, p) => s + p.systemStock, 0),
        totalPhysicalQty: 0,
        totalVariance: 0,
        absoluteVariance: 0,
        createdByUid: actor.uid,
        createdByName: actor.displayName,
        createdAt: ts,
        updatedAt: ts,
      })
    );

    payload.products.forEach((p) => {
      const lineId = makeId('stl');
      batch.set(
        doc(db, 'stocktake_lines', lineId),
        stripUndefined({
          stocktakeId: stId,
          productId: p.id,
          internalSku: p.internalSku,
          barcode: p.barcode,
          productName: p.name,
          locationCode: p.locationCode || '',
          systemQtySnapshot: p.systemStock,
          counted: false,
          recountRequested: false,
          updatedAt: ts,
        })
      );
    });

    await batch.commit();
    await logAudit(actor, 'CREATE_STOCKTAKE', 'stocktake', 'stocktake', stId, `Started ${payload.mode === 'full_stocktake' ? 'Full Stocktake' : 'Cycle Count'} ${refNum} (${payload.products.length} SKUs).`);
    return stId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `stocktakes/${stId}`);
  }
}

export async function saveStocktakeLineCount(
  actor: UserProfile,
  line: StocktakeLine,
  physicalQty: number,
  notes?: string,
  recountRequested?: boolean
): Promise<void> {
  const ts = nowUtcIso();
  const variance = physicalQty - line.systemQtySnapshot;
  try {
    await updateDoc(
      doc(db, 'stocktake_lines', line.id),
      stripUndefined({
        physicalQty,
        variance,
        counted: true,
        recountRequested: recountRequested ?? false,
        countedByUid: actor.uid,
        notes: notes?.trim().slice(0, 300) || undefined,
        updatedAt: ts,
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stocktake_lines/${line.id}`);
  }
}

export async function submitStocktakeForApproval(
  actor: UserProfile,
  stocktake: Stocktake,
  lines: StocktakeLine[]
): Promise<void> {
  const ts = nowUtcIso();
  const countedLines = lines.filter((l) => l.counted && typeof l.physicalQty === 'number');
  if (countedLines.length === 0) {
    throw new Error('Count at least one SKU before submitting for manager approval.');
  }

  const totalSystemQty = countedLines.reduce((s, l) => s + l.systemQtySnapshot, 0);
  const totalPhysicalQty = countedLines.reduce((s, l) => s + (l.physicalQty || 0), 0);
  const totalVariance = totalPhysicalQty - totalSystemQty;
  const absoluteVariance = countedLines.reduce(
    (s, l) => s + Math.abs((l.physicalQty || 0) - l.systemQtySnapshot),
    0
  );
  const accuracyPercent =
    totalSystemQty > 0
      ? Math.max(0, Number(((1 - absoluteVariance / totalSystemQty) * 100).toFixed(2)))
      : absoluteVariance === 0
      ? 100
      : 0;

  try {
    await updateDoc(doc(db, 'stocktakes', stocktake.id), {
      status: 'pending_approval',
      countedSkus: countedLines.length,
      totalSystemQty,
      totalPhysicalQty,
      totalVariance,
      absoluteVariance,
      accuracyPercent,
      updatedAt: ts,
    });

    if (absoluteVariance > 0) {
      await createNotification({
        type: 'discrepancy',
        severity: 'high',
        title: `Stocktake ${stocktake.referenceNumber} awaiting approval`,
        message: `Net variance ${totalVariance >= 0 ? '+' : ''}${totalVariance} units (abs ${absoluteVariance}) across ${countedLines.length} counted SKUs. Accuracy: ${accuracyPercent}%.`,
        targetModule: 'stocktake',
        targetRecordId: stocktake.id,
        warehouseId: stocktake.warehouseId,
      });
    }

    await logAudit(actor, 'SUBMIT_STOCKTAKE', 'stocktake', 'stocktake', stocktake.id, `Submitted ${stocktake.referenceNumber} for manager approval (Accuracy: ${accuracyPercent}%).`);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stocktakes/${stocktake.id}`);
  }
}

export async function decideStocktakeApproval(
  actor: UserProfile,
  stocktake: Stocktake,
  lines: StocktakeLine[],
  decision: 'approved' | 'rejected'
): Promise<void> {
  const ts = nowUtcIso();
  try {
    await runTransaction(db, async (tx) => {
      const stRef = doc(db, 'stocktakes', stocktake.id);
      const stSnap = await tx.get(stRef);
      if (!stSnap.exists()) throw new Error('Stocktake not found.');
      const curSt = stSnap.data() as Stocktake;
      if (curSt.status === 'approved' || curSt.status === 'rejected') {
        throw new Error('Stocktake decision has already been finalized.');
      }

      const countedLines = lines.filter((l) => l.counted && typeof l.physicalQty === 'number');
      const prodSnaps =
        decision === 'approved'
          ? await Promise.all(countedLines.map((l) => tx.get(doc(db, 'products', l.productId))))
          : [];

      const totalSystemQty = countedLines.reduce((s, l) => s + l.systemQtySnapshot, 0);
      const totalPhysicalQty = countedLines.reduce((s, l) => s + (l.physicalQty || 0), 0);
      const totalVariance = totalPhysicalQty - totalSystemQty;
      const absoluteVariance = countedLines.reduce(
        (s, l) => s + Math.abs((l.physicalQty || 0) - l.systemQtySnapshot),
        0
      );
      const accuracyPercent =
        totalSystemQty > 0
          ? Math.max(0, Number(((1 - absoluteVariance / totalSystemQty) * 100).toFixed(2)))
          : absoluteVariance === 0
          ? 100
          : 0;

      if (decision === 'approved') {
        countedLines.forEach((line, idx) => {
          const pSnap = prodSnaps[idx];
          if (!pSnap.exists()) return;
          const p = pSnap.data() as Product;
          const verifiedPhysical = Number(line.physicalQty || 0);
          const delta = verifiedPhysical - Number(p.systemStock || 0);
          const newSystem = Number(p.systemStock || 0) + delta;
          const newAvailable = newSystem - Number(p.reservedStock || 0);

          tx.update(doc(db, 'products', line.productId), {
            systemStock: newSystem,
            latestPhysicalStock: verifiedPhysical,
            availableStock: newAvailable,
            cartonQuantity: calcCartonQty(newSystem, p.unitsPerCarton || 1),
            lastStocktakeDate: ts,
            lastMovementDate: delta !== 0 ? ts : p.lastMovementDate || ts,
            hasTransactionHistory: delta !== 0 ? true : p.hasTransactionHistory,
            updatedAt: ts,
          });

          if (delta !== 0) {
            const txId = makeId('tx');
            tx.set(
              doc(db, 'stock_transactions', txId),
              stripUndefined({
                idempotencyKey: `st_${stocktake.id}_${line.productId}`,
                productId: line.productId,
                internalSku: p.internalSku,
                productName: p.name,
                warehouseId: stocktake.warehouseId,
                locationCode: line.locationCode || p.locationCode,
                type: 'STOCKTAKE_ADJUSTMENT',
                quantityDelta: delta,
                previousBalance: Number(p.systemStock || 0),
                newBalance: newSystem,
                unitLandedCostNzd: p.landedCostNzd,
                referenceType: 'stocktake',
                referenceId: stocktake.referenceNumber,
                reason: `Approved stocktake variance (${verifiedPhysical} verified vs ${p.systemStock} system)`,
                performedByUid: actor.uid,
                performedByName: actor.displayName,
                createdAt: ts,
              })
            );
          }
        });
      }

      tx.update(stRef, {
        status: decision,
        countedSkus: countedLines.length,
        totalSystemQty,
        totalPhysicalQty,
        totalVariance,
        absoluteVariance,
        accuracyPercent,
        approvedByUid: actor.uid,
        approvedByName: actor.displayName,
        approvedAt: ts,
        updatedAt: ts,
      });
    });

    await logAudit(
      actor,
      decision === 'approved' ? 'APPROVE_STOCKTAKE' : 'REJECT_STOCKTAKE',
      'stocktake',
      'stocktake',
      stocktake.id,
      `${decision === 'approved' ? 'Approved' : 'Rejected'} stocktake ${stocktake.referenceNumber}.`
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stocktakes/${stocktake.id}`);
  }
}

// ============================================================================
// 6. Stock Adjustments, Customer Returns & Ledger Reversals
// ============================================================================

export async function requestStockAdjustment(
  actor: UserProfile,
  payload: {
    product: Product;
    reasonCode: AdjustmentReasonCode;
    reasonDetail: string;
    adjustmentQty: number;
    evidenceUrl?: string;
    evidenceNote?: string;
  }
): Promise<string> {
  if (payload.adjustmentQty === 0) {
    throw new Error('Adjustment quantity cannot be zero.');
  }
  const id = makeId('adj');
  const adjNum = makeDocCode('ADJ');
  const ts = nowUtcIso();
  const prev = payload.product.systemStock;
  const next = prev + payload.adjustmentQty;

  try {
    await setDoc(
      doc(db, 'adjustments', id),
      stripUndefined({
        adjustmentNumber: adjNum,
        idempotencyKey: makeId('idem_adj'),
        productId: payload.product.id,
        internalSku: payload.product.internalSku,
        productName: payload.product.name,
        warehouseId: payload.product.warehouseId,
        locationCode: payload.product.locationCode || undefined,
        reasonCode: payload.reasonCode,
        reasonDetail: payload.reasonDetail.trim().slice(0, 500),
        previousBalance: prev,
        adjustmentQty: payload.adjustmentQty,
        newBalance: next,
        evidenceUrl: payload.evidenceUrl || undefined,
        evidenceNote: payload.evidenceNote?.trim().slice(0, 300) || undefined,
        status: 'pending',
        requestedByUid: actor.uid,
        requestedByName: actor.displayName,
        createdAt: ts,
        updatedAt: ts,
      })
    );

    await createNotification({
      type: 'pending_adjustment',
      severity: 'high',
      title: `Adjustment ${adjNum} requires approval`,
      message: `${payload.product.internalSku}: ${payload.adjustmentQty > 0 ? '+' : ''}${payload.adjustmentQty} (${payload.reasonCode.replace(/_/g, ' ')}) requested by ${actor.displayName}.`,
      targetModule: 'adjustments',
      targetRecordId: id,
      warehouseId: payload.product.warehouseId,
    });

    await logAudit(actor, 'REQUEST_ADJUSTMENT', 'adjustments', 'adjustment', id, `Requested stock adjustment ${adjNum} on ${payload.product.internalSku} (${payload.adjustmentQty}).`);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `adjustments/${id}`);
  }
}

export async function decideStockAdjustment(
  actor: UserProfile,
  adj: Adjustment,
  decision: 'approved' | 'rejected'
): Promise<void> {
  const ts = nowUtcIso();
  try {
    let createdNegative = false;
    await runTransaction(db, async (tx) => {
      const aRef = doc(db, 'adjustments', adj.id);
      const aSnap = await tx.get(aRef);
      if (!aSnap.exists()) throw new Error('Adjustment not found.');
      const cur = aSnap.data() as Adjustment;
      if (cur.status !== 'pending') {
        throw new Error('Adjustment has already been processed.');
      }

      const pRef = doc(db, 'products', cur.productId);
      const pSnap = await tx.get(pRef);
      if (!pSnap.exists()) throw new Error('Target product not found.');
      const p = pSnap.data() as Product;

      const livePrev = Number(p.systemStock || 0);
      const liveNext = decision === 'approved' ? livePrev + cur.adjustmentQty : livePrev;

      if (decision === 'approved') {
        const nextDamaged =
          cur.reasonCode === 'damage' && cur.adjustmentQty < 0
            ? Number(p.damagedStock || 0) + Math.abs(cur.adjustmentQty)
            : Number(p.damagedStock || 0);
        const nextAvailable = liveNext - Number(p.reservedStock || 0);
        if (liveNext < 0 || nextAvailable < 0) createdNegative = true;

        tx.update(pRef, {
          systemStock: liveNext,
          availableStock: nextAvailable,
          damagedStock: nextDamaged,
          cartonQuantity: calcCartonQty(liveNext, p.unitsPerCarton || 1),
          lastMovementDate: ts,
          hasTransactionHistory: true,
          updatedAt: ts,
        });

        const txId = makeId('tx');
        tx.set(
          doc(db, 'stock_transactions', txId),
          stripUndefined({
            idempotencyKey: `adj_${adj.id}`,
            productId: cur.productId,
            internalSku: p.internalSku,
            productName: p.name,
            warehouseId: cur.warehouseId,
            locationCode: cur.locationCode || p.locationCode,
            type: 'ADJUSTMENT',
            quantityDelta: cur.adjustmentQty,
            previousBalance: livePrev,
            newBalance: liveNext,
            unitLandedCostNzd: p.landedCostNzd,
            referenceType: 'adjustment',
            referenceId: cur.adjustmentNumber,
            reason: `${cur.reasonCode}: ${cur.reasonDetail}`.slice(0, 300),
            performedByUid: actor.uid,
            performedByName: actor.displayName,
            createdAt: ts,
          })
        );
      }

      tx.update(aRef, {
        status: decision,
        previousBalance: livePrev,
        newBalance: liveNext,
        approvedByUid: actor.uid,
        approvedByName: actor.displayName,
        approvedAt: ts,
        updatedAt: ts,
      });
    });

    if (createdNegative) {
      await createNotification({
        type: 'negative_stock',
        severity: 'critical',
        title: `Negative stock detected: ${adj.internalSku}`,
        message: `Adjustment ${adj.adjustmentNumber} resulted in negative stock balance. Immediate review required.`,
        targetModule: 'products',
        targetRecordId: adj.productId,
        targetFilter: 'negative',
        warehouseId: adj.warehouseId,
      });
    }

    await logAudit(
      actor,
      decision === 'approved' ? 'APPROVE_ADJUSTMENT' : 'REJECT_ADJUSTMENT',
      'adjustments',
      'adjustment',
      adj.id,
      `${decision === 'approved' ? 'Approved' : 'Rejected'} adjustment ${adj.adjustmentNumber} (${adj.internalSku}).`
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `adjustments/${adj.id}`);
  }
}

export async function reverseStockTransaction(
  actor: UserProfile,
  origTx: StockTransaction,
  reason: string
): Promise<void> {
  if (origTx.quantityDelta === 0) {
    throw new Error('Cannot reverse a zero-quantity transaction.');
  }
  const ts = nowUtcIso();
  const revId = `rev_${origTx.id}`.slice(0, 120);

  try {
    await runTransaction(db, async (tx) => {
      const existingRev = await tx.get(doc(db, 'stock_transactions', revId));
      if (existingRev.exists()) {
        throw new Error('This ledger transaction has already been reversed.');
      }

      const pRef = doc(db, 'products', origTx.productId);
      const pSnap = await tx.get(pRef);
      if (!pSnap.exists()) throw new Error('Product not found.');
      const p = pSnap.data() as Product;

      const delta = -origTx.quantityDelta;
      const prev = Number(p.systemStock || 0);
      const next = prev + delta;

      tx.update(pRef, {
        systemStock: next,
        availableStock: next - Number(p.reservedStock || 0),
        cartonQuantity: calcCartonQty(next, p.unitsPerCarton || 1),
        lastMovementDate: ts,
        hasTransactionHistory: true,
        updatedAt: ts,
      });

      tx.set(
        doc(db, 'stock_transactions', revId),
        stripUndefined({
          idempotencyKey: `reversal_${origTx.id}`,
          productId: origTx.productId,
          internalSku: p.internalSku,
          productName: p.name,
          warehouseId: origTx.warehouseId,
          locationCode: origTx.locationCode || p.locationCode,
          type: 'REVERSAL',
          quantityDelta: delta,
          previousBalance: prev,
          newBalance: next,
          unitLandedCostNzd: p.landedCostNzd,
          referenceType: 'ledger_reversal',
          referenceId: origTx.referenceId,
          reason: `Reversal of ${origTx.type} (${origTx.id}): ${reason}`.slice(0, 300),
          performedByUid: actor.uid,
          performedByName: actor.displayName,
          createdAt: ts,
        })
      );
    });

    await logAudit(actor, 'REVERSE_TRANSACTION', 'adjustments', 'stock_transaction', revId, `Posted reversal for transaction ${origTx.id} (${origTx.internalSku}).`);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `stock_transactions/${revId}`);
  }
}

export async function requestCustomerReturn(
  actor: UserProfile,
  payload: {
    orderNumber?: string;
    customerName: string;
    product: Product;
    quantity: number;
    condition: 'sellable' | 'damaged';
    reason: string;
  }
): Promise<string> {
  const id = makeId('ret');
  const retNum = makeDocCode('RET');
  const ts = nowUtcIso();
  try {
    await setDoc(
      doc(db, 'returns', id),
      stripUndefined({
        returnNumber: retNum,
        idempotencyKey: makeId('idem_ret'),
        orderNumber: payload.orderNumber?.trim().slice(0, 64) || undefined,
        customerName: payload.customerName.trim().slice(0, 140),
        productId: payload.product.id,
        internalSku: payload.product.internalSku,
        productName: payload.product.name,
        warehouseId: payload.product.warehouseId,
        quantity: Math.max(1, payload.quantity),
        condition: payload.condition,
        reason: payload.reason.trim().slice(0, 400),
        status: 'pending',
        requestedByUid: actor.uid,
        createdAt: ts,
        updatedAt: ts,
      })
    );
    await logAudit(actor, 'REQUEST_RETURN', 'adjustments', 'return', id, `Logged customer return ${retNum} (${payload.quantity}x ${payload.product.internalSku}).`);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `returns/${id}`);
  }
}

export async function decideCustomerReturn(
  actor: UserProfile,
  ret: CustomerReturn,
  decision: 'approved' | 'rejected'
): Promise<void> {
  const ts = nowUtcIso();
  try {
    await runTransaction(db, async (tx) => {
      const rRef = doc(db, 'returns', ret.id);
      const rSnap = await tx.get(rRef);
      if (!rSnap.exists()) throw new Error('Return record not found.');
      const cur = rSnap.data() as CustomerReturn;
      if (cur.status !== 'pending') throw new Error('Return already processed.');

      if (decision === 'approved') {
        const pRef = doc(db, 'products', cur.productId);
        const pSnap = await tx.get(pRef);
        if (!pSnap.exists()) throw new Error('Product not found.');
        const p = pSnap.data() as Product;
        const prev = Number(p.systemStock || 0);
        const sellableDelta = cur.condition === 'sellable' ? cur.quantity : 0;
        const nextSystem = prev + sellableDelta;
        const nextDamaged = Number(p.damagedStock || 0) + (cur.condition === 'damaged' ? cur.quantity : 0);

        tx.update(pRef, {
          systemStock: nextSystem,
          availableStock: nextSystem - Number(p.reservedStock || 0),
          damagedStock: nextDamaged,
          cartonQuantity: calcCartonQty(nextSystem, p.unitsPerCarton || 1),
          lastMovementDate: ts,
          hasTransactionHistory: true,
          updatedAt: ts,
        });

        const txId = makeId('tx');
        tx.set(
          doc(db, 'stock_transactions', txId),
          stripUndefined({
            idempotencyKey: `ret_${ret.id}`,
            productId: cur.productId,
            internalSku: p.internalSku,
            productName: p.name,
            warehouseId: cur.warehouseId,
            locationCode: p.locationCode,
            type: 'RETURN_APPROVED',
            quantityDelta: sellableDelta,
            previousBalance: prev,
            newBalance: nextSystem,
            unitLandedCostNzd: p.landedCostNzd,
            referenceType: 'customer_return',
            referenceId: cur.returnNumber,
            reason: `Approved ${cur.condition} customer return from ${cur.customerName}: ${cur.reason}`.slice(0, 300),
            performedByUid: actor.uid,
            performedByName: actor.displayName,
            createdAt: ts,
          })
        );
      }

      tx.update(rRef, {
        status: decision,
        approvedByUid: actor.uid,
        updatedAt: ts,
      });
    });

    await logAudit(actor, decision === 'approved' ? 'APPROVE_RETURN' : 'REJECT_RETURN', 'adjustments', 'return', ret.id, `${decision === 'approved' ? 'Approved' : 'Rejected'} customer return ${ret.returnNumber}.`);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `returns/${ret.id}`);
  }
}

// ============================================================================
// 7. Warehouses, Locations & Zero-Net-Change Transfers
// ============================================================================

export async function createWarehouse(
  actor: UserProfile,
  input: Omit<Warehouse, 'id' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = makeId('wh');
  const ts = nowUtcIso();
  try {
    await setDoc(
      doc(db, 'warehouses', id),
      stripUndefined({
        code: input.code.trim().toUpperCase().slice(0, 32),
        name: input.name.trim().slice(0, 120),
        address: input.address?.trim().slice(0, 300) || undefined,
        city: input.city.trim().slice(0, 80),
        country: input.country.trim().slice(0, 80),
        timezone: input.timezone || 'Pacific/Auckland',
        managerName: input.managerName?.trim().slice(0, 120) || undefined,
        status: input.status || 'active',
        createdAt: ts,
        updatedAt: ts,
      })
    );
    await logAudit(actor, 'CREATE_WAREHOUSE', 'warehouses', 'warehouse', id, `Created warehouse ${input.code} (${input.name}).`);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `warehouses/${id}`);
  }
}

export async function createLocation(
  actor: UserProfile,
  input: {
    warehouseId: string;
    warehouseCode: string;
    zone: string;
    aisle: string;
    rack: string;
    shelf: string;
    bin: string;
    totalCapacity: number;
  }
): Promise<string> {
  const id = makeId('loc');
  const ts = nowUtcIso();
  const whShort = input.warehouseCode.replace(/^WH-/, '').replace(/[^A-Z0-9]/gi, '').slice(0, 6).toUpperCase();
  const locationCode = `${whShort}-${input.zone.toUpperCase()}-${input.aisle.toUpperCase()}-${input.rack.toUpperCase()}-${input.shelf.toUpperCase()}-${input.bin.toUpperCase()}`;

  try {
    await setDoc(doc(db, 'locations', id), {
      warehouseId: input.warehouseId,
      locationCode,
      barcode: `LOC-${locationCode}`,
      zone: input.zone.trim().toUpperCase().slice(0, 32),
      aisle: input.aisle.trim().toUpperCase().slice(0, 32),
      rack: input.rack.trim().toUpperCase().slice(0, 32),
      shelf: input.shelf.trim().toUpperCase().slice(0, 32),
      bin: input.bin.trim().toUpperCase().slice(0, 32),
      totalCapacity: Math.max(1, Number(input.totalCapacity)),
      occupiedCapacity: 0,
      status: 'active',
      createdAt: ts,
      updatedAt: ts,
    });
    await logAudit(actor, 'CREATE_LOCATION', 'warehouses', 'location', id, `Created location ${locationCode} (capacity ${input.totalCapacity}).`);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `locations/${id}`);
  }
}

export async function executeLocationTransfer(
  actor: UserProfile,
  payload: {
    product: Product;
    fromLocation: Location;
    toLocation: Location;
    quantity: number;
    notes?: string;
  }
): Promise<string> {
  if (payload.fromLocation.id === payload.toLocation.id) {
    throw new Error('Source and destination locations must be different.');
  }
  if (payload.quantity <= 0) {
    throw new Error('Transfer quantity must be greater than zero.');
  }
  if (payload.quantity > payload.product.availableStock) {
    throw new Error(
      `Transfer quantity (${payload.quantity}) exceeds available stock (${payload.product.availableStock}) for ${payload.product.internalSku}.`
    );
  }

  const transferId = makeId('trf');
  const trfNum = makeDocCode('TRF');
  const idempotencyKey = makeId('idem_trf');
  const ts = nowUtcIso();

  try {
    await runTransaction(db, async (tx) => {
      const fromRef = doc(db, 'locations', payload.fromLocation.id);
      const toRef = doc(db, 'locations', payload.toLocation.id);
      const prodRef = doc(db, 'products', payload.product.id);
      const fromBalRef = doc(db, 'inventory_balances', `${payload.product.id}_${payload.fromLocation.id}`);
      const toBalRef = doc(db, 'inventory_balances', `${payload.product.id}_${payload.toLocation.id}`);

      const [fromSnap, toSnap, prodSnap, fromBalSnap, toBalSnap] = await Promise.all([
        tx.get(fromRef),
        tx.get(toRef),
        tx.get(prodRef),
        tx.get(fromBalRef),
        tx.get(toBalRef),
      ]);

      if (!fromSnap.exists() || !toSnap.exists() || !prodSnap.exists()) {
        throw new Error('Transfer source, destination, or product not found.');
      }

      const p = prodSnap.data() as Product;
      const fromOcc = Number(fromSnap.data().occupiedCapacity || 0);
      const toOcc = Number(toSnap.data().occupiedCapacity || 0);

      // Update location capacities (zero net change to total company inventory)
      tx.update(fromRef, { occupiedCapacity: Math.max(0, fromOcc - payload.quantity), updatedAt: ts });
      tx.update(toRef, { occupiedCapacity: toOcc + payload.quantity, updatedAt: ts });

      // Update product primary location if full stock moved or warehouse changed
      tx.update(prodRef, {
        locationCode: payload.toLocation.locationCode,
        warehouseId: payload.toLocation.warehouseId,
        lastMovementDate: ts,
        hasTransactionHistory: true,
        updatedAt: ts,
      });

      // Update inventory balances per location
      const curFromOnHand = fromBalSnap.exists() ? Number(fromBalSnap.data().onHand || 0) : p.systemStock;
      const nextFromOnHand = Math.max(0, curFromOnHand - payload.quantity);
      tx.set(fromBalRef, {
        productId: payload.product.id,
        internalSku: p.internalSku,
        warehouseId: payload.fromLocation.warehouseId,
        locationId: payload.fromLocation.id,
        locationCode: payload.fromLocation.locationCode,
        onHand: nextFromOnHand,
        reserved: 0,
        available: nextFromOnHand,
        damaged: 0,
        updatedAt: ts,
      });

      const curToOnHand = toBalSnap.exists() ? Number(toBalSnap.data().onHand || 0) : 0;
      const nextToOnHand = curToOnHand + payload.quantity;
      tx.set(toBalRef, {
        productId: payload.product.id,
        internalSku: p.internalSku,
        warehouseId: payload.toLocation.warehouseId,
        locationId: payload.toLocation.id,
        locationCode: payload.toLocation.locationCode,
        onHand: nextToOnHand,
        reserved: 0,
        available: nextToOnHand,
        damaged: 0,
        updatedAt: ts,
      });

      // Record paired TRANSFER_OUT and TRANSFER_IN ledger entries (net company delta = 0)
      tx.set(
        doc(db, 'stock_transactions', makeId('tx')),
        stripUndefined({
          idempotencyKey: `${idempotencyKey}_out`,
          productId: payload.product.id,
          internalSku: p.internalSku,
          productName: p.name,
          warehouseId: payload.fromLocation.warehouseId,
          locationCode: payload.fromLocation.locationCode,
          type: 'TRANSFER_OUT',
          quantityDelta: -payload.quantity,
          previousBalance: p.systemStock,
          newBalance: p.systemStock - payload.quantity,
          unitLandedCostNzd: p.landedCostNzd,
          referenceType: 'transfer',
          referenceId: trfNum,
          reason: `Transferred out to ${payload.toLocation.locationCode}`,
          performedByUid: actor.uid,
          performedByName: actor.displayName,
          createdAt: ts,
        })
      );

      tx.set(
        doc(db, 'stock_transactions', makeId('tx')),
        stripUndefined({
          idempotencyKey: `${idempotencyKey}_in`,
          productId: payload.product.id,
          internalSku: p.internalSku,
          productName: p.name,
          warehouseId: payload.toLocation.warehouseId,
          locationCode: payload.toLocation.locationCode,
          type: 'TRANSFER_IN',
          quantityDelta: payload.quantity,
          previousBalance: p.systemStock - payload.quantity,
          newBalance: p.systemStock,
          unitLandedCostNzd: p.landedCostNzd,
          referenceType: 'transfer',
          referenceId: trfNum,
          reason: `Transferred in from ${payload.fromLocation.locationCode}`,
          performedByUid: actor.uid,
          performedByName: actor.displayName,
          createdAt: ts,
        })
      );

      tx.set(
        doc(db, 'transfers', transferId),
        stripUndefined({
          transferNumber: trfNum,
          idempotencyKey,
          productId: payload.product.id,
          internalSku: p.internalSku,
          productName: p.name,
          fromWarehouseId: payload.fromLocation.warehouseId,
          fromLocationCode: payload.fromLocation.locationCode,
          toWarehouseId: payload.toLocation.warehouseId,
          toLocationCode: payload.toLocation.locationCode,
          quantity: payload.quantity,
          status: 'completed',
          notes: payload.notes?.trim().slice(0, 300) || undefined,
          performedByUid: actor.uid,
          performedByName: actor.displayName,
          createdAt: ts,
        })
      );
    });

    await logAudit(
      actor,
      'TRANSFER_STOCK',
      'warehouses',
      'transfer',
      transferId,
      `Transferred ${payload.quantity}x ${payload.product.internalSku} from ${payload.fromLocation.locationCode} to ${payload.toLocation.locationCode} (0 net company stock change).`
    );
    return transferId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `transfers/${transferId}`);
  }
}

// ============================================================================
// 8. Barcode Scan Logging & User Management
// ============================================================================

export async function logBarcodeScan(
  actor: UserProfile,
  payload: Omit<BarcodeScan, 'id' | 'scannedByUid' | 'scannedByName' | 'createdAt'>
): Promise<string> {
  const id = makeId('scn');
  try {
    await setDoc(
      doc(db, 'barcode_scans', id),
      stripUndefined({
        ...payload,
        barcode: payload.barcode.trim().slice(0, 128),
        scannedByUid: actor.uid,
        scannedByName: actor.displayName,
        createdAt: nowUtcIso(),
      })
    );
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `barcode_scans/${id}`);
  }
}

export async function inviteUser(
  actor: UserProfile,
  payload: { email: string; displayName: string; role: UserRole }
): Promise<string> {
  const id = makeId('inv');
  const ts = nowUtcIso();
  try {
    await setDoc(doc(db, 'user_invitations', id), {
      email: payload.email.trim().toLowerCase().slice(0, 200),
      displayName: payload.displayName.trim().slice(0, 120),
      role: payload.role,
      status: 'pending',
      invitedByUid: actor.uid,
      invitedByEmail: actor.email,
      createdAt: ts,
      updatedAt: ts,
    });
    await logAudit(actor, 'INVITE_USER', 'users', 'user_invitation', id, `Invited ${payload.email} as ${payload.role}.`);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `user_invitations/${id}`);
  }
}

export async function updateUserAccess(
  actor: UserProfile,
  targetUser: UserProfile,
  updates: { role?: UserRole; status?: 'active' | 'inactive'; assignedWarehouseId?: string }
): Promise<void> {
  const ts = nowUtcIso();
  try {
    await updateDoc(doc(db, 'users', targetUser.uid), stripUndefined({ ...updates, updatedAt: ts }));
    await logAudit(
      actor,
      'UPDATE_USER_ACCESS',
      'users',
      'user',
      targetUser.uid,
      `Updated ${targetUser.email}: role=${updates.role || targetUser.role}, status=${updates.status || targetUser.status}.`
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.uid}`);
  }
}
