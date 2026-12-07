export type UserRole = 'Administrator' | 'Warehouse Manager' | 'Warehouse Staff' | 'Accounts';

export type NavSection =
  | 'dashboard'
  | 'products'
  | 'receiving'
  | 'dispatch'
  | 'stocktake'
  | 'adjustments'
  | 'warehouses'
  | 'scanner'
  | 'reports'
  | 'integrations'
  | 'users';

export type DateRangePreset = 'today' | 'weekly' | 'monthly' | 'yearly' | 'custom';

export interface UserProfile {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: 'active' | 'inactive';
  assignedWarehouseId?: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface UserInvitation {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: 'pending' | 'accepted' | 'revoked';
  invitedByUid: string;
  invitedByEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Warehouse {
  id: string;
  code: string;
  name: string;
  address?: string;
  city: string;
  country: string;
  timezone?: string;
  managerName?: string;
  status: 'active' | 'inactive';
  createdAt: string;
  updatedAt: string;
}

export interface Location {
  id: string;
  warehouseId: string;
  locationCode: string;
  barcode: string;
  zone: string;
  aisle: string;
  rack: string;
  shelf: string;
  bin: string;
  totalCapacity: number;
  occupiedCapacity: number;
  status: 'active' | 'inactive' | 'maintenance';
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  internalSku: string;
  supplierSku?: string;
  name: string;
  description?: string;
  images?: string[];
  barcode: string;
  category: string;
  supplier: string;
  warehouseId: string;
  locationCode?: string;
  unitCost: number;
  landedCostNzd: number;
  sellingPrice: number;
  openingStock?: number;
  systemStock: number;
  latestPhysicalStock?: number;
  reservedStock: number;
  availableStock: number;
  damagedStock: number;
  incomingStock: number;
  reorderLevel: number;
  unitsPerCarton: number;
  cartonQuantity: number;
  weightKg?: number;
  dimensionsCm?: string;
  lastStocktakeDate?: string;
  lastMovementDate?: string;
  status: 'active' | 'archived';
  hasTransactionHistory: boolean;
  createdByUid?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryBalance {
  id: string;
  productId: string;
  internalSku: string;
  warehouseId: string;
  locationId: string;
  locationCode: string;
  onHand: number;
  reserved: number;
  available: number;
  damaged: number;
  updatedAt: string;
}

export type StockTransactionType =
  | 'OPENING'
  | 'RECEIPT'
  | 'DAMAGE_RECEIPT'
  | 'DISPATCH'
  | 'ADJUSTMENT'
  | 'STOCKTAKE_ADJUSTMENT'
  | 'RETURN_APPROVED'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'REVERSAL';

export interface StockTransaction {
  id: string;
  idempotencyKey: string;
  productId: string;
  internalSku: string;
  productName: string;
  warehouseId: string;
  locationCode?: string;
  type: StockTransactionType;
  quantityDelta: number;
  previousBalance: number;
  newBalance: number;
  unitLandedCostNzd?: number;
  referenceType: string;
  referenceId: string;
  reason?: string;
  performedByUid: string;
  performedByName: string;
  createdAt: string;
}

export interface PurchaseOrderLine {
  productId: string;
  internalSku: string;
  productName: string;
  barcode: string;
  expectedQty: number;
  receivedQty: number;
  unitCostNzd: number;
  targetLocationCode?: string;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  source: 'manual' | 'container' | 'supplyflow_csv' | 'supplyflow_api';
  supplier: string;
  containerNumber?: string;
  warehouseId: string;
  expectedDate?: string;
  status: 'open' | 'partially_received' | 'received' | 'cancelled';
  lines: PurchaseOrderLine[];
  totalExpectedQty: number;
  totalReceivedQty: number;
  notes?: string;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReceiptLine {
  productId: string;
  internalSku: string;
  productName: string;
  barcode: string;
  expectedQty: number;
  receivedQty: number;
  damagedQty: number;
  missingQty: number;
  cartonQty: number;
  locationCode: string;
}

export interface AttachmentRecord {
  name: string;
  url: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface Receipt {
  id: string;
  receiptNumber: string;
  idempotencyKey: string;
  purchaseOrderId?: string;
  poNumber?: string;
  receiptType: 'purchase_order' | 'container' | 'manual';
  supplier: string;
  warehouseId: string;
  status: 'draft' | 'confirmed';
  lines: ReceiptLine[];
  attachments?: AttachmentRecord[];
  notes?: string;
  receivedByUid: string;
  receivedByName: string;
  confirmedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DispatchLine {
  productId: string;
  internalSku: string;
  productName: string;
  barcode: string;
  locationCode: string;
  orderedQty: number;
  pickedQty: number;
  verifiedByScan: boolean;
}

export interface Dispatch {
  id: string;
  orderNumber: string;
  idempotencyKey: string;
  channel: 'manual' | 'shopify_csv' | 'tradevine_csv' | 'starshipit_csv' | 'wholesale';
  customerName: string;
  shippingAddress?: string;
  warehouseId: string;
  status: 'draft' | 'reserved' | 'picking' | 'packed' | 'dispatched' | 'cancelled';
  lines: DispatchLine[];
  courier?: string;
  trackingNumber?: string;
  packedCartons?: number;
  notes?: string;
  createdByUid: string;
  dispatchedByUid?: string;
  dispatchedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Reservation {
  id: string;
  dispatchId: string;
  orderNumber: string;
  productId: string;
  internalSku: string;
  warehouseId: string;
  quantity: number;
  status: 'active' | 'fulfilled' | 'released';
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface Stocktake {
  id: string;
  referenceNumber: string;
  mode: 'full_stocktake' | 'cycle_count';
  warehouseId: string;
  scopeLabel?: string;
  blindCount: boolean;
  status: 'in_progress' | 'pending_approval' | 'approved' | 'rejected';
  totalSkus: number;
  countedSkus: number;
  totalSystemQty?: number;
  totalPhysicalQty?: number;
  totalVariance?: number;
  absoluteVariance?: number;
  accuracyPercent?: number;
  createdByUid: string;
  createdByName: string;
  approvedByUid?: string;
  approvedByName?: string;
  approvedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StocktakeLine {
  id: string;
  stocktakeId: string;
  productId: string;
  internalSku: string;
  barcode?: string;
  productName: string;
  locationCode?: string;
  systemQtySnapshot: number;
  physicalQty?: number;
  recountQty?: number;
  variance?: number;
  counted: boolean;
  recountRequested?: boolean;
  countedByUid?: string;
  notes?: string;
  updatedAt: string;
}

export type AdjustmentReasonCode =
  | 'damage'
  | 'missing_stock'
  | 'found_stock'
  | 'customer_return'
  | 'supplier_shortage'
  | 'incorrect_receiving'
  | 'manual_correction'
  | 'ledger_reversal';

export interface Adjustment {
  id: string;
  adjustmentNumber: string;
  idempotencyKey: string;
  productId: string;
  internalSku: string;
  productName: string;
  warehouseId: string;
  locationCode?: string;
  reasonCode: AdjustmentReasonCode;
  reasonDetail: string;
  previousBalance: number;
  adjustmentQty: number;
  newBalance: number;
  evidenceUrl?: string;
  evidenceNote?: string;
  status: 'pending' | 'approved' | 'rejected';
  requestedByUid: string;
  requestedByName: string;
  approvedByUid?: string;
  approvedByName?: string;
  approvedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Transfer {
  id: string;
  transferNumber: string;
  idempotencyKey: string;
  productId: string;
  internalSku: string;
  productName: string;
  fromWarehouseId: string;
  fromLocationCode: string;
  toWarehouseId: string;
  toLocationCode: string;
  quantity: number;
  status: 'completed' | 'cancelled';
  notes?: string;
  performedByUid: string;
  performedByName: string;
  createdAt: string;
}

export interface CustomerReturn {
  id: string;
  returnNumber: string;
  idempotencyKey: string;
  orderNumber?: string;
  customerName: string;
  productId: string;
  internalSku: string;
  productName: string;
  warehouseId: string;
  quantity: number;
  condition: 'sellable' | 'damaged';
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  requestedByUid: string;
  approvedByUid?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BarcodeScan {
  id: string;
  barcode: string;
  context: 'lookup' | 'receiving' | 'dispatch' | 'stocktake' | 'location';
  source: 'usb_scanner' | 'camera' | 'manual';
  success: boolean;
  matchedType: 'product' | 'location' | 'none';
  matchedId?: string;
  matchedLabel?: string;
  warehouseId?: string;
  scannedByUid: string;
  scannedByName: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  type:
    | 'low_stock'
    | 'negative_stock'
    | 'discrepancy'
    | 'pending_adjustment'
    | 'incoming_shipment'
    | 'overdue_stocktake'
    | 'damaged_stock';
  severity: 'critical' | 'high' | 'medium' | 'info';
  title: string;
  message: string;
  targetModule: NavSection;
  targetRecordId?: string;
  targetFilter?: string;
  warehouseId?: string;
  read: boolean;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  action: string;
  module: string;
  entityType: string;
  entityId: string;
  summary: string;
  performedByUid: string;
  performedByEmail?: string;
  performedByName: string;
  role?: string;
  createdAt: string;
}

export interface NavigationContext {
  section: NavSection;
  filter?: string;
  recordId?: string;
  reportType?: string;
}

export interface DashboardTask {
  id: string;
  priority: 'Critical' | 'High' | 'Medium';
  title: string;
  detail: string;
  target: NavigationContext;
}
