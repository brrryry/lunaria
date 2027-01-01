'use client';

import React, { useEffect, useState } from 'react';
import { Loader2, Plus, Scissors, Trash2 } from 'lucide-react';
import type { Category } from '@lunaria/types';
import { Overlay } from '@/components/ui/Overlay';
import { Money } from '@/components/ui/Money';
import { apiFetch } from '@/lib/apiClient';
import { usePreferences } from '@/context/PreferencesContext';

export interface SplitTransactionModalProps {
  open: boolean;
  transaction: any | null;
  categories: Category[];
  onClose: () => void;
  onSplitComplete: () => void;
}

interface SplitRowDraft {
  category: string;
  amount: string;
  notes: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export const SplitTransactionModal: React.FC<SplitTransactionModalProps> = ({
  open,
  transaction,
  categories,
  onClose,
  onSplitComplete,
}) => {
  const { currencySymbol } = usePreferences();
  const [rows, setRows] = useState<SplitRowDraft[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rawTotal = Number(transaction?.amount) || 0;
  const absTotal = round2(Math.abs(rawTotal));
  const totalSign = rawTotal < 0 ? -1 : 1;

  useEffect(() => {
    if (!open || !transaction) return;
    const half = round2(absTotal / 2);
    const remainder = round2(absTotal - half);
    const initialCat = transaction.category || 'Uncategorized';
    setRows([
      { category: initialCat, amount: String(half), notes: '' },
      { category: 'Uncategorized', amount: String(remainder), notes: '' },
    ]);
    setError(null);
  }, [open, transaction, absTotal]);

  const allocatedAbs = round2(
    rows.reduce((sum, r) => sum + (parseFloat(r.amount) || 0), 0),
  );
  const remainingAbs = round2(absTotal - allocatedAbs);

  const isValid =
    rows.length >= 2 &&
    Math.round(Math.abs(remainingAbs) * 100) === 0 &&
    rows.every((r) => (parseFloat(r.amount) || 0) > 0 && r.category.trim().length > 0);

  const handleSplitEvenly = () => {
    if (rows.length < 2) return;
    const base = round2(absTotal / rows.length);
    const last = round2(absTotal - base * (rows.length - 1));
    setRows((prev) =>
      prev.map((r, idx) => ({
        ...r,
        amount: String(idx === prev.length - 1 ? last : base),
      })),
    );
  };

  const handleAddRow = () => {
    if (rows.length >= 20) return;
    setRows((prev) => [
      ...prev,
      {
        category: 'Uncategorized',
        amount: remainingAbs > 0 ? String(remainingAbs) : '0',
        notes: '',
      },
    ]);
  };

  const handleRemoveRow = (idx: number) => {
    if (rows.length <= 2) return;
    setRows((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transaction || !isValid || isSubmitting) return;

    try {
      setIsSubmitting(true);
      setError(null);
      await apiFetch(`/transactions/${transaction.id}/split`, {
        method: 'POST',
        body: {
          splits: rows.map((r) => ({
            amount: round2((parseFloat(r.amount) || 0) * totalSign),
            category: r.category,
            notes: r.notes.trim() || undefined,
          })),
        },
      });
      onSplitComplete();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to split transaction');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Overlay
      open={open}
      onClose={() => !isSubmitting && onClose()}
      titleId="split-tx-modal-title"
      variant="modal"
      maxWidthClass="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <h3
              id="split-tx-modal-title"
              className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2"
            >
              <Scissors className="w-4 h-4 text-indigo-500" />
              <span>Split Transaction</span>
            </h3>
            {transaction && (
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {transaction.merchantName || transaction.name} · {transaction.date} · Total:{' '}
                <strong className="font-mono text-slate-800 dark:text-slate-200">
                  <Money amount={absTotal} />
                </strong>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={handleSplitEvenly}
            disabled={isSubmitting}
            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/20 shrink-0 cursor-pointer"
          >
            Split Evenly
          </button>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/20 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}

        <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
          {rows.map((row, idx) => (
            <div
              key={idx}
              className="grid grid-cols-12 gap-2 items-center bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5"
            >
              <div className="col-span-5">
                <select
                  value={row.category}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, category: e.target.value } : item,
                      ),
                    )
                  }
                  disabled={isSubmitting}
                  aria-label={`Split ${idx + 1} category`}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="Uncategorized">Uncategorized</option>
                  {categories
                    .slice()
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>

              <div className="col-span-3 relative flex items-center">
                <span className="text-slate-400 absolute left-2 text-[11px]">{currencySymbol}</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={row.amount}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, amount: e.target.value } : item,
                      ),
                    )
                  }
                  disabled={isSubmitting}
                  aria-label={`Split ${idx + 1} amount`}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-5 pr-2 py-1.5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="col-span-3">
                <input
                  type="text"
                  placeholder="Note"
                  maxLength={500}
                  value={row.notes}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, notes: e.target.value } : item,
                      ),
                    )
                  }
                  disabled={isSubmitting}
                  aria-label={`Split ${idx + 1} note`}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="col-span-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => handleRemoveRow(idx)}
                  disabled={rows.length <= 2 || isSubmitting}
                  className="p-1 text-slate-400 hover:text-rose-500 disabled:opacity-30 cursor-pointer"
                  title="Remove split row"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between text-xs pt-1">
          <button
            type="button"
            onClick={handleAddRow}
            disabled={rows.length >= 20 || isSubmitting}
            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Split Row</span>
          </button>

          <span
            className={`font-mono font-semibold ${
              Math.abs(remainingAbs) <= 0.01
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            Remaining: {currencySymbol}
            {remainingAbs.toFixed(2)}
          </span>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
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
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Save Split</span>
          </button>
        </div>
      </form>
    </Overlay>
  );
};
