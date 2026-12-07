import React, { createContext, useContext, useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from './AuthContext';
import type {
  Adjustment,
  AuditLog,
  BarcodeScan,
  CustomerReturn,
  Dispatch,
  InventoryBalance,
  Location,
  NavigationContext,
  NotificationItem,
  Product,
  PurchaseOrder,
  Receipt,
  Reservation,
  Stocktake,
  StocktakeLine,
  StockTransaction,
  Transfer,
  UserInvitation,
  UserProfile,
  Warehouse,
} from '../types/inventory';

interface InventoryContextValue {
  loading: boolean;
  seeded: boolean;
  warehouses: Warehouse[];
  locations: Location[];
  products: Product[];
  balances: InventoryBalance[];
  transactions: StockTransaction[];
  purchaseOrders: PurchaseOrder[];
  receipts: Receipt[];
  dispatches: Dispatch[];
  reservations: Reservation[];
  stocktakes: Stocktake[];
  stocktakeLines: StocktakeLine[];
  adjustments: Adjustment[];
  transfers: Transfer[];
  returns: CustomerReturn[];
  scans: BarcodeScan[];
  notifications: NotificationItem[];
  auditLogs: AuditLog[];
  users: UserProfile[];
  invitations: UserInvitation[];
  selectedWarehouseId: string;
  setSelectedWarehouseId: (id: string) => void;
  nav: NavigationContext;
  navigate: (next: NavigationContext) => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
}

const InventoryContext = createContext<InventoryContextValue | null>(null);

export const InventoryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { authReady, firebaseUser, profile, isAdmin, canManage } = useAuth();
  const [loading, setLoading] = useState(true);
  const [seeded, setSeeded] = useState(false);

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [balances, setBalances] = useState<InventoryBalance[]>([]);
  const [transactions, setTransactions] = useState<StockTransaction[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [dispatches, setDispatches] = useState<Dispatch[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [stocktakes, setStocktakes] = useState<Stocktake[]>([]);
  const [stocktakeLines, setStocktakeLines] = useState<StocktakeLine[]>([]);
  const [adjustments, setAdjustments] = useState<Adjustment[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [returns, setReturns] = useState<CustomerReturn[]>([]);
  const [scans, setScans] = useState<BarcodeScan[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [invitations, setInvitations] = useState<UserInvitation[]>([]);

  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>('all');
  const [nav, setNav] = useState<NavigationContext>({ section: 'dashboard' });
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('stockflow_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    }
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    window.localStorage.setItem('stockflow_theme', theme);
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  const navigate = (next: NavigationContext) => setNav(next);

  const uid = firebaseUser?.uid;
  const isActiveProfile = profile?.status === 'active';

  useEffect(() => {
    if (!authReady || !uid || !isActiveProfile) {
      setLoading(false);
      return;
    }

    setLoading(true);
    const unsubs: (() => void)[] = [];

    const bind = <T,>(
      path: string,
      q: ReturnType<typeof query>,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
      onLoaded?: () => void
    ) => {
      const u = onSnapshot(
        q,
        (snap) => {
          setter(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as T));
          if (onLoaded) onLoaded();
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, path);
        }
      );
      unsubs.push(u);
    };

    // Watch system_config/init sentinel
    unsubs.push(
      onSnapshot(
        doc(db, 'system_config', 'init'),
        (snap) => setSeeded(Boolean(snap.exists() && snap.data()?.seeded)),
        (err) => handleFirestoreError(err, OperationType.GET, 'system_config/init')
      )
    );

    bind<Warehouse>('warehouses', query(collection(db, 'warehouses'), limit(50)), setWarehouses);
    bind<Location>('locations', query(collection(db, 'locations'), limit(300)), setLocations);
    bind<Product>('products', query(collection(db, 'products'), limit(500)), setProducts, () => setLoading(false));
    bind<InventoryBalance>('inventory_balances', query(collection(db, 'inventory_balances'), limit(500)), setBalances);
    bind<StockTransaction>(
      'stock_transactions',
      query(collection(db, 'stock_transactions'), orderBy('createdAt', 'desc'), limit(400)),
      setTransactions
    );
    bind<PurchaseOrder>(
      'purchase_orders',
      query(collection(db, 'purchase_orders'), orderBy('createdAt', 'desc'), limit(200)),
      setPurchaseOrders
    );
    bind<Receipt>(
      'receipts',
      query(collection(db, 'receipts'), orderBy('createdAt', 'desc'), limit(200)),
      setReceipts
    );
    bind<Dispatch>(
      'dispatches',
      query(collection(db, 'dispatches'), orderBy('createdAt', 'desc'), limit(200)),
      setDispatches
    );
    bind<Reservation>(
      'reservations',
      query(collection(db, 'reservations'), orderBy('createdAt', 'desc'), limit(200)),
      setReservations
    );
    bind<Stocktake>(
      'stocktakes',
      query(collection(db, 'stocktakes'), orderBy('createdAt', 'desc'), limit(100)),
      setStocktakes
    );
    bind<StocktakeLine>(
      'stocktake_lines',
      query(collection(db, 'stocktake_lines'), limit(500)),
      setStocktakeLines
    );
    bind<Adjustment>(
      'adjustments',
      query(collection(db, 'adjustments'), orderBy('createdAt', 'desc'), limit(200)),
      setAdjustments
    );
    bind<Transfer>(
      'transfers',
      query(collection(db, 'transfers'), orderBy('createdAt', 'desc'), limit(200)),
      setTransfers
    );
    bind<CustomerReturn>(
      'returns',
      query(collection(db, 'returns'), orderBy('createdAt', 'desc'), limit(200)),
      setReturns
    );
    bind<BarcodeScan>(
      'barcode_scans',
      query(collection(db, 'barcode_scans'), orderBy('createdAt', 'desc'), limit(300)),
      setScans
    );
    bind<NotificationItem>(
      'notifications',
      query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(100)),
      setNotifications
    );

    // Audit logs: Managers/Admins read all; Staff/Accounts read own only (matches Firestore rules)
    const auditQ = canManage
      ? query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(250))
      : query(
          collection(db, 'audit_logs'),
          where('performedByUid', '==', uid),
          orderBy('createdAt', 'desc'),
          limit(100)
        );
    bind<AuditLog>('audit_logs', auditQ, setAuditLogs);

    // Users & Invitations (strictly Admin-gated to honor PII isolation rules)
    if (isAdmin) {
      bind<UserProfile>('users', query(collection(db, 'users'), limit(100)), setUsers);
      bind<UserInvitation>(
        'user_invitations',
        query(collection(db, 'user_invitations'), orderBy('createdAt', 'desc'), limit(100)),
        setInvitations
      );
    } else if (profile) {
      setUsers([profile]);
      setInvitations([]);
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, uid, isActiveProfile, isAdmin, canManage, profile]);

  return (
    <InventoryContext.Provider
      value={{
        loading,
        seeded,
        warehouses,
        locations,
        products,
        balances,
        transactions,
        purchaseOrders,
        receipts,
        dispatches,
        reservations,
        stocktakes,
        stocktakeLines,
        adjustments,
        transfers,
        returns,
        scans,
        notifications,
        auditLogs,
        users,
        invitations,
        selectedWarehouseId,
        setSelectedWarehouseId,
        nav,
        navigate,
        theme,
        toggleTheme,
      }}
    >
      {children}
    </InventoryContext.Provider>
  );
};

export function useInventory(): InventoryContextValue {
  const ctx = useContext(InventoryContext);
  if (!ctx) throw new Error('useInventory must be used inside InventoryProvider');
  return ctx;
}
