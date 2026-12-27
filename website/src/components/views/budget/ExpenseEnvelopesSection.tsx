'use client';

import React from 'react';
import {
  ArrowLeftRight,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  AlertTriangle,
  Repeat,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { CategoryBudgetEntry, Category } from '@lunaria/types';
import { Money } from '@/components/ui/Money';
import { usePreferences } from '@/context/PreferencesContext';
import { ExpenseFilter, ExpenseFilterCounts } from './types';
import { formatCurrency } from './utils';

export interface ExpenseEnvelopesSectionProps {
  categories: CategoryBudgetEntry[];
  categoryMetaMap: Map<string, Category>;
  totalActualExpenses: number;
  totalBudgetedExpenses: number;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  expenseFilter: ExpenseFilter;
  onExpenseFilterChange: (filter: ExpenseFilter) => void;
  expenseCounts: ExpenseFilterCounts;
  monthPacingPercent: number;
  selectedMonth: string;
  formattedMonth: string;
  onSelectCategory?: (category: string, month: string) => void;
  onInspectEnvelope?: (category: string) => void;
  onToggleRollover?: (category: CategoryBudgetEntry) => void;
  onMoveFromCategory?: (categoryName: string) => void;
  onRemoveOrphanedCategory?: (categoryName: string) => void;
  onBudgetChange: (categoryName: string, type: 'income' | 'expense', rawVal: string) => void;
  onBlurSave: (categoryName: string, type: 'income' | 'expense', value: number) => void;
}

export const ExpenseEnvelopesSection: React.FC<ExpenseEnvelopesSectionProps> = ({
  categories,
  categoryMetaMap,
  totalActualExpenses,
  totalBudgetedExpenses,
  isCollapsed,
  onToggleCollapse,
  expenseFilter,
  onExpenseFilterChange,
  expenseCounts,
  monthPacingPercent,
  selectedMonth,
  formattedMonth,
  onSelectCategory,
  onInspectEnvelope,
  onToggleRollover,
  onMoveFromCategory,
  onRemoveOrphanedCategory,
  onBudgetChange,
  onBlurSave,
}) => {
  const { currencySymbol } = usePreferences();
  const filterPills = [
    { id: 'all' as const, label: `All (${expenseCounts.all})` },
    { id: 'over' as const, label: `Over Budget (${expenseCounts.over})`, alert: expenseCounts.over > 0 },
    { id: 'near' as const, label: `Near Limit (${expenseCounts.near})` },
    { id: 'on_track' as const, label: `On Track (${expenseCounts.on_track})` },
    { id: 'unbudgeted' as const, label: `Unbudgeted (${expenseCounts.unbudgeted})` },
  ];

  return (
    <div className="glass-panel rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800/80 shadow-sm">
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-expanded={!isCollapsed}
        className="w-full text-left flex items-center justify-between px-5 py-4 bg-slate-50/70 dark:bg-slate-900/60 border-b border-slate-200/80 dark:border-slate-800/80 cursor-pointer select-none"
      >
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 flex items-center justify-center">
            <ArrowUpRight className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Expense Envelopes</h3>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                {categories.length}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Monthly limits, actual debits, and pacing against day-of-month
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right hidden sm:block">
            <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-400 block">
              Spent / Budgeted
            </span>
            <span className="text-sm font-extrabold font-mono text-slate-900 dark:text-white">
              <Money amount={totalActualExpenses} />
              <span className="text-slate-400 dark:text-slate-500 font-normal text-xs">
                {' '}/ <Money amount={totalBudgetedExpenses} />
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
        <>
          {/* Filter Pills */}
          <div className="px-5 py-3 bg-white/50 dark:bg-slate-950/30 border-b border-slate-100 dark:border-slate-800/60 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {filterPills.map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => onExpenseFilterChange(pill.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                    expenseFilter === pill.id
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700/70'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            <div className="text-[10px] text-slate-400 flex items-center gap-1.5">
              <span className="inline-block w-0.5 h-3 bg-slate-400 dark:bg-slate-500" />
              <span>Month pacing marker ({monthPacingPercent}%)</span>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
            {categories.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No expense envelopes match your active filter.
              </div>
            ) : (
              categories.map((cat) => {
                const meta = categoryMetaMap.get(cat.category.toLowerCase());
                const isOrphaned =
                  !categoryMetaMap.has(cat.category.toLowerCase()) &&
                  cat.category.toLowerCase() !== 'uncategorized';
                const remaining = cat.remaining;
                const isOver = remaining < 0;
                const isNearLimit = !isOver && cat.percentSpent >= 80 && cat.budgeted > 0;

                const progressColor = isOver
                  ? 'bg-rose-500'
                  : isNearLimit
                    ? 'bg-amber-500 dark:bg-amber-400'
                    : 'bg-emerald-500 dark:bg-emerald-400';

                return (
                  <div
                    key={cat.category}
                    className="group/row px-5 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-900/40 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    {/* Category Title + Group + 3M Avg */}
                    <div className="flex items-center gap-3 min-w-0 lg:w-1/4">
                      <span
                        className="w-3 h-3 rounded-full shrink-0 ring-2 ring-white dark:ring-slate-900 shadow-sm"
                        style={{ backgroundColor: meta?.color || '#6366f1' }}
                      />
                      <div className="min-w-0">
                        {onInspectEnvelope || onSelectCategory ? (
                          <button
                            type="button"
                            onClick={() =>
                              onInspectEnvelope
                                ? onInspectEnvelope(cat.category)
                                : onSelectCategory?.(cat.category, selectedMonth)
                            }
                            className="text-xs font-bold text-slate-900 dark:text-white hover:text-indigo-600 dark:hover:text-indigo-400 flex items-center gap-1 truncate cursor-pointer group/cat"
                            title={`Inspect ${cat.category} transactions for ${formattedMonth}`}
                          >
                            <span className="truncate">{cat.category}</span>
                            <ExternalLink className="w-3 h-3 opacity-0 group-hover/cat:opacity-100 transition-opacity shrink-0" />
                          </button>
                        ) : (
                          <span className="text-xs font-bold text-slate-900 dark:text-white block truncate">
                            {cat.category}
                          </span>
                        )}
                        <div className="flex items-center gap-1.5 text-[10px] text-slate-400 flex-wrap">
                          <span className="truncate">{meta?.group || 'Expense'}</span>
                          {isOrphaned && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                              Legacy
                            </span>
                          )}
                          {(cat.committedRecurring || 0) > 0 && (
                            <>
                              <span>·</span>
                              <span
                                className={`inline-flex items-center gap-0.5 font-semibold ${
                                  cat.isUnderfundedForRecurring
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-indigo-600 dark:text-indigo-400'
                                }`}
                                title={
                                  cat.isUnderfundedForRecurring
                                    ? 'Committed recurring bills exceed your budget target!'
                                    : `${cat.recurringCount || 1} recurring bill(s) mapped to this envelope`
                                }
                              >
                                {cat.isUnderfundedForRecurring ? (
                                  <AlertTriangle className="w-2.5 h-2.5" />
                                ) : (
                                  <Repeat className="w-2.5 h-2.5" />
                                )}
                                <span className="privacy-amount">${Math.round(cat.committedRecurring || 0)}</span> rec
                              </span>
                            </>
                          )}
                          {cat.rolloverEnabled && (cat.rolloverBalance || 0) > 0 && (
                            <>
                              <span>·</span>
                              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                +<span className="privacy-amount">${Math.round(cat.rolloverBalance || 0)}</span> rollover
                              </span>
                            </>
                          )}
                          {(cat.threeMonthAvg || 0) > 0 && (
                            <>
                              <span>·</span>
                              <span className="text-slate-500 dark:text-slate-400 font-medium">
                                3M avg <span className="privacy-amount">${cat.threeMonthAvg?.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                              </span>
                              {cat.budgeted === 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const avgVal = Math.round((cat.threeMonthAvg || 0) * 100) / 100;
                                    onBudgetChange(cat.category, 'expense', String(avgVal));
                                    onBlurSave(cat.category, 'expense', avgVal);
                                  }}
                                  className="px-2.5 py-1.5 min-h-[32px] rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/20 font-semibold cursor-pointer opacity-80 sm:opacity-0 sm:group-hover/row:opacity-100 transition-opacity"
                                  title="Set budget target to 3-month average"
                                >
                                  Use avg
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Pacing Progress Bar + Safe/Day */}
                    <div className="flex-1 max-w-md flex flex-col gap-1">
                      <div className="flex items-center gap-3">
                        <div className="relative flex-1 h-2.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                          {(cat.committedRecurring || 0) > 0 && (cat.effectiveBudget || cat.budgeted) > 0 && (
                            <div
                              className="absolute inset-y-0 left-0 bg-indigo-400/35 dark:bg-indigo-400/30 rounded-full"
                              style={{
                                width: `${Math.min(
                                  100,
                                  Math.round(
                                    ((cat.committedRecurring || 0) /
                                      (cat.effectiveBudget || cat.budgeted)) *
                                      100,
                                  ),
                                )}%`,
                              }}
                              title={`Committed recurring: $${formatCurrency(cat.committedRecurring || 0)}`}
                            />
                          )}
                          <div
                            className={`relative h-full rounded-full transition-all duration-300 ${progressColor}`}
                            style={{ width: `${Math.min(100, cat.percentSpent)}%` }}
                          />
                          {monthPacingPercent > 0 && monthPacingPercent < 100 && (
                            <div
                              className="absolute top-0 bottom-0 w-0.5 bg-slate-700/70 dark:bg-white/70 z-10"
                              style={{ left: `${monthPacingPercent}%` }}
                              title={`Month pacing: ${monthPacingPercent}% elapsed`}
                            />
                          )}
                        </div>
                        <span className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400 w-10 text-right shrink-0">
                          {cat.percentSpent}%
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span>
                          {(cat.safePerDay || 0) > 0 && !isOver ? (
                            <>
                              Safe: <Money amount={cat.safePerDay || 0} />/day
                            </>
                          ) : isOver ? (
                            'Over target'
                          ) : (
                            ''
                          )}
                        </span>
                        <div className="flex items-center gap-1 flex-wrap">
                          {onMoveFromCategory && cat.budgeted > 0 && (
                            <button
                              type="button"
                              onClick={() => onMoveFromCategory(cat.category)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 min-h-[32px] rounded opacity-70 sm:opacity-0 sm:group-hover/row:opacity-100 hover:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 transition-all cursor-pointer"
                              title={`Move unused budget from this category to another for ${formattedMonth} only`}
                            >
                              <ArrowLeftRight className="w-2.5 h-2.5" />
                              <span>Move</span>
                            </button>
                          )}
                          {onToggleRollover && (
                            <button
                              type="button"
                              onClick={() => onToggleRollover(cat)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] rounded transition-all cursor-pointer ${
                                cat.rolloverEnabled
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold'
                                  : 'opacity-70 sm:opacity-0 sm:group-hover/row:opacity-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400'
                              }`}
                              title={
                                cat.rolloverEnabled
                                  ? 'Rollover ON — unused funds carry into next month for this same category (ideal for sinking funds like car maintenance or annual bills)'
                                  : 'Enable rollover to carry unused funds into next month for this same category (for one-time surpluses, use Move instead)'
                              }
                            >
                              <RotateCcw className="w-2.5 h-2.5" />
                              <span>Rollover</span>
                            </button>
                          )}
                          {isOrphaned && onRemoveOrphanedCategory && (
                            <button
                              type="button"
                              onClick={() => onRemoveOrphanedCategory(cat.category)}
                              aria-label={`Remove or merge ${cat.category}`}
                              title="Remove or merge legacy category"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] rounded text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Remove</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Numbers & Inputs */}
                    <div className="flex flex-wrap sm:flex-nowrap items-center justify-between lg:justify-end gap-4">
                      {/* Budgeted Input */}
                      <div className="flex flex-col items-end">
                        <span className="text-[9px] uppercase text-slate-400 font-semibold lg:hidden mb-0.5">
                          Budgeted
                        </span>
                        <div className="relative inline-flex items-center">
                          <span className="text-slate-400 dark:text-slate-500 absolute left-2.5 text-xs">{currencySymbol}</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={cat.budgeted === 0 ? '' : cat.budgeted}
                            placeholder="0.00"
                            onChange={(e) => onBudgetChange(cat.category, 'expense', e.target.value)}
                            onBlur={(e) => onBlurSave(cat.category, 'expense', parseFloat(e.target.value) || 0)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.currentTarget.blur();
                              }
                            }}
                            className="w-28 bg-white dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 focus:border-indigo-500 rounded-xl py-1.5 pl-6 pr-2.5 text-right text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none transition-colors shadow-inner"
                          />
                        </div>
                      </div>

                      {/* Actual Spent */}
                      <div className="w-24 text-right">
                        <span className="text-[9px] uppercase text-slate-400 font-semibold block lg:hidden">
                          Spent
                        </span>
                        <Money
                          amount={cat.actual}
                          className="text-xs font-mono font-semibold text-slate-700 dark:text-slate-300"
                        />
                      </div>

                      {/* Remaining */}
                      <div className="w-24 text-right">
                        <span className="text-[9px] uppercase text-slate-400 font-semibold block lg:hidden">
                          Left
                        </span>
                        <Money
                          amount={remaining}
                          showSign
                          className={`text-xs font-mono font-bold ${
                            isOver
                              ? 'text-rose-600 dark:text-rose-400'
                              : remaining > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-400'
                          }`}
                        />
                      </div>

                      {/* Status Badge */}
                      <div className="w-24 text-right shrink-0">
                        <span
                          className={`text-[10px] font-semibold px-2.5 py-1 rounded-full border inline-block ${
                            isOver
                              ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20'
                              : isNearLimit
                                ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                                : cat.budgeted > 0
                                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                                  : 'bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700/50'
                          }`}
                        >
                          {isOver
                            ? 'Over Budget'
                            : isNearLimit
                              ? 'Near Limit'
                              : cat.budgeted > 0
                                ? 'On Track'
                                : 'Unbudgeted'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
};
