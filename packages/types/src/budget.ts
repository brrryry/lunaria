export interface CategoryBudgetEntry {
  category: string;
  subCategory?: string | null;
  type: 'income' | 'expense';
  budgeted: number;
  actual: number;
  remaining: number;
  percentSpent: number;
  threeMonthAvg?: number;
  committedRecurring?: number;
  recurringCount?: number;
  isUnderfundedForRecurring?: boolean;
  rolloverEnabled?: boolean;
  rolloverBalance?: number;
  effectiveBudget?: number;
  sinkingFundTarget?: number | null;
  projectedSpend?: number;
  safePerDay?: number;
}

export interface MonthlyBudgetSummary {
  month: string; // YYYY-MM
  totalBudgetedIncome: number;
  totalBudgetedExpenses: number;
  leftToBudget: number;
  totalActualIncome: number;
  totalActualExpenses: number;
  actualNetSavings: number;
  totalCommittedRecurring?: number;
  daysRemainingInMonth?: number;
  safeToSpendPerDay?: number;
  projectedTotalExpenses?: number;
  incomeCategories: CategoryBudgetEntry[];
  expenseCategories: CategoryBudgetEntry[];
}

export interface BudgetEnvelopeTransaction {
  id: string;
  date: string;
  name: string;
  merchantName: string | null;
  amount: number;
  category: string;
  subCategory: string | null;
  pending: boolean;
  excludeFromBudget: boolean;
  budgetMonth?: string | null;
  accountName?: string;
}

export interface UpdateBudgetEntryDto {
  category: string;
  subCategory?: string | null;
  type: 'income' | 'expense';
  budgetedAmount: number;
  rolloverEnabled?: boolean;
  sinkingFundTarget?: number | null;
}

export interface UpdateBudgetDto {
  month: string;
  entries: UpdateBudgetEntryDto[];
  adjustFuture?: boolean;
}
