'use client';

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Search,
  Filter,
  Landmark,
  Calendar,
  Tag,
  ReceiptText,
  ChevronDown,
  Clock,
  RotateCcw,
  ArrowLeftRight,
  X,
  Download,
  Plane,
  Flag,
  Plus,
  StickyNote,
  Scissors,
  Trash2,
} from 'lucide-react';
import { isTransferOrCreditCardPayment, getTransactionDisplayCategory } from '@/lib/transactions';
import { downloadCsv } from '@/lib/exportCsv';
import { CategoryPickerModal } from '../CategoryPickerModal';
import { TransactionsReviewWidget } from '../TransactionsReviewWidget';
import { ManualTransactionModal } from './transactions/ManualTransactionModal';
import { SplitTransactionModal } from './transactions/SplitTransactionModal';
import { Overlay } from '@/components/ui/Overlay';
import type { Category, GoalProgress } from '@lunaria/types';

export interface TransactionsFilterPreset {
  category?: string;
  startDate?: string;
  endDate?: string;
  key?: number;
}

interface TransactionsViewProps {
  transactions: any[];
  accounts: any[];
  onTransactionsUpdated?: () => void | Promise<void>;
  initialFilter?: TransactionsFilterPreset | null;
}

type DateFilterOption = 'all' | '7d' | '30d' | 'quarter' | 'year' | 'custom';

import { apiFetch } from '@/lib/apiClient';
import { Money } from '@/components/ui/Money';
import { ErrorBanner } from '@/components/ui/ErrorBanner';

function isUnreviewedTransaction(tx: any): boolean {
  const raw = (tx.category || '').trim().toLowerCase();
  return (
    !raw ||
    raw === 'uncategorized' ||
    raw === 'general' ||
    raw === 'other' ||
    raw === 'services' ||
    raw === 'general_services'
  );
}

export const TransactionsView: React.FC<TransactionsViewProps> = ({
  transactions = [],
  accounts = [],
  onTransactionsUpdated,
  initialFilter,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [isManualTxOpen, setIsManualTxOpen] = useState(false);
  const [splitTx, setSplitTx] = useState<any | null>(null);
  const [noteTx, setNoteTx] = useState<any | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>(
    initialFilter?.category || 'all',
  );
  const [selectedAccount, setSelectedAccount] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<DateFilterOption>(
    initialFilter?.startDate || initialFilter?.endDate ? 'custom' : 'all',
  );
  const [customStartDate, setCustomStartDate] = useState(
    initialFilter?.startDate || '',
  );
  const [customEndDate, setCustomEndDate] = useState(
    initialFilter?.endDate || '',
  );

  useEffect(() => {
    if (!initialFilter) return;
    if (initialFilter.category) {
      setSelectedCategory(initialFilter.category);
    }
    if (initialFilter.startDate || initialFilter.endDate) {
      setDateFilter('custom');
      setCustomStartDate(initialFilter.startDate || '');
      setCustomEndDate(initialFilter.endDate || '');
    } else if (initialFilter.category) {
      setDateFilter('all');
      setCustomStartDate('');
      setCustomEndDate('');
    }
    setNeedsReviewOnly(false);
  }, [initialFilter]);

  const [categoriesList, setCategoriesList] = useState<Category[]>([]);
  const [goalsList, setGoalsList] = useState<GoalProgress[]>([]);
  const [selectedGoalFilter, setSelectedGoalFilter] = useState<string>('all');
  const [selectedTxForCategory, setSelectedTxForCategory] = useState<any | null>(null);
  const [selectedTxForGoal, setSelectedTxForGoal] = useState<any | null>(null);
  const [goalDraftId, setGoalDraftId] = useState<string>('');
  const [goalDraftItemId, setGoalDraftItemId] = useState<string>('');
  const [goalDraftExclude, setGoalDraftExclude] = useState<boolean>(true);
  const [savingGoalTag, setSavingGoalTag] = useState(false);
  const [needsReviewOnly, setNeedsReviewOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fetch available categories and goals from backend
  const fetchCategories = useCallback(async () => {
    try {
      setError(null);
      const [cats, goals] = await Promise.all([
        apiFetch<Category[]>('/categories'),
        apiFetch<GoalProgress[]>('/goals').catch(() => [] as GoalProgress[]),
      ]);
      setCategoriesList(cats || []);
      setGoalsList(goals || []);
    } catch (err) {
      console.warn('Could not fetch categories from backend:', err);
      setError(err instanceof Error ? err.message : 'Failed to load categories');
    }
  }, []);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  // Compute date range boundaries based on selected option
  const dateRange = useMemo(() => {
    const now = new Date();
    const toYMD = (d: Date) => d.toISOString().split('T')[0];

    switch (dateFilter) {
      case '7d': {
        const start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        return { start: toYMD(start), end: toYMD(now), label: 'Last 7 Days' };
      }
      case '30d': {
        const start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        return { start: toYMD(start), end: toYMD(now), label: 'Last Month' };
      }
      case 'quarter': {
        const start = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
        return { start: toYMD(start), end: toYMD(now), label: 'Last Quarter' };
      }
      case 'year': {
        const start = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
        return { start: toYMD(start), end: toYMD(now), label: 'Last Year' };
      }
      case 'custom': {
        return {
          start: customStartDate || null,
          end: customEndDate || null,
          label:
            customStartDate && customEndDate
              ? `${customStartDate} to ${customEndDate}`
              : 'Custom Range',
        };
      }
      case 'all':
      default:
        return { start: null, end: null, label: 'All Time' };
    }
  }, [dateFilter, customStartDate, customEndDate]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    // 1. Add all system & user-configured categories from categoriesList
    categoriesList.forEach((c) => {
      if (c.name && c.name.trim()) set.add(c.name.trim());
    });
    // 2. Add resolved display categories from actual transactions
    transactions.forEach((t) => {
      const displayCat = getTransactionDisplayCategory(t);
      if (displayCat && displayCat !== 'Uncategorized') {
        set.add(displayCat);
      }
    });
    // Sort alphabetically for a clean select menu
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [transactions, categoriesList]);

  const unreviewedTransactions = useMemo(() => {
    return transactions.filter(isUnreviewedTransaction);
  }, [transactions]);

  // Filter transactions by search, category, account, date range, and review status
  const filtered = useMemo(() => {
    const q = searchTerm.toLowerCase();
    return transactions.filter((tx) => {
      const nameMatch =
        (tx.name || '').toLowerCase().includes(q) ||
        (tx.merchantName || '').toLowerCase().includes(q) ||
        (tx.notes || '').toLowerCase().includes(q);

      const displayCat = getTransactionDisplayCategory(tx);
      const catMatch =
        selectedCategory === 'all' ||
        tx.category === selectedCategory ||
        displayCat.toLowerCase() === selectedCategory.toLowerCase();

      const accMatch =
        selectedAccount === 'all' ||
        tx.accountId === selectedAccount ||
        tx.account === selectedAccount;

      const dateMatch =
        (!dateRange.start || (tx.date && tx.date >= dateRange.start)) &&
        (!dateRange.end || (tx.date && tx.date <= dateRange.end));

      const reviewMatch = !needsReviewOnly || isUnreviewedTransaction(tx);
      const goalMatch = selectedGoalFilter === 'all' || tx.goalId === selectedGoalFilter;

      return nameMatch && catMatch && accMatch && dateMatch && reviewMatch && goalMatch;
    });
  }, [
    transactions,
    searchTerm,
    selectedCategory,
    selectedAccount,
    dateRange,
    needsReviewOnly,
    selectedGoalFilter,
  ]);

  const totalSpent = filtered
    .filter((t) => Number(t.amount) > 0 && !isTransferOrCreditCardPayment(t))
    .reduce((sum, t) => sum + Number(t.amount), 0);

  const totalIncome = filtered
    .filter((t) => Number(t.amount) < 0 && !isTransferOrCreditCardPayment(t))
    .reduce((sum, t) => sum + Math.abs(Number(t.amount)), 0);

  const handleSelectCategory = async (
    newCategory: string,
    applyToAllMerchant: boolean,
  ) => {
    if (!selectedTxForCategory) return;

    try {
      setError(null);
      await apiFetch(`/transactions/${selectedTxForCategory.id}/category`, {
        method: 'PATCH',
        body: {
          category: newCategory,
          applyToAllMerchant,
        },
      });

      if (onTransactionsUpdated) {
        await onTransactionsUpdated();
      }
    } catch (err) {
      console.error('Failed to update category:', err);
      setError(err instanceof Error ? err.message : 'Failed to update category');
    }
  };

  const openGoalTagger = (tx: any) => {
    setSelectedTxForGoal(tx);
    const existingGoalId = tx.goalId || '';
    setGoalDraftId(existingGoalId);
    setGoalDraftItemId(tx.goalBudgetItemId || '');
    const matchedGoal = goalsList.find((g) => g.id === existingGoalId);
    setGoalDraftExclude(
      tx.excludeFromBudget !== undefined
        ? Boolean(tx.excludeFromBudget)
        : matchedGoal?.type === 'trip',
    );
  };

  const handleSaveGoalTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTxForGoal) return;
    setSavingGoalTag(true);
    setError(null);
    try {
      await apiFetch(`/transactions/${selectedTxForGoal.id}/goal`, {
        method: 'PATCH',
        body: {
          goalId: goalDraftId || null,
          goalBudgetItemId: goalDraftId && goalDraftItemId ? goalDraftItemId : null,
          excludeFromBudget: goalDraftId ? goalDraftExclude : false,
        },
      });
      setSelectedTxForGoal(null);
      if (onTransactionsUpdated) {
        await onTransactionsUpdated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to tag transaction');
    } finally {
      setSavingGoalTag(false);
    }
  };

  const handleCreateCategory = async (
    name: string,
    group: string,
    color: string,
  ): Promise<Category | null> => {
    try {
      setError(null);
      const created = await apiFetch<Category>('/categories', {
        method: 'POST',
        body: { name, group, color },
      });
      setCategoriesList((prev) => [...prev, created]);
      return created;
    } catch (err) {
      console.error('Failed to create category:', err);
      setError(err instanceof Error ? err.message : 'Failed to create category');
    }
    return null;
  };

  const isFiltered =
    searchTerm !== '' ||
    selectedCategory !== 'all' ||
    selectedAccount !== 'all' ||
    dateFilter !== 'all' ||
    needsReviewOnly;

  const resetFilters = () => {
    setSearchTerm('');
    setSelectedCategory('all');
    setSelectedAccount('all');
    setDateFilter('all');
    setCustomStartDate('');
    setCustomEndDate('');
    setNeedsReviewOnly(false);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200 max-w-full overflow-x-hidden">
      {/* View Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-2.5">
            <ReceiptText className="w-6 h-6 text-indigo-500 dark:text-indigo-400" />
            <span>Transactions</span>
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1">
            <span>
              Showing {filtered.length} of {transactions.length} synced transactions
            </span>
            {dateFilter !== 'all' && (
              <>
                <span>•</span>
                <span className="text-indigo-600 dark:text-indigo-300 bg-indigo-500/10 px-2 py-0.5 rounded-full border border-indigo-500/20 font-medium">
                  {dateRange.label}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Quick totals & Export for filtered period */}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-3 w-full sm:w-auto min-w-0">
          <div className="px-3 py-2 rounded-xl bg-slate-100/80 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-xs min-w-0">
            <span className="text-slate-500 block text-[10px] font-semibold uppercase truncate">
              Outflow ({dateRange.label})
            </span>
            <Money amount={totalSpent} className="font-bold text-slate-900 dark:text-slate-200 truncate block" />
          </div>
          <div className="px-3 py-2 rounded-xl bg-slate-100/80 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-xs min-w-0">
            <span className="text-slate-500 block text-[10px] font-semibold uppercase truncate">
              Inflow ({dateRange.label})
            </span>
            <Money amount={totalIncome} showSign className="font-bold text-emerald-600 dark:text-emerald-400 truncate block" />
          </div>
          <button
            type="button"
            onClick={() => {
              const acctMap = new Map(accounts.map((a) => [a.id, a.name]));
              const headers = [
                'Date',
                'Merchant / Name',
                'Description',
                'Account',
                'Category',
                'Subcategory',
                'Amount ($)',
                'Type',
                'Status',
                'Reviewed',
              ];
              const rows = filtered.map((tx) => {
                const amt = Number(tx.amount) || 0;
                const isTransfer = isTransferOrCreditCardPayment(tx);
                const typeLabel = isTransfer ? 'Transfer' : amt < 0 ? 'Income' : 'Expense';
                return [
                  tx.date || '',
                  tx.merchantName || tx.name || '',
                  tx.name || '',
                  acctMap.get(tx.accountId) || tx.accountName || '',
                  getTransactionDisplayCategory(tx),
                  tx.subCategory || '',
                  amt.toFixed(2),
                  typeLabel,
                  tx.pending ? 'Pending' : 'Posted',
                  tx.isReviewed ? 'Yes' : 'No',
                ];
              });
              const dateStamp = new Date().toISOString().split('T')[0];
              downloadCsv(`lunaria-transactions-${dateStamp}.csv`, headers, rows);
            }}
            disabled={filtered.length === 0}
            className="col-span-2 sm:col-span-1 flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 transition-all shadow-sm cursor-pointer disabled:opacity-50 shrink-0"
            title="Export filtered transactions to CSV"
          >
            <Download className="w-3.5 h-3.5 text-purple-500 dark:text-purple-400" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => setIsManualTxOpen(true)}
            disabled={accounts.length === 0}
            title={
              accounts.length === 0
                ? 'Add or link an account first'
                : 'Add a manual transaction'
            }
            className="col-span-2 sm:col-span-1 flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 transition-all shadow-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Transaction</span>
          </button>
        </div>
      </div>

      {/* Error Banner */}
      {error && <ErrorBanner message={error} onRetry={fetchCategories} />}

      {/* Transactions to Review Widget */}
      <TransactionsReviewWidget
        unreviewedTransactions={unreviewedTransactions}
        onSelectTransactionToCategorize={(tx) => setSelectedTxForCategory(tx)}
        isFilterActive={needsReviewOnly}
        onToggleReviewFilter={() => setNeedsReviewOnly((prev) => !prev)}
      />

      {/* Filter Toolbar */}
      <div className="glass-panel rounded-2xl p-3 sm:p-4 space-y-3 min-w-0 max-w-full overflow-hidden">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          {/* Search */}
          <div className="relative flex-1 min-w-0 w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search merchant, store, or description..."
              className="w-full bg-white dark:bg-[#0f1422] border border-slate-200 dark:border-slate-700/80 hover:border-slate-300 dark:hover:border-slate-600 rounded-xl pl-10 pr-9 py-2.5 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/30 transition-all shadow-sm"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Filter Dropdowns */}
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:flex lg:items-center gap-2 min-w-0 w-full lg:w-auto lg:shrink-0">
            {/* Date Range Preset Filter */}
            <div className="flex items-center justify-between gap-1.5 px-3 py-2.5 bg-white dark:bg-[#0f1422] hover:bg-slate-50 dark:hover:bg-[#13192b] border border-slate-200 dark:border-slate-700/80 hover:border-slate-300 dark:hover:border-slate-600 rounded-xl text-xs text-slate-800 dark:text-slate-200 min-w-0 lg:w-36 xl:w-40 shadow-sm transition-all group">
              <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                <Clock className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 shrink-0" />
                <select
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value as DateFilterOption)}
                  aria-label="Filter by date range"
                  className="appearance-none bg-transparent focus:outline-none text-slate-800 dark:text-slate-100 font-medium cursor-pointer text-xs w-full min-w-0 truncate pr-1"
                >
                  <option value="all" className="bg-white dark:bg-[#0f1422] text-slate-900 dark:text-slate-100 py-1.5">All Time</option>
                  <option value="7d" className="bg-white dark:bg-[#0f1422] text-slate-900 dark:text-slate-100 py-1.5">Last 7 Days</option>
                  <option value="30d" className="bg-white dark:bg-[#0f1422] text-slate-900 dark:text-slate-100 py-1.5">Last Month</option>
                  <option value="quarter" className="bg-white dark:bg-[#0f1422] text-slate-900 dark:text-slate-100 py-1.5">Last Quarter</option>
                  <option value="year" className="bg-white dark:bg-[#0f1422] text-slate-900 dark:text-slate-100 py-1.5">Last Year</option>
                  <option value="custom" className="bg-white dark:bg-[#0f1422] text-slate-900 dark:text-slate-100 py-1.5">Custom Range</option>
                </select>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0 pointer-events-none group-hover:text-slate-600 dark:group-hover:text-slate-200 transition-colors" />
            </div>

            {/* Category Filter */}
            <div className="flex items-center justify-between gap-1.5 px-3 py-2.5 bg-white dark:bg-[#0f1422] hover:bg-slate-50 dark:hover:bg-[#13192b] border border-slate-200 dark:border-slate-700/80 hover:border-slate-300 dark:hover:border-slate-600 rounded-xl text-xs text-slate-800 dark:text-slate-200 min-w-0 lg:w-44 xl:w-48 shadow-sm transition-all group">
              <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  aria-label="Filter by category"
                  className="appearance-none bg-transparent focus:outline-none text-slate-800 dark:text-slate-100 font-medium cursor-pointer text-xs w-full min-w-0 truncate pr-1"
                >
                  <option value="all" className="bg-white dark:bg-[#0f1422] text-slate-900 dark:text-slate-100 py-1.5">All Categories ({categories.length})</option>
                  {categories.map((c) => (
                    <option key={c} value={c} className="bg-white dark:bg-[#0f1422] text-slate-900 dark:text-slate-100 py-1.5">
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0 pointer-events-none group-hover:text-slate-600 dark:group-hover:text-slate-200 transition-colors" />
            </div>

            {/* Account Filter */}
            {accounts.length > 0 ? (
              <div className="flex items-center justify-between gap-1.5 px-3 py-2.5 bg-white dark:bg-[#0f1422] hover:bg-slate-50 dark:hover:bg-[#13192b] border border-slate-200 dark:border-slate-700/80 hover:border-slate-300 dark:hover:border-slate-600 rounded-xl text-xs text-slate-800 dark:text-slate-200 min-w-0 lg:w-48 xl:w-52 shadow-sm transition-all group">
                <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                  <Landmark className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <select
                    value={selectedAccount}
                    onChange={(e) => setSelectedAccount(e.target.value)}
                    aria-label="Filter by account"
                    className="appearance-none bg-transparent focus:outline-none text-slate-900 dark:text-slate-100 font-medium cursor-pointer text-xs w-full min-w-0 truncate pr-1"
                  >
                    <option value="all" className="bg-white dark:bg-[#0f1422] text-slate-900 dark:text-slate-100 py-1.5">All Accounts ({accounts.length})</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id} className="bg-white dark:bg-[#0f1422] text-slate-900 dark:text-slate-100 py-1.5">
                        {a.name} ({a.mask ? `••• ${a.mask}` : a.institutionName})
                      </option>
                    ))}
                  </select>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0 pointer-events-none group-hover:text-slate-200 transition-colors" />
              </div>
            ) : null}

            {goalsList.length > 0 && (
              <div className="flex items-center justify-between gap-1.5 px-3 py-2.5 bg-white dark:bg-[#0f1422] hover:bg-slate-50 dark:hover:bg-[#13192b] border border-slate-200 dark:border-slate-700/80 hover:border-slate-300 dark:hover:border-slate-600 rounded-xl text-xs text-slate-800 dark:text-slate-200 min-w-0 lg:w-44 shadow-sm transition-all group">
                <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                  <Flag className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                  <select
                    value={selectedGoalFilter}
                    onChange={(e) => setSelectedGoalFilter(e.target.value)}
                    aria-label="Filter by Goal or Trip"
                    className="appearance-none bg-transparent focus:outline-none text-slate-900 dark:text-slate-100 font-medium cursor-pointer text-xs w-full min-w-0 truncate pr-1"
                  >
                    <option value="all" className="bg-white dark:bg-[#0f1422] text-slate-900 dark:text-slate-100 py-1.5">
                      All Goals &amp; Trips
                    </option>
                    {goalsList.map((g) => (
                      <option key={g.id} value={g.id} className="bg-white dark:bg-[#0f1422] text-slate-900 dark:text-slate-100 py-1.5">
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0 pointer-events-none" />
              </div>
            )}
          </div>

          {/* Reset Filter Button */}
          {isFiltered && (
            <button
              type="button"
              onClick={resetFilters}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-[#0f1422] hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:border-slate-300 dark:hover:border-slate-600 transition-all shadow-sm self-start sm:self-auto shrink-0 cursor-pointer"
              title="Reset all filters"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>

        {/* Custom Date Pickers (Shown only when Custom Date Range is selected) */}
        {dateFilter === 'custom' && (
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center gap-3 text-xs animate-in fade-in duration-150 min-w-0">
            <span className="text-slate-600 dark:text-slate-400 font-medium">Custom Range:</span>
            <div className="flex items-center gap-2 min-w-0">
              <label className="text-slate-500 dark:text-slate-400 text-[11px] shrink-0">From:</label>
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1 text-slate-900 dark:text-slate-200 focus:outline-none focus:border-indigo-500 text-xs max-w-[140px]"
              />
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <label className="text-slate-500 dark:text-slate-400 text-[11px] shrink-0">To:</label>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1 text-slate-900 dark:text-slate-200 focus:outline-none focus:border-indigo-500 text-xs max-w-[140px]"
              />
            </div>
            {(customStartDate || customEndDate) && (
              <button
                type="button"
                onClick={() => {
                  setCustomStartDate('');
                  setCustomEndDate('');
                }}
                className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white underline shrink-0 cursor-pointer"
              >
                Clear Dates
              </button>
            )}
          </div>
        )}
      </div>

      {/* Transactions Table / List */}
      <div className="glass-panel rounded-2xl overflow-hidden min-w-0 max-w-full">
        <div className="divide-y divide-slate-200/80 dark:divide-slate-800/60">
          {filtered.length === 0 ? (
            <div className="py-16 text-center text-slate-500 text-xs space-y-2">
              <ReceiptText className="w-8 h-8 text-slate-400 dark:text-slate-600 mx-auto" />
              <div className="font-semibold text-slate-600 dark:text-slate-400">No transactions to display</div>
              <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                {transactions.length === 0
                  ? 'Connect a bank account to pull your transactions.'
                  : isFiltered
                  ? 'No transactions match the selected date range or filter criteria.'
                  : 'No transactions found.'}
              </p>
              {isFiltered && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600/15 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-600/25 border border-indigo-500/30 text-xs font-semibold transition-all cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset All Filters</span>
                </button>
              )}
            </div>
          ) : (
            filtered.map((tx) => {
              const rawAmount = Number(tx.amount) || 0;
              const isTransfer = isTransferOrCreditCardPayment(tx);
              const isIncome = rawAmount < 0 && !isTransfer;

              return (
                <div
                  key={tx.id || tx.plaidTransactionId}
                  className="flex items-center justify-between p-3 sm:p-4 hover:bg-slate-100/60 dark:hover:bg-slate-800/30 transition-colors gap-2 min-w-0"
                >
                  <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                    <div className="w-8 sm:w-10 h-8 sm:h-10 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0">
                      {isTransfer ? (
                        <ArrowLeftRight className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
                      ) : isIncome ? (
                        <Landmark className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Landmark className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate max-w-full">
                          {tx.name || tx.merchantName}
                        </span>
                        {tx.isManual && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 shrink-0">
                            Manual
                          </span>
                        )}
                        {tx.parentTransactionId && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20 shrink-0">
                            Split
                          </span>
                        )}
                      </div>
                      {tx.notes && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {tx.notes}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mt-0.5 text-xs text-slate-500 min-w-0">
                        {/* Interactive Category Badge */}
                        <button
                          type="button"
                          onClick={() => setSelectedTxForCategory(tx)}
                          className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-medium bg-slate-100 dark:bg-slate-800/70 hover:bg-slate-200 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700/60 hover:border-indigo-500/50 transition-all cursor-pointer group truncate max-w-[130px] sm:max-w-none shrink-0"
                          title="Click to edit category"
                        >
                          <Tag className="w-2.5 sm:w-3 h-2.5 sm:h-3 text-indigo-500 dark:text-indigo-400 group-hover:scale-110 transition-transform shrink-0" />
                          <span className="truncate">{getTransactionDisplayCategory(tx)}</span>
                          <ChevronDown className="w-2.5 h-2.5 text-slate-400 dark:text-slate-500 group-hover:text-slate-600 dark:group-hover:text-slate-300 shrink-0" />
                        </button>
                        <span className="hidden sm:inline">•</span>
                        {goalsList.length > 0 && (
                          <button
                            type="button"
                            onClick={() => openGoalTagger(tx)}
                            className={`inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-medium px-2 py-0.5 rounded-lg border transition-all cursor-pointer shrink-0 ${
                              tx.goalId
                                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                                : 'bg-slate-100/60 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-sky-500/40'
                            }`}
                            title="Assign to Goal or Trip budget"
                          >
                            {goalsList.find((g) => g.id === tx.goalId)?.type === 'trip' ? (
                              <Plane className="w-2.5 h-2.5 shrink-0" />
                            ) : (
                              <Flag className="w-2.5 h-2.5 shrink-0" />
                            )}
                            <span className="truncate max-w-[110px]">
                              {goalsList.find((g) => g.id === tx.goalId)?.name || 'Trip/Goal'}
                            </span>
                          </button>
                        )}
                        <span className="flex items-center gap-1 text-[10px] sm:text-[11px] text-slate-500 shrink-0">
                          <Calendar className="w-3 h-3 text-slate-400 dark:text-slate-600 shrink-0" />
                          {tx.date}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setNoteTx(tx);
                            setNoteDraft(tx.notes || '');
                          }}
                          className={`inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-medium px-1.5 py-0.5 rounded-md border transition-colors cursor-pointer shrink-0 ${
                            tx.notes
                              ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25'
                              : 'bg-slate-100/60 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                          }`}
                          title={tx.notes ? 'Edit note' : 'Add note'}
                        >
                          <StickyNote className="w-2.5 h-2.5" />
                          <span>{tx.notes ? 'Note' : '+ Note'}</span>
                        </button>
                        {!tx.parentTransactionId ? (
                          <button
                            type="button"
                            onClick={() => setSplitTx(tx)}
                            className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-medium px-1.5 py-0.5 rounded-md border bg-slate-100/60 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-indigo-500/40 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer shrink-0"
                            title="Split transaction across multiple categories"
                          >
                            <Scissors className="w-2.5 h-2.5" />
                            <span>Split</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                setError(null);
                                await apiFetch(`/transactions/${tx.id}/split`, { method: 'DELETE' });
                                if (onTransactionsUpdated) onTransactionsUpdated();
                              } catch (err) {
                                setError(err instanceof Error ? err.message : 'Failed to unsplit transaction');
                              }
                            }}
                            className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-medium px-1.5 py-0.5 rounded-md border bg-purple-500/10 text-purple-600 dark:text-purple-300 border-purple-500/25 hover:bg-purple-500/20 transition-colors cursor-pointer shrink-0"
                            title="Merge split items back into original transaction"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            <span>Unsplit</span>
                          </button>
                        )}
                        {tx.isManual && !tx.parentTransactionId && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                setError(null);
                                await apiFetch(`/transactions/${tx.id}`, { method: 'DELETE' });
                                if (onTransactionsUpdated) onTransactionsUpdated();
                              } catch (err) {
                                setError(err instanceof Error ? err.message : 'Failed to delete manual transaction');
                              }
                            }}
                            className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-medium px-1.5 py-0.5 rounded-md border border-transparent text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer shrink-0"
                            title="Delete manual transaction"
                          >
                            <Trash2 className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0 ml-2">
                    {isTransfer ? (
                      <div className="flex flex-col items-end">
                        <Money
                          amount={rawAmount < 0 ? Math.abs(rawAmount) : -Math.abs(rawAmount)}
                          showSign
                          className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300"
                        />
                        <span className="text-[10px] text-indigo-600 dark:text-indigo-300 bg-indigo-500/15 border border-indigo-500/25 px-1.5 py-0.5 rounded font-medium mt-0.5">
                          Transfer
                        </span>
                      </div>
                    ) : (
                      <div
                        className={`text-xs sm:text-sm font-bold ${
                          isIncome ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-900 dark:text-slate-200'
                        }`}
                      >
                        <Money
                          amount={isIncome ? Math.abs(rawAmount) : -Math.abs(rawAmount)}
                          showSign
                        />
                      </div>
                    )}
                    {tx.pending && (
                      <span className="text-[10px] text-amber-600 dark:text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded font-medium mt-0.5 inline-block">
                        Pending
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Category Picker Modal */}
      <CategoryPickerModal
        isOpen={Boolean(selectedTxForCategory)}
        onClose={() => setSelectedTxForCategory(null)}
        transaction={selectedTxForCategory}
        categories={categoriesList}
        onSelectCategory={handleSelectCategory}
        onCreateCategory={handleCreateCategory}
      />

      {/* Goal / Trip Tagger Modal */}
      <Overlay
        open={Boolean(selectedTxForGoal)}
        onClose={() => setSelectedTxForGoal(null)}
        titleId="tx-goal-modal-title"
        maxWidthClass="max-w-md"
      >
        {selectedTxForGoal && (
          <form
            onSubmit={handleSaveGoalTag}
            className="rounded-2xl bg-white dark:bg-[#0e121b] border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3
                id="tx-goal-modal-title"
                className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2"
              >
                <Plane className="w-4 h-4 text-sky-500" />
                <span>Assign to Goal / Trip</span>
              </h3>
              <button
                type="button"
                onClick={() => setSelectedTxForGoal(null)}
                aria-label="Close"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {selectedTxForGoal.merchantName || selectedTxForGoal.name} · {selectedTxForGoal.date}
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                Goal or Trip
              </label>
              <select
                value={goalDraftId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setGoalDraftId(nextId);
                  setGoalDraftItemId('');
                  const matched = goalsList.find((g) => g.id === nextId);
                  setGoalDraftExclude(matched?.type === 'trip');
                }}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
              >
                <option value="">None (Unassigned)</option>
                {goalsList.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.type === 'trip' ? 'Trip' : 'Goal'})
                  </option>
                ))}
              </select>
            </div>

            {goalDraftId &&
              (goalsList.find((g) => g.id === goalDraftId)?.budgetItems.length ?? 0) > 0 && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                    Trip Sub-Budget Category
                  </label>
                  <select
                    value={goalDraftItemId}
                    onChange={(e) => setGoalDraftItemId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                  >
                    <option value="">General Trip Spend</option>
                    {goalsList
                      .find((g) => g.id === goalDraftId)
                      ?.budgetItems.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.name}
                        </option>
                      ))}
                  </select>
                </div>
              )}

            {goalDraftId && (
              <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={goalDraftExclude}
                  onChange={(e) => setGoalDraftExclude(e.target.checked)}
                />
                <span>
                  Exclude from regular monthly budget (recommended for trips so monthly averages stay accurate)
                </span>
              </label>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSelectedTxForGoal(null)}
                className="px-3.5 py-2 rounded-xl font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingGoalTag}
                className="px-4 py-2 rounded-xl font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 cursor-pointer"
              >
                {savingGoalTag ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        )}
      </Overlay>

      {/* Transaction Note Modal */}
      <Overlay
        open={Boolean(noteTx)}
        onClose={() => !isSavingNote && setNoteTx(null)}
        titleId="tx-note-modal-title"
        variant="modal"
        maxWidthClass="max-w-md"
      >
        {noteTx && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                setIsSavingNote(true);
                setError(null);
                await apiFetch(`/transactions/${noteTx.id}/notes`, {
                  method: 'PATCH',
                  body: { notes: noteDraft.trim() || null },
                });
                setNoteTx(null);
                if (onTransactionsUpdated) onTransactionsUpdated();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Failed to save note');
              } finally {
                setIsSavingNote(false);
              }
            }}
            className="p-5 space-y-4 text-xs"
          >
            <div className="space-y-1">
              <h3
                id="tx-note-modal-title"
                className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2"
              >
                <StickyNote className="w-4 h-4 text-amber-500" />
                <span>Transaction Note</span>
              </h3>
              <p className="text-slate-500 dark:text-slate-400 truncate">
                {noteTx.merchantName || noteTx.name} · {noteTx.date}
              </p>
            </div>

            <textarea
              rows={3}
              maxLength={500}
              placeholder="Add a memo, receipt details, or who this was split with..."
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              disabled={isSavingNote}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNoteTx(null)}
                disabled={isSavingNote}
                className="px-3.5 py-2 rounded-xl font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingNote}
                className="px-4 py-2 rounded-xl font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 cursor-pointer"
              >
                {isSavingNote ? 'Saving...' : 'Save Note'}
              </button>
            </div>
          </form>
        )}
      </Overlay>

      <ManualTransactionModal
        open={isManualTxOpen}
        accounts={accounts}
        categories={categoriesList}
        onClose={() => setIsManualTxOpen(false)}
        onCreated={() => {
          if (onTransactionsUpdated) onTransactionsUpdated();
        }}
      />

      <SplitTransactionModal
        open={Boolean(splitTx)}
        transaction={splitTx}
        categories={categoriesList}
        onClose={() => setSplitTx(null)}
        onSplitComplete={() => {
          if (onTransactionsUpdated) onTransactionsUpdated();
        }}
      />
    </div>
  );
};
