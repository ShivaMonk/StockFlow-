import React, { useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard,
  Package,
  PackageCheck,
  Truck,
  ClipboardCheck,
  SlidersHorizontal,
  Warehouse,
  ScanBarcode,
  FileBarChart2,
  Plug,
  Users,
  Bell,
  Search,
  Sun,
  Moon,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  Building2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useInventory } from '../contexts/InventoryContext';
import { markNotificationRead } from '../lib/inventoryService';
import { formatNZDateTime } from '../lib/format';
import type { NavSection } from '../types/inventory';

interface NavGroup {
  label: string;
  items: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    label: 'Inventory',
    items: [
      { id: 'products', label: 'Product Catalogue', icon: Package },
      { id: 'warehouses', label: 'Warehouses & Bins', icon: Warehouse },
      { id: 'scanner', label: 'Barcode Scanner', icon: ScanBarcode },
    ],
  },
  {
    label: 'Operations',
    items: [
      { id: 'receiving', label: 'Stock Receiving', icon: PackageCheck },
      { id: 'dispatch', label: 'Stock Dispatch', icon: Truck },
      { id: 'stocktake', label: 'Stocktake & Counts', icon: ClipboardCheck },
      { id: 'adjustments', label: 'Adjustments & Ledger', icon: SlidersHorizontal },
    ],
  },
  {
    label: 'Analytics & System',
    items: [
      { id: 'reports', label: 'Inventory Reports', icon: FileBarChart2 },
      { id: 'integrations', label: 'Integrations', icon: Plug },
      { id: 'users', label: 'Users & Governance', icon: Users },
    ],
  },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { profile, logout } = useAuth();
  const {
    warehouses,
    products,
    locations,
    purchaseOrders,
    dispatches,
    notifications,
    selectedWarehouseId,
    setSelectedWarehouseId,
    nav,
    navigate,
    theme,
    toggleTheme,
  } = useInventory();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  // Live global cross-module search
  const searchResults = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (q.length < 2) return [];
    const results: {
      id: string;
      kind: string;
      title: string;
      meta: string;
      onSelect: () => void;
    }[] = [];

    products
      .filter(
        (p) =>
          p.internalSku.toLowerCase().includes(q) ||
          (p.supplierSku || '').toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q)
      )
      .slice(0, 5)
      .forEach((p) => {
        results.push({
          id: `p_${p.id}`,
          kind: 'Product',
          title: `${p.internalSku} — ${p.name}`,
          meta: `Barcode ${p.barcode} · Avail ${p.availableStock}`,
          onSelect: () => navigate({ section: 'products', recordId: p.id }),
        });
      });

    locations
      .filter(
        (l) =>
          l.locationCode.toLowerCase().includes(q) || l.barcode.toLowerCase().includes(q)
      )
      .slice(0, 3)
      .forEach((l) => {
        results.push({
          id: `l_${l.id}`,
          kind: 'Location',
          title: l.locationCode,
          meta: `Zone ${l.zone} · ${l.occupiedCapacity}/${l.totalCapacity} occupied`,
          onSelect: () => navigate({ section: 'warehouses', recordId: l.id }),
        });
      });

    purchaseOrders
      .filter(
        (po) =>
          po.poNumber.toLowerCase().includes(q) ||
          po.supplier.toLowerCase().includes(q) ||
          (po.containerNumber || '').toLowerCase().includes(q)
      )
      .slice(0, 3)
      .forEach((po) => {
        results.push({
          id: `po_${po.id}`,
          kind: 'PO',
          title: `${po.poNumber} · ${po.supplier}`,
          meta: `${po.status.replace('_', ' ')} · ${po.totalReceivedQty}/${po.totalExpectedQty} units`,
          onSelect: () => navigate({ section: 'receiving', recordId: po.id }),
        });
      });

    dispatches
      .filter(
        (d) =>
          d.orderNumber.toLowerCase().includes(q) ||
          d.customerName.toLowerCase().includes(q) ||
          (d.trackingNumber || '').toLowerCase().includes(q)
      )
      .slice(0, 3)
      .forEach((d) => {
        results.push({
          id: `d_${d.id}`,
          kind: 'Dispatch',
          title: `${d.orderNumber} · ${d.customerName}`,
          meta: `${d.status}${d.trackingNumber ? ` · ${d.trackingNumber}` : ''}`,
          onSelect: () => navigate({ section: 'dispatch', recordId: d.id }),
        });
      });

    return results;
  }, [searchTerm, products, locations, purchaseOrders, dispatches, navigate]);

  const activeTitle = useMemo(() => {
    for (const g of NAV_GROUPS) {
      const found = g.items.find((i) => i.id === nav.section);
      if (found) return found.label;
    }
    return 'Dashboard';
  }, [nav.section]);

  const SidebarContent = (
    <div className="h-full flex flex-col bg-[#0F172A] text-slate-200 select-none">
      {/* Brand Header */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-slate-800/80 shrink-0">
        <button
          type="button"
          onClick={() => {
            navigate({ section: 'dashboard' });
            setMobileOpen(false);
          }}
          className="flex items-center gap-3 min-w-0 text-left"
        >
          <div className="w-9 h-9 rounded-lg bg-[#065F46] border border-emerald-500/40 flex items-center justify-center font-display font-bold text-white text-sm shrink-0">
            SF
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="font-display font-bold text-white text-base leading-tight truncate">
                StockFlow
              </div>
              <div className="text-[11px] text-emerald-300/90 truncate">Global Waves NZ</div>
            </div>
          )}
        </button>

        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="hidden lg:inline-flex p-1.5 text-slate-400 hover:text-white rounded-md transition-colors"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 text-slate-400 hover:text-white rounded-md"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="space-y-1">
            {!collapsed && (
              <div className="px-3 pb-1 text-[11px] font-medium text-slate-400 tracking-wide">
                {group.label}
              </div>
            )}
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = nav.section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    navigate({ section: item.id });
                    setMobileOpen(false);
                  }}
                  title={collapsed ? item.label : undefined}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#065F46] text-white'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  } ${collapsed ? 'justify-center px-2' : ''}`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-emerald-200' : 'text-slate-400'}`} />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Bottom User Role Strip */}
      {!collapsed && profile && (
        <div className="p-4 border-t border-slate-800/80 text-xs text-slate-400 space-y-0.5 shrink-0">
          <div className="font-medium text-slate-200 truncate">{profile.displayName}</div>
          <div className="text-emerald-400 truncate">{profile.role}</div>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F3F5F7] dark:bg-[#0B1220]">
      {/* Desktop Sidebar */}
      <aside
        className={`no-print hidden lg:block shrink-0 transition-[width] duration-150 ${
          collapsed ? 'w-[72px]' : 'w-[256px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{SidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 max-w-[82vw] h-full">{SidebarContent}</div>
          <div
            className="flex-1 bg-slate-950/60"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Utility Header */}
        <header className="no-print sticky top-0 z-30 h-16 bg-white dark:bg-[#111A2E] border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="font-display font-semibold text-base text-slate-900 dark:text-white truncate">
                {activeTitle}
              </div>
            </div>
          </div>

          {/* Global Search */}
          <div className="relative flex-1 max-w-md hidden md:block">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchTerm}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => window.setTimeout(() => setSearchFocused(false), 180)}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search SKU, barcode, product, PO, dispatch, bin..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            {searchFocused && searchTerm.trim().length >= 2 && (
              <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg overflow-hidden z-40">
                {searchResults.length === 0 ? (
                  <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
                    No matching products, locations, POs, or dispatches found.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                    {searchResults.map((res) => (
                      <button
                        key={res.id}
                        type="button"
                        onMouseDown={() => {
                          res.onSelect();
                          setSearchTerm('');
                          setSearchFocused(false);
                        }}
                        className="w-full text-left px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-slate-900 dark:text-white truncate">
                            {res.title}
                          </span>
                          <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
                            {res.kind}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {res.meta}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Controls: Warehouse Selector, Theme, Notifications, Profile */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:flex items-center gap-1.5 bg-slate-50 dark:bg-[#0B1220] border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5">
              <Building2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <select
                value={selectedWarehouseId}
                onChange={(e) => setSelectedWarehouseId(e.target.value)}
                aria-label="Filter by warehouse"
                className="text-xs font-medium bg-transparent text-slate-800 dark:text-slate-200 focus:outline-none max-w-[160px] truncate"
              >
                <option value="all" className="dark:bg-slate-900">
                  All Warehouses
                </option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id} className="dark:bg-slate-900">
                    {w.code} · {w.name}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
              aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              title={theme === 'light' ? 'Dark mode' : 'Light mode'}
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            {/* Notification Centre */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setProfileOpen(false);
                }}
                className="relative p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      Notifications ({unreadCount} unread)
                    </span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-white"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                        No alerts recorded yet. Automated notifications appear when stock thresholds,
                        discrepancies, or approvals require attention.
                      </div>
                    ) : (
                      notifications.slice(0, 25).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            if (!n.read) void markNotificationRead(n.id);
                            navigate({
                              section: n.targetModule,
                              filter: n.targetFilter,
                              recordId: n.targetRecordId,
                            });
                            setNotifOpen(false);
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors ${
                            n.read ? 'opacity-70' : 'bg-emerald-50/40 dark:bg-emerald-950/20'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span
                              className={`font-semibold ${
                                n.severity === 'critical'
                                  ? 'text-red-700 dark:text-red-400'
                                  : n.severity === 'high'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-emerald-800 dark:text-emerald-400'
                              }`}
                            >
                              {n.title}
                            </span>
                            <span className="text-[11px] text-slate-400 shrink-0">
                              {n.severity.toUpperCase()}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-2">
                            {n.message}
                          </p>
                          <div className="text-[11px] text-slate-400 mt-1">
                            {formatNZDateTime(n.createdAt)}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Profile Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((o) => !o);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2 pl-2 pr-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <div className="w-7 h-7 rounded-md bg-[#065F46] text-white text-xs font-semibold flex items-center justify-center">
                  {(profile?.displayName || 'U').slice(0, 2).toUpperCase()}
                </div>
                <span className="hidden xl:inline text-xs font-medium text-slate-800 dark:text-slate-200 max-w-[120px] truncate">
                  {profile?.displayName}
                </span>
              </button>

              {profileOpen && profile && (
                <div className="absolute right-0 mt-2 w-64 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl z-40 p-3 space-y-3">
                  <div className="border-b border-slate-100 dark:border-slate-800 pb-2.5">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {profile.displayName}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {profile.email}
                    </div>
                    <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400 mt-1">
                      {profile.role}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      void logout();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg transition-colors"
                  >
                    <LogOut className="w-4 h-4" />
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
};
