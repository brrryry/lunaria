'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  X,
  Loader2,
  EyeOff,
  Eye,
  Clock,
  Receipt,
  ExternalLink,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';
import type { BudgetEnvelopeTransaction, Category } from '@lunaria/types';
import { ApiError, apiFetch } from '@/lib/apiClient';
import { Overlay } from '@/components/ui/Overlay';
import { Money } from '@/components/ui/Money';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { stepMonth } from './utils';

export interface EnvelopeTransactionsDrawerProps {
  category: string;
  month: string;
  formattedMonth: string;
  categories: Category[];
  onClose: () => void;
  onChanged: () => void;
  onOpenFullTransactions?: (category: string, month: string) => void;
}

export const EnvelopeTransactionsDrawer: React.FC<EnvelopeTransactionsDrawerProps> = ({
  category,
  month,
  formattedMonth,
  categories,
  onClose,
  onChanged,
  onOpenFullTransactions,
}) => {
  const [items, setItems] = useState<BudgetEnvelopeTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTransactions = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await apiFetch<BudgetEnvelopeTransaction[]>(
        `/budget/transactions?month=${encodeURIComponent(month)}&category=${encodeURIComponent(category)}`,
      );
      setItems(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to load envelope transactions:', err);
      setError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Failed to load envelope transactions.',
      );
    } finally {
      setLoading(false);
    }
  }, [category, month]);

  useEffect(() => {
    loadTransactions();
  }, [loadTransactions]);

  const handleToggleExclude = async (tx: BudgetEnvelopeTransaction) => {
    try {
      setBusyId(tx.id);
      setError(null);
      const nextVal = !tx.excludeFromBudget;
      await apiFetch(`/budget/transactions/${tx.id}/exclude`, {
        method: 'PATCH',
        body: { excludeFromBudget: nextVal },
      });
      setItems((prev) =>
        prev.map((item) =>
          item.id === tx.id ? { ...item, excludeFromBudget: nextVal } : item,
        ),
      );
      onChanged();
    } catch (err) {
      console.error('Failed to toggle transaction budget exclusion:', err);
      setError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Failed to update transaction exclusion.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleRecategorize = async (tx: BudgetEnvelopeTransaction, newCategory: string) => {
    if (!newCategory || newCategory === tx.category) return;
    try {
      setBusyId(tx.id);
      setError(null);
      await apiFetch(`/transactions/${tx.id}/category`, {
        method: 'PATCH',
        body: { category: newCategory },
      });
      setItems((prev) => prev.filter((item) => item.id !== tx.id));
      onChanged();
    } catch (err) {
      console.error('Failed to recategorize transaction:', err);
      setError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Failed to recategorize transaction.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateBudgetMonth = async (
    tx: BudgetEnvelopeTransaction,
    nextMonth: string | null,
  ) => {
    try {
      setBusyId(tx.id);
      setError(null);
      await apiFetch(`/budget/transactions/${tx.id}/budget-month`, {
        method: 'PATCH',
        body: { budgetMonth: nextMonth },
      });
      const effectiveMonth = nextMonth || tx.date.slice(0, 7);
      if (effectiveMonth !== month) {
        setItems((prev) => prev.filter((item) => item.id !== tx.id));
      } else {
        setItems((prev) =>
          prev.map((item) =>
            item.id === tx.id ? { ...item, budgetMonth: nextMonth } : item,
          ),
        );
      }
      onChanged();
    } catch (err) {
      console.error('Failed to update budget month:', err);
      setError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Failed to update transaction budget month.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const includedTotal = items
    .filter((i) => !i.excludeFromBudget)
    .reduce((sum, i) => sum + Math.abs(i.amount), 0);
  const excludedCount = items.filter((i) => i.excludeFromBudget).length;
  const pendingCount = items.filter((i) => i.pending).length;

  return (
    <Overlay
      open={true}
      onClose={onClose}
      variant="drawer-right"
      maxWidthClass="max-w-lg"
      titleId="envelope-drawer-title"
      panelClassName="bg-white dark:bg-slate-950 border-l border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl"
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-indigo-500 shrink-0" />
            <h3
              id="envelope-drawer-title"
              className="text-sm font-extrabold text-slate-900 dark:text-white truncate"
            >
              {category}
            </h3>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {formattedMonth} · <Money amount={includedTotal} /> counted
            {pendingCount > 0 ? ` · ${pendingCount} pending` : ''}
            {excludedCount > 0 ? ` · ${excludedCount} excluded` : ''}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {onOpenFullTransactions && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFullTransactions(category, month);
              }}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 inline-flex items-center gap-1 cursor-pointer"
              title="Open in Transactions view"
            >
              <span>All</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {error && (
        <div className="px-5 pt-3">
          <ErrorBanner message={error} onRetry={loadTransactions} />
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-500 mb-2" />
              <span className="text-xs">Loading envelope transactions...</span>
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 px-6 text-center text-xs text-slate-500">
              No transactions found in <strong>{category}</strong> for {formattedMonth}.
            </div>
          ) : (
            items.map((tx) => {
              const isBusy = busyId === tx.id;
              return (
                <div
                  key={tx.id}
                  className={`px-5 py-3.5 flex flex-col gap-2 transition-colors ${
                    tx.excludeFromBudget
                      ? 'bg-slate-50/70 dark:bg-slate-900/40 opacity-65'
                      : 'hover:bg-slate-50/60 dark:hover:bg-slate-900/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`text-xs font-bold truncate ${
                            tx.excludeFromBudget
                              ? 'line-through text-slate-500'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {tx.merchantName || tx.name}
                        </span>
                        {tx.pending && (
                          <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 inline-flex items-center gap-0.5">
                            <Clock className="w-2.5 h-2.5" />
                            Pending
                          </span>
                        )}
                        {tx.excludeFromBudget && (
                          <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                            Excluded
                          </span>
                        )}
                        {tx.budgetMonth && tx.budgetMonth !== tx.date.slice(0, 7) && (
                          <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-300">
                            Moved from {tx.date.slice(0, 7)}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {tx.date}
                        {tx.accountName ? ` · ${tx.accountName}` : ''}
                      </div>
                    </div>
                    <Money
                      amount={Math.abs(tx.amount)}
                      className={`text-xs font-mono font-extrabold shrink-0 ${
                        tx.excludeFromBudget
                          ? 'line-through text-slate-400'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    />
                  </div>

                  {/* Quick Actions: Recategorize & Exclude from Budget */}
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <select
                      aria-label="Change category"
                      disabled={isBusy}
                      value={tx.category}
                      onChange={(e) => handleRecategorize(tx, e.target.value)}
                      className="text-[11px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1 text-slate-700 dark:text-slate-300 max-w-[200px] cursor-pointer disabled:opacity-50"
                    >
                      <option value={tx.category}>{tx.category}</option>
                      {categories
                        .filter((c) => c.name.toLowerCase() !== tx.category.toLowerCase())
                        .map((c) => (
                          <option key={c.id} value={c.name}>
                            {c.name}
                          </option>
                        ))}
                    </select>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!tx.budgetMonth ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleUpdateBudgetMonth(tx, stepMonth(month, 1))}
                          className="px-2 py-1 rounded-lg text-[11px] font-semibold border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 hover:border-indigo-500/30 transition-all inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          title={`Count this transaction in ${stepMonth(month, 1)} instead of ${month}`}
                        >
                          <span>Next month</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleUpdateBudgetMonth(tx, null)}
                          className="px-2 py-1 rounded-lg text-[11px] font-semibold border border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-500/20 transition-all inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          title="Reset budget month back to actual transaction date"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reset month</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleExclude(tx)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-all inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                          tx.excludeFromBudget
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/20'
                            : 'border-slate-200 dark:border-slate-800 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-500/30'
                        }`}
                        title={
                          tx.excludeFromBudget
                            ? 'Include this transaction back in budget totals'
                            : 'Exclude one-off/reimbursed transaction from budget totals'
                        }
                      >
                        {tx.excludeFromBudget ? (
                          <>
                            <Eye className="w-3 h-3" />
                            <span>Include</span>
                          </>
                        ) : (
                          <>
                            <EyeOff className="w-3 h-3" />
                            <span>Exclude</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
      </div>
    </Overlay>
  );
};
