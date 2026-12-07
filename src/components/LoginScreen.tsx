import React from 'react';
import { ShieldCheck, Layers, BarChart3, ScanBarcode } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export const LoginScreen: React.FC = () => {
  const { signInWithGoogle, signingIn, authError } = useAuth();

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#F3F5F7] dark:bg-[#0B1220]">
      {/* Left Enterprise Brand Panel */}
      <div className="lg:col-span-7 bg-[#064E3B] text-white p-8 sm:p-12 lg:p-16 flex flex-col justify-between relative overflow-hidden">
        <div className="relative z-10 space-y-6 max-w-xl">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-white/15 border border-white/25 flex items-center justify-center font-display font-bold text-lg tracking-tight">
              SF
            </div>
            <div>
              <div className="font-display font-bold text-xl tracking-tight">StockFlow</div>
              <div className="text-xs text-emerald-200">Global Waves Limited · New Zealand</div>
            </div>
          </div>

          <div className="pt-8 space-y-4">
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight leading-tight">
              Inventory & Warehouse Control built on a verified stock ledger.
            </h1>
            <p className="text-sm sm:text-base text-emerald-100/90 leading-relaxed">
              Manage multi-warehouse locations, atomic goods receiving, order reservations,
              blind cycle counts, stock adjustments, and NZD inventory valuation in real time.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-6">
            <div className="bg-white/10 border border-white/15 rounded-xl p-4 space-y-1.5">
              <Layers className="w-5 h-5 text-emerald-300" />
              <div className="font-medium text-sm">Append-Only Ledger</div>
              <p className="text-xs text-emerald-100/80">
                Every receipt, dispatch, return, transfer, and approved adjustment is atomically recorded.
              </p>
            </div>
            <div className="bg-white/10 border border-white/15 rounded-xl p-4 space-y-1.5">
              <ScanBarcode className="w-5 h-5 text-emerald-300" />
              <div className="font-medium text-sm">USB & Camera Scanning</div>
              <p className="text-xs text-emerald-100/80">
                Verify receiving, picking, stocktakes, and bin locations with duplicate-scan protection.
              </p>
            </div>
            <div className="bg-white/10 border border-white/15 rounded-xl p-4 space-y-1.5">
              <ShieldCheck className="w-5 h-5 text-emerald-300" />
              <div className="font-medium text-sm">Role-Based Security</div>
              <p className="text-xs text-emerald-100/80">
                Enforced in Firestore security rules across Administrator, Manager, Staff, and Accounts roles.
              </p>
            </div>
            <div className="bg-white/10 border border-white/15 rounded-xl p-4 space-y-1.5">
              <BarChart3 className="w-5 h-5 text-emerald-300" />
              <div className="font-medium text-sm">Live NZD Reporting</div>
              <p className="text-xs text-emerald-100/80">
                14 operational reports with CSV, Excel, and PDF export in Pacific/Auckland time.
              </p>
            </div>
          </div>
        </div>

        <div className="relative z-10 pt-10 text-xs text-emerald-200/80 flex items-center justify-between border-t border-white/15">
          <span>Global Waves Limited · Auckland, New Zealand</span>
          <span>Pacific/Auckland (NZT)</span>
        </div>
      </div>

      {/* Right Sign-In Panel */}
      <div className="lg:col-span-5 flex items-center justify-center p-8 sm:p-12">
        <div className="w-full max-w-md bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-6">
          <div className="space-y-2">
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Sign in to StockFlow
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Authenticate with your authorized Google account to access Global Waves warehouse operations.
            </p>
          </div>

          {authError && (
            <div className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg p-3">
              {authError}
            </div>
          )}

          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            disabled={signingIn}
            className="w-full flex items-center justify-center gap-3 px-5 py-3 text-sm font-semibold text-white bg-[#065F46] hover:bg-[#047857] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.46-1.74 4.28-5.27 4.28-3.17 0-5.76-2.62-5.76-5.86s2.59-5.86 5.76-5.86c1.81 0 3.02.77 3.71 1.44l2.53-2.44C16.79 4.12 14.69 3.2 12.17 3.2 7.21 3.2 3.2 7.21 3.2 12.5s4.01 9.3 8.97 9.3c5.18 0 8.62-3.64 8.62-8.77 0-.59-.06-1.04-.14-1.93z"
              />
            </svg>
            {signingIn ? 'Signing in...' : 'Continue with Google'}
          </button>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs text-slate-500 dark:text-slate-400">
            <p>
              Access is controlled by Firebase Authentication and Firestore Security Rules.
              Deactivated accounts are automatically blocked from reading or modifying stock records.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
