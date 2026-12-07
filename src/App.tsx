import React from 'react';
import { ShieldOff } from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { InventoryProvider, useInventory } from './contexts/InventoryContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { AppShell } from './components/AppShell';
import { DashboardPage } from './pages/DashboardPage';
import { ProductsPage } from './pages/ProductsPage';
import { ReceivingPage } from './pages/ReceivingPage';
import { DispatchPage } from './pages/DispatchPage';
import { StocktakePage } from './pages/StocktakePage';
import { AdjustmentsPage } from './pages/AdjustmentsPage';
import { WarehousesPage } from './pages/WarehousesPage';
import { ScannerPage } from './pages/ScannerPage';
import { ReportsPage } from './pages/ReportsPage';
import { IntegrationsPage } from './pages/IntegrationsPage';
import { UsersPage } from './pages/UsersPage';

const ActiveModuleRouter: React.FC = () => {
  const { nav } = useInventory();

  switch (nav.section) {
    case 'products':
      return <ProductsPage />;
    case 'receiving':
      return <ReceivingPage />;
    case 'dispatch':
      return <DispatchPage />;
    case 'stocktake':
      return <StocktakePage />;
    case 'adjustments':
      return <AdjustmentsPage />;
    case 'warehouses':
      return <WarehousesPage />;
    case 'scanner':
      return <ScannerPage />;
    case 'reports':
      return <ReportsPage />;
    case 'integrations':
      return <IntegrationsPage />;
    case 'users':
      return <UsersPage />;
    case 'dashboard':
    default:
      return <DashboardPage />;
  }
};

const AuthenticatedApp: React.FC = () => {
  const { authReady, firebaseUser, profile, logout } = useAuth();

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F3F5F7] dark:bg-[#0B1220]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#065F46] text-white font-display font-bold flex items-center justify-center">
            SF
          </div>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Loading StockFlow WMS...
          </div>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <LoginScreen />;
  }

  if (profile && profile.status !== 'active') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F3F5F7] dark:bg-[#0B1220] p-6">
        <div className="max-w-md w-full bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 text-center">
          <ShieldOff className="w-10 h-10 mx-auto text-red-600" />
          <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Account Deactivated
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Your StockFlow account ({profile.email}) is currently inactive. Contact a Global Waves
            Limited Administrator to reactivate access.
          </p>
          <button
            type="button"
            onClick={() => void logout()}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#0F172A] hover:bg-slate-800 rounded-lg"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  return (
    <InventoryProvider>
      <AppShell>
        <ActiveModuleRouter />
      </AppShell>
    </InventoryProvider>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AuthenticatedApp />
      </AuthProvider>
    </ErrorBoundary>
  );
}
