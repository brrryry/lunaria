'use client';

import React, { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { usePreferences } from '@/context/PreferencesContext';
import { NewCategoryTargetInput } from './types';

export interface AddCategoryTargetFormProps {
  formattedMonth: string;
  adjustFutureMonths: boolean;
  onAdjustFutureChange: (value: boolean) => void;
  onSubmit: (input: NewCategoryTargetInput) => Promise<void> | void;
  onCancel: () => void;
}

export const AddCategoryTargetForm: React.FC<AddCategoryTargetFormProps> = ({
  formattedMonth,
  adjustFutureMonths,
  onAdjustFutureChange,
  onSubmit,
  onCancel,
}) => {
  const { currencySymbol } = usePreferences();
  const [name, setName] = useState<string>('');
  const [type, setType] = useState<'income' | 'expense'>('expense');
  const [amount, setAmount] = useState<string>('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) return;

    await onSubmit({ name: trimmedName, type, amount });
    setName('');
    setAmount('');
  };

  return (
    <div className="glass-panel rounded-2xl p-5 border border-indigo-500/30 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
          <span>Add Category Target for {formattedMonth}</span>
        </h3>
        <button
          onClick={onCancel}
          className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer"
        >
          Cancel
        </button>
      </div>

      <form
        onSubmit={handleSubmit}
        className="grid grid-cols-1 md:grid-cols-4 gap-3"
      >
        <div>
          <label className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 block mb-1">
            Category Name
          </label>
          <input
            type="text"
            placeholder="e.g. Travel, Gym, Coffee"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-indigo-500"
            required
          />
        </div>

        <div>
          <label className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 block mb-1">
            Type
          </label>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as 'income' | 'expense')}
            className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
          >
            <option value="expense">Expense</option>
            <option value="income">Income</option>
          </select>
        </div>

        <div>
          <label className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 block mb-1">
            Budgeted Amount ({currencySymbol})
          </label>
          <input
            type="number"
            step="0.01"
            min="0"
            placeholder="0.00"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div className="flex items-end">
          <button
            type="submit"
            className="w-full py-2 px-4 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 transition-all shadow-md shadow-indigo-600/20 cursor-pointer"
          >
            Save Category
          </button>
        </div>

        <div className="md:col-span-4 flex items-center justify-between pt-1 border-t border-slate-200 dark:border-slate-800/60">
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={adjustFutureMonths}
              onChange={(e) => onAdjustFutureChange(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-purple-600 focus:ring-purple-500 focus:ring-offset-0 cursor-pointer"
            />
            <span className="text-xs text-slate-700 dark:text-slate-300 font-semibold">
              Adjust future budget sheets
            </span>
            <span className="text-[11px] text-slate-500 hidden sm:inline">
              (automatically applies this category and target to all upcoming months)
            </span>
          </label>
        </div>
      </form>
    </div>
  );
};
