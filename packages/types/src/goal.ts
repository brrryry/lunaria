export type GoalType = 'savings' | 'purchase' | 'debt_payoff' | 'trip';
export type GoalFundingMode = 'account' | 'envelope' | 'manual';
export type GoalPaceStatus = 'on_track' | 'behind' | 'completed' | 'no_date';

export interface GoalBudgetItemProgress {
  id: string;
  name: string;
  plannedAmount: number;
  actualSpent: number;
  remaining: number;
  transactionCount: number;
  sortOrder: number;
}

export interface GoalProgress {
  id: string;
  name: string;
  type: GoalType;
  icon: string;
  color: string;
  targetAmount: number;
  currentSaved: number;
  totalSpent: number;
  remainingToSave: number;
  percentSaved: number;
  targetDate: string | null;
  monthsRemaining: number | null;
  recommendedMonthly: number | null;
  monthlyContribution: number | null;
  paceStatus: GoalPaceStatus;
  projectedCompletionDate: string | null;
  fundingMode: GoalFundingMode;
  linkedAccountId: string | null;
  linkedAccountName: string | null;
  accountAllocationPercent: number;
  linkedBudgetCategory: string | null;
  manualAmount: number;
  tripStartDate: string | null;
  tripEndDate: string | null;
  tripCurrency: string | null;
  budgetItems: GoalBudgetItemProgress[];
}

export interface CreateGoalPayload {
  name: string;
  type?: GoalType;
  icon?: string;
  color?: string;
  targetAmount: number;
  targetDate?: string | null;
  monthlyContribution?: number | null;
  fundingMode?: GoalFundingMode;
  linkedAccountId?: string | null;
  accountAllocationPercent?: number;
  linkedBudgetCategory?: string | null;
  manualAmount?: number;
  tripStartDate?: string | null;
  tripEndDate?: string | null;
  tripCurrency?: string | null;
  seedDefaultTripItems?: boolean;
}

export interface UpdateGoalPayload {
  name?: string;
  type?: GoalType;
  icon?: string;
  color?: string;
  targetAmount?: number;
  targetDate?: string | null;
  monthlyContribution?: number | null;
  fundingMode?: GoalFundingMode;
  linkedAccountId?: string | null;
  accountAllocationPercent?: number;
  linkedBudgetCategory?: string | null;
  manualAmount?: number;
  tripStartDate?: string | null;
  tripEndDate?: string | null;
  tripCurrency?: string | null;
  isArchived?: boolean;
}

export interface UpsertGoalBudgetItemPayload {
  name: string;
  plannedAmount: number;
  sortOrder?: number;
}

export interface LinkTransactionGoalPayload {
  goalId: string | null;
  goalBudgetItemId?: string | null;
  excludeFromBudget?: boolean;
}
