export type ExpenseFilter = 'all' | 'over' | 'near' | 'on_track' | 'unbudgeted';

export type SectionOrder = ['income', 'expense'] | ['expense', 'income'];

export interface ExpenseFilterCounts {
  all: number;
  over: number;
  near: number;
  on_track: number;
  unbudgeted: number;
}

export interface BudgetEntryInput {
  category: string;
  type: 'income' | 'expense';
  budgetedAmount: number;
  rolloverEnabled?: boolean;
  sinkingFundTarget?: number | null;
}

export interface NewCategoryTargetInput {
  name: string;
  type: 'income' | 'expense';
  amount: string;
}
