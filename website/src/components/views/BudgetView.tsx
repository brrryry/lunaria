'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Loader2 } from 'lucide-react';
import { MonthlyBudgetSummary, Category } from '@lunaria/types';
import {
  BudgetEntryInput,
  ExpenseFilter,
  NewCategoryTargetInput,
  SectionOrder,
} from './budget/types';
import {
  API_BASE,
  applyOptimisticBudgetChange,
  computeExpenseCounts,
  exportBudgetCsv,
  filterAndSortExpenses,
  filterIncomeCategories,
  formatMonthLabel,
  getBudgetAuthHeaders,
  getMonthPacingPercent,
  stepMonth,
} from './budget/utils';
import { BudgetHero } from './budget/BudgetHero';
import { AddCategoryTargetForm } from './budget/AddCategoryTargetForm';
import { IncomeStreamsSection } from './budget/IncomeStreamsSection';
import { ExpenseEnvelopesSection } from './budget/ExpenseEnvelopesSection';
import { EnvelopeTransactionsDrawer } from './budget/EnvelopeTransactionsDrawer';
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
  const [adjustFutureMonths, setAdjustFutureMonths] = useState<boolean>(true);

  const formattedMonth = useMemo(() => formatMonthLabel(selectedMonth), [selectedMonth]);
  const monthPacingPercent = useMemo(() => getMonthPacingPercent(selectedMonth), [selectedMonth]);

  const handlePrevMonth = () => setSelectedMonth((m) => stepMonth(m, -1));
  const handleNextMonth = () => setSelectedMonth((m) => stepMonth(m, 1));
  const handleCurrentMonth = () => setSelectedMonth(new Date().toISOString().substring(0, 7));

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
      const res = await fetch(`${API_BASE}/categories`, {
        headers: getBudgetAuthHeaders(),
        credentials: 'include',
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setUserCategories(data);
        }
      }
    } catch {
      // Non-fatal
    }
  }, []);

  const fetchMonthlyBudget = useCallback(async (month: string) => {
    try {
      setIsLoading(true);
      const res = await fetch(`${API_BASE}/budget?month=${month}`, {
        headers: getBudgetAuthHeaders(),
        credentials: 'include',
      });
      if (res.ok) {
        const data: MonthlyBudgetSummary = await res.json();
        setBudgetData(data);
      }
    } catch (err) {
      console.error('Failed to load monthly budget:', err);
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

  const saveBudgetEntries = async (
    entriesToSave: BudgetEntryInput[],
    adjustFuture: boolean = true,
  ) => {
    try {
      setIsSaving(true);
      setSaveStatus('Saving...');
      const res = await fetch(`${API_BASE}/budget`, {
        method: 'PUT',
        headers: getBudgetAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          month: selectedMonth,
          entries: entriesToSave,
          adjustFuture,
        }),
      });

      if (res.ok) {
        const updated: MonthlyBudgetSummary = await res.json();
        setBudgetData(updated);
        setSaveStatus(adjustFuture ? 'Saved & synced future months' : 'Saved');
        setTimeout(() => setSaveStatus(null), 2500);
      }
    } catch (err) {
      console.error('Failed to save budget:', err);
      setSaveStatus('Error saving');
    } finally {
      setIsSaving(false);
    }
  };

  const handleBudgetChange = (
    categoryName: string,
    type: 'income' | 'expense',
    rawVal: string,
  ) => {
    setBudgetData((prev) => applyOptimisticBudgetChange(prev, categoryName, type, rawVal));
  };

  const handleBlurSave = (
    categoryName: string,
    type: 'income' | 'expense',
    value: number,
  ) => {
    saveBudgetEntries([{ category: categoryName, type, budgetedAmount: value }]);
  };

  const handleSmartSetup = async () => {
    try {
      setIsSmartSettingUp(true);
      const res = await fetch(`${API_BASE}/budget/smart-setup`, {
        method: 'POST',
        headers: getBudgetAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          month: selectedMonth,
          adjustFuture: adjustFutureMonths,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setBudgetData(data);
        setSaveStatus('Smart Setup applied from recurring + 3M averages');
        setTimeout(() => setSaveStatus(null), 3000);
      }
    } catch (err) {
      console.error('Failed to run Smart Setup:', err);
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
      const res = await fetch(`${API_BASE}/budget/copy-previous`, {
        method: 'POST',
        headers: getBudgetAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({ month: selectedMonth }),
      });
      if (res.ok) {
        const data = await res.json();
        setBudgetData(data);
        setSaveStatus('Copied from previous month');
        setTimeout(() => setSaveStatus(null), 2500);
      }
    } catch (err) {
      console.error('Failed to copy previous budget:', err);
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
        await fetch(`${API_BASE}/categories`, {
          method: 'POST',
          headers: getBudgetAuthHeaders(),
          credentials: 'include',
          body: JSON.stringify({
            name,
            group: type === 'income' ? 'Income' : 'Custom Categories',
            color: type === 'income' ? '#10b981' : '#6366f1',
          }),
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

      {isLoading && !budgetData ? (
        <div className="glass-panel rounded-2xl p-12 text-center">
          <Loader2 className="w-8 h-8 text-purple-400 animate-spin mx-auto mb-3" />
          <p className="text-xs text-slate-400">Loading {formattedMonth} budget targets...</p>
        </div>
      ) : (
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
    </div>
  );
};
