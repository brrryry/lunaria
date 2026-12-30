'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Sidebar } from '@/components/Sidebar';
import { Header } from '@/components/Header';
import { NetWorthWidget } from '@/components/widgets/NetWorthWidget';
import { CashFlowWidget } from '@/components/widgets/CashFlowWidget';
import { InvestmentGraphWidget } from '@/components/widgets/InvestmentGraphWidget';
import { RecentTransactionsWidget } from '@/components/widgets/RecentTransactionsWidget';
import { SpendingBreakdownWidget } from '@/components/widgets/SpendingBreakdownWidget';
import { BudgetSnapshotWidget } from '@/components/widgets/BudgetSnapshotWidget';
import { UpcomingBillsWidget } from '@/components/widgets/UpcomingBillsWidget';
import { GoalsSnapshotWidget } from '@/components/widgets/GoalsSnapshotWidget';
import { OnboardingChecklistWidget } from '@/components/widgets/OnboardingChecklistWidget';
import { TransactionsView, TransactionsFilterPreset } from '@/components/views/TransactionsView';
import { InvestmentsView } from '@/components/views/InvestmentsView';
import { BudgetView } from '@/components/views/BudgetView';
import { GoalsView } from '@/components/views/GoalsView';
import { CashFlowView } from '@/components/views/CashFlowView';
import { RecurringView } from '@/components/views/RecurringView';
import { AccountsView } from '@/components/views/AccountsView';
import { SettingsView } from '@/components/views/SettingsView';
import { LoginView } from '@/components/views/LoginView';
import { PlaidConnectModal } from '@/components/PlaidConnectModal';
import { AiCopilotDrawer } from '@/components/ai/AiCopilotDrawer';
import { fetchAllTransactions } from '@/lib/transactions';
import { User, UserPreferences, WidgetConfig } from '@lunaria/types';
import { usePreferences } from '@/context/PreferencesContext';
import { API_BASE, apiFetch, onUnauthorized } from '@/lib/apiClient';
import {
  USER_STORAGE_KEYS,
  clearUserStorage,
  readRawStorage,
  readStorage,
  removeStorage,
  writeRawStorage,
  writeStorage,
} from '@/lib/storage';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import {
  Loader2,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Maximize2,
  Minimize2,
  Eye,
  EyeOff,
  RotateCcw,
  SlidersHorizontal,
  Check,
  ArrowUpRight,
} from 'lucide-react';

const DEFAULT_WIDGETS: WidgetConfig[] = [
  { id: 'net_worth', type: 'net_worth', title: 'Net Worth Overview', size: 'full', order: 0, visible: true },
  { id: 'budget_progress', type: 'budget_progress', title: 'Budget Snapshot', size: 'md', order: 1, visible: true },
  { id: 'recent_transactions', type: 'recent_transactions', title: 'Recent Activity', size: 'md', order: 2, visible: true },
  { id: 'recurring_expenses', type: 'recurring_expenses', title: 'Recurring & Bills', size: 'full', order: 3, visible: true },
  { id: 'goals_snapshot', type: 'goals_snapshot', title: 'Goals & Trips', size: 'md', order: 4, visible: true },
  { id: 'cash_flow', type: 'cash_flow', title: 'Cash Flow', size: 'md', order: 5, visible: false },
  { id: 'spending_summary', type: 'spending_summary', title: 'Spending Breakdown', size: 'md', order: 6, visible: false },
  { id: 'investment_graph', type: 'investment_graph', title: 'Investments', size: 'md', order: 7, visible: false },
];

const WIDGET_TARGET_TAB: Record<string, { tab: string; label: string }> = {
  net_worth: { tab: 'accounts', label: 'Accounts' },
  cash_flow: { tab: 'cashflow', label: 'Cash Flow' },
  spending_summary: { tab: 'budget', label: 'Budget' },
  investment_graph: { tab: 'investments', label: 'Investments' },
  recent_transactions: { tab: 'transactions', label: 'Transactions' },
  budget_progress: { tab: 'budget', label: 'Budget' },
  recurring_expenses: { tab: 'recurring', label: 'Recurring' },
  goals_snapshot: { tab: 'goals', label: 'Goals & Trips' },
};

const VALID_TABS = [
  'dashboard',
  'transactions',
  'recurring',
  'investments',
  'budget',
  'goals',
  'cashflow',
  'accounts',
  'settings',
] as const;

export default function DashboardPage() {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const { preferences, hydratePreferences, resetPreferences } = usePreferences();

  const [activeTab, setActiveTab] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash.replace('#', '');
      if (VALID_TABS.includes(hash as any)) {
        return hash;
      }
      const saved = readRawStorage(USER_STORAGE_KEYS.activeTab);
      if (saved && VALID_TABS.includes(saved as any)) {
        return saved;
      }
      const parsedPrefs = readStorage<Partial<UserPreferences> | null>(
        USER_STORAGE_KEYS.preferences,
        null,
      );
      if (parsedPrefs?.defaultTab && VALID_TABS.includes(parsedPrefs.defaultTab)) {
        return parsedPrefs.defaultTab;
      }
    }
    return 'dashboard';
  });

  // Apply backend defaultTab if user hasn't navigated via hash or localStorage
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hasHash = Boolean(window.location.hash.replace('#', ''));
    const hasSavedTab = Boolean(readRawStorage(USER_STORAGE_KEYS.activeTab));
    if (!hasHash && !hasSavedTab && preferences.defaultTab && VALID_TABS.includes(preferences.defaultTab)) {
      setActiveTab(preferences.defaultTab);
    }
  }, [preferences.defaultTab]);

  const handleSelectTab = useCallback((tab: string) => {
    if (VALID_TABS.includes(tab as any)) {
      setActiveTab(tab);
      if (typeof window !== 'undefined') {
        writeRawStorage(USER_STORAGE_KEYS.activeTab, tab);
        window.history.replaceState(null, '', `#${tab}`);
      }
    }
  }, []);

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.replace('#', '');
      if (VALID_TABS.includes(hash as any)) {
        setActiveTab(hash);
        writeRawStorage(USER_STORAGE_KEYS.activeTab, hash);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const [isCopilotOpen, setIsCopilotOpen] = useState(false);

  // Global keyboard shortcut: Cmd+K / Ctrl+K opens AI Copilot
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || preferences.showCopilot === false) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCopilotOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [preferences.showCopilot]);

  const [isPlaidModalOpen, setIsPlaidModalOpen] = useState(false);
  const [updateItem, setUpdateItem] = useState<{
    id: string;
    institutionName: string;
  } | null>(null);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [isLiveConnected, setIsLiveConnected] = useState<boolean>(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [txFilterPreset, setTxFilterPreset] = useState<TransactionsFilterPreset | null>(null);
  const fetchControllerRef = useRef<AbortController | null>(null);
  const fetchRequestIdRef = useRef(0);

  const navigateToTransactionsWithFilter = useCallback(
    (preset: Omit<TransactionsFilterPreset, 'key'>) => {
      setTxFilterPreset({ ...preset, key: Date.now() });
      handleSelectTab('transactions');
    },
    [handleSelectTab],
  );

  // Modular / Movable Dashboard Widgets State
  const [widgetsLayout, setWidgetsLayout] = useState<WidgetConfig[]>(() => {
    const saved = readStorage<WidgetConfig[] | null>(USER_STORAGE_KEYS.widgets, null);
    if (Array.isArray(saved) && saved.length > 0) {
      return saved;
    }
    return DEFAULT_WIDGETS;
  });
  const [isEditingLayout, setIsEditingLayout] = useState<boolean>(false);
  const [draggedWidgetId, setDraggedWidgetId] = useState<string | null>(null);
  const [dragOverWidgetId, setDragOverWidgetId] = useState<string | null>(null);

  const persistWidgetsLayout = useCallback(async (nextLayout: WidgetConfig[]) => {
    const normalized = nextLayout.map((w, idx) => ({ ...w, order: idx }));
    setWidgetsLayout(normalized);
    writeStorage(USER_STORAGE_KEYS.widgets, normalized);
    try {
      await apiFetch('/widgets', {
        method: 'PUT',
        body: { widgets: normalized },
      });
    } catch {
      // Offline / non-blocking
    }
  }, []);

  const moveWidget = (widgetId: string, direction: -1 | 1) => {
    const idx = widgetsLayout.findIndex((w) => w.id === widgetId);
    if (idx === -1) return;
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= widgetsLayout.length) return;
    const copy = [...widgetsLayout];
    const [removed] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, removed);
    persistWidgetsLayout(copy);
  };

  const toggleWidgetSize = (widgetId: string) => {
    const next = widgetsLayout.map((w) =>
      w.id === widgetId ? { ...w, size: (w.size === 'full' ? 'md' : 'full') as WidgetConfig['size'] } : w,
    );
    persistWidgetsLayout(next);
  };

  const toggleWidgetVisibility = (widgetId: string) => {
    const next = widgetsLayout.map((w) =>
      w.id === widgetId ? { ...w, visible: !w.visible } : w,
    );
    persistWidgetsLayout(next);
  };

  const resetWidgetsLayout = () => {
    persistWidgetsLayout(DEFAULT_WIDGETS);
  };

  const handleWidgetDrop = (targetId: string) => {
    if (!draggedWidgetId || draggedWidgetId === targetId) {
      setDraggedWidgetId(null);
      setDragOverWidgetId(null);
      return;
    }
    const fromIdx = widgetsLayout.findIndex((w) => w.id === draggedWidgetId);
    const toIdx = widgetsLayout.findIndex((w) => w.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const copy = [...widgetsLayout];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    persistWidgetsLayout(copy);
    setDraggedWidgetId(null);
    setDragOverWidgetId(null);
  };

  const handleWidgetCardClick = (e: React.MouseEvent, targetTab?: string) => {
    if (isEditingLayout || !targetTab) return;
    const targetEl = e.target as HTMLElement | null;
    if (!targetEl) return;
    // Do not hijack clicks on interactive controls or chart elements
    if (
      targetEl.closest(
        'button, a, input, select, textarea, [role="button"], .recharts-wrapper, [data-no-card-nav]',
      )
    ) {
      return;
    }
    handleSelectTab(targetTab);
  };

  const handleOpenNewPlaid = useCallback(() => {
    setUpdateItem(null);
    setIsPlaidModalOpen(true);
  }, []);

  const handleReconnectInstitution = useCallback(
    (inst: { id: string; name: string }) => {
      setUpdateItem({ id: inst.id, institutionName: inst.name });
      setIsPlaidModalOpen(true);
    },
    [],
  );


  // Fetch real data from backend
  const fetchDashboardData = useCallback(async () => {
    fetchControllerRef.current?.abort();
    const controller = new AbortController();
    fetchControllerRef.current = controller;
    const requestId = ++fetchRequestIdRef.current;

    setDashboardError(null);

    try {
      // Fetch accounts, paginated transactions, and widget layout in parallel with session credentials
      const [accData, allTransactions, wData] = await Promise.all([
        apiFetch<any[]>('/transactions/accounts', { signal: controller.signal }),
        fetchAllTransactions(API_BASE, { signal: controller.signal }),
        apiFetch<WidgetConfig[]>('/widgets', { signal: controller.signal }).catch(() => null),
      ]);

      if (requestId !== fetchRequestIdRef.current || controller.signal.aborted) {
        return;
      }

      setAccounts(accData || []);
      setIsLiveConnected(Boolean(accData && accData.length > 0));
      setTransactions(allTransactions);

      if (Array.isArray(wData) && wData.length > 0) {
        setWidgetsLayout(wData);
        writeStorage(USER_STORAGE_KEYS.widgets, wData);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        return;
      }
      if (requestId !== fetchRequestIdRef.current) {
        return;
      }
      console.warn('Backend API not yet reachable:', err);
      setDashboardError(
        err?.message || 'Unable to load your financial data. Please try again.',
      );
    }
  }, []);

  // Subscribe to global 401 unauthorized events
  useEffect(() => {
    return onUnauthorized(() => {
      fetchControllerRef.current?.abort();
      clearUserStorage();
      resetPreferences();
      setUser(null);
      setAccounts([]);
      setTransactions([]);
      setIsLiveConnected(false);
      setDashboardError(null);
    });
  }, [resetPreferences]);

  // Check authentication status on mount via HttpOnly session cookie
  useEffect(() => {
    async function checkAuth() {
      // Clean up legacy localStorage tokens
      removeStorage(USER_STORAGE_KEYS.legacyToken);

      try {
        const data = await apiFetch<{ user: User }>('/auth/me', {
          suppressUnauthorizedEvent: true,
        });
        setUser(data.user);
        hydratePreferences();
        fetchDashboardData();
      } catch (err) {
        console.warn('Could not verify auth session:', err);
        setUser(null);
      } finally {
        setIsAuthChecking(false);
      }
    }

    checkAuth();

    const handleTxUpdate = () => {
      fetchDashboardData();
    };
    window.addEventListener('lunaria:transactions_updated', handleTxUpdate);
    return () => {
      fetchControllerRef.current?.abort();
      window.removeEventListener('lunaria:transactions_updated', handleTxUpdate);
    };
  }, [fetchDashboardData, hydratePreferences]);

  const handleLoginSuccess = (_token: string, loggedInUser: User) => {
    removeStorage(USER_STORAGE_KEYS.legacyToken);
    setUser(loggedInUser);
    hydratePreferences();
    fetchDashboardData();
  };

  const handleSignOut = async () => {
    fetchControllerRef.current?.abort();
    clearUserStorage();
    resetPreferences();
    if (typeof window !== 'undefined') {
      document.cookie = 'lunaria_token=; path=/; max-age=0; SameSite=Lax';
    }
    try {
      await apiFetch('/auth/logout', {
        method: 'POST',
        suppressUnauthorizedEvent: true,
      });
    } catch {
      // Ignore logout request errors
    }
    setUser(null);
    setAccounts([]);
    setTransactions([]);
    setIsLiveConnected(false);
    setDashboardError(null);
  };

  // 1. Initial Authentication Check Loader
  if (isAuthChecking) {
    return (
      <div className="min-h-screen bg-[var(--background)] flex flex-col items-center justify-center text-slate-500 dark:text-slate-400">
        <div className="w-14 h-14 rounded-2xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center p-2.5 mb-3 shadow-xl shadow-purple-500/10 relative">
          <div className="absolute inset-0 rounded-2xl bg-gradient-to-tr from-purple-600/20 via-fuchsia-500/15 to-transparent blur-sm pointer-events-none" />
          <img src="/logo.png" alt="Lunaria" className="w-full h-full object-contain relative z-10 animate-pulse" />
        </div>
        <span className="text-xs font-medium tracking-wide text-slate-500 dark:text-slate-400">
          Verifying Lunaria session...
        </span>
      </div>
    );
  }


  // 2. Unauthenticated -> Show Login Screen
  if (!user) {
    return <LoginView onSuccess={handleLoginSuccess} />;
  }

  const userFirstName = user.fullName?.trim()
    ? user.fullName.trim().split(' ')[0]
    : user.email?.split('@')[0] || 'there';

  // 3. Authenticated -> Render Full Dashboard
  const renderActiveView = () => {
    switch (activeTab) {
      case 'transactions':
        return (
          <TransactionsView
            transactions={transactions}
            accounts={accounts}
            onTransactionsUpdated={() => fetchDashboardData()}
            initialFilter={txFilterPreset}
          />
        );
      case 'recurring':
        return (
          <RecurringView
            transactions={transactions}
            accounts={accounts}
          />
        );
      case 'investments':
        return (
          <InvestmentsView
            accounts={accounts}
            onOpenPlaid={handleOpenNewPlaid}
          />
        );
      case 'budget':
        return (
          <BudgetView
            onSelectCategory={(category, month) => {
              const [y, m] = month.split('-').map(Number);
              const lastDay = new Date(y, m, 0).getDate();
              navigateToTransactionsWithFilter({
                category,
                startDate: `${month}-01`,
                endDate: `${month}-${String(lastDay).padStart(2, '0')}`,
              });
            }}
          />
        );
      case 'goals':
        return (
          <GoalsView
            accounts={accounts}
            onRefresh={() => fetchDashboardData()}
          />
        );
      case 'cashflow':
        return (
          <CashFlowView
            transactions={transactions}
            onSelectCategory={(category) =>
              navigateToTransactionsWithFilter({ category })
            }
          />
        );
      case 'accounts':
        return (
          <AccountsView
            accounts={accounts}
            onOpenPlaid={handleOpenNewPlaid}
            onAccountUpdated={() => fetchDashboardData()}
            onReconnectInstitution={handleReconnectInstitution}
          />
        );
      case 'settings':
        return (
          <SettingsView
            onRefreshData={() => fetchDashboardData()}
            transactions={transactions}
          />
        );
      case 'dashboard':
      default: {
        const renderWidgetBody = (widgetId: string) => {
          switch (widgetId) {
            case 'net_worth':
              return <NetWorthWidget accounts={accounts} />;
            case 'cash_flow':
              return <CashFlowWidget transactions={transactions} defaultTimeframe="1M" />;
            case 'spending_summary':
              return (
                <SpendingBreakdownWidget
                  transactions={transactions}
                  defaultTimeframe="1M"
                  onSelectCategory={(category) =>
                    navigateToTransactionsWithFilter({ category })
                  }
                />
              );
            case 'investment_graph':
              return (
                <InvestmentGraphWidget
                  accounts={accounts}
                  onOpenPlaid={handleOpenNewPlaid}
                />
              );
            case 'recent_transactions':
              return (
                <RecentTransactionsWidget
                  transactions={transactions}
                  onViewAll={() => handleSelectTab('transactions')}
                />
              );
            case 'budget_progress':
              return <BudgetSnapshotWidget onNavigate={handleSelectTab} />;
            case 'recurring_expenses':
              return <UpcomingBillsWidget onNavigate={handleSelectTab} />;
            case 'goals_snapshot':
              return <GoalsSnapshotWidget onNavigate={handleSelectTab} />;
            default:
              return null;
          }
        };

        const visibleWidgets = widgetsLayout.filter((w) => isEditingLayout || w.visible);

        return (
          <div className="space-y-6">
            {/* 1. Header & Welcome Strip */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                  Welcome back, {userFirstName}
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isLiveConnected
                    ? `${accounts.length} connected account${accounts.length === 1 ? '' : 's'}`
                    : 'Link a bank account to start tracking'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0 max-w-full">
                {isEditingLayout ? (
                  <>
                    <button
                      type="button"
                      onClick={resetWidgetsLayout}
                      className="flex items-center gap-1.5 px-3 py-1.5 sm:py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer shadow-sm"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsEditingLayout(false)}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 sm:py-2 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 transition-all cursor-pointer shadow-sm"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Done</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsEditingLayout(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 sm:py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 hover:border-indigo-500/40 hover:text-indigo-600 dark:hover:text-indigo-400 transition-all cursor-pointer shadow-sm"
                    title="Reorder, resize, or hide dashboard cards"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Customize</span>
                  </button>
                )}
              </div>
            </div>

            {isEditingLayout && (
              <div className="px-4 py-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-xs text-indigo-700 dark:text-indigo-300 flex items-center justify-between gap-2">
                <span>
                  Drag and drop cards to reorder, toggle half/full width, or hide cards you don&apos;t need.
                </span>
              </div>
            )}

            <OnboardingChecklistWidget
              accountsCount={accounts.length}
              transactionsCount={transactions.length}
              onOpenPlaid={handleOpenNewPlaid}
              onNavigate={handleSelectTab}
            />

            {/* Modular Clickable & Movable Widget Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
              {visibleWidgets.map((widget, index) => {
                const targetInfo = WIDGET_TARGET_TAB[widget.id];
                const isFull = widget.size === 'full' || widget.size === 'lg';
                const isDragging = draggedWidgetId === widget.id;
                const isDragOver = dragOverWidgetId === widget.id && draggedWidgetId !== widget.id;

                return (
                  <div
                    key={widget.id}
                    draggable={isEditingLayout}
                    onDragStart={() => setDraggedWidgetId(widget.id)}
                    onDragOver={(e) => {
                      if (!isEditingLayout) return;
                      e.preventDefault();
                      setDragOverWidgetId(widget.id);
                    }}
                    onDragLeave={() => setDragOverWidgetId(null)}
                    onDrop={() => handleWidgetDrop(widget.id)}
                    onDragEnd={() => {
                      setDraggedWidgetId(null);
                      setDragOverWidgetId(null);
                    }}
                    onClick={(e) => handleWidgetCardClick(e, targetInfo?.tab)}
                    className={`relative group rounded-2xl transition-all duration-200 hover:z-20 ${
                      isFull ? 'lg:col-span-2' : 'lg:col-span-1'
                    } ${
                      !isEditingLayout && targetInfo
                        ? 'cursor-pointer hover:ring-2 hover:ring-indigo-500/30 dark:hover:ring-indigo-400/30'
                        : ''
                    } ${
                      isEditingLayout
                        ? 'border-2 border-dashed border-indigo-500/40 dark:border-indigo-400/40'
                        : ''
                    } ${isDragging ? 'opacity-40 scale-[0.99]' : ''} ${
                      isDragOver ? 'ring-2 ring-purple-500 scale-[1.01]' : ''
                    } ${!widget.visible ? 'opacity-50 grayscale' : ''}`}
                  >
                    {/* Edit Controls Toolbar */}
                    {isEditingLayout && (
                      <div
                        data-no-card-nav="true"
                        className="flex items-center justify-between px-3 py-1.5 mb-1.5 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-indigo-500/30 shadow-sm text-xs"
                      >
                        <div className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200 cursor-grab active:cursor-grabbing">
                          <GripVertical className="w-4 h-4 text-indigo-500" />
                          <span>{widget.title}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => moveWidget(widget.id, -1)}
                            disabled={index === 0}
                            className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            title="Move Earlier"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveWidget(widget.id, 1)}
                            disabled={index === visibleWidgets.length - 1}
                            className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            title="Move Later"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleWidgetSize(widget.id)}
                            className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title={isFull ? 'Switch to Half Width' : 'Switch to Full Width'}
                          >
                            {isFull ? (
                              <Minimize2 className="w-3.5 h-3.5" />
                            ) : (
                              <Maximize2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleWidgetVisibility(widget.id)}
                            className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title={widget.visible ? 'Hide Card' : 'Show Card'}
                          >
                            {widget.visible ? (
                              <Eye className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Quick View Pill on Hover (when not editing) */}
                    {!isEditingLayout && targetInfo && (
                      <div className="pointer-events-none absolute bottom-3 right-3 z-20 opacity-0 group-hover:opacity-100 transition-opacity duration-150">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold bg-slate-900/80 dark:bg-slate-800/90 text-white shadow-sm">
                          <span>Open {targetInfo.label}</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </span>
                      </div>
                    )}

                    <div className="h-full">{renderWidgetBody(widget.id)}</div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      }
    }
  };

  return (
    <div className="flex h-[100dvh] max-h-[100dvh] w-full max-w-full min-w-0 bg-[var(--background)] text-[var(--foreground)] overflow-hidden transition-colors duration-150">
      {/* Sidebar Navigation */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={handleSelectTab}
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 max-w-full h-full overflow-hidden">
        <Header
          activeTab={activeTab}
          onOpenPlaid={handleOpenNewPlaid}
          user={user}
          onSignOut={handleSignOut}
          accounts={accounts}
          transactions={transactions}
          onSelectTab={handleSelectTab}
          onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
          onOpenCopilot={() => setIsCopilotOpen(true)}
        />

        {/* Scrollable View Area */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden min-w-0 max-w-full">
          <main className="p-3 sm:p-4 md:p-8 max-w-7xl mx-auto w-full min-w-0 pb-8">
            {dashboardError && (
              <ErrorBanner
                message={dashboardError}
                onRetry={fetchDashboardData}
                className="mb-4"
              />
            )}
            {renderActiveView()}
          </main>
        </div>
      </div>

      {/* AI Financial Copilot Slide-over Drawer */}
      <AiCopilotDrawer
        isOpen={isCopilotOpen}
        onClose={() => setIsCopilotOpen(false)}
        userCurrency={user?.currency || 'USD'}
      />

      {/* Modals */}
      <PlaidConnectModal
        isOpen={isPlaidModalOpen}
        onClose={() => {
          setIsPlaidModalOpen(false);
          setUpdateItem(null);
        }}
        onConnected={() => fetchDashboardData()}
        onViewAccounts={() => {
          setIsPlaidModalOpen(false);
          setUpdateItem(null);
          handleSelectTab('accounts');
        }}
        userId={user?.id}
        updateItem={updateItem}
      />
    </div>
  );
}
