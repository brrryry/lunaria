'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import { MonthlyBudgetSummary, Category } from '@lunaria/types';
import { ApiError, apiFetch } from '@/lib/apiClient';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { Overlay } from '@/components/ui/Overlay';
import {
  BudgetEntryInput,
  ExpenseFilter,
  NewCategoryTargetInput,
  SectionOrder,
} from './budget/types';
import {
  applyOptimisticBudgetChange,
  computeExpenseCounts,
  exportBudgetCsv,
  filterAndSortExpenses,
  filterIncomeCategories,
  formatMonthLabel,
  getMonthPacingPercent,
  stepMonth,
} from './budget/utils';
import { BudgetHero } from './budget/BudgetHero';
import { AddCategoryTargetForm } from './budget/AddCategoryTargetForm';
import { IncomeStreamsSection } from './budget/IncomeStreamsSection';
import { ExpenseEnvelopesSection } from './budget/ExpenseEnvelopesSection';
import { EnvelopeTransactionsDrawer } from './budget/EnvelopeTransactionsDrawer';
import { MoveBudgetModal } from './budget/MoveBudgetModal';
import type { CategoryBudgetEntry } from '@lunaria/types';

export interface BudgetViewProps {
  transactions?: any[];
  onSelectCategory?: (category: string, month: string) => void;
}

export const BudgetView: React.FC<BudgetViewProps> = ({ onSelectCategory }) => {
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const now = new Date();
    return now.toISOString().substring(0, 7);
  });

  const [budgetData, setBudgetData] = useState<MonthlyBudgetSummary | null>(null);
  const [userCategories, setUserCategories] = useState<Category[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [isCopying, setIsCopying] = useState<boolean>(false);
  const [isSmartSettingUp, setIsSmartSettingUp] = useState<boolean>(false);
  const [inspectingCategory, setInspectingCategory] = useState<string | null>(null);
  const [orphanToRemove, setOrphanToRemove] = useState<string | null>(null);
  const [reassignTarget, setReassignTarget] = useState<string>('Uncategorized');
  const [isRemovingOrphan, setIsRemovingOrphan] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const pendingEditsRef = useRef<Map<string, BudgetEntryInput>>(new Map());
  const selectedMonthRef = useRef(selectedMonth);
  selectedMonthRef.current = selectedMonth;

  // Filter & UI state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [expenseFilter, setExpenseFilter] = useState<ExpenseFilter>('all');
  const [collapsedSections, setCollapsedSections] = useState<{ income: boolean; expense: boolean }>({
    income: false,
    expense: false,
  });
  const [sectionOrder, setSectionOrder] = useState<SectionOrder>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('lunaria_budget_section_order');
      if (saved === 'expense_first') return ['expense', 'income'];
    }
    return ['income', 'expense'];
  });

  // New category modal/input state
  const [isAddingCategory, setIsAddingCategory] = useState<boolean>(false);
  const [adjustFutureMonths, setAdjustFutureMonths] = useState<boolean>(false);
  const [moveModalOpen, setMoveModalOpen] = useState<boolean>(false);
  const [moveFromCategory, setMoveFromCategory] = useState<string | null>(null);
  const adjustFutureMonthsRef = useRef(adjustFutureMonths);
  adjustFutureMonthsRef.current = adjustFutureMonths;

  const formattedMonth = useMemo(() => formatMonthLabel(selectedMonth), [selectedMonth]);
  const monthPacingPercent = useMemo(() => getMonthPacingPercent(selectedMonth), [selectedMonth]);

  const flushPendingEdits = useCallback(() => {
    if (pendingEditsRef.current.size === 0) return;
    const entries = Array.from(pendingEditsRef.current.values());
    pendingEditsRef.current.clear();
    void apiFetch('/budget', {
      method: 'PUT',
      body: {
        month: selectedMonthRef.current,
        entries,
        adjustFuture: adjustFutureMonthsRef.current,
      },
      keepalive: true,
    }).catch(() => {});
  }, []);

  useEffect(() => {
    return () => {
      flushPendingEdits();
    };
  }, [flushPendingEdits]);

  const handlePrevMonth = () => {
    flushPendingEdits();
    setSelectedMonth((m) => stepMonth(m, -1));
  };
  const handleNextMonth = () => {
    flushPendingEdits();
    setSelectedMonth((m) => stepMonth(m, 1));
  };
  const handleCurrentMonth = () => {
    flushPendingEdits();
    setSelectedMonth(new Date().toISOString().substring(0, 7));
  };

  const toggleSectionOrder = () => {
    setSectionOrder((prev) => {
      const next: SectionOrder = prev[0] === 'income' ? ['expense', 'income'] : ['income', 'expense'];
      if (typeof window !== 'undefined') {
        localStorage.setItem(
          'lunaria_budget_section_order',
          next[0] === 'expense' ? 'expense_first' : 'income_first',
        );
      }
      return next;
    });
  };

  const fetchCategoriesMeta = useCallback(async () => {
    try {
      const data = await apiFetch<Category[]>('/categories');
      if (Array.isArray(data)) {
        setUserCategories(data);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  const fetchMonthlyBudget = useCallback(async (month: string) => {
    try {
      setIsLoading(true);
      setError(null);
      const data = await apiFetch<MonthlyBudgetSummary>(
        `/budget?month=${encodeURIComponent(month)}`,
      );
      setBudgetData(data);
    } catch (err) {
      console.error('Failed to load monthly budget:', err);
      const message =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Failed to load monthly budget.';
      setError(message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMonthlyBudget(selectedMonth);
    fetchCategoriesMeta();

    const handleBudgetUpdate = () => {
      fetchMonthlyBudget(selectedMonth);
      fetchCategoriesMeta();
    };

    window.addEventListener('lunaria:budget_updated', handleBudgetUpdate);
    return () => {
      window.removeEventListener('lunaria:budget_updated', handleBudgetUpdate);
    };
  }, [selectedMonth, fetchMonthlyBudget, fetchCategoriesMeta]);

  const categoryMetaMap = useMemo(() => {
    const map = new Map<string, Category>();
    for (const c of userCategories) {
      map.set(c.name.toLowerCase(), c);
    }
    return map;
  }, [userCategories]);

  const handleOpenRemoveOrphan = useCallback((categoryName: string) => {
    setOrphanToRemove(categoryName);
    setReassignTarget('Uncategorized');
  }, []);

  const handleOpenMoveBudget = useCallback((fromCategory?: string) => {
    setMoveFromCategory(fromCategory ?? null);
    setMoveModalOpen(true);
  }, []);

  const handleConfirmMoveBudget = async (
    fromCategory: string,
    toCategory: string,
    amount: number,
  ) => {
    const fromEntry = budgetData?.expenseCategories.find(
      (c) => c.category === fromCategory,
    );
    const toEntry = budgetData?.expenseCategories.find(
      (c) => c.category === toCategory,
    );
    if (!fromEntry || !toEntry) return;

    const nextFrom = Math.max(0, Math.round((fromEntry.budgeted - amount) * 100) / 100);
    const nextTo = Math.round((toEntry.budgeted + amount) * 100) / 100;

    await saveBudgetEntries(
      [
        { category: fromEntry.category, type: 'expense', budgetedAmount: nextFrom },
        { category: toEntry.category, type: 'expense', budgetedAmount: nextTo },
      ],
      false,
    );
    setMoveModalOpen(false);
    setMoveFromCategory(null);
  };

  const handleConfirmRemoveOrphan = async () => {
    if (!orphanToRemove || isRemovingOrphan) return;
    try {
      setIsRemovingOrphan(true);
      setError(null);
      await apiFetch('/budget/remove-category', {
        method: 'POST',
        body: {
          category: orphanToRemove,
          reassignTo: reassignTarget,
        },
      });
      setOrphanToRemove(null);
      await fetchMonthlyBudget(selectedMonth);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Failed to remove legacy category';
      setError(msg);
    } finally {
      setIsRemovingOrphan(false);
    }
  };

  const saveBudgetEntries = async (
    entriesToSave: BudgetEntryInput[],
    adjustFuture: boolean = true,
  ) => {
    try {
      setIsSaving(true);
      setError(null);
      setSaveStatus('Saving...');
      const updated = await apiFetch<MonthlyBudgetSummary>('/budget', {
        method: 'PUT',
        body: {
          month: selectedMonth,
          entries: entriesToSave,
          adjustFuture,
        },
      });

      setBudgetData(updated);
      setSaveStatus(adjustFuture ? 'Saved & synced future months' : 'Saved');
      setTimeout(() => setSaveStatus(null), 2500);
    } catch (err) {
      console.error('Failed to save budget:', err);
      setSaveStatus('Error saving');
      setError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Failed to save budget changes.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleBudgetChange = (
    categoryName: string,
    type: 'income' | 'expense',
    rawVal: string,
  ) => {
    const numVal = Math.max(0, parseFloat(rawVal) || 0);
    pendingEditsRef.current.set(`${type}:${categoryName}`, {
      category: categoryName,
      type,
      budgetedAmount: numVal,
    });
    setBudgetData((prev) => applyOptimisticBudgetChange(prev, categoryName, type, rawVal));
  };

  const handleBlurSave = (
    categoryName: string,
    type: 'income' | 'expense',
    value: number,
  ) => {
    pendingEditsRef.current.delete(`${type}:${categoryName}`);
    saveBudgetEntries(
      [{ category: categoryName, type, budgetedAmount: value }],
      adjustFutureMonths,
    );
  };

  const handleSmartSetup = async () => {
    try {
      setIsSmartSettingUp(true);
      setError(null);
      const data = await apiFetch<MonthlyBudgetSummary>('/budget/smart-setup', {
        method: 'POST',
        body: {
          month: selectedMonth,
          adjustFuture: adjustFutureMonths,
        },
      });
      setBudgetData(data);
      setSaveStatus('Smart Setup applied from recurring + 3M averages');
      setTimeout(() => setSaveStatus(null), 3000);
    } catch (err) {
      console.error('Failed to run Smart Setup:', err);
      setError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Failed to run Smart Setup.',
      );
    } finally {
      setIsSmartSettingUp(false);
    }
  };

  const handleToggleRollover = (cat: CategoryBudgetEntry) => {
    saveBudgetEntries(
      [
        {
          category: cat.category,
          type: 'expense',
          budgetedAmount: cat.budgeted,
          rolloverEnabled: !cat.rolloverEnabled,
        },
      ],
      adjustFutureMonths,
    );
  };

  const handleCopyPrevious = async () => {
    try {
      setIsCopying(true);
      setError(null);
      const data = await apiFetch<MonthlyBudgetSummary>('/budget/copy-previous', {
        method: 'POST',
        body: { month: selectedMonth },
      });
      setBudgetData(data);
      setSaveStatus('Copied from previous month');
      setTimeout(() => setSaveStatus(null), 2500);
    } catch (err) {
      console.error('Failed to copy previous budget:', err);
      setError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Failed to copy previous month budget.',
      );
    } finally {
      setIsCopying(false);
    }
  };

  const handleAddCategorySubmit = async ({ name, type, amount }: NewCategoryTargetInput) => {
    // Ensure the category also exists in /api/categories so it appears in Transaction pickers with a color/group
    const exists = userCategories.some(
      (c) => c.name.toLowerCase() === name.toLowerCase(),
    );
    if (!exists) {
      try {
        await apiFetch('/categories', {
          method: 'POST',
          body: {
            name,
            group: type === 'income' ? 'Income' : 'Custom Categories',
            color: type === 'income' ? '#10b981' : '#6366f1',
          },
        });
        fetchCategoriesMeta();
      } catch {
        // Non-fatal
      }
    }

    const parsedAmount = Math.max(0, parseFloat(amount) || 0);
    saveBudgetEntries(
      [{ category: name, type, budgetedAmount: parsedAmount }],
      adjustFutureMonths,
    );

    setIsAddingCategory(false);
  };

  const handleAutoFillFromAverages = () => {
    if (!budgetData) return;
    const toFill = budgetData.expenseCategories
      .filter((c) => c.budgeted === 0 && (c.threeMonthAvg || 0) > 0)
      .map((c) => ({
        category: c.category,
        type: 'expense' as const,
        budgetedAmount: Math.round((c.threeMonthAvg || 0) * 100) / 100,
      }));
    if (toFill.length === 0) return;
    saveBudgetEntries(toFill, adjustFutureMonths);
  };

  const handleExportCsv = () => {
    if (!budgetData) return;
    exportBudgetCsv(budgetData, selectedMonth, categoryMetaMap);
  };

  const filteredIncomeCategories = useMemo(
    () => filterIncomeCategories(budgetData?.incomeCategories || [], searchQuery),
    [budgetData, searchQuery],
  );

  const expenseCounts = useMemo(
    () => computeExpenseCounts(budgetData?.expenseCategories || []),
    [budgetData],
  );

  const filteredExpenseCategories = useMemo(
    () => filterAndSortExpenses(budgetData?.expenseCategories || [], searchQuery, expenseFilter),
    [budgetData, searchQuery, expenseFilter],
  );

  const leftToBudget = budgetData?.leftToBudget ?? 0;
  const totalBudgetedIncome = budgetData?.totalBudgetedIncome || 0;
  const totalBudgetedExpenses = budgetData?.totalBudgetedExpenses || 0;
  const totalActualExpenses = budgetData?.totalActualExpenses || 0;
  const totalActualIncome = budgetData?.totalActualIncome || 0;
  const canAutoFill = Boolean(
    budgetData &&
      budgetData.expenseCategories.some((c) => c.budgeted === 0 && (c.threeMonthAvg || 0) > 0),
  );
  const canMoveBudget = Boolean(
    budgetData &&
      budgetData.expenseCategories.length >= 2 &&
      budgetData.expenseCategories.some((c) => c.budgeted > 0),
  );

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <BudgetHero
        formattedMonth={formattedMonth}
        isLoading={isLoading}
        isCopying={isCopying}
        isSmartSettingUp={isSmartSettingUp}
        isSaving={isSaving}
        saveStatus={saveStatus}
        hasBudgetData={Boolean(budgetData)}
        canAutoFill={canAutoFill}
        leftToBudget={leftToBudget}
        totalBudgetedIncome={totalBudgetedIncome}
        totalBudgetedExpenses={totalBudgetedExpenses}
        totalActualExpenses={totalActualExpenses}
        totalActualIncome={totalActualIncome}
        totalCommittedRecurring={budgetData?.totalCommittedRecurring || 0}
        safeToSpendPerDay={budgetData?.safeToSpendPerDay || 0}
        daysRemainingInMonth={budgetData?.daysRemainingInMonth || 0}
        projectedTotalExpenses={budgetData?.projectedTotalExpenses || 0}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onPrevMonth={handlePrevMonth}
        onNextMonth={handleNextMonth}
        onCurrentMonth={handleCurrentMonth}
        onCopyPrevious={handleCopyPrevious}
        onSmartSetup={handleSmartSetup}
        onAutoFillFromAverages={handleAutoFillFromAverages}
        onOpenAddCategory={() => setIsAddingCategory(true)}
        onOpenMoveBudget={() => handleOpenMoveBudget()}
        canMoveBudget={canMoveBudget}
        adjustFutureMonths={adjustFutureMonths}
        onAdjustFutureChange={setAdjustFutureMonths}
        onExportCsv={handleExportCsv}
        onToggleSectionOrder={toggleSectionOrder}
      />

      {isAddingCategory && (
        <AddCategoryTargetForm
          formattedMonth={formattedMonth}
          adjustFutureMonths={adjustFutureMonths}
          onAdjustFutureChange={setAdjustFutureMonths}
          onSubmit={handleAddCategorySubmit}
          onCancel={() => setIsAddingCategory(false)}
        />
      )}

      {error && (
        <ErrorBanner
          message={error}
          onRetry={() => {
            setError(null);
            fetchMonthlyBudget(selectedMonth);
          }}
        />
      )}

      {isLoading && !budgetData ? (
        <div className="glass-panel rounded-2xl p-12 text-center">
          <Loader2 className="w-8 h-8 text-purple-400 animate-spin mx-auto mb-3" />
          <p className="text-xs text-slate-400">Loading {formattedMonth} budget targets...</p>
        </div>
      ) : !budgetData ? null : (
        <div className={`space-y-6 transition-opacity duration-150 ${isLoading ? 'opacity-80' : 'opacity-100'}`}>
          {sectionOrder.map((section) =>
            section === 'income' ? (
              <IncomeStreamsSection
                key="income"
                categories={filteredIncomeCategories}
                categoryMetaMap={categoryMetaMap}
                totalActualIncome={totalActualIncome}
                totalBudgetedIncome={totalBudgetedIncome}
                isCollapsed={collapsedSections.income}
                onToggleCollapse={() => setCollapsedSections((p) => ({ ...p, income: !p.income }))}
                selectedMonth={selectedMonth}
                formattedMonth={formattedMonth}
                onSelectCategory={onSelectCategory}
                onBudgetChange={handleBudgetChange}
                onBlurSave={handleBlurSave}
              />
            ) : (
              <ExpenseEnvelopesSection
                key="expense"
                categories={filteredExpenseCategories}
                categoryMetaMap={categoryMetaMap}
                totalActualExpenses={totalActualExpenses}
                totalBudgetedExpenses={totalBudgetedExpenses}
                isCollapsed={collapsedSections.expense}
                onToggleCollapse={() => setCollapsedSections((p) => ({ ...p, expense: !p.expense }))}
                expenseFilter={expenseFilter}
                onExpenseFilterChange={setExpenseFilter}
                expenseCounts={expenseCounts}
                monthPacingPercent={monthPacingPercent}
                selectedMonth={selectedMonth}
                formattedMonth={formattedMonth}
                onSelectCategory={onSelectCategory}
                onInspectEnvelope={(catName) => setInspectingCategory(catName)}
                onToggleRollover={handleToggleRollover}
                onMoveFromCategory={(catName) => handleOpenMoveBudget(catName)}
                onRemoveOrphanedCategory={handleOpenRemoveOrphan}
                onBudgetChange={handleBudgetChange}
                onBlurSave={handleBlurSave}
              />
            ),
          )}
        </div>
      )}

      {inspectingCategory && (
        <EnvelopeTransactionsDrawer
          category={inspectingCategory}
          month={selectedMonth}
          formattedMonth={formattedMonth}
          categories={userCategories}
          onClose={() => setInspectingCategory(null)}
          onChanged={() => fetchMonthlyBudget(selectedMonth)}
          onOpenFullTransactions={onSelectCategory}
        />
      )}

      <MoveBudgetModal
        open={moveModalOpen}
        formattedMonth={formattedMonth}
        expenseCategories={budgetData?.expenseCategories || []}
        initialFromCategory={moveFromCategory}
        isSubmitting={isSaving}
        onClose={() => {
          setMoveModalOpen(false);
          setMoveFromCategory(null);
        }}
        onConfirm={handleConfirmMoveBudget}
      />

      <Overlay
        open={Boolean(orphanToRemove)}
        onClose={() => !isRemovingOrphan && setOrphanToRemove(null)}
        titleId="remove-orphan-category-title"
        variant="modal"
        maxWidthClass="max-w-md"
      >
        <div className="p-5 space-y-4">
          <div className="space-y-1">
            <h3
              id="remove-orphan-category-title"
              className="text-base font-bold text-slate-900 dark:text-white"
            >
              Remove &amp; Merge Legacy Category
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Remove <span className="font-semibold text-slate-700 dark:text-slate-200">{orphanToRemove}</span> from all budget months and reassign any matching transactions and rules to another category.
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="reassign-target-select"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Reassign transactions &amp; rules to
            </label>
            <select
              id="reassign-target-select"
              value={reassignTarget}
              onChange={(e) => setReassignTarget(e.target.value)}
              disabled={isRemovingOrphan}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="Uncategorized">Uncategorized</option>
              {userCategories
                .filter(
                  (c) =>
                    c.name.toLowerCase() !== 'uncategorized' &&
                    c.name.toLowerCase() !== (orphanToRemove || '').toLowerCase(),
                )
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
            </select>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setOrphanToRemove(null)}
              disabled={isRemovingOrphan}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmRemoveOrphan}
              disabled={isRemovingOrphan}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white transition-colors cursor-pointer disabled:opacity-50"
            >
              {isRemovingOrphan && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Remove &amp; Merge</span>
            </button>
          </div>
        </div>
      </Overlay>
    </div>
  );
};
