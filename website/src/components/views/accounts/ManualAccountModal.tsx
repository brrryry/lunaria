'use client';

import React, { useState } from 'react';
import { Landmark, Loader2 } from 'lucide-react';
import { Overlay } from '@/components/ui/Overlay';
import { apiFetch } from '@/lib/apiClient';
import { usePreferences } from '@/context/PreferencesContext';

export interface ManualAccountModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

const ACCOUNT_TYPES = [
  { value: 'depository', label: 'Bank / Cash (Checking, Savings, Cash)' },
  { value: 'investment', label: 'Investment / Retirement (401k, IRA, Brokerage)' },
  { value: 'credit', label: 'Credit Card (e.g. Apple Card)' },
  { value: 'loan', label: 'Loan / Mortgage' },
  { value: 'other', label: 'Other Asset (Vehicle, Real Estate)' },
] as const;

export const ManualAccountModal: React.FC<ManualAccountModalProps> = ({
  open,
  onClose,
  onCreated,
}) => {
  const { preferences, currencySymbol } = usePreferences();
  const [name, setName] = useState('');
  const [institutionName, setInstitutionName] = useState('');
  const [type, setType] = useState<'depository' | 'credit' | 'loan' | 'investment' | 'other'>('investment');
  const [subtype, setSubtype] = useState('');
  const [balanceInput, setBalanceInput] = useState('');
  const [creditLimitInput, setCreditLimitInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !institutionName.trim()) return;

    const currentBalance = parseFloat(balanceInput);
    if (isNaN(currentBalance)) {
      setError('Please enter a valid balance');
      return;
    }

    const creditLimit =
      type === 'credit' && creditLimitInput.trim() !== ''
        ? parseFloat(creditLimitInput)
        : undefined;
    if (creditLimit !== undefined && (isNaN(creditLimit) || creditLimit < 0)) {
      setError('Please enter a valid credit limit');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);
      await apiFetch('/transactions/accounts', {
        method: 'POST',
        body: {
          name: name.trim(),
          institutionName: institutionName.trim(),
          type,
          subtype: subtype.trim() || undefined,
          currentBalance,
          creditLimit,
          isoCurrencyCode: preferences.currency || 'USD',
        },
      });
      setName('');
      setInstitutionName('');
      setSubtype('');
      setBalanceInput('');
      setCreditLimitInput('');
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create manual account');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Overlay
      open={open}
      onClose={() => !isSubmitting && onClose()}
      titleId="manual-account-modal-title"
      variant="modal"
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div className="space-y-1">
          <h3
            id="manual-account-modal-title"
            className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2"
          >
            <Landmark className="w-4 h-4 text-indigo-500" />
            <span>Add Manual Account</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Track accounts not linked via Plaid — like Fidelity, Apple Card, cash, or property.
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
              htmlFor="manual-acc-name"
              className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1"
            >
              Account Name
            </label>
            <input
              id="manual-acc-name"
              type="text"
              required
              placeholder="e.g. Fidelity 401(k), Apple Card, Cash"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={isSubmitting}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label
              htmlFor="manual-acc-inst"
              className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1"
            >
              Institution / Label
            </label>
            <input
              id="manual-acc-inst"
              type="text"
              required
              placeholder="e.g. Fidelity, Apple, Wallet"
              value={institutionName}
              onChange={(e) => setInstitutionName(e.target.value)}
              disabled={isSubmitting}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="manual-acc-type"
                className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1"
              >
                Account Type
              </label>
              <select
                id="manual-acc-type"
                value={type}
                onChange={(e) => setType(e.target.value as any)}
                disabled={isSubmitting}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
              >
                {ACCOUNT_TYPES.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="manual-acc-subtype"
                className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1"
              >
                Subtype (Optional)
              </label>
              <input
                id="manual-acc-subtype"
                type="text"
                placeholder="e.g. 401k, brokerage, cash"
                value={subtype}
                onChange={(e) => setSubtype(e.target.value)}
                disabled={isSubmitting}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className={type === 'credit' ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
            <div>
              <label
                htmlFor="manual-acc-balance"
                className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1"
              >
                Current Balance ({currencySymbol})
              </label>
              <input
                id="manual-acc-balance"
                type="number"
                step="0.01"
                required
                placeholder="0.00"
                value={balanceInput}
                onChange={(e) => setBalanceInput(e.target.value)}
                disabled={isSubmitting}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {type === 'credit' && (
              <div>
                <label
                  htmlFor="manual-acc-limit"
                  className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1"
                >
                  Credit Limit (Optional)
                </label>
                <input
                  id="manual-acc-limit"
                  type="number"
                  step="1"
                  min="0"
                  placeholder="e.g. 5000"
                  value={creditLimitInput}
                  onChange={(e) => setCreditLimitInput(e.target.value)}
                  disabled={isSubmitting}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            )}
          </div>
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
            <span>Add Account</span>
          </button>
        </div>
      </form>
    </Overlay>
  );
};
