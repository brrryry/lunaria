'use client';

import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Sparkles,
  AlertCircle,
  CheckCircle2,
  Copy,
  Plus,
  Loader2,
  Calendar,
  Download,
  Search,
  ArrowUpDown,
  ArrowLeftRight,
  Wand2,
} from 'lucide-react';
import { Money } from '@/components/ui/Money';

export interface BudgetHeroProps {
  formattedMonth: string;
  isLoading: boolean;
  isCopying: boolean;
  isSmartSettingUp?: boolean;
  isSaving: boolean;
  saveStatus: string | null;
  hasBudgetData: boolean;
  canAutoFill: boolean;
  leftToBudget: number;
  totalBudgetedIncome: number;
  totalBudgetedExpenses: number;
  totalActualExpenses: number;
  totalActualIncome: number;
  totalCommittedRecurring?: number;
  safeToSpendPerDay?: number;
  daysRemainingInMonth?: number;
  projectedTotalExpenses?: number;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onCurrentMonth: () => void;
  onCopyPrevious: () => void;
  onSmartSetup?: () => void;
  onAutoFillFromAverages: () => void;
  onOpenAddCategory: () => void;
  onOpenMoveBudget: () => void;
  canMoveBudget: boolean;
  adjustFutureMonths: boolean;
  onAdjustFutureChange: (value: boolean) => void;
  onExportCsv: () => void;
  onToggleSectionOrder: () => void;
}

export const BudgetHero: React.FC<BudgetHeroProps> = ({
  formattedMonth,
  isLoading,
  isCopying,
  isSmartSettingUp,
  isSaving,
  saveStatus,
  hasBudgetData,
  canAutoFill,
  leftToBudget,
  totalBudgetedIncome,
  totalBudgetedExpenses,
  totalActualExpenses,
  totalActualIncome,
  totalCommittedRecurring = 0,
  safeToSpendPerDay = 0,
  daysRemainingInMonth = 0,
  projectedTotalExpenses = 0,
  searchQuery,
  onSearchChange,
  onPrevMonth,
  onNextMonth,
  onCurrentMonth,
  onCopyPrevious,
  onSmartSetup,
  onAutoFillFromAverages,
  onOpenAddCategory,
  onOpenMoveBudget,
  canMoveBudget,
  adjustFutureMonths,
  onAdjustFutureChange,
  onExportCsv,
  onToggleSectionOrder,
}) => {
  const isZeroBalanced = leftToBudget === 0 && totalBudgetedIncome > 0;
  const isOverAllocated = leftToBudget < 0;

  const allocationPercent =
    totalBudgetedIncome > 0
      ? Math.min(100, Math.round((totalBudgetedExpenses / totalBudgetedIncome) * 100))
      : 0;
  const actualSpentPercent =
    totalBudgetedExpenses > 0
      ? Math.min(100, Math.round((totalActualExpenses / totalBudgetedExpenses) * 100))
      : 0;
  const actualNet = totalActualIncome - totalActualExpenses;

  return (
    <>
      {/* Compact Month Navigation Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Zero-based envelope planning synced with your categories and recurring bills
        </p>

        {/* Month Selector & Edit Scope Controls */}
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div
            role="group"
            aria-label="Edit scope"
            className={`inline-flex items-center bg-white dark:bg-slate-900 border p-1 rounded-xl shadow-sm transition-colors ${
              adjustFutureMonths
                ? 'border-amber-500/50 dark:border-amber-500/40'
                : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            <button
              type="button"
              onClick={() => onAdjustFutureChange(false)}
              title={`Edits apply to ${formattedMonth} only — future months stay unchanged`}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                !adjustFutureMonths
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
              }`}
            >
              This month
            </button>
            <button
              type="button"
              onClick={() => onAdjustFutureChange(true)}
              title={`Edits apply to ${formattedMonth} and all future months`}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                adjustFutureMonths
                  ? 'bg-amber-500 text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
              }`}
            >
              This &amp; future
            </button>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1 rounded-xl shadow-sm">
          <button
            type="button"
            onClick={onPrevMonth}
            className="p-1.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
            title="Previous Month"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2 px-2 sm:px-3 text-xs font-bold text-slate-900 dark:text-white w-36 sm:w-44 justify-center shrink-0">
            {isLoading ? (
              <Loader2 className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 animate-spin shrink-0" />
            ) : (
              <Calendar className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
            )}
            <span className="truncate">{formattedMonth}</span>
          </div>

          <button
            type="button"
            onClick={onNextMonth}
            className="p-1.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
            title="Next Month"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onCurrentMonth}
            className="text-[11px] font-semibold text-purple-600 dark:text-purple-400 hover:text-purple-700 dark:hover:text-purple-300 hover:bg-purple-500/10 px-2.5 py-1 rounded-xl transition-all border border-purple-500/20 ml-0.5 sm:ml-1 cursor-pointer"
          >
            Today
          </button>
          </div>
        </div>
      </div>

      {adjustFutureMonths && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              Editing <strong>{formattedMonth} &amp; future months</strong> — changes to envelope targets will overwrite future budget sheets.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onAdjustFutureChange(false)}
            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-900 dark:text-amber-100 transition-colors cursor-pointer shrink-0"
          >
            Switch to this month only
          </button>
        </div>
      )}

      {/* Hero: Zero-Based Allocation Overview */}
      <div
        className={`glass-panel rounded-2xl p-5 sm:p-6 border-l-4 transition-all relative overflow-hidden ${
          isOverAllocated
            ? 'border-l-rose-500'
            : isZeroBalanced
              ? 'border-l-indigo-500'
              : 'border-l-emerald-500'
        }`}
      >
        <div className="flex flex-col xl:flex-row items-start xl:items-center justify-between gap-6">
          <div className="space-y-2 flex-1">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
              {isOverAllocated ? (
                <span className="text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4" /> Overallocated Budget
                </span>
              ) : isZeroBalanced ? (
                <span className="text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" /> Zero-Based Balanced
                </span>
              ) : (
                <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> Ready to Allocate
                </span>
              )}
            </div>

            <div className="flex items-baseline gap-3">
              <div
                className={`text-3xl sm:text-4xl font-extrabold tracking-tight font-mono ${
                  isOverAllocated
                    ? 'text-rose-600 dark:text-rose-400'
                    : isZeroBalanced
                      ? 'text-indigo-600 dark:text-indigo-300'
                      : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                <Money amount={leftToBudget} showSign />
              </div>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Left to Budget
              </span>
            </div>

            {/* Segmented Allocation Bar */}
            <div className="max-w-md pt-1">
              <div className="flex justify-between text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                <span>Assigned: {allocationPercent}% of Planned Income</span>
                <span>Spent: {actualSpentPercent}% of Budget</span>
              </div>
              <div className="h-2 bg-slate-200/80 dark:bg-slate-800 rounded-full overflow-hidden flex">
                <div
                  className={`h-full transition-all duration-500 ${
                    isOverAllocated ? 'bg-rose-500' : 'bg-indigo-500'
                  }`}
                  style={{ width: `${allocationPercent}%` }}
                />
              </div>
              {(totalCommittedRecurring > 0 || daysRemainingInMonth > 0) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 mt-2">
                  {totalCommittedRecurring > 0 && (
                    <span>
                      Recurring bills:{' '}
                      <strong className="font-mono text-slate-800 dark:text-slate-200">
                        <Money amount={totalCommittedRecurring} />/mo
                      </strong>
                    </span>
                  )}
                  {daysRemainingInMonth > 0 && (
                    <span>
                      Safe to spend:{' '}
                      <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                        <Money amount={safeToSpendPerDay} />/day
                      </strong>{' '}
                      ({daysRemainingInMonth}d left)
                    </span>
                  )}
                  {projectedTotalExpenses > 0 && totalBudgetedExpenses > 0 && (
                    <span>
                      Projected EOM:{' '}
                      <strong
                        className={`font-mono ${
                          projectedTotalExpenses > totalBudgetedExpenses
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <Money amount={projectedTotalExpenses} />
                      </strong>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 4 KPI Summary Tiles */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 w-full xl:w-auto">
            <div className="bg-white/90 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-3.5 rounded-xl shadow-sm">
              <span className="text-[10px] uppercase font-bold text-slate-400 block truncate">
                Planned Income
              </span>
              <Money
                amount={totalBudgetedIncome}
                className="text-sm sm:text-base font-extrabold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5 block"
              />
            </div>

            <div className="bg-white/90 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-3.5 rounded-xl shadow-sm">
              <span className="text-[10px] uppercase font-bold text-slate-400 block truncate">
                Budgeted Spend
              </span>
              <Money
                amount={totalBudgetedExpenses}
                className="text-sm sm:text-base font-extrabold font-mono text-slate-800 dark:text-slate-200 mt-0.5 block"
              />
            </div>

            <div className="bg-white/90 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-3.5 rounded-xl shadow-sm">
              <span className="text-[10px] uppercase font-bold text-slate-400 block truncate">
                Actual Spent
              </span>
              <Money
                amount={totalActualExpenses}
                className="text-sm sm:text-base font-extrabold font-mono text-rose-600 dark:text-rose-400 mt-0.5 block"
              />
            </div>

            <div className="bg-white/90 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-3.5 rounded-xl shadow-sm">
              <span className="text-[10px] uppercase font-bold text-slate-400 block truncate">
                Actual Net
              </span>
              <Money
                amount={actualNet}
                showSign
                className={`text-sm sm:text-base font-extrabold font-mono mt-0.5 block ${
                  actualNet >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              />
            </div>
          </div>
        </div>

        {/* Action & Search Toolbar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between border-t border-slate-200/80 dark:border-slate-800/80 mt-5 pt-4 gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={onCopyPrevious}
              disabled={isCopying}
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-700/80 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700/60 transition-all active:scale-95 cursor-pointer shadow-sm"
            >
              {isCopying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
              )}
              <span>Copy Last Month</span>
            </button>

            {onSmartSetup && (
              <button
                type="button"
                onClick={onSmartSetup}
                disabled={isSmartSettingUp}
                className="flex items-center gap-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-500/10 hover:bg-indigo-500/20 px-3 py-1.5 rounded-xl border border-indigo-500/30 transition-all active:scale-95 cursor-pointer shadow-sm disabled:opacity-50"
                title="Auto-seed budget targets from active recurring bills and 3-month historical averages"
              >
                {isSmartSettingUp ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>Smart Setup</span>
              </button>
            )}

            <button
              onClick={onAutoFillFromAverages}
              disabled={!canAutoFill}
              title="Auto-fill unbudgeted categories using their 3-month average spend"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-700/80 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700/60 transition-all active:scale-95 cursor-pointer shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Wand2 className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
              <span>Auto-fill 3M Avg</span>
            </button>

            <button
              onClick={onOpenAddCategory}
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-700/80 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700/60 transition-all active:scale-95 cursor-pointer shadow-sm"
            >
              <Plus className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Add Category</span>
            </button>

            <button
              type="button"
              onClick={onOpenMoveBudget}
              disabled={!canMoveBudget}
              title="Move budgeted funds from one category to another for this month only"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-700/80 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700/60 transition-all active:scale-95 cursor-pointer shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
              <span>Move Money</span>
            </button>

            <button
              onClick={onExportCsv}
              disabled={!hasBudgetData}
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-700/80 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700/60 transition-all active:scale-95 cursor-pointer shadow-sm disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 text-purple-500 dark:text-purple-400" />
              <span>Export CSV</span>
            </button>

            <button
              onClick={onToggleSectionOrder}
              title="Swap Income & Expense section order"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-700/80 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700/60 transition-all cursor-pointer shadow-sm"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Swap Sections</span>
            </button>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative flex-1 sm:w-52">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Filter categories..."
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
              />
            </div>

            {saveStatus && (
              <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold whitespace-nowrap">
                ✓ {saveStatus}
              </span>
            )}
            {isSaving && !saveStatus && (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500" />
            )}
          </div>
        </div>
      </div>
    </>
  );
};
