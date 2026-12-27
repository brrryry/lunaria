'use client';

import React from 'react';
import { Overlay } from '@/components/ui/Overlay';
import {
  LayoutDashboard,
  ReceiptText,
  Repeat,
  TrendingUp,
  Target,
  Flag,
  ArrowLeftRight,
  Landmark,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  isOpen?: boolean;
  onClose?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  isOpen = false,
  onClose,
}) => {
  const navItems: Array<{
    id: string;
    label: string;
    icon: any;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    {
      id: 'transactions',
      label: 'Transactions',
      icon: ReceiptText,
    },
    { id: 'recurring', label: 'Recurring', icon: Repeat },
    { id: 'investments', label: 'Investments', icon: TrendingUp },
    { id: 'budget', label: 'Monthly Budget', icon: Target },
    { id: 'goals', label: 'Goals & Trips', icon: Flag },
    { id: 'cashflow', label: 'Cash Flow', icon: ArrowLeftRight },
    { id: 'accounts', label: 'Accounts', icon: Landmark },
  ];

  const handleItemClick = (id: string) => {
    setActiveTab(id);
    if (onClose) {
      onClose();
    }
  };

  const content = (
    <div className="flex flex-col h-full p-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))]">
      {/* Brand */}
      <div className="flex items-center justify-between px-3 py-4 mb-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center">
            <img
              src="/logo.png"
              alt="Lunaria"
              className="w-6 h-6 object-contain"
            />
          </div>
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
            Lunaria
          </span>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="md:hidden p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close navigation"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Navigation Links */}
      <nav className="space-y-1.5 flex-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleItemClick(item.id)}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium border transition-colors duration-150 outline-none select-none ${isActive
                  ? 'nav-link-brand-active shadow-sm font-semibold'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/50'
                }`}
            >
              <div className="flex items-center gap-3">
                <Icon
                  className={`w-4 h-4 ${isActive ? 'text-[var(--brand-active-text)]' : 'text-slate-500 dark:text-slate-400'
                    }`}
                />
                <span>{item.label}</span>
              </div>
            </button>
          );
        })}
      </nav>

      {/* Settings Footer */}
      <div className="pt-4 border-t border-slate-200 dark:border-slate-800/60">
        <button
          type="button"
          onClick={() => handleItemClick('settings')}
          className={`w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-sm border transition-colors duration-150 outline-none select-none ${activeTab === 'settings'
              ? 'nav-link-brand-active shadow-sm font-semibold'
              : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/50'
            }`}
        >
          <Settings
            className={`w-4 h-4 ${activeTab === 'settings' ? 'text-[var(--brand-active-text)]' : 'text-slate-500 dark:text-slate-400'
              }`}
          />
          <span>Settings</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Persistent Sidebar on Desktop */}
      <aside className="hidden md:flex md:w-64 border-r border-slate-200/80 dark:border-slate-800/80 bg-white/95 dark:bg-[#0c0f17]/95 flex-col z-20 shrink-0 transition-colors duration-150">
        {content}
      </aside>

      {/* Responsive Off-Canvas Sidebar for Narrow Windows */}
      <Overlay
        open={isOpen}
        onClose={onClose || (() => {})}
        variant="drawer-left"
        ariaLabel="Navigation menu"
        maxWidthClass="w-72 max-w-[85vw]"
        zIndexClass="z-50 md:hidden"
        backdropClassName="bg-black/75"
        panelClassName="bg-white dark:bg-[#0c0f17] border-r border-slate-200 dark:border-slate-800 shadow-2xl animate-in slide-in-from-left duration-200 transition-colors duration-150"
      >
        <aside className="h-full">{content}</aside>
      </Overlay>
    </>
  );
};

