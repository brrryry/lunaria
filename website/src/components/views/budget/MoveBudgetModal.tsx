'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, ArrowRight, Loader2 } from 'lucide-react';
import { CategoryBudgetEntry } from '@lunaria/types';
import { Overlay } from '@/components/ui/Overlay';
import { Money } from '@/components/ui/Money';
import { usePreferences } from '@/context/PreferencesContext';

export interface MoveBudgetModalProps {
  open: boolean;
  formattedMonth: string;
  expenseCategories: CategoryBudgetEntry[];
  initialFromCategory?: string | null;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (fromCategory: string, toCategory: string, amount: number) => Promise<void> | void;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export const MoveBudgetModal: React.FC<MoveBudgetModalProps> = ({
  open,
  formattedMonth,
  expenseCategories,
  initialFromCategory,
  isSubmitting,
  onClose,
  onConfirm,
}) => {
  const { currencySymbol } = usePreferences();
  const [fromCategory, setFromCategory] = useState<string>('');
  const [toCategory, setToCategory] = useState<string>('');
  const [amountInput, setAmountInput] = useState<string>('');

  useEffect(() => {
    if (!open || expenseCategories.length === 0) return;

    const initialFrom =
      (initialFromCategory &&
        expenseCategories.find(
          (c) => c.category.toLowerCase() === initialFromCategory.toLowerCase(),
        )) ||
      expenseCategories.find((c) => c.budgeted > 0) ||
      expenseCategories[0];

    const fromName = initialFrom?.category || '';

    const defaultTo =
      expenseCategories.find(
        (c) =>
          c.category !== fromName &&
          c.category.toLowerCase() === 'savings & investments',
      ) ||
      expenseCategories.find((c) => c.category !== fromName) ||
      null;

    setFromCategory(fromName);
    setToCategory(defaultTo?.category || '');
    setAmountInput(
      initialFrom && initialFrom.remaining > 0
        ? String(round2(initialFrom.remaining))
        : '',
    );
  }, [open, initialFromCategory, expenseCategories]);

  const fromEntry = useMemo(
    () => expenseCategories.find((c) => c.category === fromCategory) || null,
    [expenseCategories, fromCategory],
  );

  const toEntry = useMemo(
    () => expenseCategories.find((c) => c.category === toCategory) || null,
    [expenseCategories, toCategory],
  );

  const toOptions = useMemo(
    () => expenseCategories.filter((c) => c.category !== fromCategory),
    [expenseCategories, fromCategory],
  );

  const handleFromChange = (nextFrom: string) => {
    setFromCategory(nextFrom);
    if (nextFrom === toCategory) {
      const alt = expenseCategories.find((c) => c.category !== nextFrom);
      setToCategory(alt?.category || '');
    }
    const nextEntry = expenseCategories.find((c) => c.category === nextFrom);
    if (nextEntry && nextEntry.remaining > 0) {
      setAmountInput(String(round2(nextEntry.remaining)));
    }
  };

  const parsedAmount = round2(parseFloat(amountInput) || 0);
  const maxMovable = fromEntry ? round2(fromEntry.budgeted) : 0;
  const remainingMovable = fromEntry ? round2(fromEntry.remaining) : 0;
  const exceedsBudget = Boolean(fromEntry && parsedAmount > maxMovable);

  const isValid = Boolean(
    fromEntry &&
      toEntry &&
      fromCategory !== toCategory &&
      parsedAmount > 0 &&
      !exceedsBudget,
  );

  const nextFromBudget = fromEntry ? Math.max(0, round2(fromEntry.budgeted - parsedAmount)) : 0;
  const nextToBudget = toEntry ? round2(toEntry.budgeted + parsedAmount) : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid || isSubmitting) return;
    await onConfirm(fromCategory, toCategory, parsedAmount);
  };

  return (
    <Overlay
      open={open}
      onClose={() => !isSubmitting && onClose()}
      titleId="move-budget-modal-title"
      variant="modal"
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div className="space-y-1">
          <h3
            id="move-budget-modal-title"
            className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2"
          >
            <ArrowLeftRight className="w-4 h-4 text-indigo-500" />
            <span>Move Budget — {formattedMonth}</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Reallocate budgeted funds for {formattedMonth} only. Future months stay unchanged.
          </p>
        </div>

        <div className="space-y-3">
          <div>
            <label
              htmlFor="move-budget-from"
              className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1"
            >
              From
            </label>
            <select
              id="move-budget-from"
              value={fromCategory}
              onChange={(e) => handleFromChange(e.target.value)}
              disabled={isSubmitting}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              {expenseCategories.map((c) => (
                <option key={c.category} value={c.category}>
                  {c.category} (Budgeted: {currencySymbol}
                  {round2(c.budgeted).toLocaleString()} · Left: {currencySymbol}
                  {round2(c.remaining).toLocaleString()})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="move-budget-to"
              className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1"
            >
              To
            </label>
            <select
              id="move-budget-to"
              value={toCategory}
              onChange={(e) => setToCategory(e.target.value)}
              disabled={isSubmitting}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              {toOptions.map((c) => (
                <option key={c.category} value={c.category}>
                  {c.category} (Budgeted: {currencySymbol}
                  {round2(c.budgeted).toLocaleString()})
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="move-budget-amount"
                className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400"
              >
                Amount
              </label>
              <div className="flex items-center gap-1.5">
                {remainingMovable > 0 && (
                  <button
                    type="button"
                    onClick={() => setAmountInput(String(remainingMovable))}
                    disabled={isSubmitting}
                    className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/20 transition-colors cursor-pointer"
                  >
                    Move remaining ({currencySymbol}
                    {remainingMovable.toLocaleString()})
                  </button>
                )}
                {maxMovable > 0 && maxMovable !== remainingMovable && (
                  <button
                    type="button"
                    onClick={() => setAmountInput(String(maxMovable))}
                    disabled={isSubmitting}
                    className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                  >
                    Move all
                  </button>
                )}
              </div>
            </div>

            <div className="relative flex items-center">
              <span className="text-slate-400 dark:text-slate-500 absolute left-3 text-xs font-semibold">
                {currencySymbol}
              </span>
              <input
                id="move-budget-amount"
                type="number"
                step="0.01"
                min="0"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="0.00"
                disabled={isSubmitting}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-7 pr-3 py-2 text-sm font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {exceedsBudget && (
              <p className="mt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                Amount exceeds {fromCategory}&apos;s budgeted target ({currencySymbol}
                {maxMovable.toLocaleString()}).
              </p>
            )}
          </div>
        </div>

        {fromEntry && toEntry && parsedAmount > 0 && !exceedsBudget && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 p-3 space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Preview ({formattedMonth})
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-300 truncate pr-2">
                {fromEntry.category}
              </span>
              <span className="flex items-center gap-1.5 font-mono shrink-0">
                <Money amount={fromEntry.budgeted} className="text-slate-400 line-through" />
                <ArrowRight className="w-3 h-3 text-slate-400" />
                <Money amount={nextFromBudget} className="font-bold text-rose-600 dark:text-rose-400" />
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-300 truncate pr-2">
                {toEntry.category}
              </span>
              <span className="flex items-center gap-1.5 font-mono shrink-0">
                <Money amount={toEntry.budgeted} className="text-slate-400 line-through" />
                <ArrowRight className="w-3 h-3 text-slate-400" />
                <Money amount={nextToBudget} className="font-bold text-emerald-600 dark:text-emerald-400" />
              </span>
            </div>
          </div>
        )}

        <p className="text-[11px] text-slate-400 dark:text-slate-500">
          Applies to {formattedMonth} only · Total budget stays unchanged
        </p>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!isValid || isSubmitting}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
          >
            {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Move Money</span>
          </button>
        </div>
      </form>
    </Overlay>
  );
};
