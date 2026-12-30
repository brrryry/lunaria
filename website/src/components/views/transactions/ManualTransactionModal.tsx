'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, PlusCircle } from 'lucide-react';
import type { Category } from '@lunaria/types';
import { Overlay } from '@/components/ui/Overlay';
import { apiFetch } from '@/lib/apiClient';
import { usePreferences } from '@/context/PreferencesContext';

export interface ManualTransactionModalProps {
  open: boolean;
  accounts: any[];
  categories: Category[];
  onClose: () => void;
  onCreated: () => void;
}

export const ManualTransactionModal: React.FC<ManualTransactionModalProps> = ({
  open,
  accounts,
  categories,
  onClose,
  onCreated,
}) => {
  const { currencySymbol } = usePreferences();
  const [accountId, setAccountId] = useState('');
  const [txType, setTxType] = useState<'expense' | 'income'>('expense');
  const [amountInput, setAmountInput] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Uncategorized');
  const [notes, setNotes] = useState('');
  const [adjustBalance, setAdjustBalance] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (!accountId && accounts.length > 0) {
      const manualFirst = accounts.find((a) => a.isManual) || accounts[0];
      setAccountId(manualFirst.id);
    }
  }, [open, accounts, accountId]);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === accountId) || null,
    [accounts, accountId],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Math.abs(parseFloat(amountInput));
    if (!accountId || !name.trim() || isNaN(parsed) || parsed <= 0) {
      setError('Please enter a valid account, description, and positive amount');
      return;
    }

    const signedAmount = txType === 'income' ? -parsed : parsed;

    try {
      setIsSubmitting(true);
      setError(null);
      await apiFetch('/transactions', {
        method: 'POST',
        body: {
          accountId,
          name: name.trim(),
          amount: signedAmount,
          date,
          category,
          notes: notes.trim() || undefined,
          adjustAccountBalance: Boolean(selectedAccount?.isManual && adjustBalance),
        },
      });
      setAmountInput('');
      setName('');
      setNotes('');
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create transaction');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Overlay
      open={open}
      onClose={() => !isSubmitting && onClose()}
      titleId="manual-tx-modal-title"
      variant="modal"
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div className="space-y-1">
          <h3
            id="manual-tx-modal-title"
            className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2"
          >
            <PlusCircle className="w-4 h-4 text-indigo-500" />
            <span>Add Manual Transaction</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Log cash purchases, manual card charges, or deposits on any account.
          </p>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/20 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label
              htmlFor="manual-tx-account"
              className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1"
            >
              Account
            </label>
            <select
              id="manual-tx-account"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              disabled={isSubmitting}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.institutionName})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="manual-tx-type"
                className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1"
              >
                Type
              </label>
              <select
                id="manual-tx-type"
                value={txType}
                onChange={(e) => setTxType(e.target.value as 'expense' | 'income')}
                disabled={isSubmitting}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
              >
                <option value="expense">Expense (-)</option>
                <option value="income">Income / Deposit (+)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="manual-tx-amount"
                className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1"
              >
                Amount ({currencySymbol})
              </label>
              <input
                id="manual-tx-amount"
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="0.00"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                disabled={isSubmitting}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="manual-tx-date"
                className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1"
              >
                Date
              </label>
              <input
                id="manual-tx-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                disabled={isSubmitting}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label
                htmlFor="manual-tx-category"
                className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1"
              >
                Category
              </label>
              <select
                id="manual-tx-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                disabled={isSubmitting}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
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
          </div>

          <div>
            <label
              htmlFor="manual-tx-name"
              className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1"
            >
              Description / Merchant
            </label>
            <input
              id="manual-tx-name"
              type="text"
              required
              placeholder="e.g. Trader Joe's, Coffee, Freelance"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={isSubmitting}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label
              htmlFor="manual-tx-notes"
              className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1"
            >
              Notes (Optional)
            </label>
            <input
              id="manual-tx-notes"
              type="text"
              maxLength={500}
              placeholder="Optional memo or receipt note"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={isSubmitting}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {selectedAccount?.isManual && (
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={adjustBalance}
                onChange={(e) => setAdjustBalance(e.target.checked)}
                disabled={isSubmitting}
                className="rounded border-slate-300 dark:border-slate-700"
              />
              <span>Also update {selectedAccount.name} balance</span>
            </label>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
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
            disabled={isSubmitting}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-colors cursor-pointer disabled:opacity-50"
          >
            {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Add Transaction</span>
          </button>
        </div>
      </form>
    </Overlay>
  );
};
