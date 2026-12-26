import { MonthlyBudgetSummary, CategoryBudgetEntry, Category } from '@lunaria/types';
import { downloadCsv } from '@/lib/exportCsv';
import { ExpenseFilter, ExpenseFilterCounts } from './types';

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

export function getBudgetAuthHeaders(): Record<string, string> {
  const token =
    typeof window !== 'undefined'
      ? localStorage.getItem('lunaria_token')
      : null;
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export function formatCurrency(value: number): string {
  return value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatMonthLabel(selectedMonth: string): string {
  const [year, month] = selectedMonth.split('-');
  const date = new Date(parseInt(year, 10), parseInt(month, 10) - 1, 1);
  return date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export function getMonthPacingPercent(selectedMonth: string): number {
  const now = new Date();
  const currentMonthStr = now.toISOString().substring(0, 7);
  if (selectedMonth < currentMonthStr) return 100;
  if (selectedMonth > currentMonthStr) return 0;
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return Math.min(100, Math.round((now.getDate() / daysInMonth) * 100));
}

export function stepMonth(selectedMonth: string, delta: -1 | 1): string {
  const [yearStr, monthStr] = selectedMonth.split('-');
  let year = parseInt(yearStr, 10);
  let month = parseInt(monthStr, 10) + delta;
  if (month === 0) {
    month = 12;
    year -= 1;
  } else if (month === 13) {
    month = 1;
    year += 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function applyOptimisticBudgetChange(
  prev: MonthlyBudgetSummary | null,
  categoryName: string,
  type: 'income' | 'expense',
  rawVal: string,
): MonthlyBudgetSummary | null {
  if (!prev) return prev;
  const numVal = Math.max(0, parseFloat(rawVal) || 0);

  const listKey = type === 'income' ? 'incomeCategories' : 'expenseCategories';
  const updatedList = prev[listKey].map((entry) => {
    if (entry.category === categoryName) {
      const remaining =
        type === 'income' ? entry.actual - numVal : numVal - entry.actual;
      const percentSpent =
        numVal > 0 ? Math.round((entry.actual / numVal) * 100) : 0;
      return {
        ...entry,
        budgeted: numVal,
        remaining,
        percentSpent,
      };
    }
    return entry;
  });

  const totalBudgetedIncome = (
    type === 'income' ? updatedList : prev.incomeCategories
  ).reduce((sum, c) => sum + c.budgeted, 0);

  const totalBudgetedExpenses = (
    type === 'expense' ? updatedList : prev.expenseCategories
  ).reduce((sum, c) => sum + c.budgeted, 0);

  const leftToBudget = totalBudgetedIncome - totalBudgetedExpenses;

  return {
    ...prev,
    [listKey]: updatedList,
    totalBudgetedIncome,
    totalBudgetedExpenses,
    leftToBudget,
  };
}

export function filterIncomeCategories(
  categories: CategoryBudgetEntry[],
  searchQuery: string,
): CategoryBudgetEntry[] {
  const q = searchQuery.trim().toLowerCase();
  return categories.filter(
    (c) => !q || c.category.toLowerCase().includes(q),
  );
}

export function computeExpenseCounts(
  categories: CategoryBudgetEntry[],
): ExpenseFilterCounts {
  return {
    all: categories.length,
    over: categories.filter((c) => c.remaining < 0).length,
    near: categories.filter((c) => c.remaining >= 0 && c.percentSpent >= 80 && c.budgeted > 0).length,
    on_track: categories.filter((c) => c.remaining >= 0 && c.percentSpent < 80 && c.budgeted > 0).length,
    unbudgeted: categories.filter((c) => c.budgeted === 0).length,
  };
}

export function filterAndSortExpenses(
  categories: CategoryBudgetEntry[],
  searchQuery: string,
  expenseFilter: ExpenseFilter,
): CategoryBudgetEntry[] {
  const q = searchQuery.trim().toLowerCase();
  return categories
    .filter((c) => {
      if (q && !c.category.toLowerCase().includes(q)) return false;
      if (expenseFilter === 'over') return c.remaining < 0;
      if (expenseFilter === 'near') return c.remaining >= 0 && c.percentSpent >= 80 && c.budgeted > 0;
      if (expenseFilter === 'on_track') return c.remaining >= 0 && c.percentSpent < 80 && c.budgeted > 0;
      if (expenseFilter === 'unbudgeted') return c.budgeted === 0;
      return true;
    })
    .sort((a, b) => {
      // Put budgeted / active spending categories first, unbudgeted with 0 actual last
      const aWeight = a.budgeted > 0 || a.actual > 0 ? 0 : 1;
      const bWeight = b.budgeted > 0 || b.actual > 0 ? 0 : 1;
      if (aWeight !== bWeight) return aWeight - bWeight;
      return b.actual - a.actual;
    });
}

export function exportBudgetCsv(
  budgetData: MonthlyBudgetSummary,
  selectedMonth: string,
  categoryMetaMap: Map<string, Category>,
): void {
  const headers = [
    'Month',
    'Type',
    'Category',
    'Group',
    'Budgeted ($)',
    'Actual ($)',
    'Remaining / Variance ($)',
    'Percent Used (%)',
    'Status',
  ];

  const formatRow = (c: CategoryBudgetEntry, typeLabel: string) => {
    const meta = categoryMetaMap.get(c.category.toLowerCase());
    const isOver = c.type === 'expense' ? c.remaining < 0 : false;
    const isNear = c.type === 'expense' && !isOver && c.percentSpent >= 80;
    const status =
      c.type === 'income'
        ? c.actual >= c.budgeted && c.budgeted > 0
          ? 'Target Met'
          : c.actual > 0
            ? 'In Progress'
            : 'Pending'
        : isOver
          ? 'Over Budget'
          : isNear
            ? 'Near Limit'
            : c.budgeted > 0
              ? 'On Track'
              : 'Unbudgeted';

    return [
      selectedMonth,
      typeLabel,
      c.category,
      meta?.group || (c.type === 'income' ? 'Income' : 'Expenses'),
      c.budgeted.toFixed(2),
      c.actual.toFixed(2),
      c.remaining.toFixed(2),
      c.percentSpent,
      status,
    ];
  };

  const rows = [
    ...budgetData.incomeCategories.map((c) => formatRow(c, 'Income')),
    ...budgetData.expenseCategories.map((c) => formatRow(c, 'Expense')),
  ];

  downloadCsv(`lunaria-budget-${selectedMonth}.csv`, headers, rows);
}
