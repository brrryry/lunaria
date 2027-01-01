'use client';

import React from 'react';
import {
  ArrowDownLeft,
  ChevronDown,
  ChevronUp,
  ExternalLink,
} from 'lucide-react';
import { CategoryBudgetEntry, Category } from '@lunaria/types';
import { Money } from '@/components/ui/Money';
import { usePreferences } from '@/context/PreferencesContext';

export interface IncomeStreamsSectionProps {
  categories: CategoryBudgetEntry[];
  categoryMetaMap: Map<string, Category>;
  totalActualIncome: number;
  totalBudgetedIncome: number;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  selectedMonth: string;
  formattedMonth: string;
  onSelectCategory?: (category: string, month: string) => void;
  onBudgetChange: (categoryName: string, type: 'income' | 'expense', rawVal: string) => void;
  onBlurSave: (categoryName: string, type: 'income' | 'expense', value: number) => void;
}

export const IncomeStreamsSection: React.FC<IncomeStreamsSectionProps> = ({
  categories,
  categoryMetaMap,
  totalActualIncome,
  totalBudgetedIncome,
  isCollapsed,
  onToggleCollapse,
  selectedMonth,
  formattedMonth,
  onSelectCategory,
  onBudgetChange,
  onBlurSave,
}) => {
  const { currencySymbol } = usePreferences();
  return (
  <div className="glass-panel rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800/80 shadow-sm">
    <button
      type="button"
      onClick={onToggleCollapse}
      aria-expanded={!isCollapsed}
      className="w-full text-left flex items-center justify-between px-5 py-4 bg-slate-50/70 dark:bg-slate-900/60 border-b border-slate-200/80 dark:border-slate-800/80 cursor-pointer select-none"
    >
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
          <ArrowDownLeft className="w-4 h-4" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Income Streams</h3>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
              {categories.length}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Expected salary, dividends, and inflows
          </p>
        </div>
      </div>

      <div className="flex items-center gap-4">
        <div className="text-right hidden sm:block">
          <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-400 block">
            Received / Expected
          </span>
          <span className="text-sm font-extrabold font-mono text-emerald-600 dark:text-emerald-400">
            <Money amount={totalActualIncome} />
            <span className="text-slate-400 dark:text-slate-500 font-normal text-xs">
              {' '}/ <Money amount={totalBudgetedIncome} />
            </span>
          </span>
        </div>
        {isCollapsed ? (
          <ChevronDown className="w-4 h-4 text-slate-400" />
        ) : (
          <ChevronUp className="w-4 h-4 text-slate-400" />
        )}
      </div>
    </button>

    {!isCollapsed && (
      <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
        {categories.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No matching income categories.
          </div>
        ) : (
          categories.map((cat) => {
            const meta = categoryMetaMap.get(cat.category.toLowerCase());
            const diff = cat.actual - cat.budgeted;
            const isMet = cat.actual >= cat.budgeted && cat.budgeted > 0;
            const pct = cat.budgeted > 0 ? Math.min(100, Math.round((cat.actual / cat.budgeted) * 100)) : 0;

            return (
              <div
                key={cat.category}
                className="px-5 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-900/40 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0 sm:w-1/3">
                  <span
                    className="w-3 h-3 rounded-full shrink-0 ring-2 ring-white dark:ring-slate-900 shadow-sm"
                    style={{ backgroundColor: meta?.color || '#10b981' }}
                  />
                  <div className="min-w-0">
                    {onSelectCategory ? (
                      <button
                        type="button"
                        onClick={() => onSelectCategory(cat.category, selectedMonth)}
                        className="text-xs font-bold text-slate-900 dark:text-white hover:text-indigo-600 dark:hover:text-indigo-400 flex items-center gap-1 truncate cursor-pointer group/cat"
                        title={`View ${cat.category} transactions for ${formattedMonth}`}
                      >
                        <span className="truncate">{cat.category}</span>
                        <ExternalLink className="w-3 h-3 opacity-0 group-hover/cat:opacity-100 transition-opacity shrink-0" />
                      </button>
                    ) : (
                      <span className="text-xs font-bold text-slate-900 dark:text-white block truncate">
                        {cat.category}
                      </span>
                    )}
                    <span className="text-[10px] text-slate-400 block truncate">
                      {meta?.group || 'Income'}
                      {(cat.threeMonthAvg || 0) > 0 && (
                        <>
                          {' '}· 3M avg <span className="privacy-amount">${cat.threeMonthAvg?.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                        </>
                      )}
                    </span>
                  </div>
                </div>

                <div className="flex-1 flex flex-wrap sm:flex-nowrap items-center justify-between sm:justify-end gap-4">
                  {/* Progress Bar */}
                  <div className="w-full sm:w-32 hidden md:block">
                    <div className="h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  {/* Budgeted Input */}
                  <div className="flex flex-col items-end">
                    <span className="text-[9px] uppercase text-slate-400 font-semibold sm:hidden mb-0.5">
                      Planned
                    </span>
                    <div className="relative inline-flex items-center">
                      <span className="text-slate-400 dark:text-slate-500 absolute left-2.5 text-xs">{currencySymbol}</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={cat.budgeted === 0 ? '' : cat.budgeted}
                        placeholder="0.00"
                        onChange={(e) => onBudgetChange(cat.category, 'income', e.target.value)}
                        onBlur={(e) => onBlurSave(cat.category, 'income', parseFloat(e.target.value) || 0)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.currentTarget.blur();
                          }
                        }}
                        className="privacy-amount w-32 sm:w-36 bg-white dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 focus:border-emerald-500 rounded-xl py-1.5 pl-6 pr-2.5 text-right text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none transition-colors shadow-inner"
                      />
                    </div>
                  </div>

                  {/* Actual */}
                  <div className="w-24 text-right">
                    <span className="text-[9px] uppercase text-slate-400 font-semibold block sm:hidden">
                      Received
                    </span>
                    <Money
                      amount={cat.actual}
                      className="text-xs font-mono font-semibold text-slate-700 dark:text-slate-300"
                    />
                  </div>

                  {/* Variance */}
                  <div className="w-24 text-right">
                    <span className="text-[9px] uppercase text-slate-400 font-semibold block sm:hidden">
                      Diff
                    </span>
                    <Money
                      amount={diff}
                      showSign
                      className={`text-xs font-mono font-bold ${
                        diff >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                      }`}
                    />
                  </div>

                  {/* Status Badge */}
                  <div className="w-24 text-right shrink-0">
                    <span
                      className={`text-[10px] font-semibold px-2.5 py-1 rounded-full border inline-block ${
                        isMet
                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                          : cat.actual > 0
                            ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20'
                            : 'bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700/50'
                      }`}
                    >
                      {isMet ? 'Target Met' : cat.actual > 0 ? 'In Progress' : 'Pending'}
                    </span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    )}
  </div>
  );
};
